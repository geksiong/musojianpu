import type { JianziFont } from './jianzi-font.js';
import type { Pitch } from './types.js';
/** Small helpers for building SVG markup. Coordinates are rounded to keep files compact. */
type Attributes = Record<string, string | number | undefined>;
export declare const escapeXml: (s: string) => string;
export declare const round: (n: number) => number;
export declare function el(name: string, attributes: Attributes, content?: string): string;
export declare const DIGIT_FONT = "Arial, Helvetica, sans-serif";
/** For short markings, where thin serif strokes such as 一 would vanish. */
export declare const MARK_FONT = "Arial, 'Noto Sans CJK SC', 'Source Han Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif";
export declare const TEXT_FONT = "'Noto Serif CJK SC', 'Source Han Serif SC', 'Songti SC', SimSun, 'Times New Roman', serif";
export interface TextStyle {
    size: number;
    color?: string;
    anchor?: 'start' | 'middle' | 'end';
    bold?: boolean;
    italic?: boolean;
    font?: string;
}
/** `y` is the baseline. */
export declare const text: (x: number, y: number, value: string, style: TextStyle) => string;
/** Text in the JianZiPu font: as outlines if the font is at hand, and otherwise as text for the viewer's copy of it. */
export declare function jianziText(x: number, y: number, value: string, size: number, color: string, font?: JianziFont): string;
export declare const line: (x1: number, y1: number, x2: number, y2: number, width: number, color: string) => string;
export declare const dot: (cx: number, cy: number, r: number, color: string) => string;
/** Estimated width. There is no DOM to measure with, so this errs slightly wide. */
export declare function textWidth(value: string, size: number): number;
export declare function wrapText(value: string, size: number, width: number): string[];
/** Jianpu digits with their octave dots, for notes that have no sign of their own in a view made of signs. */
export declare function plainDigits(pitches: Pitch[], centre: number, baseline: number, color: string): string;
export declare const DIGIT_WIDTH = 15;
export {};
