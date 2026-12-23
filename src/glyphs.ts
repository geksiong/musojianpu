import type { Accidental, Decoration, NavigationMark } from './types.js';
import { el, MARK_FONT, text, textWidth, type TextStyle } from './svg.js';

/** A symbol drawn with its top left corner at the origin. */
export interface Glyph {
  width: number;
  height: number;
  draw(color: string): string;
}

/** `s:` strokes a path with the given width, `f:` fills it. */
type Shape = ['s', number, string, string?] | ['f', string];

const circle = (cx: number, cy: number, r: number): Shape =>
  ['f', `M${cx - r} ${cy}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`];

const shape = (width: number, height: number, ...shapes: Shape[]): Glyph => ({
  width, height,
  draw: color => shapes.map(s => s[0] === 'f'
    ? el('path', { d: s[1], fill: color })
    : el('path', {
      d: s[2], fill: 'none', stroke: color, 'stroke-width': s[1],
      'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'stroke-dasharray': s[3]
    })).join('')
});

export const label = (value: string, style: Omit<TextStyle, 'color' | 'anchor'>): Glyph => ({
  width: textWidth(value, style.size),
  height: style.size,
  draw: color => text(0, style.size * 0.86, value, { ...style, color })
});

const row = (...glyphs: Glyph[]): Glyph => ({
  width: glyphs.reduce((w, g) => w + g.width, (glyphs.length - 1) * 2),
  height: Math.max(...glyphs.map(g => g.height)),
  draw(color) {
    let x = 0;
    return glyphs.map(g => {
      const out = place(g, x, (this.height - g.height) / 2, color);
      x += g.width + 2;
      return out;
    }).join('');
  }
});

export const place = (g: Glyph, x: number, y: number, color: string): string =>
  el('g', { transform: `translate(${x.toFixed(2)} ${y.toFixed(2)})` }, g.draw(color));

const word = (value: string) => label(value, { size: 11, bold: true, font: MARK_FONT });
const latin = (value: string) => label(value, { size: 11, bold: true });
const italic = (value: string) => label(value, { size: 12, bold: true, italic: true });

