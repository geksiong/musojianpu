import { spellJianzi } from './jianzi.js';
import { el, escapeXml, line, round, text, textWidth, TEXT_FONT } from './svg.js';
import type { Jianzi, MusicLine, NavigationMark, Note, Score } from './types.js';

export const JIANZI_SIZE = 38;
const JIANZI_SIGN_SIZE = 26;
const JIANZI_DEPTH = 0.38;
const PUNCTUATION = 14;
const WORDS = 12;
const COLUMN = 66;

export const hasJianzi = (score: Score) => score.blocks.some(b =>
  b.kind === 'music' && b.measures.some(m => m.items.some(i => i.kind === 'note' && i.jianzi)));

/** 减字 centred on 0, with smaller signs to the left and right. Widths are fixed by the font. */
export function jianziGlyphs(jianzi: Jianzi) {
  const { before, core, after } = spellJianzi(jianzi);
  // Signs sit in the middle of a full-width cell; this is the part that has ink, apart from the wider 掐起.
  const sign = (value: string) => (value === 'c+' ? { from: 0.16, width: 0.68 } : { from: 0.25, width: 0.5 });
  const coreWidth = core ? JIANZI_SIZE * (/^(?:fy)?(?:F?C|B)/.test(core) ? 1.5 : 0.95) : 0;
  const widths = (list: string[]) => list.reduce((w, s) => w + sign(s).width * JIANZI_SIGN_SIZE, 0);
  const alone = core ? 0 : (widths(before) + widths(after)) / 2;
  const left = core ? coreWidth / 2 + widths(before) : alone;
  const right = core ? coreWidth / 2 + widths(after) : alone;
  const glyphs: { text: string; x: number; size: number }[] = [];
  let x = -left;
  const add = (value: string) => {
    const { from, width } = sign(value);
    glyphs.push({ text: value, x: x - from * JIANZI_SIGN_SIZE, size: JIANZI_SIGN_SIZE });
    x += width * JIANZI_SIGN_SIZE;
  };
  before.forEach(add);
  if (core) glyphs.push({ text: core, x, size: JIANZI_SIZE });
  x += coreWidth;
  after.forEach(add);
  // The canopy of a harmonic 撮 reaches higher than anything else.
  const height = JIANZI_SIZE * (core?.startsWith('fyC') || core?.startsWith('fyF') ? 1.28 : 1.08);
  return { glyphs, height, extent: [left, right] as [number, number] };
}

/** Ink above and below the baseline, in em. The font gives every sign a full cell, however small it is. */
function signInk(sign: string): [above: number, below: number] {
  const slide = sign.match(/^:(?:shang|xia)(.*)\+$/);
  if (slide) return !slide[1] ? [0.5, 0] : /^(?:\d|1[0-3]|wai)$/.test(slide[1]) ? [0.68, 0.1] : [0.86, 0.29];
  if (/^:(?:jinfu|tuifu|daiqi)/.test(sign) || sign === 'c+') return [0.67, 0.1];
  return /^:fan/.test(sign) ? [0.52, 0.09] : [0.47, -0.04];
}

function coreInk(core: string): [above: number, below: number] {
  if (core[0] === ':') return [0.88, 0.16];
  const pinch = /^(?:fy)?(?:F?C|B)/.test(core);
  return [pinch ? (core.startsWith('fy') ? 1.28 : 1.1) : 1.02, pinch ? JIANZI_DEPTH : 0.32];
}

/** One 减字, or a few words between them. */
type Cell =
  | { kind: 'note'; note: Note; jianzi: Jianzi; mark?: '、' | '。'; endsBar: boolean }
  | { kind: 'words'; words: string; belongsTo: 'next' | 'previous' };

const NAVIGATION: Record<NavigationMark, string> = {
  segno: '※', coda: '尾声', toCoda: '转尾声', fine: '终', dc: '从头再作', dcAlFine: '从头再作至终', dcAlCoda: '从头再作转尾声',
  ds: '从※再作', dsAlFine: '从※再作至终', dsAlCoda: '从※再作转尾声', segue: '接', attacca: '接'
};

const DIGITS = '零一二三四五六七八九';
const chinese = (digits: string) => digits.replace(/\d/g, d => DIGITS[+d]!);

