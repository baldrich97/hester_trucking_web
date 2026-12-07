import {describe, expect, it} from "vitest";
import {normalizeDuplicateKey, personDuplicateKey} from "../../src/server/duplicateNormalize";
import {suggestDuplicateGroups} from "../../src/server/duplicateSuggest";

function prismaStub(rows: Record<string, unknown[]>) {
    return {
        customers: {findMany: async () => rows.customers ?? []},
        loadTypes: {findMany: async () => rows.loadTypes ?? []},
        deliveryLocations: {findMany: async () => rows.deliveryLocations ?? []},
        trucks: {findMany: async () => rows.trucks ?? []},
        drivers: {findMany: async () => rows.drivers ?? []},
        sources: {findMany: async () => rows.sources ?? []},
        carriers: {findMany: async () => rows.carriers ?? []},
    };
}

describe("duplicateSuggest", () => {
    it("normalizes case and extra spaces", () => {
        expect(normalizeDuplicateKey("  Acme   Inc ")).toBe("acme inc");
        expect(personDuplicateKey("Jane", "Doe")).toBe("jane doe");
    });

    it("groups Acme / acme / extra spaces and ignores unrelated names", async () => {
        const groups = await suggestDuplicateGroups(
            prismaStub({
                customers: [
                    {ID: 1, Name: "Acme", Deleted: false},
                    {ID: 2, Name: "acme", Deleted: false},
                    {ID: 3, Name: "  ACME  ", Deleted: false},
                    {ID: 4, Name: "Beta", Deleted: false},
                ],
            }),
            "customers",
        );
        expect(groups).toHaveLength(1);
        expect(groups[0]?.ids).toEqual([1, 2, 3]);
    });

    it("groups trucks by number or VIN, including soft-deleted rows", async () => {
        const groups = await suggestDuplicateGroups(
            prismaStub({
                trucks: [
                    {ID: 10, Name: "Old", TruckNumber: "44", VIN: "AAA", Deleted: true},
                    {ID: 11, Name: "New", TruckNumber: "44", VIN: null, Deleted: false},
                    {ID: 12, Name: "Other", TruckNumber: "99", VIN: "BBB", Deleted: false},
                    {ID: 13, Name: "VinTwin", TruckNumber: "12", VIN: "BBB", Deleted: false},
                ],
            }),
            "trucks",
        );
        const idSets = groups.map((g) => g.ids.join(","));
        expect(idSets.some((s) => s.includes("10") && s.includes("11"))).toBe(true);
        expect(idSets.some((s) => s.includes("12") && s.includes("13"))).toBe(true);
    });

    it("does not group unrelated driver names", async () => {
        const groups = await suggestDuplicateGroups(
            prismaStub({
                drivers: [
                    {ID: 1, FirstName: "Pat", LastName: "Smith", Deleted: false},
                    {ID: 2, FirstName: "Pat", LastName: "Jones", Deleted: false},
                ],
            }),
            "drivers",
        );
        expect(groups).toHaveLength(0);
    });
});
