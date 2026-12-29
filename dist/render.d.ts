import type { JianziFont } from './jianzi-font.js';
import type { Score } from './types.js';
export interface RenderOptions {
    /** Page width in SVG units; the height follows from the content. Default 800. */
    width?: number;
    margin?: number;
    /** Notes and text. Defaults to `currentColor`, so inline SVG follows the page's text colour. */
    color?: string;
    /** Fingerings, bowings and other markings. */
    markingColor?: string;
    /** Page background; transparent if omitted. */
    background?: string;
    showHeader?: boolean;
    showMarkings?: boolean;
    showLyrics?: boolean;
    showBarNumbers?: boolean;
    /**
     * `jianzi` shows the 减字 alone, in rows; `jianzi-vertical` in columns from right to left, as in old books. Both leave
     * out rhythm, dynamics and lyrics. Scores without 减字 are always drawn as jianpu.
     */
    view?: 'jianpu' | 'jianzi' | 'jianzi-vertical' | 'shakuhachi';
    /** Whose signs the `shakuhachi` view uses: `kinko` or `tozan`. Defaults to `I:school`; the other one is converted. */
    school?: 'kinko' | 'tozan';
    /** Height of the columns in the vertical views. Default 520. */
    columnHeight?: number;
    /** Guqin 减字 or shakuhachi fingerings under the notes. */
    showJianzi?: boolean;
    /**
     * How to draw 减字, which need the font JianZiPu.ttf (included in this package). With a `JianziFont` they are drawn as
     * outlines, and the SVG needs no font. With a URL, the SVG loads the font from there. Without either, they are text
     * that only shows up right if the page has loaded a font called "JianZiPu".
     */
    jianziFont?: string | JianziFont;
    /** Finger numbers as 一二三 or 123. Default `chinese`. */
    fingering?: 'chinese' | 'arabic';
}
export interface PageOptions extends RenderOptions {
    /** Height of a page in SVG units. The default makes the page as tall as A4 for its width. */
    pageHeight?: number;
    /** "2 / 3" at the foot of the page, if there is more than one. */
    showPageNumbers?: boolean;
    /** Draw everything up to 12% smaller if that saves a last page with little on it. Default true. */
    tighten?: boolean;
}
/** Draws a parsed score as a standalone SVG document. */
export declare function render(score: Score, options?: RenderOptions): string;
/**
 * Draws a score as pages of the same size, each a standalone SVG document. Pages end between lines of music, and a
 * heading stays with the music after it. In the vertical views the columns are made to fill the page.
 */
export declare function renderPages(score: Score, options?: PageOptions): string[];
