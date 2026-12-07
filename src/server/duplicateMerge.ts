import {TRPCError} from "@trpc/server";
import {roundRate} from "./loadRematch";
import {pruneEmptyOpenJobsAndWeeklies, syncOpenSheetAmounts} from "./loadSheetSync";
import {formatTruckDisplayName} from "../utils/entityDisplay";

export const DUPLICATE_ENTITY_TYPES = [
    "customers",
    "loadTypes",
    "deliveryLocations",
    "trucks",
    "drivers",
    "sources",
    "carriers",
] as const;

export type DuplicateEntityType = (typeof DUPLICATE_ENTITY_TYPES)[number];

export type MergeBlock = {code: string; message: string};

export type MergeCounts = {
    loads: number;
    jobs: number;
    weeklies: number;
    dailies: number;
    invoices: number;
    payStubs: number;
    customerLoadTypes: number;
    customerDeliveryLocations: number;
    sourceLoadTypes: number;
    trucksDriven: number;
    driverForms: number;
    deliveryLocationsCustomer: number;
    driversCarrier: number;
};

export type MergePreview = {
    entityType: DuplicateEntityType;
    winnerId: number;
    loserIds: number[];
    winnerLabel: string;
    losers: Array<{id: number; label: string}>;
    counts: MergeCounts;
    collapse: {
        weeklies: number;
        jobs: number;
        dailies: number;
        joinRows: number;
        driverForms: number;
    };
    blocks: MergeBlock[];
    fillFields: string[];
};

type Db = any;

function uniqueSortedIds(ids: number[]): number[] {
    return Array.from(new Set(ids.filter((id) => Number.isInteger(id) && id > 0))).sort(
        (a, b) => a - b,
    );
}

export function resolveWinnerId(ids: number[]): number {
    const unique = uniqueSortedIds(ids);
    if (unique.length < 2) {
        throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Select at least two records to merge.",
        });
    }
    return unique[unique.length - 1]!;
}

function emptyCounts(): MergeCounts {
    return {
        loads: 0,
        jobs: 0,
        weeklies: 0,
        dailies: 0,
        invoices: 0,
        payStubs: 0,
        customerLoadTypes: 0,
        customerDeliveryLocations: 0,
        sourceLoadTypes: 0,
        trucksDriven: 0,
        driverForms: 0,
        deliveryLocationsCustomer: 0,
        driversCarrier: 0,
    };
}

function isEmpty(value: unknown): boolean {
    return value === null || value === undefined || value === "";
}

function fillEmptyFields<T extends Record<string, unknown>>(
    winner: T,
    losers: T[],
    keys: Array<keyof T>,
): {patch: Partial<T>; filled: string[]} {
    const patch: Partial<T> = {};
    const filled: string[] = [];
    for (const key of keys) {
        if (!isEmpty(winner[key])) continue;
        for (const loser of [...losers].reverse()) {
            if (!isEmpty(loser[key])) {
                patch[key] = loser[key] as T[keyof T];
                filled.push(String(key));
                break;
            }
        }
    }
    return {patch, filled};
}

async function countWhere(db: Db, model: string, where: Record<string, unknown>): Promise<number> {
    return db[model].count({where});
}

function weeklyIdentityKey(row: {
    CustomerID: number;
    Week: string;
    DeliveryLocationID: number;
    LoadTypeID: number;
    SourceID: number | null;
    CompanyRate: number | null;
}): string {
    return [
        row.CustomerID,
        row.Week,
        row.DeliveryLocationID,
        row.LoadTypeID,
        row.SourceID ?? "null",
        roundRate(row.CompanyRate).toFixed(2),
    ].join("|");
}

function remapFk(value: number | null | undefined, winnerId: number, idSet: Set<number>): number | null | undefined {
    if (value == null) return value;
    return idSet.has(value) ? winnerId : value;
}

async function loadRowsByType(db: Db, entityType: DuplicateEntityType, ids: number[]) {
    switch (entityType) {
        case "customers":
            return db.customers.findMany({where: {ID: {in: ids}}});
        case "loadTypes":
            return db.loadTypes.findMany({where: {ID: {in: ids}}});
        case "deliveryLocations":
            return db.deliveryLocations.findMany({where: {ID: {in: ids}}});
        case "trucks":
            return db.trucks.findMany({where: {ID: {in: ids}}});
        case "drivers":
            return db.drivers.findMany({where: {ID: {in: ids}}});
        case "sources":
            return db.sources.findMany({where: {ID: {in: ids}}});
        case "carriers":
            return db.carriers.findMany({where: {ID: {in: ids}}});
        default:
            return [];
    }
}

