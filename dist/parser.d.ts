import type { Score } from './types.js';
/** Parses a score. Never throws: problems are listed in `diagnostics` and the rest is still parsed. */
export declare function parse(text: string): Score;
