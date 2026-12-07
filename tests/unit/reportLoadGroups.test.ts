import {describe, expect, it} from "vitest";
import {groupReportRowsByLoadType} from "../../src/utils/reportLoadGroups";

describe("groupReportRowsByLoadType", () => {
    it("groups tickets under load types and preserves requested order", () => {
        const rows = [
            {LoadType: "Sand", Weight: 10, TotalAmount: 100, TicketNumber: 1},
            {LoadType: "Gravel", Weight: 20, TotalAmount: 200, TicketNumber: 2},
            {LoadType: "Sand", Weight: 5, TotalAmount: 50, TicketNumber: 3},
        ];
        const groups = groupReportRowsByLoadType(rows, ["Gravel", "Sand"]);
        expect(groups.map((g) => g.loadType)).toEqual(["Gravel", "Sand"]);
        expect(groups[0]?.totalLoads).toBe(1);
        expect(groups[1]?.totalLoads).toBe(2);
        expect(groups[1]?.totalTonnage).toBe(15);
        expect(groups[1]?.totalAmount).toBe(150);
    });
});