/** Draws scores from their 减字 alone. */
export class JianziView {
  /** A repeat sign has been opened, so the next one goes back there and not to the beginning. */
  private repeating = false;

  constructor(private ink: string, private accent: string) {}

  private cells(block: MusicLine): Cell[] {
    const cells: Cell[] = [];
    const words = (value: string, belongsTo: 'next' | 'previous') => cells.push({ kind: 'words', words: value, belongsTo });
    block.measures.forEach((m, i) => {
      if (m.startBarline === '|:') {
        this.repeating = true;
        words('「', 'next');
      }
      if (m.volta) words(chinese(m.volta).replace(/[,-]/g, '、') + '遍', 'next');
      m.startMarks.forEach(k => words(NAVIGATION[k], 'next'));
      const notes = m.items.filter((n): n is Note & { jianzi: Jianzi } => n.kind === 'note' && n.jianzi !== undefined);
      notes.forEach((note, n) => {
        const endsBar = n === notes.length - 1;
        const cell: Cell = { kind: 'note', note, jianzi: note.jianzi, endsBar };
        // Bars stand in for phrases; a line of music ends a sentence.
        if (endsBar && m.endBarline) cell.mark = i === block.measures.length - 1 ? '。' : '、';
        cells.push(cell);
      });
      m.endMarks.forEach(k => words(NAVIGATION[k], 'previous'));
      if (m.endBarline === ':|') {
        words(this.repeating ? '从「再作' : '从头再作', 'previous');
        this.repeating = false;
      }
    });
    return cells;
  }

  private event(note: Note, jianzi: Jianzi, box: [x: number, y: number, width: number, height: number], svg: string): string {
    const [x, y, width, height] = box;
    return el('g', { class: 'mj-event', 'data-id': note.id, 'data-start': note.source.start, 'data-end': note.source.end },
      el('rect', { x, y, width, height, rx: 4, fill: 'none', 'pointer-events': 'all' }) +
      el('g', { class: 'mj-jianzi' }, el('title', {}, escapeXml(jianzi.text)) + svg));
  }

  private glyph(value: string, x: number, baseline: number, size: number): string {
    return text(x, baseline, value, { size, font: 'JianZiPu', color: this.ink });
  }

  /** One line of music, wrapped between bars where possible. */
  rows(block: MusicLine, left: number, top: number, width: number): { svg: string; height: number } {
    const cells = this.cells(block).map(cell => {
      if (cell.kind === 'words') return { cell, width: textWidth(cell.words, WORDS) + 8, height: 0 };
      const { extent, height } = jianziGlyphs(cell.jianzi);
      return { cell, width: extent[0] + extent[1] + (cell.mark ? PUNCTUATION + 10 : 8), height };
    });
    if (!cells.length) return { svg: '', height: 0 };

    const bars: (typeof cells)[] = [[]];
    let ended = false;
    for (const c of cells) {
      const closes = c.cell.kind === 'words' && c.cell.belongsTo === 'previous';
      if (ended && !closes) bars.push([]);
      ended = closes ? ended : c.cell.kind === 'note' && c.cell.endsBar;
      bars.at(-1)!.push(c);
    }
    const rows: (typeof cells)[] = [[]];
    let used = 0;
    for (const bar of bars) {
      const total = bar.reduce((w, c) => w + c.width, 0);
      const breaksAnyway = total > width;
      if (used && !breaksAnyway && used + total > width) {
        rows.push([]);
        used = 0;
      }
      for (const c of bar) {
        if (used && used + c.width > width) {
          rows.push([]);
          used = 0;
        }
        rows.at(-1)!.push(c);
        used += c.width;
      }
    }

    let svg = '';
    let y = top;
    for (const row of rows) {
      const height = Math.max(JIANZI_SIZE * 1.08, ...row.map(c => c.height));
      const baseline = y + 12 + height;
      let x = left;
      for (const { cell, width: cellWidth } of row) {
        if (cell.kind === 'words') svg += text(x, baseline, cell.words, { size: WORDS, color: this.accent });
        else {
          const { glyphs, extent } = jianziGlyphs(cell.jianzi);
          const centre = x + extent[0];
          svg += this.event(cell.note, cell.jianzi, [x - 2, baseline - height, extent[0] + extent[1] + 4, height + JIANZI_SIZE * JIANZI_DEPTH],
            glyphs.map(g => this.glyph(g.text, centre + g.x, baseline, g.size)).join(''));
          if (cell.mark) svg += this.punctuation(cell.mark, x + extent[0] + extent[1] + 1, baseline + 2);
        }
        x += cellWidth;
      }
      y = baseline + JIANZI_SIZE * JIANZI_DEPTH;
    }
    return { svg: el('g', { class: 'mj-system' }, svg), height: y - top + 6 };
  }

