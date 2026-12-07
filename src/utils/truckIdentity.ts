/** Derive the public truck number from TruckNumber, Notes ("Truck #12"), or Name. */
export function deriveTruckNumber(input: {
    TruckNumber?: string | null;
    Name?: string | null;
    Notes?: string | null;
}): string {
    const fromField = input.TruckNumber?.trim();
    if (fromField) return fromField;
    const fromNotes = input.Notes?.match(/Truck\s*#\s*([A-Za-z0-9._-]+)/i);
    if (fromNotes?.[1]) return fromNotes[1];
    return input.Name?.trim() ?? "";
}

/** Keep DB `Name` populated while treating Truck Number as the identity field. */
export function applyTruckIdentity<
    T extends {Name: string; TruckNumber?: string | null; Notes?: string | null},
>(input: T): T {
    const truckNumber = deriveTruckNumber(input);
    return {
        ...input,
        TruckNumber: truckNumber || null,
        Name: input.Name?.trim() || truckNumber,
    };
}
