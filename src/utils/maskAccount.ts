const MASK_PREFIX = "••••";

export function isMaskedAccount(value: string | null | undefined): boolean {
    const s = value?.trim() ?? "";
    return s.startsWith(MASK_PREFIX) || s.startsWith("****");
}

export function maskAccountNumber(value: string | null | undefined): string {
    const s = value?.trim() ?? "";
    if (!s) return "";
    if (s.length <= 4) return s;
    return `${MASK_PREFIX}${s.slice(-4)}`;
}

export function resolveAccountNumber(
    submitted: string | null | undefined,
    original: string | null | undefined,
): string | null {
    const s = submitted?.trim() || null;
    if (!s) return null;
    if (original && isMaskedAccount(s)) return original;
    return s;
}
