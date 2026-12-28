import type { JianziFont } from './jianzi-font.js';
import { type Strip } from './columns.js';
import type { Jianzi, MusicLine, Score } from './types.js';
export declare const JIANZI_SIZE = 38;
export declare const hasJianzi: (score: Score) => boolean;
/** 减字 centred on 0, with smaller signs to the left and right. Widths are fixed by the font. */
export declare function jianziGlyphs(jianzi: Jianzi): {
    glyphs: {
        text: string;
        x: number;
        size: number;
    }[];
    height: number;
    extent: [number, number];
};
/** Draws scores from their 减字, with digits only for notes that have none. */
export declare class JianziView {
    private ink;
    private accent;
    private font?;
    /** A repeat sign has been opened, so the next one goes back there and not to the beginning. */
    private repeating;
    private tied;
    constructor(ink: string, accent: string, font?: JianziFont | undefined);
    private cells;
    private event;
    private glyph;
    /** One line of music, wrapped between bars where possible. */
    rows(block: MusicLine, left: number, top: number, width: number): Strip[];
    private punctuation;
    /** The whole score in ruled columns, read from the right. Goes on in another frame below when the width is used up. */
    columns(score: Score, left: number, top: number, width: number, columnHeight: number, showHeader: boolean): Strip[];
    /** A 减字 with its signs above and below. */
    private standing;
}
