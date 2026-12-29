import type { Accidental, Decoration, NavigationMark } from './types.js';
import { type TextStyle } from './svg.js';
/** A symbol drawn with its top left corner at the origin. */
export interface Glyph {
    width: number;
    height: number;
    draw(color: string): string;
}
export declare const label: (value: string, style: Omit<TextStyle, 'color' | 'anchor'>) => Glyph;
export declare const place: (g: Glyph, x: number, y: number, color: string) => string;
export interface GlyphContext {
    fingering: 'chinese' | 'arabic';
    instrument?: string;
}
/** Symbol for any marking other than dynamics and arpeggios, which depend on the layout. */
export declare function decorationGlyph(d: Decoration, context: GlyphContext): Glyph;
export declare const arpeggio: (height: number) => Glyph;
export declare const accidentalGlyph: (a: Accidental) => Glyph;
export declare const navigationGlyph: (mark: NavigationMark) => Glyph;
/** Note symbol for a metronome mark; `undefined` if the beat has no simple note value. */
export declare function beatGlyph(numerator: number, denominator: number): Glyph | undefined;
