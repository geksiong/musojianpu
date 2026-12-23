import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parse, render, renderPages, type PageOptions } from '../src/index.js';

const ids = (svg: string) => [...svg.matchAll(/class="mj-event" data-id="(\w+)"/g)].map(m => m[1]);
const example = (name: string) => {
  const text = readFileSync(new URL(`../examples/${name}.jianpu`, import.meta.url), 'utf8');
  const music = text.split('\n').slice(text.split('\n').findIndex(l => /^P:/.test(l)));
  return parse(`${text}\n${Array(6).fill(music.join('\n')).join('\n')}`);
};
const height = (svg: string) => +svg.match(/^<svg[^>]* height="([\d.]+)"/)![1]!;
/** Lowest and highest point of the frames in the vertical views, on the page. */
const frames = (svg: string) => {
  const dy = +svg.match(/<g transform="translate\([-\d.]+ ([-\d.]+)\)">/)![1]!;
  return [...svg.matchAll(/<g class="mj-system"><rect x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)"/g)].map(m => [+m[1]! + dy, +m[1]! + +m[2]! + dy]);
};

describe('renderPages', () => {
  const cases: [string, PageOptions][] = [
    ['jasmine', {}], ['guqin-dual', {}], ['guqin-dual', { view: 'jianzi' }], ['guqin-pure', { view: 'jianzi-vertical' }],
    ['shakuhachi-honkyoku', { view: 'shakuhachi' }], ['shakuhachi-modern', { view: 'shakuhachi', school: 'kinko' }]
  ];
  it.each(cases)('%s %o has every note once, in order, on pages of one size', (name, options) => {
    const score = example(name);
    for (const pageHeight of [undefined, 500]) {
      const pages = renderPages(score, { ...options, pageHeight });
      expect(pages.length).toBeGreaterThan(1);
      expect(pages.flatMap(ids)).toEqual(ids(render(score, options)));
      expect(new Set(pages.map(height)).size).toBe(1);
      pages.forEach((p, i) => {
        expect(p).toContain(`>${i + 1} / ${pages.length}</text>`);
        expect(p).not.toMatch(/NaN|undefined/);
        for (const [top, bottom] of frames(p)) {
          expect(top).toBeGreaterThanOrEqual(31.9);
          expect(bottom).toBeLessThanOrEqual(height(p) - 31.9);
        }
      });
    }
  });
  it('keeps a heading with its music', () => {
    const score = parse('K:C\n' + Array.from({ length: 30 }, (_, i) => `P:Part${i}\n1 2 3 4 |`).join('\n'));
    for (let pageHeight = 300; pageHeight < 420; pageHeight += 7) {
      const pages = renderPages(score, { pageHeight });
      for (const p of pages) expect(p.lastIndexOf('>Part')).toBeLessThan(p.lastIndexOf('mj-system'));
      expect(pages.join('').match(/>Part\d+</g)).toHaveLength(30);
    }
  });
  it('gives a short score one page without a number', () => {
    const pages = renderPages(parse('T:Short\n1 2 3'));
    expect(pages).toHaveLength(1);
    expect(pages[0]).not.toContain('1 / 1');
    expect(height(pages[0]!)).toBeCloseTo(1131.37, 1);
    expect(renderPages(parse(''))).toHaveLength(1);
  });
  it('does not spend a page on a remark under the columns', () => {
    const score = parse('I:instrument guqin\nK:F\n' + 'x x x x |\nq: 散勾一 散勾二 散勾三 散勾四\n'.repeat(66) + 'N:注');
    const pages = renderPages(score, { view: 'jianzi-vertical' });
    expect(pages.at(-1)).toContain('mj-event');
  });
});
