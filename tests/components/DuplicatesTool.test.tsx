import {describe, expect, it, vi} from "vitest";
import {fireEvent, render, screen} from "@testing-library/react";
import React from "react";

const mutateMock = vi.fn();
const useQueryMock = vi.fn((queryKey: unknown) => {
    const path = Array.isArray(queryKey) ? queryKey[0] : queryKey;
    const input = Array.isArray(queryKey) ? (queryKey[1] as {ids?: number[]; search?: string}) : {};
    if (path === "duplicates.suggest") {
        return {data: [], refetch: vi.fn()};
    }
    if (path === "duplicates.search") {
        return {
            data: [
                {id: 1, label: "Acme"},
                {id: 2, label: "Acme Inc"},
            ],
        };
    }
    if (path === "duplicates.preview") {
        if (!input.ids || input.ids.length < 2) {
            return {isFetching: false, data: undefined};
        }
        return {
            isFetching: false,
            data: {
                entityType: "customers",
                winnerId: 2,
                loserIds: [1],
                winnerLabel: "Acme Inc",
                losers: [{id: 1, label: "Acme"}],
                counts: {
                    loads: 3,
                    jobs: 1,
                    weeklies: 1,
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
                },
                collapse: {weeklies: 0, jobs: 0, dailies: 0, joinRows: 0, driverForms: 0},
                blocks: [],
                fillFields: [],
            },
        };
    }
    return {data: undefined, isFetching: false};
});

vi.mock("../../src/utils/trpc", () => ({
    trpc: {
        useQuery: (...args: unknown[]) => useQueryMock(...args),
        useMutation: () => ({mutate: mutateMock, isLoading: false}),
    },
}));

import DuplicatesTool from "../../src/components/collections/DuplicatesTool";

describe("DuplicatesTool confirm copy", () => {
    it("keeps merge disabled until MERGE is typed and the checkbox is checked", () => {
        render(<DuplicatesTool />);
        fireEvent.change(screen.getByLabelText(/search records/i), {target: {value: "acme"}});
        fireEvent.click(screen.getByText(/Acme \(#1\)/));
        fireEvent.click(screen.getByText(/Acme Inc \(#2\)/));
        const merge = screen.getByRole("button", {name: /merge permanently/i});
        expect(merge).toBeDisabled();
        fireEvent.click(
            screen.getByLabelText(/i understand this cannot be undone/i),
        );
        expect(merge).toBeDisabled();
        fireEvent.change(screen.getByLabelText(/type merge to confirm/i), {
            target: {value: "MERGE"},
        });
        expect(merge).toBeEnabled();
        expect(screen.getAllByText(/cannot be undone/i).length).toBeGreaterThan(0);
        expect(screen.getByText(/permanently deleted/i)).toBeInTheDocument();
    });
});