function labelFor(entityType: DuplicateEntityType, row: Record<string, unknown>): string {
    switch (entityType) {
        case "customers":
        case "sources":
        case "carriers":
            return String(row.Name ?? row.ID);
        case "loadTypes":
        case "deliveryLocations":
            return String(row.Description ?? row.ID);
        case "trucks":
            return formatTruckDisplayName(row as {TruckNumber?: string | null; Name?: string | null});
        case "drivers":
            return `${row.FirstName ?? ""} ${row.LastName ?? ""}`.trim() || String(row.ID);
        default:
            return String(row.ID);
    }
}

function fillKeysFor(entityType: DuplicateEntityType): string[] {
    switch (entityType) {
        case "customers":
            return ["Street", "City", "Phone", "Email", "Notes", "MainContact", "ZIP"];
        case "loadTypes":
            return ["Notes"];
        case "deliveryLocations":
            return ["CustomerID"];
        case "trucks":
            return ["VIN", "Notes", "Make", "LicensePlate", "Model", "TruckNumber", "ModelYear", "LicensedState"];
        case "drivers":
            return [
                "MiddleName",
                "Street",
                "City",
                "State",
                "ZIP",
                "DOB",
                "License",
                "Email",
                "Phone",
                "Notes",
                "HireDate",
                "TIN",
                "CarrierID",
                "PayMethod",
                "BankName",
                "RoutingNumber",
                "AccountNumber",
                "AccountType",
                "LicenseExpiration",
            ];
        case "sources":
            return ["ShortName"];
        case "carriers":
            return ["City", "ContactName", "Phone", "Street", "ZIP", "State"];
        default:
            return [];
    }
}

async function affectedWeeklies(db: Db, entityType: DuplicateEntityType, ids: number[]) {
    const where: Record<string, unknown> = {};
    if (entityType === "customers") where.CustomerID = {in: ids};
    else if (entityType === "loadTypes") where.LoadTypeID = {in: ids};
    else if (entityType === "deliveryLocations") where.DeliveryLocationID = {in: ids};
    else if (entityType === "sources") where.SourceID = {in: ids};
    else return [];
    return db.weeklies.findMany({where});
}

function remapWeeklyRow(
    row: {
        ID: number;
        CustomerID: number;
        Week: string;
        DeliveryLocationID: number;
        LoadTypeID: number;
        SourceID: number | null;
        CompanyRate: number | null;
        InvoiceID: number | null;
        Revenue: number | null;
    },
    entityType: DuplicateEntityType,
    winnerId: number,
    idSet: Set<number>,
) {
    return {
        ...row,
        CustomerID:
            entityType === "customers" ? (remapFk(row.CustomerID, winnerId, idSet) as number) : row.CustomerID,
        LoadTypeID:
            entityType === "loadTypes" ? (remapFk(row.LoadTypeID, winnerId, idSet) as number) : row.LoadTypeID,
        DeliveryLocationID:
            entityType === "deliveryLocations"
                ? (remapFk(row.DeliveryLocationID, winnerId, idSet) as number)
                : row.DeliveryLocationID,
        SourceID: entityType === "sources" ? (remapFk(row.SourceID, winnerId, idSet) ?? null) : row.SourceID,
    };
}

function invoicedCollisionBlocks(
    weeklies: Array<{
        ID: number;
        InvoiceID: number | null;
        CustomerID: number;
        Week: string;
        DeliveryLocationID: number;
        LoadTypeID: number;
        SourceID: number | null;
        CompanyRate: number | null;
    }>,
): MergeBlock[] {
    const groups = new Map<string, typeof weeklies>();
    for (const row of weeklies) {
        const key = weeklyIdentityKey(row);
        const list = groups.get(key) ?? [];
        list.push(row);
        groups.set(key, list);
    }
    const blocks: MergeBlock[] = [];
    for (const group of groups.values()) {
        const invoiceIds = Array.from(
            new Set(group.map((w) => w.InvoiceID).filter((id): id is number => id != null)),
        );
        if (invoiceIds.length > 1) {
            const weeklyIds = group.filter((w) => w.InvoiceID != null).map((w) => w.ID);
            blocks.push({
                code: "invoiced_weekly_collision",
                message: `Cannot merge: invoiced weeklies ${weeklyIds.join(", ")} would collide but belong to invoices ${invoiceIds.join(", ")}. Fix those invoices first.`,
            });
        }
    }
    return blocks;
}

