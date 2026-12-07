import {describe, expect, it} from "vitest";
import {canConfirmDuplicateMerge} from "../../src/utils/duplicateMergeUi";
import {maskAccountNumber, resolveAccountNumber} from "../../src/utils/maskAccount";
import {applyTruckIdentity, deriveTruckNumber} from "../../src/utils/truckIdentity";

describe("duplicateMergeUi", () => {
    it("requires MERGE plus the checkbox and no hard block", () => {
        expect(canConfirmDuplicateMerge("MERGE", true, false)).toBe(true);
        expect(canConfirmDuplicateMerge("merge", true, false)).toBe(false);
        expect(canConfirmDuplicateMerge("MERGE", false, false)).toBe(false);
        expect(canConfirmDuplicateMerge("MERGE", true, true)).toBe(false);
    });
});

describe("maskAccount", () => {
    it("masks all but the last four and keeps the original when the masked value is submitted", () => {
        expect(maskAccountNumber("123456789")).toBe("••••6789");
        expect(resolveAccountNumber("••••6789", "123456789")).toBe("123456789");
        expect(resolveAccountNumber("9999", "123456789")).toBe("9999");
        expect(resolveAccountNumber("", "123456789")).toBeNull();
    });
});

describe("truckIdentity", () => {
    it("prefers TruckNumber, then Notes, then Name", () => {
        expect(deriveTruckNumber({TruckNumber: "12", Name: "Old"})).toBe("12");
        expect(deriveTruckNumber({Notes: "Truck #44", Name: "Old"})).toBe("44");
        expect(applyTruckIdentity({Name: "", TruckNumber: "7"}).Name).toBe("7");
    });
});
