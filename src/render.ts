import {
  accidentalGlyph, arpeggio, beatGlyph, decorationGlyph, label, navigationGlyph, place, type Glyph, type GlyphContext
} from './glyphs.js';
import { hasJianzi, JIANZI_SIZE, jianziGlyphs, JianziView } from './jianzi-view.js';
import type { JianziFont } from './jianzi-font.js';
import { toNumber } from './fraction.js';
import { bracket, isTwoHanded, lineUp, type Bar, type Column } from './voices.js';
import { isShakuhachi, KANA_FONT, schoolOf, shakuhachiGlyphs } from './shakuhachi.js';
import { FRAME_EDGE, FRAME_GAP, type Strip } from './columns.js';
import { ShakuhachiView } from './shakuhachi-view.js';
import { DIGIT_FONT, dot, el, escapeXml, jianziText, line, round, text, textWidth, wrapText } from './svg.js';
import type {
  Change, Decoration, EndBarline, Extension, GraceGroup, Header, Measure, Meter, MusicLine, Note, Score, StartBarline, Syllable, Tempo
} from './types.js';

const SCHOOLS = { kinko: '琴古流', tozan: '都山流' };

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

type Playable = Note | Extension;

// Vertical positions are relative to the middle of the (lowest) digit.
const DIGIT_SIZE = 22;
const HALF_DIGIT = 8;
const DIGIT_HALF_WIDTH = 6.5;
const UNDERLINE_TOP = 12;
const UNDERLINE_GAP = 4;
const BAR_TOP = -11;
const BAR_BOTTOM = 14;
const LYRIC_SIZE = 15;
const LYRIC_LINE = 20;
const LEFT_OF_NOTE = new Set(['su', 'sd', 'gua', 'guadown', 'li', 'lidown']);
/** Nearest to the note first. */
const STACK_ORDER = ['finger', 'ornament', 'technique', 'string', 'position', 'bowing'];
const TEXT_DYNAMICS: Record<string, string> = { cresc: 'cresc.', dim: 'dim.', rit: 'rit.', accel: 'accel.', atempo: 'a tempo' };

/** Horizontal space is reserved separately per lane, so lyrics don't push apart notes that have none. */
type Lane = 'note' | 'mark' | 'low' | 'jianzi' | 'lyric';
const GAPS: Record<Lane, number> = { note: 11, mark: 4, low: 5, jianzi: 4, lyric: 5 };
const BEAM_GAP = 5;
const VOICE_GAP = 10;
/** For the bracket that joins voices, clear of curves that come in from the last system. */
const BRACKET_ROOM = 24;
type Extent = [left: number, right: number];

interface Item {
  lanes: Partial<Record<Lane, Extent>>;
  /** Share of the spare width added after this item. */
  stretch: number;
  beam?: number;
  event?: Playable;
  change?: Change;
  bar?: { end?: EndBarline; start?: StartBarline };
  measure: Measure;
}
type Placed = Item & { x: number };

/** Top edge of everything drawn so far in a system. Smaller is higher. */
class Skyline {
  private parts: { x1: number; x2: number; top: number }[] = [];
  add(x1: number, x2: number, top: number) { this.parts.push({ x1, x2, top }); }
  top(x1: number, x2: number, fallback = BAR_TOP) {
    let top = Infinity;
    for (const p of this.parts) if (p.x2 > x1 && p.x1 < x2) top = Math.min(top, p.top);
    return top === Infinity ? fallback : top;
  }
  between(x1: number, x2: number) { return this.parts.filter(p => p.x1 > x1 && p.x2 < x2); }
  get highest() { return this.parts.reduce((top, p) => Math.min(top, p.top), BAR_TOP); }
}

interface Span {
  from: number;
  to: number;
}

/** Draws a parsed score as a standalone SVG document. */
export function render(score: Score, options: RenderOptions = {}): string {
  return new Renderer(score, options).run();
}

/**
 * Draws a score as pages of the same size, each a standalone SVG document. Pages end between lines of music, and a
 * heading stays with the music after it. In the vertical views the columns are made to fill the page.
 */
export function renderPages(score: Score, options: PageOptions = {}): string[] {
  const { width = 800, pageHeight = Math.max(200, width) * Math.SQRT2, tighten = true } = options;
  const at = (scale: number) =>
    new Renderer(score, { ...options, width: Math.max(200, width) / scale }, scale).pages({ ...options, pageHeight: pageHeight / scale });
  const normal = at(1);
  if (tighten && normal.pages.length > 1 && normal.lastPage < 0.3) {
    for (const scale of [0.97, 0.94, 0.91, 0.88]) {
      const { pages } = at(scale);
      if (pages.length < normal.pages.length) return pages;
    }
  }
  return normal.pages;
}

/** Where a page may end. */
interface Break {
  /** Index into the output. */
  from: number;
  top: number;
  /** Space above that is left out between pages. */
  gap: number;
  unused: number;
  /** Must not be the last thing on a page. */
  heading: boolean;
  text: boolean;
}

const FOOTER = 26;

class Renderer {
  private width: number;
  private margin: number;
  private ink: string;
  private accent: string;
  private context: GlyphContext;
  private out: string[] = [];
  private y: number;
  private breaks: Break[] = [];
  /** Position of each note and extension within its voice. */
  private order = new Map<string, { voice: string; index: number }>();
  private ties: (Span & { voice: string })[] = [];

  /** `scale` shrinks the finished drawing; `options` are in units of the drawing. */
  constructor(private score: Score, private options: RenderOptions, private scale = 1) {
    this.width = Math.max(200, options.width ?? 800);
    this.margin = Math.min(options.margin ?? 32, this.width / 4);
    this.y = this.margin;
    this.ink = options.color ?? 'currentColor';
    this.accent = options.markingColor ?? '#C23E1E';
    this.context = { fingering: options.fingering ?? 'chinese', instrument: score.header.settings.instrument };
    this.indexEvents();
  }

  private get inner() { return this.width - 2 * this.margin; }

  private layOut() {
    const { view = 'jianpu', showHeader = true } = this.options;
    if (view === 'shakuhachi' && isShakuhachi(this.score.header.settings.instrument)) this.shakuhachi(showHeader);
    else if (view.startsWith('jianzi') && hasJianzi(this.score)) this.jianziOnly(view === 'jianzi-vertical', showHeader);
    else this.jianpu(showHeader);
  }

  run(): string {
    this.layOut();
    return this.document(Math.ceil(this.y + this.margin), this.out.join('\n'));
  }