async function previewCounts(db: Db, entityType: DuplicateEntityType, loserIds: number[]): Promise<MergeCounts> {
    const counts = emptyCounts();
    const inLosers = {in: loserIds};
    if (entityType === "customers") {
        counts.loads = await countWhere(db, "loads", {CustomerID: inLosers});
        counts.jobs = await countWhere(db, "jobs", {CustomerID: inLosers});
        counts.weeklies = await countWhere(db, "weeklies", {CustomerID: inLosers});
        counts.invoices = await countWhere(db, "invoices", {CustomerID: inLosers});
        counts.customerLoadTypes = await countWhere(db, "customerLoadTypes", {CustomerID: inLosers});
        counts.customerDeliveryLocations = await countWhere(db, "customerDeliveryLocations", {
            CustomerID: inLosers,
        });
        counts.deliveryLocationsCustomer = await countWhere(db, "deliveryLocations", {CustomerID: inLosers});
    } else if (entityType === "loadTypes") {
        counts.loads = await countWhere(db, "loads", {LoadTypeID: inLosers});
        counts.jobs = await countWhere(db, "jobs", {LoadTypeID: inLosers});
        counts.weeklies = await countWhere(db, "weeklies", {LoadTypeID: inLosers});
        counts.customerLoadTypes = await countWhere(db, "customerLoadTypes", {LoadTypeID: inLosers});
        counts.sourceLoadTypes = await countWhere(db, "sourceLoadTypes", {LoadTypeID: inLosers});
    } else if (entityType === "deliveryLocations") {
        counts.loads = await countWhere(db, "loads", {DeliveryLocationID: inLosers});
        counts.jobs = await countWhere(db, "jobs", {DeliveryLocationID: inLosers});
        counts.weeklies = await countWhere(db, "weeklies", {DeliveryLocationID: inLosers});
        counts.customerDeliveryLocations = await countWhere(db, "customerDeliveryLocations", {
            DeliveryLocationID: inLosers,
        });
    } else if (entityType === "trucks") {
        counts.loads = await countWhere(db, "loads", {TruckID: inLosers});
        counts.trucksDriven = await countWhere(db, "trucksDriven", {TruckID: inLosers});
    } else if (entityType === "drivers") {
        counts.loads = await countWhere(db, "loads", {DriverID: inLosers});
        counts.jobs = await countWhere(db, "jobs", {DriverID: inLosers});
        counts.dailies = await countWhere(db, "dailies", {DriverID: inLosers});
        counts.payStubs = await countWhere(db, "payStubs", {DriverID: inLosers});
        counts.driverForms = await countWhere(db, "driverForms", {Driver: inLosers});
        counts.trucksDriven = await countWhere(db, "trucksDriven", {DriverID: inLosers});
    } else if (entityType === "sources") {
        counts.loads = await countWhere(db, "loads", {SourceID: inLosers});
        counts.jobs = await countWhere(db, "jobs", {SourceID: inLosers});
        counts.weeklies = await countWhere(db, "weeklies", {SourceID: inLosers});
        counts.sourceLoadTypes = await countWhere(db, "sourceLoadTypes", {SourceID: inLosers});
    } else if (entityType === "carriers") {
        counts.driversCarrier = await countWhere(db, "drivers", {CarrierID: inLosers});
        counts.driverForms = await countWhere(db, "driverForms", {CarrierID: inLosers});
    }
    return counts;
}

function estimateWeeklyCollapse(
    remapped: Array<{InvoiceID: number | null; Revenue: number | null} & Parameters<typeof weeklyIdentityKey>[0]>,
): number {
    const groups = new Map<string, number>();
    for (const row of remapped) {
        const open = row.InvoiceID == null && row.Revenue == null;
        const invoiced = row.InvoiceID != null;
        if (!open && !invoiced) continue;
        const key = `${weeklyIdentityKey(row)}|${open ? "open" : `inv-${row.InvoiceID}`}`;
        groups.set(key, (groups.get(key) ?? 0) + 1);
    }
    let extra = 0;
    for (const size of groups.values()) {
        if (size > 1) extra += size - 1;
    }
    return extra;
}

