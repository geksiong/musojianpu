import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse, render, type RenderOptions } from '../src/index.js';

const draw = (text: string, options?: RenderOptions) => render(parse(text), options);
const count = (svg: string, part: string) => svg.split(part).length - 1;

/** Checks nesting and that every number is finite. */
function expectSound(svg: string) {
  expect(svg).not.toMatch(/NaN|Infinity|undefined/);
  const open: string[] = [];
  for (const [, close, name, selfClosing] of svg.matchAll(/<(\/?)([a-z]+)(?:\s[^<>]*?)?(\/?)>/g)) {
    if (close) expect(open.pop()).toBe(name);
    else if (!selfClosing) open.push(name!);
  }
  expect(open).toEqual([]);
}
/** x positions of the systems' clickable notes, in order. */
const positions = (svg: string) => [...svg.matchAll(/<rect x="([-\d.]+)" y="-14"/g)].map(m => +m[1]!);

describe('render', () => {
  const spec = readFileSync(new URL('../docs/syntax.md', import.meta.url), 'utf8');
  it.each([...spec.matchAll(/```jianpu\n([\s\S]*?)```/g)].map(m => m[1]!))('draws spec example %#', text => expectSound(draw(text)));

  it('draws an empty score', () => expectSound(draw('')));
  it('escapes text', () => {
    const svg = draw('T:<script>&"\n"<b>"1\nw: <i>');
    expectSound(svg);
    expect(svg).not.toMatch(/<(script|b|i)>/);
    expectSound(draw('1', { color: '"/><script>', background: '"' }));
  });
  it('links notes to the source', () => {
    expect(draw("1 #4'/")).toContain(`data-id="n2" data-start="2" data-end="6"`);
  });
  it('wraps long lines into systems within the page', () => {
    const svg = draw('| 1 2 3 4 '.repeat(12) + '|', { width: 400 });
    expect(count(svg, 'class="mj-system"')).toBeGreaterThan(2);
    expect(Math.max(...positions(svg))).toBeLessThan(400 - 64);
  });
  it('shrinks a bar that is wider than the page', () => {
    expect(draw('1 2 3 4 5 6 7 1 2 3 4 5 6 7 1 2 3 4', { width: 240 })).toContain('scale(0.');
  });
  it('keeps notes in order', () => {
    const xs = positions(draw('1/2/ {56}#3 !su!4.. [135] - 0 | b7'));
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
  });
  it('draws a slur in each system it covers', () => {
    expect(count(draw('(1 2 |\n3) 4 |'), 'class="mj-slur"')).toBe(2);
    expect(count(draw('1 2~ |\n2 4 |'), 'class="mj-slur"')).toBe(2);
  });
  it('keeps slurs within their voice', () => {
    expect(count(draw('[V:1] (1 2 |\n[V:2] 3 4 |\n[V:1] 5) 6 |'), 'class="mj-slur"')).toBe(2);
  });
  it('turns markings and lyrics off', () => {
    const text = '!vib,mp!1 !<(!2 !<)!3\nw: 好';
    expect(draw(text)).toContain('#C23E1E');
    const plain = draw(text, { showMarkings: false, showLyrics: false });
    expect(plain).not.toMatch(/#C23E1E|好|mp/);
  });
  it('draws whatever the parser accepts', () => {
    const pieces = ['1', "5'", '3,/', '6//', '-', '0', ' ', ' | ', '|:', ':|', '||', '|]', '\n', '(', ')', '(3:', '[135]', '[1.', '[2.',
      '{56}', '{/#5}', '!<(!', '!<)!', '!>(!', '!>)!', '!arp!', '!su,mp!', 'S', 'O', '!fine!', '~', '"x"', '"_y"', '[K:F#]', '[M:3/8]',
      '[Q:"A" 3/8=60]', '\nw: a-b 好，\n', '\nV:2\n', '\nV:1\n', '\nP:x\n', '#4.', 'bb7..'];
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647);
    for (let i = 0; i < 1500; i++) {
      expectSound(draw(Array.from({ length: 25 }, () => pieces[random() % pieces.length]).join('')));
    }
  });
});
