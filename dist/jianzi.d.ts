/** Guqin 减字: reading tokens such as 名九勾六, working out what they sound, and spelling them for the JianZiPu font. */
import type { Jianzi, JianziStroke, Pitch } from './types.js';
/** The other way round, for strings too. 10.1 has to stay a number, because 十一 is 11. */
export declare function huiName(hui: string): string;
/** Both ways to spell out a 撮 like 名十撮三六: with the first string open, as it is taken, and with the second one. */
export declare function spellOutPinch(raw: string): [firstOpen: string, secondOpen: string] | undefined;
/** Reads one part of a token into `jianzi`. Returns false if it is not 减字. */
export declare function readJianziPart(raw: string, jianzi: Jianzi): boolean;
/** The stroke in the main part of a token, as it is written. */
export declare function strokeName(raw: string): string;
export declare const emptyJianzi: (text: string) => Jianzi;
export declare const HARMONICS: number[];
export declare function tonic(key: string): number;
/**
 * Open strings as MIDI numbers. A tuning is seven jianpu digits, lowest string first. Without octave marks they rise
 * from the first string, which is always tuned near C.
 */
export declare function openStrings(tuning: string | undefined, key: string): number[];
export declare function stoppedInterval(hui: string, rounded?: boolean): number;
export declare const PINCHES: Set<JianziStroke | undefined>;
/** A string that is plucked, and how. */
export interface HeldString {
    string: number;
    open?: boolean;
    harmonic?: boolean;
    hui?: string;
    midi: number;
}
/** Follows the hand through a piece, since 减字 leave out whatever stays the same as before. */
export declare class JianziReader {
    private string?;
    private stopped?;
    private harmonic?;
    private inHarmonics;
    private ring?;
    private last;
    /** The strings of the latest stroke, or none if it was unclear. */
    held: HeldString[];
    /** A 撮 on two strings that leaves open which of them is stopped. */
    isUnclear(j: Jianzi): boolean;
    /** Sounding pitches, or an empty list if the 减字 so far don't settle them. */
    read(j: Jianzi, open: number[]): number[];
}
export declare const toMidi: ({ degree, octave, accidental, carried }: Pitch, one: number) => number;
/** Middle 1 for a flute, between B♭3 and A4. */
export declare const fluteTonic: (key: string) => number;
/** Highest first, like a chord. `one` is the pitch of the digit 1 without dots. */
export declare const toPitches: (midi: number[], key: string, one?: number) => Pitch[];
/** What to type in the JianZiPu font: signs before the character, the character itself, and signs after it. */
export declare function spellJianzi(j: Jianzi): {
    before: string[];
    core?: string;
    after: string[];
};
