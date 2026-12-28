/** Lines up several voices by bar number and beat, however the lines are ordered in the source. */
import { add, compare, frac, toNumber, type Fraction } from './fraction.js';
import { line } from './svg.js';
import type { Change, EndBarline, Extension, Measure, NavigationMark, Note, Score, StartBarline } from './types.js';

/** Things at the same moment in all voices, or a bar line. */
export interface Column {
  /** Share of the spare width added after this column. */
  stretch: number;
  /** By voice. */
  sources?: (Note | Extension | Change | undefined)[];
  bar?: { end?: EndBarline; start?: StartBarline };
}

export interface Bar {
  /** By voice; empty where a voice has no such bar. */
  measures: Measure[];
  columns: Column[];
  start?: StartBarline;
  end?: EndBarline;
}

export type Part = { kind: 'section' | 'text'; text: string } | { kind: 'bars'; bars: Bar[] };

export const INSTRUMENT_NAMES: Record<string, string> = { erhu: '二胡', pipa: '琵琶', guzheng: '古筝', dizi: '笛子', xiao: '洞箫', guqin: '古琴', shakuhachi: '尺八' };

export const isTwoHanded = (instrument: string | undefined) => /^(guzheng|古[筝箏])$/i.test(instrument ?? '');

export function lineUp(score: Score): { voices: { id: string; name?: string; verses: number }[]; parts: Part[] } {
  const voices = score.voices.flatMap(({ id, name }) => {
    const lines = score.blocks.flatMap(b => (b.kind === 'music' && b.voice === id ? [b] : []));
    if (!lines.length) return [];
    const measures = new Map<number, Measure>();
    for (const m of lines.flatMap(l => l.measures)) {
      const begun = measures.get(m.number);
      measures.set(m.number, begun ? joinBars(begun, m) : m);
    }
    return [{ id, name, verses: Math.max(...lines.map(l => l.verses)), measures, starts: new Set(lines.map(l => l.measures[0]!.number)) }];
  });
  const last = Math.max(...voices.flatMap(v => [...v.measures.keys()]));
  const texts = textsByBar(score, last + 1);

  const parts: Part[] = [];
  for (let n = 1; n <= last + 1; n++) {
    parts.push(...(texts.get(n) ?? []));
    const given = voices.map(v => v.measures.get(n));
    if (!given.some(Boolean)) continue;
    // The first voice that has this bar decides where lines end.
    const leader = voices.find(v => v.measures.has(n))!;
    const open = parts.at(-1);
    const bar = alignBar(n, given);
    if (open?.kind === 'bars' && !leader.starts.has(n)) open.bars.push(bar);
    else parts.push({ kind: 'bars', bars: [bar] });
  }
  return { voices: voices.map(({ id, name, verses }) => ({ id, name, verses })), parts };
}

/** The two halves of a bar that is split over two lines. */
export const joinBars = (a: Measure, b: Measure): Measure => ({
  ...a, items: [...a.items, ...b.items], endBarline: b.endBarline, volta: a.volta ?? b.volta,
  startMarks: [...a.startMarks, ...b.startMarks], endMarks: [...a.endMarks, ...b.endMarks]
});

/**
 * The bar each heading or remark goes before. A heading belongs to the music after it, a remark to the music before it.
 * Headings repeated for every voice are shown once.
 */
function textsByBar(score: Score, end: number) {
  const texts = new Map<number, { kind: 'section' | 'text'; text: string }[]>();
  let next = 1;
  score.blocks.forEach((block, i) => {
    if (block.kind === 'music') {
      next = block.measures.at(-1)!.number + 1;
      return;
    }
    const { kind, text } = block;
    const following = score.blocks.slice(i).find(b => b.kind === 'music');
    const at = kind === 'text' ? next : following?.kind === 'music' ? following.measures[0]!.number : end;
    const there = texts.get(at) ?? [];
    if (!there.some(t => t.kind === kind && t.text === text)) texts.set(at, [...there, { kind, text }]);
  });
  return texts;
}

function alignBar(number: number, given: (Measure | undefined)[]): Bar {
  const present = given.filter((m): m is Measure => m !== undefined);
  // A repeat sign counts for everyone, even if some voices only have a plain bar line.
  const end = present.find(m => m.endBarline && m.endBarline !== '|')?.endBarline ?? present.find(m => m.endBarline)?.endBarline;
  const start = present.find(m => m.startBarline && m.startBarline !== '|')?.startBarline;

  interface Moment { time: Fraction; order: number; sources: Column['sources'] & {} }
  const moments = new Map<string, Moment>();
  let length = frac(0);
  const seen = new Set<string>();
  const once = (key: string) => !seen.has(key) && Boolean(seen.add(key));

  const measures = given.map((m, v): Measure => {
    if (!m) return { number, endBarline: end, startMarks: [], endMarks: [], items: [], source: present[0]!.source };
    let time = frac(0);
    let changes = 0;
    const signs = new Set<string>();
    const items = m.items.flatMap(item => {
      const at = time;
      let shown = item;
      if (item.kind === 'change') {
        // Everyone has to write key and tempo changes, but they are printed only above the first voice.
        const { key, tempo, ...rest } = item;
        const sign = `${at}:${key}:${JSON.stringify(tempo)}`;
        if ((key || tempo) && seen.has(sign)) {
          if (!rest.meter) return [];
          shown = rest;
        }
        signs.add(sign);
        changes++;
      } else {
        time = add(time, item.duration);
        changes = 0;
      }
      const order = item.kind === 'change' ? changes : Infinity;
      const id = `${at}:${order}`;
      const moment = moments.get(id) ?? { time: at, order, sources: given.map(() => undefined) };
      moment.sources[v] = shown;
      moments.set(id, moment);
      return [shown];
    });
    signs.forEach(s => seen.add(s));
    if (compare(time, length) > 0) length = time;
    const marks = (list: NavigationMark[], side: string) => list.filter(k => once(`${side}:${JSON.stringify(k)}`));
    return {
      ...m, items, endBarline: end, volta: m.volta !== undefined && once(`volta:${m.volta}`) ? m.volta : undefined,
      startMarks: marks(m.startMarks, 'start'), endMarks: marks(m.endMarks, 'end')
    };
  });

  const sorted = [...moments.values()].sort((a, b) => compare(a.time, b.time) || (a.order === b.order ? 0 : a.order - b.order));
  const columns = sorted.map(({ time, order, sources }, i): Column => ({
    sources, stretch: order === Infinity ? Math.sqrt(Math.max(0, toNumber(sorted[i + 1]?.time ?? length) - toNumber(time))) : 0
  }));
  return { measures, columns, start, end };
}

/** Square bracket at the left of the voices it joins. */
export const bracket = (x: number, top: number, bottom: number, color: string) =>
  line(x, top, x, bottom, 2.2, color) + line(x - 1.1, top, x + 6, top, 1.4, color) + line(x - 1.1, bottom, x + 6, bottom, 1.4, color);