const SHAPES: Record<string, Glyph> = {
  pull: shape(12, 10, ['s', 1.5, 'M2 9V1.5H10V9'], ['s', 2.2, 'M2 1.8H10']),
  push: shape(12, 10, ['s', 1.6, 'M2 1L6 9L10 1']),
  trem: shape(14, 10, ['s', 1.4, 'M1 9L5 1M5 9L9 1M9 9L13 1']),
  stacc: shape(10, 8, ['f', 'M1 1H9L5 7.5Z']),
  spicc: shape(6, 6, circle(3, 3, 2.1)),
  retake: label('’', { size: 14, bold: true }),
  pizz: shape(9, 9, ['s', 1.5, 'M4.5 1V8M1 4.5H8']),

  su: shape(13, 11, ['s', 1.4, 'M1 9.5Q6.5 8 10.5 2'], ['s', 1.4, 'M7.5 2H10.8V5.3']),
  sd: shape(13, 11, ['s', 1.4, 'M1 1.5Q6.5 3 10.5 9'], ['s', 1.4, 'M7.5 9H10.8V5.7']),
  sr: shape(14, 8, ['s', 1.4, 'M1 7Q7 -3 13 7']),
  vib: shape(18, 7, ['s', 1.35, 'M1 3.8Q3 0.3 5 3.8T9 3.8T13 3.8T17 3.8']),
  tr: italic('tr'),
  fermata: shape(18, 10, ['s', 1.5, 'M2 9A7 7 0 0 1 16 9'], circle(9, 7.5, 1.4)),
  accent: shape(12, 8, ['s', 1.5, 'M1 1L11 4L1 7']),
  harm: shape(8, 8, ['s', 1.3, 'M1 4a3 3 0 1 0 6 0a3 3 0 1 0 -6 0Z']),
  aharm: shape(9, 9, ['s', 1.3, 'M4.5 0.8L8.2 4.5L4.5 8.2L0.8 4.5Z']),
  shiftup: shape(8, 11, ['s', 1.4, 'M4 10V1M1.2 3.8L4 1L6.8 3.8']),
  shiftdown: shape(8, 11, ['s', 1.4, 'M4 1V10M1.2 7.2L4 10L6.8 7.2']),

  tan: shape(12, 12, ['s', 1.6, 'M9.5 2L3 10'], ['s', 1.3, 'M6.2 9.5L2.8 10.2L3.6 6.8']),
  tiao: shape(12, 12, ['s', 1.6, 'M2.5 10L9.2 2.2'], ['s', 1.3, 'M5.8 2.4L9.4 2L8.8 5.5']),
  gun: shape(14, 12, ['s', 1.45, 'M3 2.5L11 9.5M11 2.5L3 9.5'], circle(7, 2, 1), circle(7, 10, 1)),
  jiao: shape(12, 12, ['s', 1.35, 'M1.7 6a4.3 4.3 0 1 0 8.6 0a4.3 4.3 0 1 0 -8.6 0Z'], ['s', 1.3, 'M3.3 3.3L8.7 8.7M8.7 3.3L3.3 8.7']),
  sha: shape(10, 10, ['s', 1.65, 'M2 2L8 8M8 2L2 8']),
  tuo: shape(12, 11, ['s', 1.7, 'M3 1.5V9.5H9.5']),
  pi: shape(12, 11, ['s', 1.7, 'M2.5 2H9V10']),
  mo: shape(12, 11, ['s', 1.75, 'M3 1.5L9 9.5']),
  gou: shape(14, 11, ['s', 1.55, 'M2.5 9C2.5 4.5 5.2 2.4 8.2 2.4C10.4 2.4 11.4 4.2 11.2 8.6L9.5 7']),
  cuo: shape(14, 15, ['s', 1.45, 'M3 6.5C3 3.2 5.4 1.8 8 1.8C10 1.8 11 3.3 10.8 6.4'], ['s', 1.55, 'M4.2 8.2V14H10']),
  xiaocuo: shape(14, 15, ['s', 1.55, 'M4.2 1.8L9.6 6.4'], ['s', 1.55, 'M4.2 8.2V14H10']),
  yao: shape(14, 11, ['s', 1.55, 'M2.5 9.5L5.5 2M6 9.5L9 2M9.5 9.5L12.5 2']),
  gua: shape(15, 13, ['s', 1.45, 'M1.5 12Q4 9.5 5.5 10Q7 10.5 8.5 7.5Q10 4.5 13 2'], ['s', 1.4, 'M9.8 1.8H13.3V5.3']),
  guadown: shape(15, 13, ['s', 1.45, 'M1.5 1Q4 3.5 5.5 3Q7 2.5 8.5 5.5Q10 8.5 13 11'], ['s', 1.4, 'M9.8 11.2H13.3V7.7']),
  li: shape(15, 13, ['s', 1.5, 'M2 11L12.5 2.5', '2.2 2.4'], ['s', 1.4, 'M9 2.2H13V6.2']),
  lidown: shape(15, 13, ['s', 1.5, 'M2 2L12.5 10.5', '2.2 2.4'], ['s', 1.4, 'M9 10.8H13V6.8']),

  breath: shape(12, 9, ['s', 1.6, 'M2 1L6 8L10 1']),
  tu: latin('T'), ktu: latin('K'), dtu: latin('TK'), ttu: latin('TTK'),
  huashe: shape(12, 12, ['s', 1.4, 'M2.5 2.5L9.5 9.5M9.5 2.5L2.5 9.5'], circle(6, 1.8, 1), circle(6, 10.2, 1), circle(1.8, 6, 1), circle(10.2, 6, 1)),
  bo: shape(15, 8, ['s', 1.4, 'M1 6L3.5 2.5L6 6L8.5 2.5L11 6L14 2.5'])
};

const WORDS: Record<string, string> = {
  in: '内', out: '外', s1: '一弦', s2: '二弦', s3: '三弦', s4: '四弦',
  pos1: '一把', pos2: '二把', pos3: '三把', pos4: '四把', pos5: '五把', upper: '上把', middle: '中把', lower: '下把', shift: '换把',
  pvib: '压', da: '打', lun: '轮', banlun: '半轮', sao: '扫', fu: '拂', fen: '分', zhi: '摭', dai: '带', tuixian: '推', laxian: '拉',
  ti: '剔', huazhi: '花', an: '按', dian: '点', circ: '循', qizhen: '气', die: '又', zeng: '赠', duo: '剁', feizhi: '飞'
};
for (const [name, value] of Object.entries(WORDS)) SHAPES[name] = word(value);

const CHINESE_FINGERS: Record<string, string> = { '0': '0', '1': '一', '2': '二', '3': '三', '4': '四' };

export interface GlyphContext {
  fingering: 'chinese' | 'arabic';
  instrument?: string;
}

