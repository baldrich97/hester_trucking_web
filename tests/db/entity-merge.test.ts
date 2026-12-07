import {afterAll, beforeAll, describe, expect, it} from "vitest";
import {PrismaClient} from "@prisma/client";
import {NEW_LOAD_TYPE_ID_THRESHOLD} from "../../src/config/sourcesCutover";
import {applyMerge, buildMergePreview, mergeEntities} from "../../src/server/duplicateMerge";
import {suggestDuplicateGroups} from "../../src/server/duplicateSuggest";
import {TestRunTracker} from "../helpers/testRunTracker";
import {
    assignSourceLoadType,
    buildLoadPutInput,
    createTestContextWithPrisma,
    createTestCustomer,
    createTestDriver,
    createTestInvoice,
    createTestSource,
    createTestTruck,
    getBaseEntities,
    putLoad,
    TEST_WEEK,
    trackLoadGraph,
} from "../helpers/dbFixtures";
import {callTrpcMutation} from "../helpers/trpcCaller";
import {nextTestTicket} from "../helpers/testData";
import {TEST_NAME_PREFIX} from "../helpers/testData";

const prisma = new PrismaClient();
const tracker = new TestRunTracker();
let ticketSeed = 400;

function nextTicket() {
    ticketSeed += 1;
    return nextTestTicket(ticketSeed);
}

async function createHighLoadType(token: string) {
    const maxId = await prisma.loadTypes.aggregate({_max: {ID: true}});
    const loadTypeId = Math.max(NEW_LOAD_TYPE_ID_THRESHOLD, (maxId._max.ID ?? 0) + 1);
    await prisma.loadTypes.create({
        data: {ID: loadTypeId, Description: `${TEST_NAME_PREFIX} MLT-${token}`, Deleted: false},
    });
    tracker.track("loadTypes", loadTypeId);
    return loadTypeId;
}

beforeAll(() => {
    process.env.SOURCES_CUTOVER_FORCE = "true";
});

afterAll(async () => {
    await tracker.cleanup(prisma);
    await prisma.$disconnect();
});

