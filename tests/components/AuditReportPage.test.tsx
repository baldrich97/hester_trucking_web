import {describe, expect, it, vi} from "vitest";
import {fireEvent, render, screen} from "@testing-library/react";
import React from "react";

const useSourcesCutoverMock = vi.fn(() => ({active: false, newLoadTypeIdThreshold: 10000}));
const useQueryMock = vi.fn(() => ({isFetching: false, data: undefined}));

vi.mock("../../src/hooks/useSourcesCutover", () => ({
    useSourcesCutover: () => useSourcesCutoverMock(),
}));

vi.mock("../../src/utils/trpc", () => ({
    trpc: {
        useQuery: (...args: unknown[]) => useQueryMock(...args),
        useMutation: vi.fn(() => ({mutate: vi.fn(), isLoading: false})),
    },
}));

vi.mock("../../src/elements/Autocomplete", () => ({
    default: ({label}: {label: string}) => <div>{label} picker</div>,
}));

import AuditReportPage from "../../src/components/objects/AuditReportPage";

const report = {
    source: {ID: 1, Name: "Quarry"},
    rows: [
        {
            ID: 10,
            StartDate: new Date("2099-01-04T12:00:00.000Z"),
            TicketNumber: 101,
            Weight: 20,
            TotalAmount: 300,
            TotalRate: 15,
            MaterialRate: 5,
            TruckRate: 10,
            DriverRate: 8,
            LoadType: "Gravel",
            Customer: "Acme",
            DeliveryLocation: "Site A",
        },
    ],
    summary: {
        totalLoads: 1,
        totalTonnage: 20,
        totalAmount: 300,
        byLoadType: [{loadType: "Gravel", totalLoads: 1, totalTonnage: 20, totalAmount: 300}],
    },
};

describe("AuditReportPage", () => {
    it("shows gated message when cutover inactive", () => {
        useSourcesCutoverMock.mockReturnValue({active: false, newLoadTypeIdThreshold: 10000});
        render(<AuditReportPage mode="source" />);
        expect(screen.getByText(/not available until the Sources cutover/i)).toBeInTheDocument();
    });

    it("shows an inline loading state while the report is fetching", () => {
        useSourcesCutoverMock.mockReturnValue({active: true, newLoadTypeIdThreshold: 10000});
        useQueryMock.mockReturnValue({isFetching: true, data: undefined});
        render(<AuditReportPage mode="source" />);
        expect(screen.getByLabelText(/loading report/i)).toBeInTheDocument();
        expect(screen.getByRole("button", {name: /running/i})).toBeDisabled();
    });

    it("hides tickets until a load type is expanded", () => {
        useSourcesCutoverMock.mockReturnValue({active: true, newLoadTypeIdThreshold: 10000});
        useQueryMock.mockReturnValue({isFetching: false, data: report});
        render(<AuditReportPage mode="source" />);
        expect(screen.getByText("Gravel")).toBeInTheDocument();
        expect(screen.queryByText("101")).not.toBeInTheDocument();
        fireEvent.click(screen.getByRole("button", {name: /expand gravel/i}));
        expect(screen.getByText("101")).toBeInTheDocument();
        expect(screen.getByText("Acme")).toBeInTheDocument();
    });
});
