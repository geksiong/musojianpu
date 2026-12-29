import type { Change, EndBarline, Extension, Measure, Note, Score, StartBarline } from './types.js';
/** Things at the same moment in all voices, or a bar line. */
export interface Column {
    /** Share of the spare width added after this column. */
    stretch: number;
    /** By voice. */
    sources?: (Note | Extension | Change | undefined)[];
    bar?: {
        end?: EndBarline;
        start?: StartBarline;
    };
}
export interface Bar {
    /** By voice; empty where a voice has no such bar. */
    measures: Measure[];
    columns: Column[];
    start?: StartBarline;
    end?: EndBarline;
}
export type Part = {
    kind: 'section' | 'text';
    text: string;
} | {
    kind: 'bars';
    bars: Bar[];
};
export declare const INSTRUMENT_NAMES: Record<string, string>;
export declare const isTwoHanded: (instrument: string | undefined) => boolean;
export declare function lineUp(score: Score): {
    voices: {
        id: string;
        name?: string;
        verses: number;
    }[];
    parts: Part[];
};
/** The two halves of a bar that is split over two lines. */
export declare const joinBars: (a: Measure, b: Measure) => Measure;
/** Square bracket at the left of the voices it joins. */
export declare const bracket: (x: number, top: number, bottom: number, color: string) => string;
