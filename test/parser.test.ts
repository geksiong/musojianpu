import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse, type MusicLine, type Note, type Score } from '../src/index.js';

const lines = (s: Score) => s.blocks.filter((b): b is MusicLine => b.kind === 'music');
const bars = (s: Score) => lines(s).flatMap(l => l.measures);
const notes = (s: Score) => bars(s).flatMap(m => m.items).filter((x): x is Note => x.kind === 'note');
const degrees = (s: Score) => notes(s).map(n => n.pitches.map(p => p.degree).join('+') || '0').join(' ');
const codes = (s: Score) => s.diagnostics.map(d => d.code);
/** Parses and insists the input is clean. */
const ok = (text: string) => {
  const s = parse(text);
  expect(s.diagnostics).toEqual([]);
  return s;
};

describe('spec', () => {
  const spec = readFileSync(new URL('../docs/syntax.md', import.meta.url), 'utf8');
  const examples = [...spec.matchAll(/```jianpu\n([\s\S]*?)```/g)].map(m => m[1]!);
  it('has examples', () => expect(examples.length).toBeGreaterThan(4));
  it.each(examples)('example %# parses cleanly', text => void ok(text));

  it('lists only real marking names', () => {
    const table = spec.slice(spec.indexOf('| Bowing |'), spec.indexOf('| Hairpins |'));
    for (const [, name] of table.matchAll(/`([a-z]+\d?)`/g)) ok(`!${name}!1`);
  });
});

describe('the scores in examples/', () => {
  const folder = new URL('../examples/', import.meta.url);
  it.each(readdirSync(folder).filter(f => f.endsWith('.jianpu')))('%s parses cleanly', file => void ok(readFileSync(new URL(file, folder), 'utf8')));
});

describe('notes', () => {
  it('reads every part of a note', () => {
    const [n] = notes(ok("#4'/.~4'/."));
    expect(n).toMatchObject({ pitches: [{ degree: 4, octave: 1, accidental: '#' }], underlines: 1, dots: 1, tie: true, duration: [3, 4] });
  });
  it('reads adjacent digits as separate notes', () => expect(degrees(ok('1235b7 0'))).toBe('1 2 3 5 7 0'));
  it('sorts chords from the top', () => expect(degrees(ok("[1,51']/"))).toBe('1+5+1'));
  it('double-dots', () => expect(notes(ok('1..'))[0]!.duration).toEqual([7, 4]));
  it('beams by spacing', () => {
    expect(notes(ok('1/2/ 3/ (5/{6}6/) 1 2/3/')).map(n => n.beam)).toEqual([1, 1, undefined, 2, 2, undefined, 3, 3]);
  });
  it('places grace notes before or after', () => {
    const [a, b] = notes(ok('{/56/}1 2{3} |'));
    expect(a!.graceBefore).toMatchObject({ slashed: true, notes: [{ degree: 5, underlines: 2 }, { degree: 6, underlines: 1 }] });
    expect(b!.graceAfter!.notes[0]!.degree).toBe(3);
  });
});

describe('problems in the old notation', () => {
  it('keeps the 3 in a 3 followed by a slur', () => {
    const s = ok('1 3(5/6/) 1');
    expect(degrees(s)).toBe('1 3 5 6 1');
    expect(s.tuplets).toEqual([]);
  });
  it('carries slurs across lines', () => {
    const s = ok('| 1 2 (3 5 |\n| 6) 5 3 2 |');
    expect(s.slurs).toEqual([{ start: 'n3', end: 'n5', tier: 0 }]);
  });
  it('keeps every verse', () => {
    const s = ok('1 2\nw: a b\nw: c d');
    expect(notes(s).map(n => n.lyrics.map(l => l?.text))).toEqual([['a', 'c'], ['b', 'd']]);
  });
  it('changes key from that point only', () => {
    const s = ok('K:G\n1 2 |\nK:D\n3 5 |');
    expect(s.header.key).toBe('G');
    expect(bars(s)[1]!.items[0]).toMatchObject({ kind: 'change', key: 'D' });
  });
  it('reports typos with a suggestion and position', () => {
    const [d] = parse('K:G\n1 !pul!2').diagnostics;
    expect(d).toMatchObject({ code: 'unknown-decoration', line: 2, column: 3 });
    expect(d!.message).toContain('"pull"');
  });
  it('reports unknown characters and carries on', () => {
    const s = parse('1 8 y 2');
    expect(codes(s)).toEqual(['unexpected-character', 'unexpected-character']);
    expect(degrees(s)).toBe('1 2');
  });
});

describe('groups', () => {
  it('nests slurs', () => {
    expect(ok('((1/2/) 3)').slurs.map(s => s.tier)).toEqual([0, 1]);
  });
  it('scales tuplets', () => {
    const s = ok('M:2/4\n(3:1/2/3/ (3:2:2:1/2// 0/ |');
    expect(notes(s).map(n => n.duration)).toEqual([[1, 3], [1, 3], [1, 3], [1, 3], [1, 6], [1, 2]]);
    expect(s.tuplets).toHaveLength(2);
  });
  it('separates a slur on 3 from a triplet', () => {
    const s = ok('(35) (3:3/5/6/');
    expect([s.slurs.length, s.tuplets.length]).toEqual([1, 1]);
  });
  it('spans hairpins', () => {
    expect(ok('!<(!1 2 | 3 !<)!-').hairpins).toEqual([{ type: 'crescendo', start: 'n1', end: 'n4' }]);
  });
  it.each([
    ['(1 2', 'open-slur'], ['1 2)', 'unmatched-slur'], ['(1)', 'short-slur'], ['1~ 2', 'bad-tie'], ['1~', 'bad-tie'],
    ['(3:1/2/ |', 'incomplete-tuplet'], ['!<(!1 2', 'open-hairpin'], ['!<)!1', 'unmatched-hairpin'], ['1 !vib!', 'stray-marking']
  ])('reports %s', (text, code) => expect(codes(parse(text))).toEqual([code]));
});

