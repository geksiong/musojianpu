import type { Score } from './types.js';
export interface ShiftedSign {
    /** The new token; empty if nothing is left of it. */
    token: string;
    /** No sign gives the new pitch, so `token` only has 泛起 or 泛止, or the shakuhachi techniques. An `x` needs digits instead. */
    unplayable?: true;
}
/** New signs by note id, for all notes that have one. */
export declare function shiftFingerings(score: Score, steps: number): Map<string, ShiftedSign>;