export async function buildMergePreview(
    db: Db,
    entityType: DuplicateEntityType,
    rawIds: number[],
): Promise<MergePreview> {
    const ids = uniqueSortedIds(rawIds);
    if (ids.length < 2) {
        throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Select at least two records to merge.",
        });
    }
    const winnerId = ids[ids.length - 1]!;
    const loserIds = ids.slice(0, -1);
    const idSet = new Set(ids);
    const rows = (await loadRowsByType(db, entityType, ids)) as Array<{ID: number} & Record<string, unknown>>;
    if (rows.length !== ids.length) {
        throw new TRPCError({
            code: "BAD_REQUEST",
            message: "One or more selected records were not found.",
        });
    }
    const byId = new Map(rows.map((row) => [row.ID, row]));
    const winner = byId.get(winnerId)!;
    const losers = loserIds.map((id) => byId.get(id)!);
    const {filled} = fillEmptyFields(winner, losers, fillKeysFor(entityType));

    const weeklies = await affectedWeeklies(db, entityType, ids);
    const remappedWeeklies = weeklies.map((row: (typeof weeklies)[number]) =>
        remapWeeklyRow(row, entityType, winnerId, idSet),
    );
    const blocks = invoicedCollisionBlocks(remappedWeeklies);

    return {
        entityType,
        winnerId,
        loserIds,
        winnerLabel: labelFor(entityType, winner),
        losers: loserIds.map((id) => ({id, label: labelFor(entityType, byId.get(id)!)})),
        counts: await previewCounts(db, entityType, loserIds),
        collapse: {
            weeklies: estimateWeeklyCollapse(remappedWeeklies),
            jobs: 0,
            dailies: 0,
            joinRows: 0,
            driverForms: 0,
        },
        blocks,
        fillFields: filled,
    };
}

async function updateMany(
    db: Db,
    model: string,
    where: Record<string, unknown>,
    data: Record<string, unknown>,
): Promise<number> {
    const result = await db[model].updateMany({where, data});
    return result?.count ?? 0;
}

async function collapseJoinTable(
    db: Db,
    model: string,
    where: Record<string, unknown>,
    keyFn: (row: {ID: number} & Record<string, unknown>) => string,
): Promise<number> {
    const rows = (await db[model].findMany({where})) as Array<{ID: number} & Record<string, unknown>>;
    const groups = new Map<string, number[]>();
    for (const row of rows) {
        const key = keyFn(row);
        const list = groups.get(key) ?? [];
        list.push(row.ID);
        groups.set(key, list);
    }
    let deleted = 0;
    for (const ids of groups.values()) {
        if (ids.length < 2) continue;
        ids.sort((a, b) => a - b);
        const extra = ids.slice(0, -1);
        await db[model].deleteMany({where: {ID: {in: extra}}});
        deleted += extra.length;
    }
    return deleted;
}

async function collapseWeeklies(db: Db, entityType: DuplicateEntityType, winnerId: number): Promise<{
    collapsed: number;
    jobIds: number[];
}> {
    const where: Record<string, unknown> = {};
    if (entityType === "customers") where.CustomerID = winnerId;
    else if (entityType === "loadTypes") where.LoadTypeID = winnerId;
    else if (entityType === "deliveryLocations") where.DeliveryLocationID = winnerId;
    else if (entityType === "sources") where.SourceID = winnerId;
    else return {collapsed: 0, jobIds: []};

    const weeklies = await db.weeklies.findMany({where});
    const groups = new Map<string, typeof weeklies>();
    for (const row of weeklies) {
        const open = row.InvoiceID == null && row.Revenue == null;
        const invoiced = row.InvoiceID != null;
        if (!open && !invoiced) continue;
        const key = `${weeklyIdentityKey(row)}|${open ? "open" : `inv-${row.InvoiceID}`}`;
        const list = groups.get(key) ?? [];
        list.push(row);
        groups.set(key, list);
    }

    let collapsed = 0;
    const jobIds: number[] = [];
    for (const group of groups.values()) {
        if (group.length < 2) continue;
        group.sort((a: {ID: number}, b: {ID: number}) => a.ID - b.ID);
        const keep = group[group.length - 1]!;
        const drop = group.slice(0, -1);
        for (const loser of drop) {
            const jobs = await db.jobs.findMany({where: {WeeklyID: loser.ID}, select: {ID: true}});
            for (const job of jobs) jobIds.push(job.ID);
            await db.jobs.updateMany({where: {WeeklyID: loser.ID}, data: {WeeklyID: keep.ID}});
            await db.weeklies.delete({where: {ID: loser.ID}});
            collapsed += 1;
        }
        const keepJobs = await db.jobs.findMany({where: {WeeklyID: keep.ID}, select: {ID: true}});
        for (const job of keepJobs) jobIds.push(job.ID);
    }
    return {collapsed, jobIds};
}

