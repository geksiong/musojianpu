import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { beatsOf, countIn, loopRange, type Beat } from '../site/practice.js';
import { parse, playback } from '../src/index.js';

const play = (text: string) => playback(parse(text));
const loop = (text: string, first: number, last: number) => {
  const { bars, duration } = play(text);
  return loopRange(bars, duration, first, last);
};
const show = (beats: Beat[]) => beats.map(b => `${+b.at.toFixed(3)}${b.strong ? '!' : ''}`).join(' ');
const beats = (text: string) => show(beatsOf(play(text).bars));
const lead = (text: string, from = 0) => show(countIn(play(text).bars, from));

describe('loopRange', () => {
  const four = 'M:2/4\nQ:60\n1 2 | 3 4 | 5 6 | 7 1 |]';
  it('takes bars from the first to the last', () => {
    expect(loop(four, 2, 3)).toEqual({ from: 2, to: 6 });
    expect(loop(four, 4, 4)).toEqual({ from: 6, to: 8 });
    expect(loop(four, 1, 9)).toEqual({ from: 0, to: 8 });
  });
  it('goes the shortest way through a repeat', () => {
    const text = 'M:2/4\nQ:60\n|: 1 2 | 3 4 :| 5 6 |]';
    expect(loop(text, 1, 2)).toEqual({ from: 0, to: 4 });
    expect(loop(text, 2, 3)).toEqual({ from: 6, to: 10 });
  });
  it('passes over an ending that is not next to it', () => {
    expect(loop('M:2/4\nQ:60\n|: 1 2 | [1. 3 4 :| [2. 5 6 |]', 1, 3)).toEqual({ from: 4, to: 8 });
  });
  it('is nothing where there are no bars', () => expect(loop(four, 7, 9)).toBeUndefined());
});

describe('beatsOf', () => {
  it('marks the first beat of each bar', () => expect(beats('M:3/4\nQ:60\n1 2 3 | 4 - - |]')).toBe('0! 1 2 3! 4 5'));
  it('counts 6/8 in two and 3/8 in three', () => {
    expect(beats('M:6/8\nQ:60\n1/2/3/ 4/5/6/ |]')).toBe('0! 1.5');
    expect(beats('M:3/8\nQ:60\n1/2/3/ |]')).toBe('0! 0.5 1');
  });
  it('does not stress a pickup', () => expect(beats('M:4/4\nQ:60\n5 | 1 2 3 4 |]')).toBe('0 1! 2 3 4'));
  it('finds the beat after a pickup of half a beat', () => expect(beats('M:2/4\nQ:60\n5/ | 1 2 |]')).toBe('0.5! 1.5'));
  it('waits for a fermata', () => expect(beats('M:2/4\nQ:60\n!fermata!1 2 |]')).toBe('0! 1.75'));
  it('is silent in free time', () => expect(beats('M:free\n1 2 3 |]')).toBe(''));
});

describe('countIn', () => {
  it('counts a bar at the tempo of the place', () => {
    expect(lead('M:4/4\nQ:60\n1 2 3 4 |]')).toBe('-4! -3 -2 -1');
    expect(lead('M:4/4\nQ:60\n1 2 3 4 | [Q:120] 1 2 3 4 |]', 4)).toBe('2! 2.5 3 3.5');
  });
  it('counts two bars if one is too short', () => expect(lead('M:2/4\nQ:60\n1 2 |]')).toBe('-4! -3 -2! -1'));
  it('counts up to a pickup, and to a beat within a bar', () => {
    expect(lead('M:4/4\nQ:60\n5 | 1 2 3 4 |]')).toBe('-3! -2 -1');
    expect(lead('M:4/4\nQ:60\n1 2 3 4 |]', 1)).toBe('-4! -3 -2 -1 0!');
  });
  it('counts four in free time', () => expect(lead('M:free\nQ:60\n1 2 3 |]')).toBe('-4! -3 -2 -1'));
  it('has nothing to count in an empty score', () => expect(lead('')).toBe(''));
});

it.each(readdirSync('examples').filter(f => f.endsWith('.jianpu')))('fits %s', name => {
  const { bars, duration } = play(readFileSync(`examples/${name}`, 'utf8'));
  const all = beatsOf(bars).map(b => b.at);
  expect(all.every((at, i) => at >= 0 && at < duration && (!i || at > all[i - 1]!))).toBe(true);
  for (const { number, start } of bars) {
    const range = loopRange(bars, duration, number, number)!;
    expect(range.to).toBeGreaterThan(range.from);
    const count = countIn(bars, start);
    expect(count.length).toBeGreaterThanOrEqual(3);
    expect(count.every(b => b.at < start)).toBe(true);
  }
});
