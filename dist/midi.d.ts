/** Writes a score as a Standard MIDI File, for other music software. */
import { type PlaybackOptions } from './playback.js';
import type { Score } from './types.js';
/** A file of format 1: a track with the tempo and bars, and one for each voice. */
export declare function midiFile(score: Score, options?: PlaybackOptions): Uint8Array<ArrayBuffer>;