function jobCollapseKey(job: {
    DriverID: number;
    WeeklyID: number;
    CustomerID: number;
    LoadTypeID: number;
    DeliveryLocationID: number;
    SourceID: number | null;
    TruckingRate: number;
    MaterialRate: number;
    DriverRate: number;
    CompanyRate: number;
}): string {
    return [
        job.DriverID,
        job.WeeklyID,
        job.CustomerID,
        job.LoadTypeID,
        job.DeliveryLocationID,
        job.SourceID ?? "null",
        roundRate(job.TruckingRate).toFixed(2),
        roundRate(job.MaterialRate).toFixed(2),
        roundRate(job.DriverRate).toFixed(2),
        roundRate(job.CompanyRate).toFixed(2),
    ].join("|");
}

async function collapseJobs(db: Db, weeklyIds: number[]): Promise<{collapsed: number; loadIds: number[]}> {
    const uniqueWeeklyIds = Array.from(new Set(weeklyIds));
    let collapsed = 0;
    const loadIds: number[] = [];
    for (const weeklyId of uniqueWeeklyIds) {
        const jobs = await db.jobs.findMany({where: {WeeklyID: weeklyId}});
        const groups = new Map<string, typeof jobs>();
        for (const job of jobs) {
            const key = jobCollapseKey(job);
            const list = groups.get(key) ?? [];
            list.push(job);
            groups.set(key, list);
        }
        for (const group of groups.values()) {
            if (group.length < 2) continue;
            const paidDistinctStubs = group.filter(
                (j: {PaidOut: boolean; PayStubID: number | null}) => j.PaidOut && j.PayStubID != null,
            );
            const stubIds = new Set(paidDistinctStubs.map((j: {PayStubID: number | null}) => j.PayStubID));
            if (stubIds.size > 1) {
                continue;
            }
            const paid = group.filter((j: {PaidOut: boolean}) => j.PaidOut);
            const keepPool = paid.length ? paid : group;
            keepPool.sort((a: {ID: number}, b: {ID: number}) => a.ID - b.ID);
            const keep = keepPool[keepPool.length - 1]!;
            for (const loser of group) {
                if (loser.ID === keep.ID) continue;
                const loads = await db.loads.findMany({where: {JobID: loser.ID}, select: {ID: true}});
                for (const load of loads) loadIds.push(load.ID);
                await db.loads.updateMany({where: {JobID: loser.ID}, data: {JobID: keep.ID}});
                await db.jobs.delete({where: {ID: loser.ID}});
                collapsed += 1;
            }
        }
    }
    return {collapsed, loadIds};
}

async function collapseDailies(db: Db, driverId: number): Promise<{collapsed: number; jobIds: number[]}> {
    const dailies = await db.dailies.findMany({where: {DriverID: driverId}});
    const byWeek = new Map<string, typeof dailies>();
    for (const daily of dailies) {
        const list = byWeek.get(daily.Week) ?? [];
        list.push(daily);
        byWeek.set(daily.Week, list);
    }
    let collapsed = 0;
    const jobIds: number[] = [];
    for (const group of byWeek.values()) {
        if (group.length < 2) continue;
        group.sort((a: {ID: number}, b: {ID: number}) => a.ID - b.ID);
        const keep = group[group.length - 1]!;
        for (const loser of group.slice(0, -1)) {
            const jobs = await db.jobs.findMany({where: {DailyID: loser.ID}, select: {ID: true}});
            for (const job of jobs) jobIds.push(job.ID);
            await db.jobs.updateMany({where: {DailyID: loser.ID}, data: {DailyID: keep.ID}});
            await db.dailies.delete({where: {ID: loser.ID}});
            collapsed += 1;
        }
    }
    return {collapsed, jobIds};
}