describe('bars', () => {
  it('reads repeats and endings', () => {
    const b = bars(ok('|: 1 | [1. 2 :| [2. 3 :: 4 :|\n|: 5 |]'));
    expect(b.map(m => [m.startBarline, m.volta, m.endBarline])).toEqual([
      ['|:', undefined, '|'], [undefined, '1', ':|'], [undefined, '2', ':|'], ['|:', undefined, ':|'], ['|:', undefined, '|]']
    ]);
  });
  it('carries a trailing repeat start to the next line', () => {
    expect(bars(ok('1 |:\n2 :|'))[1]!.startBarline).toBe('|:');
    expect(bars(ok('1 |:\n| 2 :|'))[1]!.startBarline).toBe('|:');
  });
  it('accepts lines without trailing bar lines', () => {
    const s = ok('M:2/4\n| 1 2 | 3 4\n| 5 6 | 7 1\n| 1 - |]');
    expect(bars(s).map(m => m.number)).toEqual([1, 2, 3, 4, 5]);
    expect(bars(s)[1]!.endBarline).toBe('|');
  });
  it('lets a bar continue on the next line', () => {
    const s = ok('M:4/4\n1 1 1 1 | 1 2\n3 4 | 5 5 5 5 | 1 |');
    expect(bars(s).map(m => m.number)).toEqual([1, 2, 2, 3, 4]);
  });
  it('checks lengths, allowing pickups and split bars', () => {
    ok('M:3/4\n5 | 1 2 3 | 1 2 :| 3 | 1 2 3 | 1 - |]');
    expect(codes(parse('M:4/4\n1 2 3 4 5 | 1 2 3 | 1 2 3 4 |'))).toEqual(['bar-too-long', 'bar-too-short']);
  });
  it('follows meter changes and skips free rhythm', () => {
    ok('M:4/4\n1 2 3 4 | [M:6/8] 1/2/3/ 4/5/6/ | 1. 2. |\nM:none\n1 2 3 4 5 6 7 | 1 |  1 2 |');
  });
  it('places navigation marks', () => {
    const b = bars(ok('S1 !fine!| 2 | !D.C. al fine!'));
    expect([b[0]!.startMarks, b[0]!.endMarks, b[1]!.endMarks]).toEqual([['segno'], ['fine'], ['dcAlFine']]);
  });
});

describe('fields, markings and lyrics', () => {
  it('reads the header', () => {
    const s = ok('T:A\nT:B\nC:C\nZ:D\nK:1=bB\nM:6/8\nQ:"Slow" 1/8=90\nI:strings 5-2\n1 % comment\nN:50\\% speed');
    expect(s.header).toEqual({
      title: 'A', subtitles: ['B'], composers: ['C'], arranger: 'D', key: 'Bb',
      meter: { numerator: 6, denominator: 8 }, tempo: { text: 'Slow', beat: [1, 8], bpm: 90 }, settings: { strings: '5-2' }
    });
    expect(s.blocks[1]).toMatchObject({ kind: 'text', text: '50% speed' });
  });
  it('reads grouped, Chinese and shorthand markings', () => {
    const s = ok('U:m = !mp,out!\nmv1 !拉,一!2 "_轻"3');
    expect(notes(s).map(n => n.decorations.map(d => d.name))).toEqual([['mp', 'out', 'pull'], ['pull', '1'], []]);
    expect(notes(s)[2]!.annotations).toEqual([{ text: '轻', placement: 'below' }]);
  });
  it('aligns lyrics', () => {
    const s = ok('| 1 0 2 - | (3 5) 6 |\nw: 《好，|Hal-le x~y');
    expect(notes(s).map(n => n.lyrics[0])).toEqual([
      { text: '《好，' }, undefined, undefined, { text: 'Hal', hyphen: true }, { text: 'le' }, { text: 'x y' }
    ]);
  });
  it('reports too many syllables', () => expect(codes(parse('1 2\nw: a b c'))).toEqual(['lyrics-overflow']));
  it('keeps voices apart', () => {
    const s = ok('M:2/4\nV:1 name="二胡"\n(1 2 |\nV:2\n5 5 |\n[V:1] 3) 4 |');
    expect(s.voices).toEqual([{ id: '1', name: '二胡' }, { id: '2' }]);
    expect(lines(s).map(l => [l.voice, l.measures[0]!.number])).toEqual([['1', 1], ['2', 1], ['1', 2]]);
    expect(s.slurs).toHaveLength(1);
  });
  it('gives exact offsets with CRLF line endings', () => {
    const text = "K:G\r\n1 #4'/ 5\r\n";
    const { start, end } = notes(ok(text))[1]!.source;
    expect(text.slice(start, end)).toBe("#4'/");
  });
  it('never throws on garbage', () => {
    const chars = '0123458bT!<>(){}[]|:-~/.,\'"#%\\ \nKVw=^_中';
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647);
    for (let i = 0; i < 5000; i++) {
      parse(Array.from({ length: 40 }, () => chars[random() % chars.length]).join(''));
    }
  });
});
