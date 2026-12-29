/** Bars and beats for practising: where a loop begins and ends, and when the metronome clicks. */
import type { PlaybackBar } from './playback.js';
export interface Beat {
    /** In seconds of the score. Beats that are counted in come before the place where playing starts, even below 0. */
    at: number;
    /** The first of a bar. */
    strong: boolean;
}
/** The time from one bar to another, both included, by the shortest way when repeats are played. */
export declare function loopRange(bars: PlaybackBar[], duration: number, first: number, last: number): {
    from: number;
    to: number;
} | undefined;
/** Every beat of the score. Bars in free time have none. */
export declare function beatsOf(bars: PlaybackBar[]): Beat[];
/** The beats to count before playing starts at a time: a bar or more, and up to the right beat if it starts within one. */
export declare function countIn(bars: PlaybackBar[], from: number): Beat[];