describe("entity merge", () => {
    it("moves customer FKs to the highest ID and deletes losers", async () => {
        const entities = await getBaseEntities(prisma);
        const ctx = await createTestContextWithPrisma(prisma);
        const loser = await createTestCustomer(prisma, tracker, `cA-${Date.now()}`);
        const winner = await createTestCustomer(prisma, tracker, `cB-${Date.now()}`);
        const inv = await createTestInvoice(prisma, tracker, {
            Number: 999712,
            CustomerID: loser.ID,
            TotalAmount: 25,
        });
        const {loadId} = await putLoad(
            ctx,
            buildLoadPutInput(entities, nextTicket(), {CustomerID: loser.ID}),
        );
        await trackLoadGraph(prisma, tracker, loadId);

        const preview = await buildMergePreview(prisma, "customers", [loser.ID, winner.ID]);
        expect(preview.winnerId).toBe(Math.max(loser.ID, winner.ID));
        expect(preview.counts.loads).toBeGreaterThanOrEqual(1);

        const result = await mergeEntities(prisma, "customers", [loser.ID, winner.ID]);
        expect(result.counts.loads).toBe(preview.counts.loads);

        const keepId = preview.winnerId;
        const dropId = preview.loserIds[0]!;
        const load = await prisma.loads.findUnique({where: {ID: loadId}});
        expect(load?.CustomerID).toBe(keepId);
        expect((await prisma.invoices.findUnique({where: {ID: inv.ID}}))?.CustomerID).toBe(keepId);
        expect(await prisma.customers.findUnique({where: {ID: dropId}})).toBeNull();
        expect(await prisma.customers.findUnique({where: {ID: keepId}})).toBeTruthy();
    });

    it("rolls back when the transaction is aborted after writes", async () => {
        const loser = await createTestCustomer(prisma, tracker, `txA-${Date.now()}`);
        const winner = await createTestCustomer(prisma, tracker, `txB-${Date.now()}`);
        const preview = await buildMergePreview(prisma, "customers", [loser.ID, winner.ID]);
        await expect(
            prisma.$transaction(async (tx) => {
                await applyMerge(tx, preview);
                throw new Error("forced");
            }),
        ).rejects.toThrow("forced");
        expect(await prisma.customers.findUnique({where: {ID: loser.ID}})).toBeTruthy();
        expect(await prisma.customers.findUnique({where: {ID: winner.ID}})).toBeTruthy();
    });

    it("collapses colliding open weeklies on load-type merge and leaves no ghost weekly", async () => {
        const entities = await getBaseEntities(prisma);
        const ctx = await createTestContextWithPrisma(prisma);
        const source = await createTestSource(prisma, tracker, `src-${Date.now()}`);
        const ltA = await createHighLoadType(`a-${Date.now()}`);
        const ltB = await createHighLoadType(`b-${Date.now()}`);
        await assignSourceLoadType(prisma, tracker, source.ID, ltA);
        await assignSourceLoadType(prisma, tracker, source.ID, ltB);

        const first = await putLoad(
            ctx,
            buildLoadPutInput(entities, nextTicket(), {
                LoadTypeID: ltA,
                SourceID: source.ID,
            }),
        );
        const second = await putLoad(
            ctx,
            buildLoadPutInput(entities, nextTicket(), {
                LoadTypeID: ltB,
                SourceID: source.ID,
            }),
        );
        await trackLoadGraph(prisma, tracker, first.loadId);
        await trackLoadGraph(prisma, tracker, second.loadId);

        const weeklyA = (await prisma.jobs.findUnique({where: {ID: first.jobId}}))!.WeeklyID;
        const weeklyB = (await prisma.jobs.findUnique({where: {ID: second.jobId}}))!.WeeklyID;
        expect(weeklyA).not.toBe(weeklyB);

        await mergeEntities(prisma, "loadTypes", [ltA, ltB]);
        const keepLt = Math.max(ltA, ltB);
        const dropLt = Math.min(ltA, ltB);
        expect(await prisma.loadTypes.findUnique({where: {ID: dropLt}})).toBeNull();

        const loadA = await prisma.loads.findUnique({where: {ID: first.loadId}});
        const loadB = await prisma.loads.findUnique({where: {ID: second.loadId}});
        expect(loadA?.LoadTypeID).toBe(keepLt);
        expect(loadB?.LoadTypeID).toBe(keepLt);

        const jobA = await prisma.jobs.findUnique({where: {ID: loadA!.JobID!}});
        const jobB = await prisma.jobs.findUnique({where: {ID: loadB!.JobID!}});
        expect(jobA?.WeeklyID).toBe(jobB?.WeeklyID);
        const leftover = await prisma.weeklies.findMany({
            where: {ID: {in: [weeklyA, weeklyB]}},
        });
        expect(leftover).toHaveLength(1);
        expect(leftover[0]?.LoadTypeID).toBe(keepLt);
        const emptyGhost = await prisma.weeklies.findFirst({
            where: {ID: {in: [weeklyA, weeklyB]}, Jobs: {none: {}}},
        });
        expect(emptyGhost).toBeNull();
    });

    it("blocks invoiced weekly collisions on different invoices and changes nothing", async () => {
        const entities = await getBaseEntities(prisma);
        const ctx = await createTestContextWithPrisma(prisma);
        const source = await createTestSource(prisma, tracker, `invsrc-${Date.now()}`);
        const ltA = await createHighLoadType(`ia-${Date.now()}`);
        const ltB = await createHighLoadType(`ib-${Date.now()}`);
        await assignSourceLoadType(prisma, tracker, source.ID, ltA);
        await assignSourceLoadType(prisma, tracker, source.ID, ltB);
        const first = await putLoad(
            ctx,
            buildLoadPutInput(entities, nextTicket(), {LoadTypeID: ltA, SourceID: source.ID}),
        );
        const second = await putLoad(
            ctx,
            buildLoadPutInput(entities, nextTicket(), {LoadTypeID: ltB, SourceID: source.ID}),
        );
        await trackLoadGraph(prisma, tracker, first.loadId);
        await trackLoadGraph(prisma, tracker, second.loadId);
        const weeklyA = (await prisma.jobs.findUnique({where: {ID: first.jobId}}))!.WeeklyID;
        const weeklyB = (await prisma.jobs.findUnique({where: {ID: second.jobId}}))!.WeeklyID;
        const inv1 = await createTestInvoice(prisma, tracker, {
            Number: 999710,
            CustomerID: entities.customer.ID,
            TotalAmount: 10,
        });
        const inv2 = await createTestInvoice(prisma, tracker, {
            Number: 999711,
            CustomerID: entities.customer.ID,
            TotalAmount: 10,
        });
        await prisma.weeklies.update({
            where: {ID: weeklyA},
            data: {InvoiceID: inv1.ID, Revenue: 10},
        });
        await prisma.weeklies.update({
            where: {ID: weeklyB},
            data: {InvoiceID: inv2.ID, Revenue: 10},
        });

        const preview = await buildMergePreview(prisma, "loadTypes", [ltA, ltB]);
        expect(preview.blocks.some((b) => b.code === "invoiced_weekly_collision")).toBe(true);
        await expect(mergeEntities(prisma, "loadTypes", [ltA, ltB])).rejects.toThrow(/invoiced weeklies/i);
        expect(await prisma.loadTypes.findUnique({where: {ID: ltA}})).toBeTruthy();
        expect(await prisma.loadTypes.findUnique({where: {ID: ltB}})).toBeTruthy();
        expect((await prisma.loads.findUnique({where: {ID: first.loadId}}))?.LoadTypeID).toBe(ltA);
        expect((await prisma.loads.findUnique({where: {ID: second.loadId}}))?.LoadTypeID).toBe(ltB);
    });

    it("merges drivers, collapses dailies for the same week, and keeps paystub links", async () => {
        const entities = await getBaseEntities(prisma);
        const ctx = await createTestContextWithPrisma(prisma);
        const d1 = await createTestDriver(prisma, tracker, `d1-${Date.now()}`);
        const d2 = await createTestDriver(prisma, tracker, `d2-${Date.now()}`);
        const first = await putLoad(
            ctx,
            buildLoadPutInput(entities, nextTicket(), {DriverID: d1.ID}),
        );
        const second = await putLoad(
            ctx,
            buildLoadPutInput(entities, nextTicket(), {DriverID: d2.ID}),
        );
        await trackLoadGraph(prisma, tracker, first.loadId);
        await trackLoadGraph(prisma, tracker, second.loadId);
        const paystub = await prisma.payStubs.create({
            data: {
                DriverID: d1.ID,
                Created: new Date("2099-01-10T12:00:00.000Z"),
                CheckNumber: `${TEST_NAME_PREFIX}-CHK`,
                Gross: 100,
                Percentage: 0.25,
                NetTotal: 75,
                TakeHome: 75,
                Deductions: 0,
                Additions: 0,
            },
        });
        tracker.track("payStubs", paystub.ID);
        await prisma.jobs.update({
            where: {ID: first.jobId},
            data: {PaidOut: true, PayStubID: paystub.ID},
        });

        await mergeEntities(prisma, "drivers", [d1.ID, d2.ID]);
        const keep = Math.max(d1.ID, d2.ID);
        const drop = Math.min(d1.ID, d2.ID);
        expect(await prisma.drivers.findUnique({where: {ID: drop}})).toBeNull();
        const dailies = await prisma.dailies.findMany({where: {DriverID: keep, Week: TEST_WEEK}});
        expect(dailies).toHaveLength(1);
        const stub = await prisma.payStubs.findUnique({where: {ID: paystub.ID}});
        expect(stub?.DriverID).toBe(keep);
        const paidJob = await prisma.jobs.findUnique({where: {ID: first.jobId}});
        expect(paidJob?.PayStubID).toBe(paystub.ID);
        expect(paidJob?.DriverID).toBe(keep);
    });

    it("collapses SourceLoadTypes and DriverForms uniques instead of throwing", async () => {
        const source = await createTestSource(prisma, tracker, `slt-${Date.now()}`);
        const ltA = await createHighLoadType(`sltA-${Date.now()}`);
        const ltB = await createHighLoadType(`sltB-${Date.now()}`);
        await assignSourceLoadType(prisma, tracker, source.ID, ltA);
        await assignSourceLoadType(prisma, tracker, source.ID, ltB);
        await mergeEntities(prisma, "loadTypes", [ltA, ltB]);
        const keepLt = Math.max(ltA, ltB);
        const slt = await prisma.sourceLoadTypes.findMany({
            where: {SourceID: source.ID, LoadTypeID: keepLt},
        });
        expect(slt).toHaveLength(1);

        const form = await prisma.forms.findFirst({orderBy: {ID: "asc"}});
        expect(form).toBeTruthy();
        const d1 = await createTestDriver(prisma, tracker, `f1-${Date.now()}`);
        const d2 = await createTestDriver(prisma, tracker, `f2-${Date.now()}`);
        const older = await prisma.driverForms.create({
            data: {Driver: d1.ID, Form: form!.ID, Created: new Date("2098-01-01T12:00:00.000Z")},
        });
        const newer = await prisma.driverForms.create({
            data: {Driver: d2.ID, Form: form!.ID, Created: new Date("2099-01-01T12:00:00.000Z")},
        });
        tracker.trackDriverForm(d1.ID, form!.ID);
        tracker.trackDriverForm(d2.ID, form!.ID);
        await mergeEntities(prisma, "drivers", [d1.ID, d2.ID]);
        const keep = Math.max(d1.ID, d2.ID);
        const filings = await prisma.driverForms.findMany({where: {Driver: keep, Form: form!.ID}});
        expect(filings).toHaveLength(1);
        expect(filings[0]?.ID).toBe(newer.ID);
        expect(await prisma.driverForms.findUnique({where: {ID: older.ID}})).toBeNull();
    });

    it("moves truck loads and trucks-driven, then allows an independent soft-delete", async () => {
        const entities = await getBaseEntities(prisma);
        const ctx = await createTestContextWithPrisma(prisma);
        const t1 = await createTestTruck(prisma, tracker, `t1-${Date.now()}`);
        const t2 = await createTestTruck(prisma, tracker, `t2-${Date.now()}`);
        const {loadId} = await putLoad(
            ctx,
            buildLoadPutInput(entities, nextTicket(), {TruckID: t1.ID}),
        );
        await trackLoadGraph(prisma, tracker, loadId);
        const driven = await prisma.trucksDriven.create({
            data: {
                TruckID: t1.ID,
                DriverID: entities.driver.ID,
                DateDriven: new Date("2099-01-06T12:00:00.000Z"),
            },
        });
        tracker.track("trucksDriven", driven.ID);

        await mergeEntities(prisma, "trucks", [t1.ID, t2.ID]);
        const keep = Math.max(t1.ID, t2.ID);
        const drop = Math.min(t1.ID, t2.ID);
        expect(await prisma.trucks.findUnique({where: {ID: drop}})).toBeNull();
        expect((await prisma.loads.findUnique({where: {ID: loadId}}))?.TruckID).toBe(keep);
        expect((await prisma.trucksDriven.findUnique({where: {ID: driven.ID}}))?.TruckID).toBe(keep);

        await callTrpcMutation("trucks.softDelete", {ID: keep}, ctx);
        const hidden = await prisma.trucks.findUnique({where: {ID: keep}});
        expect(hidden?.Deleted).toBe(true);
        expect((await prisma.loads.findUnique({where: {ID: loadId}}))?.TruckID).toBe(keep);
    });

    it("suggests grouped names and still merges a manual pair the detector did not group", async () => {
        const a = await createTestCustomer(prisma, tracker, `sugA-${Date.now()}`);
        await prisma.customers.update({where: {ID: a.ID}, data: {Name: `${TEST_NAME_PREFIX} Acme`}});
        const b = await createTestCustomer(prisma, tracker, `sugB-${Date.now()}`);
        await prisma.customers.update({where: {ID: b.ID}, data: {Name: `${TEST_NAME_PREFIX} acme`}});
        const c = await createTestCustomer(prisma, tracker, `sugC-${Date.now()}`);
        await prisma.customers.update({where: {ID: c.ID}, data: {Name: `${TEST_NAME_PREFIX} Other Co`}});

        const groups = await suggestDuplicateGroups(prisma, "customers");
        expect(groups.some((g) => g.ids.includes(a.ID) && g.ids.includes(b.ID))).toBe(true);
        expect(groups.some((g) => g.ids.includes(a.ID) && g.ids.includes(c.ID))).toBe(false);

        await mergeEntities(prisma, "customers", [a.ID, c.ID]);
        expect(await prisma.customers.findUnique({where: {ID: Math.min(a.ID, c.ID)}})).toBeNull();
        expect(await prisma.customers.findUnique({where: {ID: Math.max(a.ID, c.ID)}})).toBeTruthy();
    });

    it("includes soft-deleted trucks as merge candidates", async () => {
        const t1 = await createTestTruck(prisma, tracker, `hid1-${Date.now()}`);
        const t2 = await createTestTruck(prisma, tracker, `hid2-${Date.now()}`);
        await prisma.trucks.update({
            where: {ID: t1.ID},
            data: {Deleted: true, TruckNumber: "HID-44", Name: "HID-44"},
        });
        await prisma.trucks.update({
            where: {ID: t2.ID},
            data: {TruckNumber: "HID-44", Name: "HID-44-live"},
        });
        const groups = await suggestDuplicateGroups(prisma, "trucks");
        expect(groups.some((g) => g.ids.includes(t1.ID) && g.ids.includes(t2.ID))).toBe(true);
    });

    it("merges delivery locations, sources, and carriers onto the highest ID", async () => {
        const locA = await prisma.deliveryLocations.create({
            data: {Description: `${TEST_NAME_PREFIX} LocA-${Date.now()}`, Deleted: false},
        });
        const locB = await prisma.deliveryLocations.create({
            data: {Description: `${TEST_NAME_PREFIX} LocB-${Date.now()}`, Deleted: false},
        });
        tracker.track("deliveryLocations", locA.ID);
        tracker.track("deliveryLocations", locB.ID);
        await mergeEntities(prisma, "deliveryLocations", [locA.ID, locB.ID]);
        expect(await prisma.deliveryLocations.findUnique({where: {ID: Math.min(locA.ID, locB.ID)}})).toBeNull();

        const s1 = await createTestSource(prisma, tracker, `ms1-${Date.now()}`);
        const s2 = await createTestSource(prisma, tracker, `ms2-${Date.now()}`);
        await mergeEntities(prisma, "sources", [s1.ID, s2.ID]);
        expect(await prisma.sources.findUnique({where: {ID: Math.min(s1.ID, s2.ID)}})).toBeNull();

        const state = await prisma.states.findFirst({orderBy: {ID: "asc"}});
        const c1 = await prisma.carriers.create({
            data: {Name: `${TEST_NAME_PREFIX} CarA-${Date.now()}`, State: state!.ID},
        });
        const c2 = await prisma.carriers.create({
            data: {Name: `${TEST_NAME_PREFIX} CarB-${Date.now()}`, State: state!.ID},
        });
        tracker.track("carriers", c1.ID);
        tracker.track("carriers", c2.ID);
        const driver = await createTestDriver(prisma, tracker, `car-${Date.now()}`);
        await prisma.drivers.update({where: {ID: driver.ID}, data: {CarrierID: c1.ID}});
        await mergeEntities(prisma, "carriers", [c1.ID, c2.ID]);
        const keep = Math.max(c1.ID, c2.ID);
        expect((await prisma.drivers.findUnique({where: {ID: driver.ID}}))?.CarrierID).toBe(keep);
        expect(await prisma.carriers.findUnique({where: {ID: Math.min(c1.ID, c2.ID)}})).toBeNull();
    });
});
