import type { JianziFont } from './jianzi-font.js';
import type { Pitch } from './types.js';

/** Small helpers for building SVG markup. Coordinates are rounded to keep files compact. */

type Attributes = Record<string, string | number | undefined>;

export const escapeXml = (s: string): string =>
  // Control characters are not allowed in XML at all, even escaped.
  s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
    .replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export const round = (n: number): number => Math.round(n * 100) / 100 + 0;

export function el(name: string, attributes: Attributes, content?: string): string {
  let out = `<${name}`;
  for (const [key, value] of Object.entries(attributes)) {
    if (value !== undefined) out += ` ${key}="${typeof value === 'number' ? round(value) : escapeXml(value)}"`;
  }
  return content === undefined ? `${out}/>` : `${out}>${content}</${name}>`;
}

export const DIGIT_FONT = 'Arial, Helvetica, sans-serif';
/** For short markings, where thin serif strokes such as 一 would vanish. */
export const MARK_FONT = "Arial, 'Noto Sans CJK SC', 'Source Han Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif";
export const TEXT_FONT = "'Noto Serif CJK SC', 'Source Han Serif SC', 'Songti SC', SimSun, 'Times New Roman', serif";

export interface TextStyle {
  size: number;
  color?: string;
  anchor?: 'start' | 'middle' | 'end';
  bold?: boolean;
  italic?: boolean;
  font?: string;
}

/** `y` is the baseline. */
export const text = (x: number, y: number, value: string, style: TextStyle): string =>
  el('text', {
    x, y, 'font-size': style.size, 'font-family': style.font ?? TEXT_FONT,
    'text-anchor': style.anchor === 'start' ? undefined : style.anchor,
    'font-weight': style.bold ? 'bold' : undefined, 'font-style': style.italic ? 'italic' : undefined, fill: style.color
  }, escapeXml(value));

/** Text in the JianZiPu font: as outlines if the font is at hand, and otherwise as text for the viewer's copy of it. */
export function jianziText(x: number, y: number, value: string, size: number, color: string, font?: JianziFont): string {
  if (!font) return text(x, y, value, { size, font: 'JianZiPu', color });
  return el('path', { transform: `translate(${round(x)} ${round(y)}) scale(${size / 1000})`, d: font.path(value), fill: color });
}

export const line = (x1: number, y1: number, x2: number, y2: number, width: number, color: string): string =>
  el('line', { x1, y1, x2, y2, stroke: color, 'stroke-width': width });

export const dot = (cx: number, cy: number, r: number, color: string): string => el('circle', { cx, cy, r, fill: color });

/** Estimated width. There is no DOM to measure with, so this errs slightly wide. */
export function textWidth(value: string, size: number): number {
  let em = 0;
  for (const c of value) {
    const code = c.codePointAt(0)!;
    if (code >= 0x2e80 || c === '※') em += 1;
    else if (/[\s.,:;'!|ilj()\[\]-]/.test(c)) em += 0.32;
    else if (/[A-ZmwMW]/.test(c)) em += 0.74;
    else em += 0.54;
  }
  return em * size;
}

export function wrapText(value: string, size: number, width: number): string[] {
  const lines: string[] = [];
  let current = '';
  for (const word of value.match(/[\u2e80-\uffff]|[^\s\u2e80-\uffff]+|\s+/g) ?? []) {
    if (current && textWidth(current + word, size) > width && !/^[，。、；：！？）》」]$/.test(word)) {
      lines.push(current.trimEnd());
      current = word.trimStart();
    } else current += word;
  }
  if (current.trim()) lines.push(current.trimEnd());
  return lines;
}

/** Jianpu digits with their octave dots, for notes that have no sign of their own in a view made of signs. */
export function plainDigits(pitches: Pitch[], centre: number, baseline: number, color: string): string {
  return pitches.map((p, i) => {
    const x = centre + (i - (pitches.length - 1) / 2) * DIGIT_WIDTH;
    // The note that a sign is carried over from may not be there to see.
    const accidental = p.accidental ?? p.carried;
    const sign = accidental && { '#': '♯', '##': '♯♯', b: '♭', bb: '♭♭', '=': '♮' }[accidental];
    return text(x, baseline, String(p.degree), { size: 18, color, anchor: 'middle' }) +
      (sign ? text(x - 5, baseline - 8, sign, { size: 10, color, anchor: 'end' }) : '') +
      Array.from({ length: Math.abs(p.octave) }, (_, n) =>
        dot(x, p.octave > 0 ? baseline - 17 - n * 4 : baseline + 5 + n * 4, 1.3, color)).join('');
  }).join('');
}
export const DIGIT_WIDTH = 15;
