/** Plays a score in the browser with sounds made on the spot, without samples. A module of its own, as only this one needs a browser. */
import type { Playback } from './playback.js';
import type { Beat } from './practice.js';
import type { Score } from './types.js';
export { beatsOf, countIn, loopRange, type Beat } from './practice.js';
/** What to play. All times are in seconds of the score. */
export interface Part {
    from?: number;
    /** Played over and over. `from` lies within it. */
    loop?: {
        from: number;
        to: number;
    };
    /** Beats to count before the start, from `countIn`. */
    lead?: Beat[];
    /** The beats of the score, from `beatsOf`, for the metronome. */
    beats?: Beat[];
}
export declare class Player {
    private ended;
    private context?;
    private bus?;
    private timer?;
    private strings;
    private noise?;
    private music?;
    private timbres;
    private voices;
    private silent;
    private next;
    private part;
    private nextLead;
    private nextBeat;
    /** `position` in the score sounds at `time` of the audio clock. There is one for now and, close to the end of a loop, one for the next time round. */
    private anchors;
    private rate;
    /** Clicks on every beat. */
    metronome: boolean;
    /** `ended` is called when the music is over, but not after `stop`. */
    constructor(ended?: () => void);
    get playing(): boolean;
    /** Seconds into the score, at its own tempo. It waits at the start while the beats are counted in. */
    get position(): number;
    private get anchor();
    private at;
    /** 1 is the tempo of the score. Can change while playing. */
    set speed(rate: number);
    /** The ids of voices that are not heard. Can change while playing. */
    set muted(voices: ReadonlySet<string>);
    /** Browsers allow sound only after a click or key press, so call this from one. `music` is the `playback` of the score. */
    start(score: Score, music: Playback, { from, loop, lead, beats }?: Part): void;
    stop(): void;
    /** Stops and gives the audio back to the browser. A later `start` begins afresh. */
    close(): void;
    /** Goes to a place in the score, for the last of the anchors. */
    private seek;
    private play;
    /** When a place in the score sounds, this time round. */
    private timeOf;
    private schedule;
    private click;
    private sound;
    /** Moves a frequency or speed along with a slide. */
    private bend;
    /** Adds a vibrato to a frequency, detuning or speed; `unit` is what a semitone is there. Its rate does not follow the speed of playing. */
    private swing;
    /** A plucked string by Karplus and Strong: a burst of noise that goes round and loses its edge. */
    private string;
    /** Adds up single tones: a few clear ones for a harmonic, and many that clash for strings twisted together. */
    private partials;
    private breath;
}
