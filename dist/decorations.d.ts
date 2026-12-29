import type { Decoration, NavigationMark } from './types.js';
/** What a marking is called in Chinese, as short as it gets. */
export declare const chineseName: ({ name, category }: Decoration) => string | undefined;
export declare const lookupDecoration: (raw: string) => Decoration | undefined;
/** Ignores case, dots and spaces, so "D.C. al Fine" works. */
export declare const lookupNavigation: (raw: string) => NavigationMark | undefined;
/** Single letters usable before a note. A score can add its own with `U:`. */
export declare const DEFAULT_SHORTHANDS: Readonly<Record<string, string>>;
/** Closest known name to a misspelt one, if there is a convincing match. */
export declare function suggestDecoration(raw: string): string | undefined;
