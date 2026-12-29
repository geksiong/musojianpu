/**
 * Turns text in the JianZiPu font into outlines, so that 减字 can be drawn without the font.
 *
 * The font builds each 减字 out of parts with OpenType rules. This covers the kinds of rules that it uses, applied as
 * HarfBuzz does, and is not meant for other fonts.
 */
interface Placed {
    id: number;
    advance: number;
    x: number;
    y: number;
    /** The glyph whose height this one follows. */
    follows?: number;
}
export declare class JianziFont {
    private data;
    private tables;
    private characters;
    private substitutions;
    private positionings;
    private coverages;
    private paths;
    /** `file` is the content of JianZiPu.ttf. */
    constructor(file: ArrayBuffer | ArrayBufferView);
    /** SVG path data for a text, in units of 1/1000 of the font size, with y downwards from the baseline. */
    path(text: string): string;
    /** The glyphs for a text and where they go. */
    shape(text: string): Placed[];
    private u16;
    private i16;
    private u32;
    private tag;
    private list;
    private table;
    private readCharacters;
    /** The rules of a feature, in the order they apply. */
    private readLookups;
    private readRule;
    private replaceRule;
    private splitRule;
    private joinRule;
    private moveRule;
    /** Joins the entry point of a glyph to the exit point of the one before it. */
    private attachRule;
    /** Applies other rules to a sequence of glyphs, if it stands between certain others. */
    private contextRule;
    /** The glyphs a rule is for, each with its index. */
    private coverage;
    private classes;
    private outline;
}
export {};
