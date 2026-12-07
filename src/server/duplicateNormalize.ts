export function normalizeDuplicateKey(value: string | null | undefined): string {
    return (value ?? "").trim().toLowerCase().replace(/\s+/g, " ");
}

export function personDuplicateKey(
    first: string | null | undefined,
    last: string | null | undefined,
): string {
    return normalizeDuplicateKey(`${first ?? ""} ${last ?? ""}`);
}
