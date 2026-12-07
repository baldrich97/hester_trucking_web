export type ReportLoadTypeGroup<T extends {LoadType: string; Weight: number; TotalAmount: number}> = {
    loadType: string;
    rows: T[];
    totalLoads: number;
    totalTonnage: number;
    totalAmount: number;
};

/** Groups detailed report rows in load-type order (same sort as summary.byLoadType). */
export function groupReportRowsByLoadType<T extends {LoadType: string; Weight: number; TotalAmount: number}>(
    rows: T[],
    loadTypeOrder?: string[],
): ReportLoadTypeGroup<T>[] {
    const grouped = new Map<string, T[]>();
    for (const row of rows) {
        const key = row.LoadType || "Unknown";
        const list = grouped.get(key) ?? [];
        list.push(row);
        grouped.set(key, list);
    }

    const order =
        loadTypeOrder && loadTypeOrder.length > 0
            ? loadTypeOrder
            : Array.from(grouped.keys()).sort((a, b) => a.localeCompare(b));

    return order
        .filter((loadType) => grouped.has(loadType))
        .map((loadType) => {
            const groupRows = grouped.get(loadType) ?? [];
            return {
                loadType,
                rows: groupRows,
                totalLoads: groupRows.length,
                totalTonnage: groupRows.reduce((acc, row) => acc + (row.Weight ?? 0), 0),
                totalAmount: groupRows.reduce((acc, row) => acc + (row.TotalAmount ?? 0), 0),
            };
        });
}