  private punctuation(mark: '、' | '。', x: number, baseline: number): string {
    return text(x, baseline, mark, { size: PUNCTUATION, color: mark === '。' ? this.accent : this.ink });
  }

  /** The whole score in ruled columns, read from the right. Goes on in another frame below when the width is used up. */
  columns(score: Score, left: number, top: number, width: number, columnHeight: number, showHeader: boolean): { svg: string; height: number } {
    const pad = 14;
    const room = columnHeight - 2 * pad;
    type Piece = { height: number; draw: (centre: number, top: number) => string };
    const columns: Piece[][] = [];
    let current: Piece[] | undefined;
    let used = 0;
    const add = (pieces: Piece[]) => {
      const total = pieces.reduce((h, p) => h + p.height, 0);
      if (!current || (used && used + total > room)) {
        columns.push(current = []);
        used = 0;
      }
      current.push(...pieces);
      used += total;
    };
    /** Text with columns of its own, `side` lines to each. */
    const heading = (lines: string[], size: number, color: string, side: number, bold: boolean) => {
      const parts = lines.flatMap(l => wrapVertical(l, size, room));
      for (let i = 0; i < parts.length; i += side) {
        const group = parts.slice(i, i + side);
        columns.push([{
          height: 0, draw: (x, y) => group.map((p, n) =>
            verticalText(p, x + ((group.length - 1) / 2 - n) * size * 1.7, y, { size, color, bold })).join('')
        }]);
      }
      current = undefined;
    };

    if (showHeader) {
      const { title, subtitles, composers, arranger, settings, tempo } = score.header;
      if (title) heading([title], 24, this.ink, 1, true);
      const tuning = settings.strings?.replace(/[1-7](?:[-\s]?[1-7]){6}/, m => chinese(m.replace(/\D/g, '')));
      const details = [...subtitles, tuning, tempo?.text, ...composers, arranger].filter((v): v is string => Boolean(v));
      if (details.length) heading(details, 13, this.ink, 2, false);
    }
    for (const block of score.blocks) {
      if (block.kind === 'section') heading([block.text], 15, this.accent, 1, true);
      if (block.kind !== 'music') continue;
      // Signs such as 「 must not be left at the foot of a column without their note.
      let waiting: Piece[] = [];
      for (const cell of this.cells(block)) {
        waiting.push(cell.kind === 'note' ? this.standing(cell) : {
          height: verticalLength(cell.words, WORDS) + 12,
          draw: (x, y) => verticalText(cell.words, x, y, { size: WORDS, color: this.accent, bold: false })
        });
        if (cell.kind === 'note' || cell.belongsTo === 'previous') add(waiting.splice(0));
      }
      if (waiting.length) add(waiting);
    }

    const fits = Math.max(1, Math.floor((width - 8) / COLUMN));
    // A short score gets a frame of its own size; a long one fills the page, down to empty columns at the end.
    const perFrame = Math.min(fits, columns.length);
    const step = columns.length > fits ? (width - 8) / fits : COLUMN;
    const frameWidth = perFrame * step + 8;
    const x0 = left + (width - frameWidth) / 2;
    const rule = { fill: 'none', stroke: this.ink, 'stroke-opacity': 0.55 };
    let svg = '';
    let y = top;
    for (let from = 0; from < columns.length; from += perFrame) {
      if (from) y += 20;
      let frame = el('rect', { x: x0, y, width: frameWidth, height: columnHeight + 8, 'stroke-width': 2, ...rule }) +
        el('rect', { x: x0 + 4, y: y + 4, width: frameWidth - 8, height: columnHeight, 'stroke-width': 0.7, ...rule });
      for (let i = 1; i < perFrame; i++) {
        const x = x0 + 4 + i * step;
        frame += el('g', { opacity: 0.35 }, line(x, y + 4, x, y + 4 + columnHeight, 0.7, this.ink));
      }
      columns.slice(from, from + perFrame).forEach((pieces, i) => {
        const centre = x0 + 4 + frameWidth - 8 - (i + 0.5) * step;
        let at = y + 4 + pad;
        for (const p of pieces) {
          frame += p.draw(centre, at);
          at += p.height;
        }
      });
      svg += el('g', { class: 'mj-system' }, frame);
      y += columnHeight + 8;
    }
    return { svg, height: y - top };
  }

