/** Shakuhachi scores as the Kinko and Tozan schools print them: kana in columns, with the rhythm beside them. */
import { type Strip } from './columns.js';
import { type School } from './shakuhachi.js';
import type { Score } from './types.js';
export declare const hasFingerings: (score: Score) => boolean;
export declare class ShakuhachiView {
    private score;
    private school;
    private ink;
    private accent;
    private readonly fingerings;
    private readonly slurs;
    /** Where the last remark in the current column ends, measured from the next note. */
    private remark;
    constructor(score: Score, school: School, ink: string, accent: string);
    draw(left: number, top: number, width: number, columnHeight: number, setup: string | undefined): Strip[];
    private sounds;
    private measure;
    private side;
    private remarks;
    private dynamics;
    /** `wait` is the space above a note whose remark would run into the one before it. */
    private heights;
    private sound;
    private kana;
    /** 琴古: dots at the right on the beat and at the left between beats, and a line through the kana for each halving. */
    private dots;
    /** 都山: a line at the right for every beat, doubled for quarter-beats, and a stroke for each beat that is held. */
    private beats;
    /** Drawn only within a bar, where both ends are sure to be in the same column. */
    private slur;
    private words;
    private rule;
    private barline;
    private repeat;
}