/** Symbol for any marking other than dynamics and arpeggios, which depend on the layout. */
export function decorationGlyph(d: Decoration, context: GlyphContext): Glyph {
  if (d.category === 'finger') return word(context.fingering === 'chinese' ? CHINESE_FINGERS[d.name]! : d.name);
  if (d.name === 'da' && /dizi|xiao|笛|箫/i.test(context.instrument ?? '')) return word('丁');
  return SHAPES[d.name] ?? word(d.name);
}

export const arpeggio = (height: number): Glyph => {
  let d = 'M3.5 2';
  for (let y = 2; y < height - 2; y += 6) d += `q${(y / 6) % 2 < 1 ? -3 : 3} 3 0 6`;
  return shape(7, height, ['s', 1.4, d], ['s', 1.2, 'M1.2 4.5L3.5 1L5.8 4.5']);
};

const ACCIDENTALS: Record<Accidental, Glyph> = {
  '#': shape(7, 13, ['s', 0.9, 'M2.3 2V12M4.7 1V11'], ['s', 1.5, 'M0.8 5.2L6.2 3.6M0.8 9.4L6.2 7.8']),
  b: shape(6, 13, ['s', 1, 'M1 1V11.5'], ['s', 1.3, 'M1 7.3C3.5 5 5.8 6.5 4.8 8.6C4 10 2.3 10.8 1 11.5']),
  '=': shape(6, 13, ['s', 0.9, 'M1.2 1V9.4M4.8 3.8V12.2'], ['s', 1.5, 'M1.2 5.2L4.8 4.2M1.2 9L4.8 8']),
  '##': shape(8, 13, ['s', 1.5, 'M1.5 4L6.5 9M6.5 4L1.5 9']),
  bb: shape(10, 13)
};
ACCIDENTALS.bb.draw = color => place(ACCIDENTALS.b, 0, 0, color) + place(ACCIDENTALS.b, 4.6, 0, color);
export const accidentalGlyph = (a: Accidental): Glyph => ACCIDENTALS[a];

const SEGNO = shape(18, 21,
  ['s', 1.9, 'M12.8 5.2C12.8 3.3 11.1 2.2 9.1 2.2C6.9 2.2 5.4 3.5 5.4 5.4C5.4 7.7 7.8 8.9 9.7 10.2C11.9 11.7 13.4 13.1 13.4 15.6C13.4 18.1 11.4 19.8 8.7 19.8C6.4 19.8 4.8 18.5 4.8 16.5'],
  ['s', 1.35, 'M3.2 19.2L14.8 2.8'], circle(4.2, 9.7, 1.15), circle(13.8, 12.3, 1.15));
const CODA = shape(16, 16, ['s', 1.6, 'M3.4 8a4.6 5.4 0 1 0 9.2 0a4.6 5.4 0 1 0 -9.2 0Z'], ['s', 1.3, 'M8 0.8V15.2M1 8H15']);

const NAVIGATION: Record<NavigationMark, Glyph> = {
  segno: SEGNO, coda: CODA, toCoda: row(italic('To'), CODA), fine: italic('Fine'),
  dc: italic('D.C.'), dcAlFine: italic('D.C. al Fine'), dcAlCoda: row(italic('D.C. al'), CODA),
  ds: italic('D.S.'), dsAlFine: italic('D.S. al Fine'), dsAlCoda: row(italic('D.S. al'), CODA),
  segue: italic('Segue'), attacca: italic('Attacca')
};
export const navigationGlyph = (mark: NavigationMark): Glyph => NAVIGATION[mark];

/** Note symbol for a metronome mark; `undefined` if the beat has no simple note value. */
export function beatGlyph(numerator: number, denominator: number): Glyph | undefined {
  const dotted = numerator === 3;
  if (numerator !== 1 && !dotted) return undefined;
  const value = dotted ? denominator / 2 : denominator;
  if (value !== 2 && value !== 4 && value !== 8) return undefined;
  const head = 'M1 13.2C0.6 11.6 2.4 9.8 4.4 9.7C6.2 9.6 7 10.6 6.8 11.8C6.5 13.4 4.8 14.6 3.2 14.6C2 14.6 1.2 14.1 1 13.2Z';
  const shapes: Shape[] = [value === 2 ? ['s', 1.1, head] : ['f', head], ['s', 1.1, 'M6.6 11.5V1']];
  if (value === 8) shapes.push(['s', 1.3, 'M6.6 1.2C7 4 10.5 4.5 9.2 8']);
  if (dotted) shapes.push(circle(value === 8 ? 12 : 10, 12.5, 1.1));
  return shape(dotted ? 14 : value === 8 ? 11 : 8, 15, ...shapes);
}
