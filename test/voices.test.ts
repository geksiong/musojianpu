import { describe, expect, it } from 'vitest';
import { parse, render, renderPages, type RenderOptions } from '../src/index.js';

const draw = (text: string, options?: RenderOptions) => render(parse(text), options);
const count = (svg: string, what: string | RegExp) => svg.split(what).length - 1;
/** x of each note, per system and voice. */
const positions = (svg: string) => svg.split('class="mj-system"').slice(1).map(system =>
  system.split('class="mj-voice"').slice(1).map(voice => [...voice.matchAll(/class="mj-event"[^>]*><rect x="([-\d.]+)"/g)].map(m => +m[1]!)));
const anonymous = (svg: string) => svg.replace(/ data-[a-z]+="[^"]*"/g, '');

describe('several voices', () => {
  it('lines up notes that sound together', () => {
    const [[top, low]] = positions(draw('[V:1] 1 2 3/4/ 5 | 6 - - - |\n[V:2] 1/2/ 3 4 5/6/ | 1 2 3 4 |')) as [[number[], number[]]];
    const [a, b] = [top!, low!];
    expect([a[0], a[1], a[2], a[4], ...a.slice(5)]).toEqual([b[0], b[2], b[3], b[4], ...b.slice(6)]);
    expect(b[1]).toBeGreaterThan(a[0]!);
    expect(b[1]).toBeLessThan(a[1]!);
  });
  it('lines up triplets with halves', () => {
    const [[a, b]] = positions(draw('[V:1] (3:1/2/3/ 4 |\n[V:2] 1/2/ 3 |')) as [[number[], number[]]];
    expect(a![0]).toBe(b![0]);
    expect(a![1]).toBeLessThan(b![1]!);
    expect(b![1]).toBeLessThan(a![2]!);
    expect(a![3]).toBe(b![2]);
  });
  it('does not mind whether voices are written in turns or one after the other', () => {
    const turns = 'K:C\nP:A\n[V:1] 1 2 |\n[V:2] 3 4 |\nP:B\n[V:1] 5 6 |\n[V:2] 7 1 |';
    const whole = 'K:C\nV:1\nP:A\n1 2 |\nP:B\n5 6 |\nV:2\nP:A\n3 4 |\nP:B\n7 1 |';
    expect(anonymous(draw(whole))).toBe(anonymous(draw(turns)));
    expect(count(draw(whole), '>B</text>')).toBe(1);
  });
  it('shows shared changes, endings and signs once, and different ones each', () => {
    const svg = draw('[V:1] 1 | [K:D] 2 | [1. 3 !D.C.!| \n[V:2] 1 | [K:D] 2 | [1. 3 !D.C.!|');
    expect(count(svg, '>1=<')).toBe(2);
    expect(count(svg, '>1.<')).toBe(1);
    expect(count(draw('[V:1] 1 | [K:D] 2 |\n[V:2] 1 | [K:F] 2 |'), '>1=<')).toBe(3);
  });
  it('joins bar lines, but not through lyrics or between the hands of a guzheng', () => {
    const voices = (v: number, extra = '') => Array.from({ length: v }, (_, i) => `[V:${i + 1}] 1 2 | 3 4 |${extra}`).join('\n');
    const lines = (text: string) => count(draw(text), '<line');
    const joined = lines(voices(2));
    expect(lines(voices(2, '\nw: a b c d'))).toBe(joined - 2);
    expect(lines(`I:instrument guzheng\n${voices(2)}`)).toBe(joined - 2);
  });
  it('names the voices once, and again when others join', () => {
    const text = 'V:1 name="二胡"\nV:2 name="扬琴"\n';
    expect(count(draw(`${text}[V:1] 1 |\n[V:2] 1 |\n[V:1] 2 |\n[V:2] 2 |`), '>二胡<')).toBe(1);
    expect(count(draw(`${text}[V:1] 1 |\n[V:1] 2 |\n[V:2] 0 | 2 |`), '>二胡<')).toBe(1);
    expect(count(draw(`${text}[V:1] 1 | 1 |\n2 |\n[V:2] 0 | 2 |`), '>二胡<')).toBe(2);
  });
  it('keeps every note, also when voices differ in length or split a bar', () => {
    for (const text of ['[V:1] 1 2 | 3 4 | 5 6 |\n[V:2] 1 2 |', '[V:1] 1 2 |\n[V:2] 1 2 | 3 4 |\n5 6 |', 'M:2/4\n[V:1] 1\n2 | 3 4 |\n[V:2] 5 6 | 7 1 |']) {
      const score = parse(text);
      const ids = score.blocks.flatMap(b => (b.kind === 'music' ? b.measures.flatMap(m => m.items.flatMap(i => (i.kind === 'change' ? [] : [i.id]))) : []));
      const drawn = [...render(score).matchAll(/data-id="(\w+)"/g)].map(m => m[1]!);
      expect(drawn.sort()).toEqual(ids.sort());
    }
  });
  it('keeps the voices of a system on one page', () => {
    const score = parse(Array(40).fill('[V:1] 1 2 3 4 |\n[V:2] 5 6 7 1 |').join('\n'));
    const pages = renderPages(score);
    expect(pages.length).toBeGreaterThan(1);
    for (const p of pages) expect(count(p, 'mj-voice')).toBe(2 * count(p, 'mj-system'));
    expect(count(pages.join(''), 'mj-event')).toBe(320);
  });
  it('leaves a single voice as it was', () => expect(draw('V:1 name="二胡"\n1 2 |')).not.toContain('mj-voice'));
});
