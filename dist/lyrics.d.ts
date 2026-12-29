export type LyricToken = {
    kind: 'syllable';
    text: string;
    hyphen?: boolean;
} | {
    kind: 'skip';
} | {
    kind: 'bar';
};
/** One syllable per CJK character; other scripts split on spaces and hyphens. `~` joins words. */
export declare function tokenizeLyrics(text: string): LyricToken[];
