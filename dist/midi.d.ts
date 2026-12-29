/** Writes a score as a Standard MIDI File, for other music software. */
import { type PlaybackOptions } from './playback.js';
import type { Score } from './types.js';
/** A file of format 1: a track with the tempo and bars, and one for each voice. */
export declare function midiFile(score: Score, options?: PlaybackOptions): Uint8Array<ArrayBuffer>;
export declare function soundOf(score: Score, id: string, name?: string): {
    program: number;
    held: boolean;
};
/** How many sharps a major key has, or flats below 0. Past seven it is written as the same key with flats, and the other way round. */
export declare function sharps(key: string): number;