async function collapseDriverForms(db: Db, driverId: number): Promise<number> {
    const rows = await db.driverForms.findMany({where: {Driver: driverId}});
    const byForm = new Map<number, typeof rows>();
    for (const row of rows) {
        const list = byForm.get(row.Form) ?? [];
        list.push(row);
        byForm.set(row.Form, list);
    }
    let deleted = 0;
    for (const group of byForm.values()) {
        if (group.length < 2) continue;
        group.sort((a: {ID: number; Created: Date}, b: {ID: number; Created: Date}) => {
            const byDate = new Date(a.Created).getTime() - new Date(b.Created).getTime();
            return byDate !== 0 ? byDate : a.ID - b.ID;
        });
        const extra = group.slice(0, -1);
        await db.driverForms.deleteMany({where: {ID: {in: extra.map((r: {ID: number}) => r.ID)}}});
        deleted += extra.length;
    }
    return deleted;
}

async function reconcileSourceLoadTypes(
    db: Db,
    field: "SourceID" | "LoadTypeID",
    loserIds: number[],
    winnerId: number,
): Promise<void> {
    const rows = await db.sourceLoadTypes.findMany({
        where: {OR: [{[field]: {in: loserIds}}, {[field]: winnerId}]},
    });
    const groups = new Map<string, typeof rows>();
    for (const row of rows) {
        const sourceId = field === "SourceID" && loserIds.includes(row.SourceID) ? winnerId : row.SourceID;
        const loadTypeId =
            field === "LoadTypeID" && loserIds.includes(row.LoadTypeID) ? winnerId : row.LoadTypeID;
        const key = `${sourceId}|${loadTypeId}`;
        const list = groups.get(key) ?? [];
        list.push(row);
        groups.set(key, list);
    }
    for (const group of groups.values()) {
        group.sort((a: {ID: number}, b: {ID: number}) => a.ID - b.ID);
        const keep = group[group.length - 1]!;
        const extra = group.slice(0, -1);
        if (extra.length) {
            await db.sourceLoadTypes.deleteMany({where: {ID: {in: extra.map((r: {ID: number}) => r.ID)}}});
        }
        const data: Record<string, number> = {};
        if (field === "SourceID" && keep.SourceID !== winnerId && loserIds.includes(keep.SourceID)) {
            data.SourceID = winnerId;
        }
        if (field === "LoadTypeID" && keep.LoadTypeID !== winnerId && loserIds.includes(keep.LoadTypeID)) {
            data.LoadTypeID = winnerId;
        }
        if (Object.keys(data).length) {
            await db.sourceLoadTypes.update({where: {ID: keep.ID}, data});
        }
    }
}

async function reconcileDriverForms(db: Db, loserIds: number[], winnerId: number): Promise<void> {
    const rows = await db.driverForms.findMany({
        where: {Driver: {in: [winnerId, ...loserIds]}},
    });
    const byForm = new Map<number, typeof rows>();
    for (const row of rows) {
        const list = byForm.get(row.Form) ?? [];
        list.push(row);
        byForm.set(row.Form, list);
    }
    for (const group of byForm.values()) {
        group.sort((a: {ID: number; Created: Date}, b: {ID: number; Created: Date}) => {
            const byDate = new Date(a.Created).getTime() - new Date(b.Created).getTime();
            return byDate !== 0 ? byDate : a.ID - b.ID;
        });
        const keep = group[group.length - 1]!;
        const extra = group.slice(0, -1);
        if (extra.length) {
            await db.driverForms.deleteMany({where: {ID: {in: extra.map((r: {ID: number}) => r.ID)}}});
        }
        if (keep.Driver !== winnerId) {
            await db.driverForms.update({where: {ID: keep.ID}, data: {Driver: winnerId}});
        }
    }
}