  /** `lastPage` tells how full the last page is, from 0 to 1. */
  pages({ pageHeight = this.width * Math.SQRT2, showPageNumbers = true, columnHeight = 520 }: PageOptions): { pages: string[]; lastPage: number } {
    const foot = showPageNumbers ? Math.max(this.margin, FOOTER) : this.margin;
    const room = Math.max(200, pageHeight - this.margin - foot);
    // As many frames of about the wanted height as fill the page.
    const frames = Math.max(1, Math.round((room + FRAME_GAP) / (columnHeight + FRAME_EDGE + FRAME_GAP)));
    const fill = (space: number) => {
      this.options = { ...this.options, columnHeight: Math.floor((space + FRAME_GAP) / frames - FRAME_EDGE - FRAME_GAP) };
      this.out = [];
      this.breaks = [];
      this.y = this.margin;
      this.layOut();
      return this.paginate(room);
    };
    let pages = fill(room);
    const last = pages.at(-1)!;
    const height = last.bottom - last.top + (last.breaks[0]?.gap ?? 0);
    if ((this.options.view ?? 'jianpu') !== 'jianpu' && pages.length > 1 && last.breaks.every(b => b.text) && height < room / 5) {
      // Make room for a remark that would otherwise have a page to itself.
      const tighter = fill(room - height);
      pages = tighter.length < pages.length ? tighter : fill(room);
    }
    const drawn = pages.map(({ from, to, top, bottom }, i) => {
      const scale = Math.min(1, room / (bottom - top));
      const move = `translate(${round((this.width * (1 - scale)) / 2)} ${round(this.margin - top * scale)})${scale < 1 ? ` scale(${scale.toFixed(4)})` : ''}`;
      const number = showPageNumbers && pages.length > 1
        ? text(this.width / 2, pageHeight - foot / 2 + 4, `${i + 1} / ${pages.length}`, { size: 11, anchor: 'middle', color: this.ink }) : '';
      return this.document(round(pageHeight), el('g', { transform: move }, this.out.slice(from, to).join('\n')) + number);
    });
    const { top, bottom, breaks } = pages.at(-1)!;
    const unused = breaks.reduce((sum, b) => sum + b.unused, 0);
    return { pages: drawn, lastPage: (bottom - top - unused) / room };
  }

  private paginate(room: number) {
    const end = { from: this.out.length, top: this.y, gap: 0 };
    const pages: { from: number; to: number; top: number; bottom: number; breaks: Break[] }[] = [];
    let group: Break[] = [];
    this.breaks.forEach((b, i) => {
      group.push(b);
      const next = this.breaks[i + 1];
      if (b.heading && next) return;
      const { from: to, top, gap } = next ?? end;
      const bottom = top - gap;
      const page = pages.at(-1);
      if (page && bottom - page.top <= room) {
        page.breaks.push(...group);
        Object.assign(page, { to, bottom });
      } else pages.push({ from: group[0]!.from, to, top: group[0]!.top, bottom, breaks: group });
      group = [];
    });
    return pages.length ? pages : [{ from: 0, to: end.from, top: this.margin, bottom: Math.max(end.top, this.margin + 1), breaks: [] }];
  }

  private breakable({ heading = false, text = false, gap = 0, unused = 0 } = {}) {
    this.y += gap;
    this.breaks.push({ from: this.out.length, top: this.y, gap, unused, heading, text });
  }

  private strips(strips: Strip[]) {
    for (const { svg, height, gap, unused } of strips) {
      this.breakable({ gap, unused });
      this.out.push(svg);
      this.y += height;
    }
  }

  private document(height: number, content: string): string {
    const background = this.options.background
      ? el('rect', { width: this.width, height, fill: this.options.background }) : '';
    return el('svg', {
      xmlns: 'http://www.w3.org/2000/svg', width: round(this.width * this.scale), height: round(height * this.scale), viewBox: `0 0 ${round(this.width)} ${height}`
    }, this.fontFace() + background + content);
  }

  private shakuhachi(showHeader: boolean) {
    const school = this.options.school ?? this.school;
    const setup = [this.score.header.settings.flute, SCHOOLS[school]].filter(Boolean).join('　');
    this.strips(new ShakuhachiView(this.score, school, this.ink, this.accent)
      .draw(this.margin, this.y, this.inner, Math.max(160, this.options.columnHeight ?? 520), showHeader ? setup : undefined));
    for (const block of this.score.blocks) if (block.kind === 'text') this.paragraph(block.text, 12, false);
  }

  private jianziOnly(vertical: boolean, showHeader: boolean) {
    const jianzi = new JianziView(this.ink, this.accent, this.jianziOutlines);
    if (vertical) {
      this.strips(jianzi.columns(
        this.score, this.margin, this.y, this.inner, Math.max(160, this.options.columnHeight ?? 520), showHeader
      ));
    } else if (showHeader) this.header(this.score.header, false);
    for (const block of this.score.blocks) {
      if (block.kind === 'text') this.paragraph(block.text, 12, false);
      else if (vertical) continue;
      else if (block.kind !== 'music') this.paragraph(block.text, 15, true);
      else this.strips(jianzi.rows(block, this.margin, this.y, this.inner));
    }
  }

  private jianpu(showHeader: boolean) {
    if (showHeader) this.header(this.score.header);
    if (new Set(this.score.blocks.map(b => (b.kind === 'music' ? b.voice : undefined)).filter(Boolean)).size > 1) return this.together();
    let previousVoice: string | undefined;
    for (const block of this.score.blocks) {
      if (block.kind === 'music') {
        const name = this.score.voices.find(v => v.id === block.voice)?.name;
        if (name && this.score.voices.length > 1 && block.voice !== previousVoice) this.paragraph(name, 12, false, true);
        previousVoice = block.voice;
        this.musicLine(block);
      } else this.paragraph(block.text, block.kind === 'section' ? 15 : 12, block.kind === 'section');
    }
  }

  private get school() {
    return schoolOf(this.score.header.settings.school);
  }

  private get jianziOutlines(): JianziFont | undefined {
    const font = this.options.jianziFont;
    return typeof font === 'string' ? undefined : font;
  }

