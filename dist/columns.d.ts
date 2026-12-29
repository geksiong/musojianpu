import type { Header } from './types.js';
export declare const FRAME_GAP = 20;
/** What the double line adds to the height of the columns. */
export declare const FRAME_EDGE = 8;
/** Part of a drawing that a page break must not cut through. */
export interface Strip {
    svg: string;
    height: number;
    /** Space above, which a new page does not need. */
    gap?: number;
    /** Height of the part of it that is empty, if its columns were spread evenly. */
    unused?: number;
}
/** Something of a fixed height, drawn around the middle of a column. */
export interface Piece {
    height: number;
    draw: (centre: number, top: number) => string;
}
export declare class Columns {
    private ink;
    private accent;
    private columnHeight;
    private columnWidth;
    private readonly columns;
    private current?;
    private used;
    readonly room: number;
    constructor(ink: string, accent: string, columnHeight: number, columnWidth: number);
    /** Adds pieces that belong together, in a new column if this one is too full. Returns whether they start a column. */
    add(pieces: Piece[]): boolean;
    fits(height: number): boolean;
    endColumn(): void;
    /** Text with columns of its own, `side` lines to each. */
    private heading;
    section(value: string): void;
    header({ title, subtitles, composers, arranger, tempo }: Header, setup: string | undefined): void;
    /** One frame below the other, each as wide as fits. */
    draw(left: number, top: number, width: number): Strip[];
}
export declare const verticalLength: (value: string, size: number) => number;
export declare function verticalText(value: string, centre: number, top: number, { size, color, bold }: {
    size: number;
    color: string;
    bold: boolean;
}): string;