async function remapByType(db: Db, preview: MergePreview): Promise<number[]> {
    const {entityType, winnerId, loserIds} = preview;
    const inLosers = {in: loserIds};
    const affectedLoadIds: number[] = [];
    const collectLoads = async (where: Record<string, unknown>) => {
        const rows = await db.loads.findMany({where, select: {ID: true}});
        for (const row of rows) affectedLoadIds.push(row.ID);
    };

    if (entityType === "customers") {
        await collectLoads({CustomerID: inLosers});
        await updateMany(db, "loads", {CustomerID: inLosers}, {CustomerID: winnerId});
        await updateMany(db, "jobs", {CustomerID: inLosers}, {CustomerID: winnerId});
        await updateMany(db, "weeklies", {CustomerID: inLosers}, {CustomerID: winnerId});
        await updateMany(db, "invoices", {CustomerID: inLosers}, {CustomerID: winnerId});
        await updateMany(db, "customerLoadTypes", {CustomerID: inLosers}, {CustomerID: winnerId});
        await updateMany(db, "customerDeliveryLocations", {CustomerID: inLosers}, {CustomerID: winnerId});
        await updateMany(db, "deliveryLocations", {CustomerID: inLosers}, {CustomerID: winnerId});
    } else if (entityType === "loadTypes") {
        await collectLoads({LoadTypeID: inLosers});
        await reconcileSourceLoadTypes(db, "LoadTypeID", loserIds, winnerId);
        await updateMany(db, "loads", {LoadTypeID: inLosers}, {LoadTypeID: winnerId});
        await updateMany(db, "jobs", {LoadTypeID: inLosers}, {LoadTypeID: winnerId});
        await updateMany(db, "weeklies", {LoadTypeID: inLosers}, {LoadTypeID: winnerId});
        await updateMany(db, "customerLoadTypes", {LoadTypeID: inLosers}, {LoadTypeID: winnerId});
    } else if (entityType === "deliveryLocations") {
        await collectLoads({DeliveryLocationID: inLosers});
        await updateMany(db, "loads", {DeliveryLocationID: inLosers}, {DeliveryLocationID: winnerId});
        await updateMany(db, "jobs", {DeliveryLocationID: inLosers}, {DeliveryLocationID: winnerId});
        await updateMany(db, "weeklies", {DeliveryLocationID: inLosers}, {DeliveryLocationID: winnerId});
        await updateMany(db, "customerDeliveryLocations", {DeliveryLocationID: inLosers}, {
            DeliveryLocationID: winnerId,
        });
    } else if (entityType === "trucks") {
        await collectLoads({TruckID: inLosers});
        await updateMany(db, "loads", {TruckID: inLosers}, {TruckID: winnerId});
        await updateMany(db, "trucksDriven", {TruckID: inLosers}, {TruckID: winnerId});
    } else if (entityType === "drivers") {
        await collectLoads({DriverID: inLosers});
        await updateMany(db, "loads", {DriverID: inLosers}, {DriverID: winnerId});
        await updateMany(db, "jobs", {DriverID: inLosers}, {DriverID: winnerId});
        await updateMany(db, "dailies", {DriverID: inLosers}, {DriverID: winnerId});
        await updateMany(db, "payStubs", {DriverID: inLosers}, {DriverID: winnerId});
        await reconcileDriverForms(db, loserIds, winnerId);
        await updateMany(db, "trucksDriven", {DriverID: inLosers}, {DriverID: winnerId});
    } else if (entityType === "sources") {
        await collectLoads({SourceID: inLosers});
        await reconcileSourceLoadTypes(db, "SourceID", loserIds, winnerId);
        await updateMany(db, "loads", {SourceID: inLosers}, {SourceID: winnerId});
        await updateMany(db, "jobs", {SourceID: inLosers}, {SourceID: winnerId});
        await updateMany(db, "weeklies", {SourceID: inLosers}, {SourceID: winnerId});
    } else if (entityType === "carriers") {
        await updateMany(db, "drivers", {CarrierID: inLosers}, {CarrierID: winnerId});
        await updateMany(db, "driverForms", {CarrierID: inLosers}, {CarrierID: winnerId});
    }
    return affectedLoadIds;
}

async function deleteLosers(db: Db, entityType: DuplicateEntityType, loserIds: number[]): Promise<void> {
    const model =
        entityType === "loadTypes"
            ? "loadTypes"
            : entityType === "deliveryLocations"
              ? "deliveryLocations"
              : entityType;
    await db[model].deleteMany({where: {ID: {in: loserIds}}});
}