  /** A 减字 with its signs above and below. */
  private standing({ note, jianzi, mark }: Extract<Cell, { kind: 'note' }>) {
    const { before, core, after } = spellJianzi(jianzi);
    const parts = [
      ...before.map(value => ({ value, size: JIANZI_SIGN_SIZE, ink: signInk(value), width: 1 })),
      ...(core ? [{ value: core, size: JIANZI_SIZE, ink: coreInk(core), width: /^(?:fy)?(?:F?C|B)/.test(core) ? 1.5 : 0.95 }] : []),
      ...after.map(value => ({ value, size: JIANZI_SIGN_SIZE, ink: signInk(value), width: 1 }))
    ];
    const height = parts.reduce((h, p) => h + (p.ink[0] + p.ink[1]) * p.size, 0) + (parts.length - 1) * 2;
    return {
      height: height + 15,
      draw: (centre: number, top: number) => {
        let y = top;
        const svg = parts.map(p => {
          const baseline = y + p.ink[0] * p.size;
          y = baseline + p.ink[1] * p.size + 2;
          return this.glyph(p.value, centre - (p.width / 2) * p.size, baseline, p.size);
        }).join('');
        return this.event(note, jianzi, [centre - 29, top - 3, 58, height + 6], svg) +
          (mark ? this.punctuation(mark, centre + 19, top + height + 8) : '');
      }
    };
  }
}

// ---- Vertical text ----

/** Upright Chinese characters one by one; Latin runs, which are turned sideways, in one piece. */
const RUNS = /[※\u2e80-\u2fff\u3001-\u3007\u3021-\u9fff\uf900-\ufaff\uff01-\uff07\uff0a-\uff5a]|[\ud800-\udbff][\udc00-\udfff]|[^※\u2e80-\uffff]+|./g;
const isUpright = (run: string) => /^[※\u2e80-\uffff]/.test(run) && !/^[\u3008-\u3011\u3014-\u301b（）－～—…]$/.test(run);
const runLength = (run: string, size: number) => (/^[※\u2e80-\uffff]/.test(run) ? size * 1.1 : textWidth(run, size));
const runs = (value: string) => value.match(RUNS) ?? [];

const verticalLength = (value: string, size: number) => runs(value).reduce((l, r) => l + runLength(r, size), 0);

function verticalText(value: string, centre: number, top: number, { size, color, bold }: { size: number; color: string; bold: boolean }): string {
  let y = top;
  return runs(value).map(run => {
    const length = runLength(run, size);
    let svg: string;
    if (isUpright(run)) {
      // Commas and full stops belong in the top right corner of their square.
      const shift = /^[、。，]$/.test(run) ? size * 0.55 : 0;
      svg = text(centre + shift, y + size * 0.9 - shift, run, { size, color, bold, anchor: 'middle' });
    } else {
      svg = el('text', {
        transform: `translate(${round(centre - size * 0.35)} ${round(y)}) rotate(90)`, 'font-size': size, 'font-family': TEXT_FONT,
        'font-weight': bold ? 'bold' : undefined, fill: color, 'xml:space': 'preserve'
      }, escapeXml(run));
    }
    y += length;
    return svg;
  }).join('');
}

function wrapVertical(value: string, size: number, room: number): string[] {
  const parts: string[] = [];
  let current = '';
  for (const piece of runs(value).flatMap(r => (/^[※\u2e80-\uffff]/.test(r) ? [r] : r.match(/\S+\s*|\s+/g) ?? []))) {
    if (current && verticalLength(current + piece, size) > room) {
      parts.push(current.trimEnd());
      current = '';
    }
    current += piece;
  }
  if (current.trim()) parts.push(current.trimEnd());
  return parts;
}
