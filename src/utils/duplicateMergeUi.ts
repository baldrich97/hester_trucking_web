export const DUPLICATE_MERGE_CONFIRM_WORD = "MERGE";

export function canConfirmDuplicateMerge(
    typed: string,
    checked: boolean,
    blocked: boolean,
): boolean {
    return checked && typed.trim() === DUPLICATE_MERGE_CONFIRM_WORD && !blocked;
}