export async function applyMerge(db: Db, preview: MergePreview): Promise<MergePreview> {
    if (preview.blocks.length > 0) {
        throw new TRPCError({code: "BAD_REQUEST", message: preview.blocks[0]!.message});
    }
    const rows = (await loadRowsByType(db, preview.entityType, [
        preview.winnerId,
        ...preview.loserIds,
    ])) as Array<{ID: number} & Record<string, unknown>>;
    const winner = rows.find((row) => row.ID === preview.winnerId);
    const losers = preview.loserIds
        .map((id) => rows.find((row) => row.ID === id))
        .filter((row): row is {ID: number} & Record<string, unknown> => Boolean(row));
    if (!winner || losers.length !== preview.loserIds.length) {
        throw new TRPCError({code: "BAD_REQUEST", message: "One or more selected records were not found."});
    }
    const {patch} = fillEmptyFields(winner, losers, fillKeysFor(preview.entityType));
    const model =
        preview.entityType === "loadTypes"
            ? "loadTypes"
            : preview.entityType === "deliveryLocations"
              ? "deliveryLocations"
              : preview.entityType;
    if (Object.keys(patch).length > 0) {
        await db[model].update({where: {ID: preview.winnerId}, data: patch});
    }

    const loadIds = await remapByType(db, preview);

    let joinDeleted = 0;
    if (preview.entityType === "customers" || preview.entityType === "loadTypes") {
        joinDeleted += await collapseJoinTable(
            db,
            "customerLoadTypes",
            preview.entityType === "customers"
                ? {CustomerID: preview.winnerId}
                : {LoadTypeID: preview.winnerId},
            (row) => `${row.CustomerID}|${row.LoadTypeID}`,
        );
    }
    if (preview.entityType === "customers" || preview.entityType === "deliveryLocations") {
        joinDeleted += await collapseJoinTable(
            db,
            "customerDeliveryLocations",
            preview.entityType === "customers"
                ? {CustomerID: preview.winnerId}
                : {DeliveryLocationID: preview.winnerId},
            (row) => `${row.CustomerID}|${row.DeliveryLocationID}|${String(row.DateUsed)}`,
        );
    }
    if (preview.entityType === "loadTypes" || preview.entityType === "sources") {
        joinDeleted += await collapseJoinTable(
            db,
            "sourceLoadTypes",
            preview.entityType === "sources"
                ? {SourceID: preview.winnerId}
                : {LoadTypeID: preview.winnerId},
            (row) => `${row.SourceID}|${row.LoadTypeID}`,
        );
    }
    if (preview.entityType === "trucks" || preview.entityType === "drivers") {
        joinDeleted += await collapseJoinTable(
            db,
            "trucksDriven",
            preview.entityType === "trucks"
                ? {TruckID: preview.winnerId}
                : {DriverID: preview.winnerId},
            (row) => `${row.TruckID}|${row.DriverID}|${String(row.DateDriven)}`,
        );
    }

    const weeklyCollapse = await collapseWeeklies(db, preview.entityType, preview.winnerId);
    const jobWeeklyIds = Array.from(
        new Set(
            (
                await db.jobs.findMany({
                    where: {ID: {in: weeklyCollapse.jobIds}},
                    select: {WeeklyID: true},
                })
            ).map((j: {WeeklyID: number}) => j.WeeklyID),
        ),
    );
    if (preview.entityType === "drivers") {
        const driverJobs = await db.jobs.findMany({
            where: {DriverID: preview.winnerId},
            select: {WeeklyID: true},
        });
        for (const job of driverJobs) jobWeeklyIds.push(job.WeeklyID);
    }
    const jobCollapse = await collapseJobs(db, jobWeeklyIds);
    const dailyCollapse =
        preview.entityType === "drivers"
            ? await collapseDailies(db, preview.winnerId)
            : {collapsed: 0, jobIds: []};
    const formsDeleted =
        preview.entityType === "drivers" ? await collapseDriverForms(db, preview.winnerId) : 0;

    await deleteLosers(db, preview.entityType, preview.loserIds);

    const allLoadIds = Array.from(new Set([...loadIds, ...jobCollapse.loadIds]));
    if (
        preview.entityType === "customers" ||
        preview.entityType === "loadTypes" ||
        preview.entityType === "deliveryLocations" ||
        preview.entityType === "sources"
    ) {
        await syncOpenSheetAmounts({prisma: db}, {loadIds: allLoadIds});
        const jobs = await db.jobs.findMany({
            where: {ID: {in: [...weeklyCollapse.jobIds, ...dailyCollapse.jobIds]}},
            select: {ID: true},
        });
        await pruneEmptyOpenJobsAndWeeklies(
            {prisma: db},
            jobs.map((j: {ID: number}) => j.ID),
        );
    }

    return {
        ...preview,
        collapse: {
            weeklies: weeklyCollapse.collapsed,
            jobs: jobCollapse.collapsed,
            dailies: dailyCollapse.collapsed,
            joinRows: joinDeleted,
            driverForms: formsDeleted,
        },
    };
}

export async function mergeEntities(
    db: Db,
    entityType: DuplicateEntityType,
    ids: number[],
): Promise<MergePreview> {
    return db.$transaction(
        async (tx: Db) => {
            const preview = await buildMergePreview(tx, entityType, ids);
            return applyMerge(tx, preview);
        },
        {maxWait: 15000, timeout: 120000},
    );
}
