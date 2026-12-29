export interface LegacyProblem {
    /** `error` means music was lost; `warning` means the result is worth checking. */
    severity: 'error' | 'warning';
    /** 1-based line in the old text. */
    line: number;
    message: string;
}
export interface LegacyConversion {
    text: string;
    problems: LegacyProblem[];
}
/**
 * Converts a score from musobuddy's original notation (`@title:`, `3_{pull,一}`) to the current syntax,
 * keeping comments and line breaks. The result plays and reads the way the old parser understood the text.
 */
export declare function convertLegacy(source: string): LegacyConversion;
