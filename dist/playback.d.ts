import type { Change, Measure, Meter, Score } from './types.js';
export interface PlaybackNote {
    /** The note in the score. Notes that are tied, or reached by sliding along a guqin string, sound on under the id of the first one. */
    id: string;
    voice: string;
    /** In seconds. */
    start: number;
    duration: number;
    midi: number;
    /** 1 to 127, as in MIDI. */
    velocity: number;
    /** For notes that get louder or softer while they sound, in order of time. Starts at `velocity`, moves evenly from point to point, and stays at the last. */
    swell?: SwellPoint[];
    grace?: true;
    /** For slides: how far the sound is from `midi`, in order of time. It moves evenly from point to point, and stays at the last. */
    bend?: BendPoint[];
    /** Comes on top of `bend`. More than one only where a guqin note changes on the way. */
    vibrato?: Vibrato[];
    /** For 花舌: how many times a second the tongue interrupts the sound. */
    flutter?: number;
    /** For 飞指: each time a finger passes over an open hole. The note is lower, duller and softer until the finger has gone by. */
    covered?: Covered[];
    /** For notes that do not have the usual sound: 泛音, 绞弦 and 煞音. */
    colour?: 'harmonic' | 'twisted' | 'choked';
}
export interface Covered {
    /** Seconds from the start of the note. */
    at: number;
    duration: number;
    /** How far the pitch drops, on top of `bend`. Below 0. */
    semitones: number;
}
/** Two points at the same time are a sudden change. */
export interface SwellPoint {
    /** Seconds from the start of the note. */
    at: number;
    velocity: number;
}
/** The pitch swings between `low` and `high`, in semitones from where it would be. */
export interface Vibrato {
    /** Seconds from the start of the note. */
    at: number;
    duration: number;
    /** Swings per second. */
    rate: number;
    low: number;
    high: number;
}
export interface BendPoint {
    /** Seconds from the start of the note. */
    at: number;
    semitones: number;
}
/** A note, rest or `-` as playback passes it, for highlighting. Comes back once for every time it is played. */
export interface PlaybackEvent {
    id: string;
    voice: string;
    start: number;
    duration: number;
}
export interface Playback {
    /** In order of time. */
    notes: PlaybackNote[];
    events: PlaybackEvent[];
    /** The bars in the order they are played, repeats and all. */
    bars: PlaybackBar[];
    /** In seconds. */
    duration: number;
}
export interface PlaybackBar {
    /** As in the score. */
    number: number;
    /** In seconds. */
    start: number;
    /** Length in quarter notes. */
    beats: number;
    /** The key in force, such as `Bb`. */
    key: string;
    /** The meter in force. The bar can be shorter or longer. */
    meter?: Meter | 'free';
    /** Where its beats fall, from its start to its end. Time moves evenly from point to point. */
    tempo: TempoPoint[];
}
export interface TempoPoint {
    /** Quarter notes from the start of the bar. */
    beat: number;
    /** Seconds from the start of the bar. */
    at: number;
}
export interface PlaybackOptions {
    /** Quarter notes per minute until the score gives a tempo. Default 80. */
    tempo?: number;
}
export declare function playback(score: Score, options?: PlaybackOptions): Playback;
/** The key or meter of each bar. A change after its first note is for the next one. */
export declare function inForce<K extends 'key' | 'meter'>(bars: Measure[][], what: K, first: Change[K]): Change[K][];
/** 减字 are for the guqin, even if the score does not name it. */
export declare function instrumentOf(score: Score, voice: string): string | undefined;
/** Pitch of the digit 1 without dots, in the register of the instrument. */
export declare function middleOne(key: string, instrument?: string): number;
/** "1,2" and "1-3" as numbers. */
export declare function readEndings(label: string | undefined): number[] | undefined;