  private fontFace(): string {
    const url = this.options.jianziFont;
    const alone = (this.options.view ?? 'jianpu') !== 'jianpu';
    const used = (alone || this.options.showJianzi !== false) && hasJianzi(this.score);
    if (typeof url !== 'string' || !url || !used) return '';
    const safe = url.replace(/["\\\s<>&]/g, c => (c === '&' ? '&amp;' : encodeURIComponent(c)));
    return el('style', {}, `@font-face{font-family:JianZiPu;src:url("${safe}")}`);
  }

  private indexEvents() {
    const counts = new Map<string, number>();
    const tied = new Map<string, number>();
    for (const block of this.score.blocks) {
      if (block.kind !== 'music') continue;
      const { voice } = block;
      for (const item of block.measures.flatMap(m => m.items)) {
        if (item.kind === 'change') continue;
        const index = counts.get(voice) ?? 0;
        counts.set(voice, index + 1);
        this.order.set(item.id, { voice, index });
        if (item.kind !== 'note') continue;
        const from = tied.get(voice);
        if (from !== undefined) this.ties.push({ voice, from, to: index });
        if (item.tie) tied.set(voice, index);
        else tied.delete(voice);
      }
    }
  }

  // ---- Header and text ----

  private paragraph(value: string, size: number, bold: boolean, heading = bold) {
    let gap = this.y > this.margin ? 8 : 0;
    for (const part of wrapText(value, size, this.inner)) {
      this.breakable({ heading, text: true, gap });
      gap = 0;
      this.y += size * 1.5;
      this.out.push(text(this.margin, this.y, part, { size, bold, color: this.ink }));
    }
    this.y += 8;
  }

  private header(h: Header, withPitchAndMeter = true) {
    this.breakable({ heading: true });
    const centre = this.width / 2;
    const lines: [string, number, boolean][] = [];
    if (h.title) lines.push([h.title, 26, true]);
    for (const s of h.subtitles) lines.push([s, 14, false]);
    for (const [value, size, bold] of lines) {
      for (const part of wrapText(value, size, this.inner)) {
        this.y += size * 1.35;
        this.out.push(text(centre, this.y, part, { size, bold, anchor: 'middle', color: this.ink }));
      }
    }
    this.y += 34;

    let x = this.margin;
    const add = (width: number, svg: string) => {
      this.out.push(svg);
      x += width + 12;
    };
    if (withPitchAndMeter) {
      const key = keyLabel(h.key);
      add(key.width, place(key, x, this.y - key.height * 0.86, this.ink));
    }
    if (h.meter && withPitchAndMeter) {
      const { width, svg } = this.meter(h.meter, x, this.y - 6);
      add(width, svg);
    }
    const setup = this.setup(h.settings);
    if (setup) add(textWidth(setup, 13), text(x, this.y, setup, { size: 13, color: this.ink }));
    const tempo = withPitchAndMeter || !h.tempo ? h.tempo : h.tempo.text ? { text: h.tempo.text } : undefined;
    if (tempo) {
      const g = tempoGlyph(tempo);
      add(g.width, place(g, x, this.y - g.height + 2, this.ink));
    }

    const credits = [...h.composers, ...(h.arranger ? [h.arranger] : [])];
    // Drop below the left-hand side if the two would collide.
    if (credits.length && x + Math.max(...credits.map(c => textWidth(c, 13))) > this.width - this.margin) this.y += 20;
    credits.forEach((c, i) => {
      if (i) this.y += 18;
      this.out.push(text(this.width - this.margin, this.y, c, { size: 13, anchor: 'end', color: this.ink }));
    });
    this.y += 20;
  }

  private setup(s: Record<string, string>): string {
    const names: Record<string, string> = { erhu: '二胡', pipa: '琵琶', guzheng: '古筝', dizi: '笛子', xiao: '洞箫', guqin: '古琴', shakuhachi: '尺八' };
    const instrument = s.instrument && (names[s.instrument.toLowerCase()] ?? s.instrument);
    const strings = s.strings && (/^\d-\d$/.test(s.strings) ? `${s.strings}弦` : s.strings);
    const school = isShakuhachi(s.instrument) && s.school ? SCHOOLS[this.school] : undefined;
    return [instrument, strings, s.flute, s.fingering, school].filter(Boolean).join(' · ');
  }

  private meter(meter: Meter | 'free', x: number, middle: number): { width: number; svg: string } {
    if (meter === 'free') return { width: 26, svg: text(x, middle + 5, '散板', { size: 13, color: this.ink }) };
    const [top, bottom] = [String(meter.numerator), String(meter.denominator)];
    const width = Math.max(top.length, bottom.length) * 8 + 4;
    const style = { size: 14, bold: true, anchor: 'middle', font: DIGIT_FONT, color: this.ink } as const;
    return {
      width,
      svg: text(x + width / 2, middle - 3, top, style) + line(x, middle, x + width, middle, 1.2, this.ink) +
        text(x + width / 2, middle + 13, bottom, style)
    };
  }

  // ---- Breaking lines into systems ----

  private musicLine(block: MusicLine) {
    const markings = this.options.showMarkings !== false;
    const lyrics = this.options.showLyrics !== false;
    const measures = block.measures.map(m => m.items.map(item => this.item(item, m, markings, lyrics)));
    let from = 0;
    while (from < measures.length) {
      let to = from + 1;
      let placed = this.place(block, measures, from, to);
      while (to < measures.length) {
        const wider = this.place(block, measures, from, to + 1);
        if (wider.width > this.inner) break;
        placed = wider;
        to++;
      }
      this.system(block, placed.items, placed.width, from > 0 && to === measures.length);
      from = to;
    }
  }

  /** Several voices, one above the other in each system. */
  private together() {
    const { voices, parts } = lineUp(this.score);
    const markings = this.options.showMarkings !== false;
    const lyrics = this.options.showLyrics !== false;
    const names = voices.map(v => (v.name ? wrapText(v.name, 12, 96) : []));
    const nameWidth = Math.max(0, ...names.flat().map(n => textWidth(n, 12)));
    let shown = '';
    for (const part of parts) {
      if (part.kind !== 'bars') {
        this.paragraph(part.text, part.kind === 'section' ? 15 : 12, part.kind === 'section');
        continue;
      }
      const { bars } = part;
      let from = 0;
      while (from < bars.length) {
        // Voices that have nothing here are left out of the system.
        const present = (to: number) => {
          const used = voices.flatMap((_, v) => (bars.slice(from, to).some(b => b.measures[v]!.items.length) ? [v] : []));
          return used.length ? used : [0];
        };
        const attempt = (to: number) => {
          const used = present(to);
          const indent = BRACKET_ROOM + (nameWidth && used.join() !== shown ? nameWidth + 8 : 0);
          return { to, used, indent, ...this.placeTogether(bars.slice(from, to), used, markings, lyrics) };
        };
        let fit = attempt(from + 1);
        while (fit.to < bars.length) {
          const wider = attempt(fit.to + 1);
          if (wider.width > this.inner - wider.indent) break;
          fit = wider;
        }
        const { used, indent, columns, width, to } = fit;
        const room = this.inner - indent;
        const right = this.spread(columns, columns.map(c => c.stretch), width, from > 0 && to === bars.length, room);
        const number = bars[from]!.measures[0]!.number;
        let top = 0;
        let y = 0;
        let svg = '';
        const origins: number[] = [];
        const drawn = used.map((v, i) => {
          const items = columns.flatMap(c => (c.items[i] ? [{ ...c.items[i]!, x: c.x }] : []));
          return this.voice(voices[v]!, items, right, i === 0 && number > 1 ? number : undefined, true);
        });
        drawn.forEach((d, i) => {
          if (i) y += drawn[i - 1]!.bottom + VOICE_GAP - d.top;
          else top = d.top;
          origins.push(y);
          svg += el('g', { class: 'mj-voice', transform: i ? `translate(0 ${round(y)})` : undefined }, d.svg);
        });
        const twoHanded = isTwoHanded(this.score.header.settings.instrument);
        used.slice(1).forEach((_, i) => {
          // Lines through all parts would cut through lyrics; the two hands of a guzheng have their own as well.
          if (twoHanded || (lyrics && voices[used[i]!]!.verses)) return;
          for (const c of columns) if (c.bar) svg += this.barline(c.bar, c.x, origins[i]! + BAR_BOTTOM, origins[i + 1]! + BAR_TOP);
        });
        const last = origins.at(-1)!;
        if (used.length > 1) svg += bracket(-BRACKET_ROOM + 3, BAR_TOP - 3, last + BAR_BOTTOM + 3, this.ink);
        if (indent > BRACKET_ROOM) {
          used.forEach((v, i) => names[v]!.forEach((n, l) => {
            svg += text(-BRACKET_ROOM - 4, origins[i]! + 5 + (l - (names[v]!.length - 1) / 2) * 15, n, { size: 12, anchor: 'end', color: this.ink });
          }));
        }
        shown = used.join();
        this.putSystem(svg, top, last + drawn.at(-1)!.bottom, Math.min(1, room / width), indent);
        from = to;
      }
    }
  }

  /** Notes that sound together share a column, which is as far from the last one as the fullest voice needs. */
  private placeTogether(bars: Bar[], used: number[], markings: boolean, lyrics: boolean) {
    const columns: (Column & { x: number; items: (Item | undefined)[] })[] = [];
    const ends = used.map((): Partial<Record<Lane, number>> => ({}));
    const previous: (Item | undefined)[] = used.map(() => undefined);
    let last: (typeof columns)[number] | undefined;
    bars.forEach((bar, b) => {
      const after = bars[b + 1];
      const list: Column[] = [
        ...(b === 0 && bar.start ? [{ stretch: 0, bar: { start: bar.start } }] : []), ...bar.columns,
        ...(bar.end || after?.start ? [{ stretch: 0, bar: { end: bar.end, start: after?.start } }] : [])
      ];
      for (const column of list) {
        const items = used.map(v => {
          const measure = bar.measures[v]!;
          if (column.bar) return barItem(measure, column.bar);
          const source = column.sources?.[v];
          return source && this.item(source, measure, markings, lyrics);
        });
        let x = last ? last.x + (last.sources && column.sources ? 5 : 0) : 0;
        items.forEach((item, i) => {
          if (!item) return;
          const joined = item.beam !== undefined && item.beam === previous[i]?.beam;
          for (const [lane, [left]] of Object.entries(item.lanes) as [Lane, Extent][]) {
            const end = ends[i]![lane];
            x = Math.max(x, end === undefined ? left : end + (joined && lane === 'note' ? BEAM_GAP : GAPS[lane]) + left);
          }
        });
        // Beamed notes stay close together unless another voice moves on without a beam.
        if (last) {
          const moving = items.flatMap((item, i) => (item?.event && last!.items[i]?.event ? [[item, last!.items[i]!] as const] : []));
          if (moving.length && moving.every(([a, z]) => a.beam !== undefined && a.beam === z.beam)) last.stretch *= 0.3;
        }
        items.forEach((item, i) => {
          if (!item) return;
          for (const [lane, [, right]] of Object.entries(item.lanes) as [Lane, Extent][]) ends[i]![lane] = x + right;
          previous[i] = item;
        });
        columns.push(last = { ...column, x, items });
      }
    });
    return { columns, width: Math.max(1, ...ends.flatMap(e => Object.values(e))) };
  }

  /** Puts items as close together as their lanes allow. */
  private place(block: MusicLine, measures: Item[][], from: number, to: number) {
    const sequence: Item[] = [];
    const first = block.measures[from]!;
    if (first.startBarline && first.startBarline !== '|') sequence.push(barItem(first, { start: first.startBarline }));
    for (let i = from; i < to; i++) {
      const m = block.measures[i]!;
      sequence.push(...measures[i]!);
      const next = i + 1 < to ? block.measures[i + 1]! : undefined;
      const start = next?.startBarline === '|' ? undefined : next?.startBarline;
      if (m.endBarline || start) sequence.push(barItem(m, { end: m.endBarline, start }));
    }

    const ends: Partial<Record<Lane, number>> = {};
    let previous: Item | undefined;
    const items: Placed[] = sequence.map(item => {
      let x = 0;
      for (const [lane, [left]] of Object.entries(item.lanes) as [Lane, Extent][]) {
        const end = ends[lane];
        const beamed = lane === 'note' && item.beam !== undefined && item.beam === previous?.beam;
        x = Math.max(x, end === undefined ? left : end + (beamed ? BEAM_GAP : GAPS[lane]) + left);
      }
      for (const [lane, [, right]] of Object.entries(item.lanes) as [Lane, Extent][]) ends[lane] = x + right;
      previous = item;
      return { ...item, x };
    });
    return { items, width: Math.max(1, ...Object.values(ends)) };
  }

  private item(source: Playable | Change, measure: Measure, markings: boolean, lyrics: boolean): Item {
    if (source.kind === 'change') {
      const lanes: Item['lanes'] = {};
      const above = changeLabel(source);
      if (above) lanes.mark = [0, above.width];
      if (source.meter) lanes.note = [0, this.meter(source.meter, 0, 0).width];
      return { lanes, stretch: 0, change: source, measure };
    }
    const lanes: Item['lanes'] = { note: noteExtent(source, markings, this.context) };
    if (markings) {
      const marks = this.stack(source);
      if (marks.length) lanes.mark = half(Math.max(...marks.map(g => g.width)));
      const low = this.below(source);
      if (low.length) lanes.low = half(Math.max(...low.map(g => g.width)));
    }
    if (lyrics && source.kind === 'note') {
      const extents = source.lyrics.flatMap(l => (l ? [lyricExtent(l)] : []));
      if (extents.length) lanes.lyric = [Math.max(...extents.map(e => e[0])), Math.max(...extents.map(e => e[1]))];
    }
    if (this.options.showJianzi !== false && source.kind === 'note' && source.jianzi) lanes.jianzi = jianziGlyphs(source.jianzi).extent;
    if (this.options.showJianzi !== false && source.kind === 'note' && source.shakuhachi) lanes.jianzi = shakuhachiGlyphs(source.shakuhachi, this.school).extent;
    const beam = source.kind === 'note' ? source.beam : undefined;
    return { lanes, stretch: Math.sqrt(toNumber(source.duration)), beam, event: source, measure };
  }

  /** Markings above the note, nearest first. */
  private stack(event: Playable): Glyph[] {
    const above = event.decorations.filter(d => d.category !== 'dynamic' && !isLeft(d) && d.name !== 'fermata');
    above.sort((a, b) => STACK_ORDER.indexOf(a.category) - STACK_ORDER.indexOf(b.category));
    const fermata = event.decorations.filter(d => d.name === 'fermata');
    return [
      ...[...above, ...fermata].map(d => decorationGlyph(d, this.context)),
      ...event.annotations.filter(a => a.placement === 'above').map(a => label(a.text, { size: 12 }))
    ];
  }

  private dynamic(event: Playable): Glyph | undefined {
    const names = event.decorations.filter(d => d.category === 'dynamic').map(d => TEXT_DYNAMICS[d.name] ?? d.name);
    return names.length ? label(names.join(' '), { size: 14, italic: true, bold: !TEXT_DYNAMICS[names[0]!] }) : undefined;
  }

  private below(event: Playable): Glyph[] {
    const dynamic = this.dynamic(event);
    return [
      ...(dynamic ? [dynamic] : []),
      ...event.annotations.filter(a => a.placement === 'below').map(a => label(a.text, { size: 12 }))
    ];
  }

  // ---- Drawing one system ----

  private system(block: MusicLine, items: Placed[], natural: number, isRemainder: boolean) {
    // Beamed notes stay close together so that the beats stand out.
    const stretches = items.map((item, i) => item.stretch * (item.beam !== undefined && item.beam === items[i + 1]?.beam ? 0.3 : 1));
    const right = this.spread(items, stretches, natural, isRemainder, this.inner);
    const { svg, top, bottom } = this.voice({ id: block.voice, verses: block.verses }, items, right, items[0]?.measure.number);
    this.putSystem(svg, top, bottom, Math.min(1, this.inner / natural));
  }

  /** Shares out the spare width. Returns the right edge. */
  private spread(items: { x: number }[], stretches: number[], natural: number, isRemainder: boolean, room: number): number {
    // Lines fill the page, but a few leftover notes would look odd stretched right across it.
    const right = Math.max(natural, Math.min(room, natural * (isRemainder ? 1.9 : 3.5)));
    const totalStretch = stretches.reduce((sum, s) => sum + s, 0);
    if (totalStretch > 0) {
      const unit = (right - natural) / totalStretch;
      let shift = 0;
      items.forEach((item, i) => {
        item.x += shift;
        shift += unit * stretches[i]!;
      });
    }
    return right;
  }

  private putSystem(svg: string, top: number, bottom: number, scale: number, indent = 0) {
    this.breakable({ gap: 18 });
    const originY = this.y - top * scale;
    const transform = `translate(${round(this.margin + indent)} ${round(originY)})${scale < 1 ? ` scale(${scale.toFixed(4)})` : ''}`;
    this.out.push(el('g', { class: 'mj-system', transform }, svg));
    this.y = originY + bottom * scale + 10;
  }

  /** One voice of a system, around the middle of its digits. */
  private voice(voice: { id: string; verses: number }, items: Placed[], right: number, number: number | undefined, numberAbove = false) {
    const markings = this.options.showMarkings !== false;
    const sky = new Skyline();
    const out: string[] = [];
    const bodies = new Map<string, string>();
    const events = items.filter((i): i is Placed & { event: Playable } => i.event !== undefined);
    let bottom = BAR_BOTTOM;

    for (const item of items) {
      if (item.bar) out.push(this.barline(item.bar, item.x));
      if (item.change?.meter) out.push(this.meter(item.change.meter, item.x, 0).svg);
      if (item.event) {
        const drawn = this.event(item.event, item.x, markings, sky);
        bodies.set(item.event.id, drawn.svg);
        bottom = Math.max(bottom, drawn.bottom);
      }
    }
    out.push(this.beams(events));

    // Curves and brackets sit closest to the notes, then markings, then bar-level signs.
    const xs = new Map(events.map(i => [this.order.get(i.event.id)!.index, i.x]));
    const indices = [...xs.keys()];
    const [low, high] = [Math.min(...indices), Math.max(...indices)];
    /** Visible part of a span, running to the edge where it continues on another system. */
    const clip = (s: Span) => s.to < low || s.from > high || !events.length ? undefined : {
      x1: s.from < low ? -14 : xs.get(s.from)!, x2: s.to > high ? right : xs.get(s.to)!, open: s.from < low, continues: s.to > high
    };
    const span = (s: { start: string; end: string }) => {
      const from = this.order.get(s.start)!;
      return from.voice === voice.id ? clip({ from: from.index, to: this.order.get(s.end)!.index }) : undefined;
    };

    for (const tie of this.ties) {
      const c = tie.voice === voice.id ? clip(tie) : undefined;
      if (c) out.push(this.arc(c.x1, c.x2, sky, c.open));
    }
    for (const t of this.score.tuplets) {
      const c = span(t);
      if (c) out.push(this.tuplet(c.x1, c.x2, t.number, sky));
    }
    for (const s of [...this.score.slurs].sort((a, b) => a.tier - b.tier)) {
      const c = span(s);
      if (c) out.push(this.arc(c.x1, c.x2, sky, c.open));
    }

    if (markings) {
      for (const { event, x } of events) {
        const stack = this.stack(event);
        if (!stack.length) continue;
        const w = Math.max(...stack.map(g => g.width)) / 2;
        let y = sky.top(x - w, x + w) - 3;
        for (const g of stack) {
          y -= g.height;
          bodies.set(event.id, bodies.get(event.id)! + place(g, x - g.width / 2, y, this.accent));
          y -= 2.5;
        }
        sky.add(x - w, x + w, y);
      }
    }
    this.barSigns(items, right, sky, out);

    // Rows below the notes.
    if (markings) {
      const hairpins = this.score.hairpins.flatMap(h => {
        const c = span(h);
        return c ? [{ ...c, type: h.type, h }] : [];
      });
      const dynamics = events.map(i => ({ ...i, glyph: this.dynamic(i.event) }));
      if (hairpins.length || dynamics.some(d => d.glyph)) {
        const middle = bottom + 11;
        for (const { event, x, glyph } of dynamics) {
          if (glyph) bodies.set(event.id, bodies.get(event.id)! + place(glyph, x - glyph.width / 2, middle - 8, this.ink));
        }
        for (const { x1, x2, h, open, continues, type } of hairpins) {
          const clear = (id: string) => (dynamics.find(d => d.event.id === id)?.glyph?.width ?? 8) / 2 + 3;
          const a = open ? x1 : h.start === h.end ? x1 - 14 : x1 + (dynamics.find(d => d.event.id === h.start)?.glyph ? clear(h.start) : -6);
          const b = continues ? x2 : h.start === h.end ? x2 + 14 : x2 - (dynamics.find(d => d.event.id === h.end)?.glyph ? clear(h.end) : -6);
          const [wa, wb] = type === 'crescendo' ? [open ? 2 : 0, 4.5] : [4.5, continues ? 2 : 0];
          out.push(line(a, middle - wa, b, middle - wb, 1.1, this.ink), line(a, middle + wa, b, middle + wb, 1.1, this.ink));
        }
        bottom = middle + 7;
      }
      let deepest = bottom;
      for (const { event, x } of events) {
        let y = bottom + 3;
        for (const a of event.annotations.filter(n => n.placement === 'below')) {
          const g = label(a.text, { size: 12 });
          bodies.set(event.id, bodies.get(event.id)! + place(g, x - g.width / 2, y, this.accent));
          y += 15;
          deepest = Math.max(deepest, y);
        }
      }
      bottom = deepest;
    }
    if (this.options.showJianzi !== false) {
      const row = events.flatMap(({ event, x }) => (event.kind === 'note' && event.jianzi ? [{ event, x, ...jianziGlyphs(event.jianzi) }] : []));
      if (row.length) {
        const baseline = bottom + 4 + Math.max(...row.map(r => r.height));
        for (const { event, x, glyphs } of row) {
          const svg = glyphs.map(g => jianziText(x + g.x, baseline, g.text, g.size, this.ink, this.jianziOutlines)).join('');
          // Without the title, a pointer or screen reader would only find the font's internal codes.
          bodies.set(event.id, bodies.get(event.id)! + el('g', { class: 'mj-jianzi' }, el('title', {}, escapeXml(event.jianzi!.text)) + svg));
        }
        bottom = baseline + JIANZI_SIZE * 0.38;
      }
      const top = bottom + 6;
      for (const { event, x } of events) {
        if (event.kind !== 'note' || !event.shakuhachi) continue;
        const { texts, height } = shakuhachiGlyphs(event.shakuhachi, this.school);
        const svg = texts.map(t => text(round(x + t.x), round(top + t.y), t.text, {
          size: t.size, color: t.accent ? this.accent : this.ink, font: KANA_FONT
        })).join('');
        bodies.set(event.id, bodies.get(event.id)! + el('g', { class: 'mj-fingering' }, el('title', {}, escapeXml(event.shakuhachi.text)) + svg));
        bottom = Math.max(bottom, top + height + 4);
      }
    }
    if (this.options.showLyrics !== false && voice.verses > 0 && events.some(i => i.event.kind === 'note' && i.event.lyrics.length)) {
      out.push(this.lyrics(events, voice.verses, bottom + LYRIC_LINE, bodies));
      bottom += LYRIC_LINE * voice.verses + 4;
    }

    if (this.options.showBarNumbers !== false && number !== undefined && number > 1) {
      const above = sky.top(-2, 16) - 5;
      out.push(text(numberAbove ? 0 : -7, numberAbove ? above : 4, String(number), {
        size: 10, anchor: numberAbove ? undefined : 'end', font: DIGIT_FONT, color: this.ink
      }));
      if (numberAbove) sky.add(-2, 16, above - 9);
    }

    for (const { event, x } of events) {
      out.push(el('g', {
        class: 'mj-event', 'data-id': event.id, 'data-start': event.source.start, 'data-end': event.source.end
      }, el('rect', { x: x - 9, y: -14, width: 18, height: 32, fill: 'none', 'pointer-events': 'all' }) + bodies.get(event.id)!));
    }

    return { svg: out.join(''), top: sky.highest, bottom };
  }

  private event(event: Playable, x: number, markings: boolean, sky: Skyline): { svg: string; bottom: number } {
    const [left, right] = noteExtent(event, false, this.context);
    if (event.kind === 'extension') {
      sky.add(x - left, x + right, -4);
      return { svg: line(x - 6, 0, x + 6, 0, 1.8, this.ink), bottom: BAR_BOTTOM };
    }
    const digit = (value: number | 'x', cy: number) =>
      text(x, cy + HALF_DIGIT, String(value), { size: DIGIT_SIZE, bold: true, anchor: 'middle', font: DIGIT_FONT, color: this.ink });
    let svg = '';
    let bottom = HALF_DIGIT + 3;
    let top = -HALF_DIGIT - 1;
    if (event.underlines) bottom = UNDERLINE_TOP + (event.underlines - 1) * UNDERLINE_GAP + 2;

    if (!event.pitches.length) svg += digit(event.placeholder ? 'x' : 0, 0);
    let cy = 0;
    [...event.pitches].reverse().forEach((pitch, i) => {
      if (i > 0) cy = top - 2 - HALF_DIGIT - Math.max(0, -pitch.octave) * 5;
      svg += digit(pitch.degree, cy);
      top = cy - HALF_DIGIT - 1;
      for (let o = 0; o < pitch.octave; o++) {
        svg += dot(x, top - 2.5, 1.6, this.ink);
        top -= 5;
      }
      for (let o = 0; o < -pitch.octave; o++) {
        // Under the lowest note, octave dots go beneath the duration underlines.
        svg += dot(x, i === 0 ? bottom + 2.5 : cy + HALF_DIGIT + 3 + o * 5, 1.6, this.ink);
        if (i === 0) bottom += 5;
      }
      if (pitch.accidental) {
        const g = accidentalGlyph(pitch.accidental);
        svg += place(g, x - DIGIT_HALF_WIDTH - g.width - 0.5, cy - HALF_DIGIT - 3, this.ink);
      }
    });
    if (event.pitches.length) sky.add(x - DIGIT_HALF_WIDTH, x + DIGIT_HALF_WIDTH, top);
    else sky.add(x - DIGIT_HALF_WIDTH, x + DIGIT_HALF_WIDTH, -HALF_DIGIT - 1);
    for (let d = 0; d < event.dots; d++) svg += dot(x + DIGIT_HALF_WIDTH + 3.5 + d * 5, 1, 1.6, this.ink);

    let edge = x - DIGIT_HALF_WIDTH - accidentalWidth(event);
    if (markings) {
      for (const d of event.decorations.filter(isLeft)) {
        const g = leftGlyph(d, event, this.context);
        edge -= g.width + 1.5;
        svg += place(g, edge, d.name === 'arp' ? HALF_DIGIT - g.height : -g.height / 2, this.accent);
      }
    }
    if (event.graceBefore) {
      const w = graceWidth(event.graceBefore);
      svg += this.grace(event.graceBefore, edge - 3 - w, x - DIGIT_HALF_WIDTH, true, sky);
    }
    if (event.graceAfter) {
      svg += this.grace(event.graceAfter, x + DIGIT_HALF_WIDTH + event.dots * 5 + 3, x + DIGIT_HALF_WIDTH, false, sky);
    }
    return { svg, bottom };
  }

  private grace(group: GraceGroup, x: number, noteEdge: number, before: boolean, sky: Skyline): string {
    const middle = -8;
    let svg = '';
    let cursor = x;
    let top = middle - 5;
    let bottom = middle + 5;
    const centres = group.notes.map(n => {
      if (n.accidental) {
        svg += el('g', { transform: `translate(${round(cursor)} ${middle - 7}) scale(0.65)` }, accidentalGlyph(n.accidental).draw(this.ink));
        cursor += accidentalGlyph(n.accidental).width * 0.65;
      }
      const cx = cursor + 3.75;
      cursor += 7.5;
      svg += text(cx, middle + 4.5, String(n.degree), { size: 12.5, anchor: 'middle', font: DIGIT_FONT, color: this.ink });
      for (let o = 0; o < n.octave; o++) svg += dot(cx, middle - 7.5 - o * 3, 1.1, this.ink);
      if (n.octave > 0) top = Math.min(top, middle - 6 - n.octave * 3);
      const under = middle + 5 + n.underlines * 2.3;
      for (let o = 0; o < -n.octave; o++) svg += dot(cx, under + 1.2 + o * 3, 1.1, this.ink);
      bottom = Math.max(bottom, under + Math.max(0, -n.octave) * 3);
      return cx;
    });
    svg += underlines(group.notes.map((n, i) => ({ x: centres[i]!, right: 3.6, count: n.underlines })), 3.6, middle + 6.5, 2.3, 1, this.ink);
    if (group.slashed) svg += line(x - 1, middle + 7, cursor + 1, middle - 7, 1.1, this.ink);
    const from = (centres[0]! + centres.at(-1)!) / 2;
    const to = before ? noteEdge : noteEdge + 1;
    svg += el('path', {
      d: `M${round(from)} ${round(bottom + 1)}Q${round(from)} ${round(bottom + 6)} ${round(to)} ${round(bottom + 5)}`,
      fill: 'none', stroke: this.ink, 'stroke-width': 0.9
    });
    sky.add(x, cursor, top - 1);
    return svg;
  }

  private beams(events: { event: Playable; x: number }[]): string {
    const groups = new Map<number | string, { x: number; right: number; count: number }[]>();
    for (const { event, x } of events) {
      if (event.kind !== 'note' || !event.underlines) continue;
      const key = event.beam ?? event.id;
      const group = groups.get(key) ?? [];
      group.push({ x, right: DIGIT_HALF_WIDTH + (event.dots ? event.dots * 5 : 0), count: event.underlines });
      groups.set(key, group);
    }
    return [...groups.values()].map(g => underlines(g, DIGIT_HALF_WIDTH, UNDERLINE_TOP, UNDERLINE_GAP, 1.4, this.ink)).join('');
  }

  /** Slur or tie: tapered, touching both ends and clearing whatever is in between. */
  private arc(x1: number, x2: number, sky: Skyline, open: boolean): string {
    const [a, b] = [x1 + 1, x2 - 1];
    const d = b - a;
    if (d < 4) return '';
    let y1 = sky.top(a - 4, a + 4) - 2;
    let y2 = sky.top(b - 4, b + 4) - 2;
    if (open) y1 = y2;
    let rise = Math.min(6 + d * 0.05, 14);
    const chord = (t: number) => y1 + (y2 - y1) * t;
    for (const p of sky.between(a - 3, b + 3)) {
      const t = ((p.x1 + p.x2) / 2 - a) / d;
      if (t > 0.1 && t < 0.9) rise = Math.max(rise, (chord(t) - p.top + 3) / (3 * t * (1 - t)));
    }
    if (rise > 22) {
      // One tall note would make the curve bulge; lift the whole thing instead.
      y1 = y2 = sky.top(a - 4, b + 4) - 2;
      rise = Math.min(6 + d * 0.05, 14);
    }
    for (let i = 0; i < 10; i++) {
      const t = (i + 0.5) / 10;
      sky.add(a + (d * i) / 10, a + (d * (i + 1)) / 10, chord(t) - 3 * t * (1 - t) * rise - 1);
    }
    const [c1, c2] = [a + d / 3, a + (2 * d) / 3];
    const [k1, k2] = [chord(1 / 3) - rise, chord(2 / 3) - rise];
    const p = (x: number, y: number) => `${round(x)} ${round(y)}`;
    return el('path', {
      class: 'mj-slur', fill: this.ink, stroke: this.ink, 'stroke-width': 0.5, 'stroke-linejoin': 'round',
      d: `M${p(a, y1)}C${p(c1, k1)} ${p(c2, k2)} ${p(b, y2)}C${p(c2, k2 + 1.7)} ${p(c1, k1 + 1.7)} ${p(a, y1)}Z`
    });
  }

  private tuplet(x1: number, x2: number, number: number, sky: Skyline): string {
    const [a, b] = [x1 - 5, x2 + 5];
    const y = sky.top(a, b) - 7;
    const middle = (a + b) / 2;
    sky.add(a, b, y - 5);
    const d = `M${round(a)} ${round(y + 4)}V${round(y)}H${round(middle - 6)}M${round(middle + 6)} ${round(y)}H${round(b)}V${round(y + 4)}`;
    return el('path', { d, fill: 'none', stroke: this.ink, 'stroke-width': 1 }) +
      text(middle, y + 4, String(number), { size: 11, italic: true, anchor: 'middle', font: DIGIT_FONT, color: this.ink });
  }

  private lyrics(events: { event: Playable; x: number }[], verses: number, y: number, bodies: Map<string, string>): string {
    let hyphens = '';
    const notes = events.filter((i): i is { event: Note; x: number } => i.event.kind === 'note');
    for (let verse = 0; verse < verses; verse++) {
      const baseline = y + verse * LYRIC_LINE;
      const sung = notes.filter(n => n.event.lyrics[verse]);
      sung.forEach(({ event, x }, i) => {
        const syllable = event.lyrics[verse]!;
        bodies.set(event.id, bodies.get(event.id)! + text(x - lyricExtent(syllable)[0], baseline, syllable.text, { size: LYRIC_SIZE, color: this.ink }));
        const next = sung[i + 1];
        if (syllable.hyphen && next) {
          const a = x + textWidth(syllable.text, LYRIC_SIZE) / 2;
          const b = next.x - lyricExtent(next.event.lyrics[verse]!)[0];
          hyphens += line((a + b) / 2 - 2.5, baseline - 5, (a + b) / 2 + 2.5, baseline - 5, 1.1, this.ink);
        }
      });
    }
    return hyphens;
  }

  /** Endings, navigation marks and key or tempo changes, above everything else. */
  private barSigns(items: Placed[], right: number, sky: Skyline, out: string[]) {
    const measures = [...new Set(items.map(i => i.measure))];
    const edges = new Map<Measure, [number, number]>();
    let x = 0;
    for (const m of measures) {
      const end = items.find(i => i.bar && i.bar.end && i.measure === m)?.x ?? right;
      edges.set(m, [x, end]);
      x = end;
    }
    const above = (g: Glyph, at: number, color: string) => {
      const y = sky.top(at, at + g.width) - g.height - 4;
      sky.add(at, at + g.width, y);
      out.push(place(g, at, y, color));
    };

    for (const { change, x: at } of items) {
      const g = change && changeLabel(change);
      if (g) above(g, at, this.ink);
    }
    measures.forEach((m, i) => {
      const last = measures.slice(i).findIndex((n, j) => (n.endBarline && n.endBarline !== '|') || measures[i + j + 1]?.volta !== undefined);
      if (m.volta === undefined) return;
      const closing = last === -1 ? undefined : measures[i + last];
      const [a, b] = [edges.get(m)![0] + 3, closing ? edges.get(closing)![1] - 2 : right];
      const y = sky.top(a, b) - 16;
      sky.add(a, b, y - 1);
      out.push(el('path', {
        d: `M${round(a)} ${round(y + 12)}V${round(y)}H${round(b)}${closing && closing.endBarline !== '|' ? `V${round(y + 12)}` : ''}`,
        fill: 'none', stroke: this.ink, 'stroke-width': 1.1
      }), text(a + 4, y + 11, `${m.volta}.`, { size: 11, font: DIGIT_FONT, color: this.ink }));
    });
    for (const m of measures) {
      const [a, b] = edges.get(m)!;
      m.startMarks.forEach(k => above(navigationGlyph(k), a + 2, this.ink));
      m.endMarks.forEach(k => {
        const g = navigationGlyph(k);
        above(g, Math.max(0, b - g.width), this.ink);
      });
    }
  }

  private barline({ end, start }: { end?: EndBarline; start?: StartBarline }, x: number, top = BAR_TOP, bottom = BAR_BOTTOM): string {
    const thin = (at: number) => line(at, top, at, bottom, 1.2, this.ink);
    const thick = (at: number) => line(at, top, at, bottom, 3, this.ink);
    // Between the voices there are only lines.
    const dots = (at: number) => top !== BAR_TOP ? '' : dot(at, -3, 1.6, this.ink) + dot(at, 6, 1.6, this.ink);
    const opens = start === '|:';
    if (end === ':|' && opens) return dots(x - 9) + thin(x - 4) + thick(x) + thin(x + 4) + dots(x + 9);
    if (end === ':|') return dots(x - 9) + thin(x - 4) + thick(x);
    if (opens) return thick(x) + thin(x + 4) + dots(x + 9);
    if (end === '|]') return thin(x - 4) + thick(x);
    if (end === '||' || start === '||') return thin(x - 3) + thin(x);
    return thin(x);
  }
}

// ---- Measurements ----

const half = (width: number): Extent => [width / 2, width / 2];
const isLeft = (d: Decoration) => LEFT_OF_NOTE.has(d.name) || d.name === 'arp';

/** Centres a syllable on its note, letting quotes and punctuation hang over the sides. */
function lyricExtent({ text: value, hyphen }: Syllable): Extent {
  const before = value.match(/^[《〈「『（“‘(]*/)![0];
  const after = value.slice(before.length).match(/[，。、！？；：》〉」』）”’…,.!?;:)]*$/)![0];
  const core = textWidth(value.slice(before.length, value.length - after.length), LYRIC_SIZE) / 2;
  return [core + textWidth(before, LYRIC_SIZE), core + textWidth(after, LYRIC_SIZE) + (hyphen ? 6 : 0)];
}

function barItem(measure: Measure, bar: NonNullable<Item['bar']>): Item {
  const left = !bar.end ? 1.5 : bar.end === ':|' ? 11 : bar.end === '|' && bar.start !== '||' ? 1 : 5;
  const extent: Extent = [left, bar.start === '|:' ? 11 : 1.5];
  return { lanes: { note: extent, mark: [0, 0], jianzi: [0, 0], lyric: [0, 0] }, stretch: 0, bar, measure };
}

const accidentalWidth = (n: Note) =>
  Math.max(0, ...n.pitches.map(p => (p.accidental ? accidentalGlyph(p.accidental).width + 0.5 : 0)));

const graceWidth = (g: GraceGroup) =>
  g.notes.reduce((w, n) => w + 7.5 + (n.accidental ? accidentalGlyph(n.accidental).width * 0.65 : 0), 0);

function leftGlyph(d: Decoration, event: Playable, context: GlyphContext): Glyph {
  if (d.name !== 'arp') return decorationGlyph(d, context);
  return arpeggio(Math.max(20, event.kind === 'note' ? event.pitches.length * 19 : 0));
}

/** Space taken by a note and everything attached to its sides. */
function noteExtent(event: Playable, markings: boolean, context: GlyphContext): Extent {
  if (event.kind === 'extension') return [DIGIT_HALF_WIDTH, DIGIT_HALF_WIDTH];
  let left = DIGIT_HALF_WIDTH + accidentalWidth(event);
  let right = DIGIT_HALF_WIDTH + event.dots * 5;
  if (markings) for (const d of event.decorations.filter(isLeft)) left += leftGlyph(d, event, context).width + 1.5;
  if (event.graceBefore) left += graceWidth(event.graceBefore) + 3;
  if (event.graceAfter) right += graceWidth(event.graceAfter) + 3;
  return [left, right];
}

/** Each underline level joins neighbouring notes that are at least that short. */
function underlines(
  notes: { x: number; right: number; count: number }[], left: number, top: number, gap: number, width: number, color: string
): string {
  let svg = '';
  const deepest = Math.max(0, ...notes.map(n => n.count));
  for (let level = 0; level < deepest; level++) {
    const y = top + level * gap;
    let start: number | undefined;
    notes.forEach((n, i) => {
      if (n.count <= level) return;
      start ??= n.x - left;
      const next = notes[i + 1];
      if (!next || next.count <= level) {
        svg += line(start, y, n.x + n.right, y, width, color);
        start = undefined;
      }
    });
  }
  return svg;
}

function keyLabel(key: string): Glyph {
  const accidental = key[1] as '#' | 'b' | undefined;
  const base = label('1=', { size: 17, bold: true, font: DIGIT_FONT });
  const letter = label(key[0]!, { size: 17, bold: true, font: DIGIT_FONT });
  const sign = accidental ? accidentalGlyph(accidental) : undefined;
  const offset = 21;
  const signWidth = sign ? sign.width + 1 : 0;
  return {
    width: offset + signWidth + letter.width, height: 17,
    draw: c => base.draw(c) + (sign ? place(sign, offset, -1, c) : '') + place(letter, offset + signWidth, 0, c)
  };
}

function tempoGlyph(t: Tempo): Glyph {
  const words = t.text ? label(t.text, { size: 13 }) : undefined;
  const beat = t.beat && beatGlyph(t.beat[0], t.beat[1]);
  const prefix = t.beat && !beat ? `${t.beat[0]}/${t.beat[1]} ` : '';
  const number = t.bpm ? label(`${prefix}= ${t.bpm}`, { size: 13 }) : undefined;
  const beatX = words ? words.width + 8 : 0;
  const numberX = beatX + (beat ? beat.width + 4 : 0);
  return {
    width: number ? numberX + number.width : words?.width ?? 0, height: 16,
    draw: c => (words ? place(words, 0, 3, c) : '') + (beat && number ? place(beat, beatX, 0, c) : '') + (number ? place(number, numberX, 3, c) : '')
  };
}

/** Key and tempo changes print above the music; meter changes sit between the notes. */
function changeLabel(c: Change): Glyph | undefined {
  return c.key ? keyLabel(c.key) : c.tempo ? tempoGlyph(c.tempo) : undefined;
}
