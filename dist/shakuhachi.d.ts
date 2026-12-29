import type { Note, Score, Shakuhachi, ShakuhachiRegister, ShakuhachiTechnique } from './types.js';
export type School = 'kinko' | 'tozan';
/** The same signs mean different things in the two schools, so everything below depends on this. */
export declare const schoolOf: (setting: string | undefined) => School;
export declare const isShakuhachi: (instrument: string | undefined) => boolean;
export declare const emptyShakuhachi: (text: string) => Shakuhachi;
/** Reads one part of a token into `target`. Returns false if this school has no such sign. */
export declare function readShakuhachiPart(raw: string, target: Shakuhachi, school: School): boolean;
/** MIDI number of the lowest ロ. A flute of 1.8 尺 is in D, and each 寸 more is about a semitone lower. */
export declare function lowestRo(flute: string | undefined): number;
/** Follows the register, which holds until the next 乙, 甲 or 大甲. */
export declare class ShakuhachiReader {
    private readonly school;
    private readonly ro;
    private register;
    private last?;
    get now(): ShakuhachiRegister;
    constructor(school: School, ro: number);
    /** The sounding pitch, or undefined if no fingering has been given yet. */
    read(s: Shakuhachi): number | undefined;
}
/** The usual fingering for a pitch, given in semitones above the lowest ロ. */
export declare function usualFingering(steps: number, school: School): Shakuhachi | undefined;
/**
 * Fingerings by note id for a score that shows nothing else: as written, or put into the other school's signs. Notes
 * without one get the usual fingering for their pitch. `register` is only set where it changes.
 */
export declare function spellFingerings(score: Score, school: School): Map<string, Shakuhachi>;
/** The register each fingered note is in, by note id, whether it is written there or carried over. */
export declare const shakuhachiRegisters: (score: Score) => Map<string, ShakuhachiRegister>;
/**
 * Writes the fingerings of all notes again in the signs of a school, after `move` has changed their pitch. A token is
 * undefined if there is no fingering for it; `rest` is what it has besides the fingering.
 */
export declare function respellNotes(score: Score, school: School, move: (note: Note, midi: number) => number): {
    note: Note;
    token?: string;
    rest: string;
}[];
/** The tokens of all `q:` lines in the signs of a school, by note id. They sound the same. */
export declare function respellShakuhachi(score: Score, school: School): Map<string, string>;
export declare const KANA_FONT = "'Noto Serif JP', 'Noto Serif CJK JP', 'Hiragino Mincho ProN', 'Yu Mincho', serif";
/** 都山 writes a 半音 as the same sign, only smaller. */
export declare const smallKana = 0.66;
export declare const techniqueLabel: (name: ShakuhachiTechnique) => string;
/** What stands to the left of the kana. */
export declare const sideMark: (s: Shakuhachi, school: School) => string;
export interface FingeringText {
    text: string;
    x: number;
    /** Baseline, counted down from the top. */
    y: number;
    size: number;
    accent?: boolean;
}
/** A fingering centred on 0: the kana with its register and メリ beside it, and techniques underneath. */
export declare function shakuhachiGlyphs(s: Shakuhachi, school: School): {
    texts: FingeringText[];
    extent: [number, number];
    height: number;
};
