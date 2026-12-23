/** Pages of ruled columns read from the right, as in old books. */
import { el, escapeXml, line, round, text, textWidth, TEXT_FONT } from './svg.js';
import type { Header } from './types.js';

const PAD = 14;
export const FRAME_GAP = 20;
/** What the double line adds to the height of the columns. */
export const FRAME_EDGE = 8;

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

export class Columns {
  private readonly columns: Piece[][] = [];
  private current?: Piece[];
  private used = 0;
  readonly room: number;

  constructor(private ink: string, private accent: string, private columnHeight: number, private columnWidth: number) {
    this.room = columnHeight - 2 * PAD;
  }

  /** Adds pieces that belong together, in a new column if this one is too full. Returns whether they start a column. */
  add(pieces: Piece[]): boolean {
    const total = pieces.reduce((h, p) => h + p.height, 0);
    const fresh = !this.current || (this.used > 0 && this.used + total > this.room);
    if (fresh) {
      this.columns.push(this.current = []);
      this.used = 0;
    }
    this.current!.push(...pieces);
    this.used += total;
    return fresh;
  }

  fits(height: number): boolean {
    return this.current !== undefined && this.used + height <= this.room;
  }

  endColumn() {
    this.current = undefined;
  }

  /** Text with columns of its own, `side` lines to each. */
  private heading(lines: string[], size: number, color: string, side: number, bold: boolean) {
    const parts = lines.flatMap(l => wrapVertical(l, size, this.room));
    for (let i = 0; i < parts.length; i += side) {
      const group = parts.slice(i, i + side);
      this.columns.push([{
        height: 0, draw: (x, y) => group.map((p, n) =>
          verticalText(p, x + ((group.length - 1) / 2 - n) * size * 1.7, y, { size, color, bold })).join('')
      }]);
    }
    this.endColumn();
  }

  section(value: string) {
    this.heading([value], 15, this.accent, 1, true);
  }

  header({ title, subtitles, composers, arranger, tempo }: Header, setup: string | undefined) {
    if (title) this.heading([title], 24, this.ink, 1, true);
    const details = [...subtitles, setup, tempo?.text, ...composers, arranger].filter((v): v is string => Boolean(v));
    if (details.length) this.heading(details, 13, this.ink, 2, false);
  }

  /** One frame below the other, each as wide as fits. */
  draw(left: number, top: number, width: number): Strip[] {
    const { columns, columnHeight } = this;
    const fits = Math.max(1, Math.floor((width - 8) / this.columnWidth));
    // A short score gets a frame of its own size; a long one fills the page, down to empty columns at the end.
    const perFrame = Math.min(fits, columns.length);
    const step = columns.length > fits ? (width - 8) / fits : this.columnWidth;
    const frameWidth = perFrame * step + 8;
    const x0 = left + (width - frameWidth) / 2;
    const rule = { fill: 'none', stroke: this.ink, 'stroke-opacity': 0.55 };
    const strips: Strip[] = [];
    let y = top;
    for (let from = 0; from < columns.length; from += perFrame) {
      const gap = from ? FRAME_GAP : 0;
      y += gap;
      let frame = el('rect', { x: x0, y, width: frameWidth, height: columnHeight + 8, 'stroke-width': 2, ...rule }) +
        el('rect', { x: x0 + 4, y: y + 4, width: frameWidth - 8, height: columnHeight, 'stroke-width': 0.7, ...rule });
      for (let i = 1; i < perFrame; i++) {
        const x = x0 + 4 + i * step;
        frame += el('g', { opacity: 0.35 }, line(x, y + 4, x, y + 4 + columnHeight, 0.7, this.ink));
      }
      columns.slice(from, from + perFrame).forEach((pieces, i) => {
        const centre = x0 + 4 + frameWidth - 8 - (i + 0.5) * step;
        let at = y + 4 + PAD;
        for (const p of pieces) {
          frame += p.draw(centre, at);
          at += p.height;
        }
      });
      strips.push({ svg: el('g', { class: 'mj-system' }, frame), height: columnHeight + FRAME_EDGE, gap, unused: columnHeight * Math.max(0, 1 - (columns.length - from) / perFrame) });
      y += columnHeight + FRAME_EDGE;
    }
    return strips;
  }
}

// ---- Vertical text ----

/** Upright Chinese characters one by one; Latin runs, which are turned sideways, in one piece. */
const RUNS = /[※\u2e80-\u2fff\u3001-\u3007\u3021-\u9fff\uf900-\ufaff\uff01-\uff07\uff0a-\uff5a]|[\ud800-\udbff][\udc00-\udfff]|[^※\u2e80-\uffff]+|./g;
const isUpright = (run: string) => /^[※\u2e80-\uffff]/.test(run) && !/^[\u3008-\u3011\u3014-\u301b（）－～—…ー]$/.test(run);
const runLength = (run: string, size: number) => (/^[※\u2e80-\uffff]/.test(run) ? size * 1.1 : textWidth(run, size));
const runs = (value: string) => value.match(RUNS) ?? [];

export const verticalLength = (value: string, size: number) => runs(value).reduce((l, r) => l + runLength(r, size), 0);

export function verticalText(value: string, centre: number, top: number, { size, color, bold }: { size: number; color: string; bold: boolean }): string {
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
