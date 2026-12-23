import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { convertLegacy, parse, render } from '../src/index.js';

/** Converts one line of music and returns only the music. */
const music = (line: string) => {
  const { text } = convertLegacy(line);
  return text.slice(text.indexOf('\nQ:')).split('\n').slice(2).join('\n');
};
const messages = (line: string) => convertLegacy(line).problems.map(p => p.message).join('\n');

describe('convertLegacy', () => {
  const folder = new URL('./fixtures/legacy/', import.meta.url);
  it.each(readdirSync(folder))('converts %s', file => {
    const { text, problems } = convertLegacy(readFileSync(new URL(file, folder), 'utf8'));
    // The old app played some shakuhachi signs at the wrong pitch, which is worth a remark.
    expect(problems.filter(p => !p.message.includes('published fingering charts'))).toEqual([]);
    const score = parse(text);
    // The dizi and xiao pieces really do have bars of the wrong length.
    expect(score.diagnostics.filter(d => d.code !== 'bar-too-long')).toEqual([]);
    expect(score.blocks.some(b => b.kind === 'music')).toBe(true);
    render(score);
  });

  it.each([
    ['| 3{pull,一,out,mp} 3_5_ (6_1\'_) |', "| !mp,out,1!v3 3/5/ (6/1'/) |"],
    ['1{v} 2{π}', 'u1 v2 |'],
    ['<1 3 5>/ 1+5. -', '[135]/ [15]. - |'],
    ['3(1_2_3_) 5(1_2_3_4_5_)', '(3:1/2/3/ (5:1/2/3/4/5/ |'],
    ['<(1 2 3) >(4 - )', '!<(!1 2 !<)!3 !>(!4 !>)!- |'],
    ['^/5/1 ^{56}2 3 ^4 - 5 ^6', '{/5/}1 {56}2 3 {4}- 5{6} |'],
    ['|: 1 | [1. 2 :||: 3 [fine] |]', '|: 1 | [1. 2 :: 3 !fine! |]'],
    ['1 [segno] | 2 [D.S. al Coda] |', '1 | !segno! 2 !D.S. al coda! |'],
    ['1{"慢 一点"} 2{快板}', '"^慢 一点"1 "^快板"2 |'],
    ['(1 2 3', '(1 2 3) |']
  ])('%s', (old, converted) => {
    expect(music(old)).toBe(converted);
    expect(parse(`X:\n${converted}`).diagnostics).toEqual([]);
  });

  it('spells out the old defaults', () => {
    expect(convertLegacy('| 1 2 |').text).toBe('T:Untitled\nI:instrument erhu\nK:D\nM:4/4\nQ:80\n| 1 2 |');
  });
  it('reads header names, wherever they are', () => {
    const { header } = parse(convertLegacy('# hi\n@t: 100% A\n1 2 |\n@k: 1=bB\n@time: 散板\n@bpm: 60').text);
    expect(header).toMatchObject({ title: '100% A', key: 'Bb', meter: 'free', tempo: { bpm: 60 } });
  });
  it('keeps comments, headings and lyrics', () => {
    expect(music('// c\nS: A\n1 2 3\nL: 好， a-b _\nT: n')).toBe('% c\nP:A\n1 2 3 |\nw: 好， a‑b _\nN:n');
  });
  it('points out music the old parser misread or lost', () => {
    expect(messages('1 3(5_6_)')).toContain('the 3 is missing');
    expect(messages('1 8 2')).toContain('"8"');
    const shakuhachi = convertLegacy('@instrument: shakuhachi\n5{ロ} {ツ}');
    expect(shakuhachi.text).toContain('5 x |\nq: ロ ツ');
    expect(shakuhachi.problems).toEqual([]);
  });
  it.each([
    ['| 5,{散勾一,mp} {名九勾三,绰,吟}_ - | <5, 5>{散撮一六} 0 1 |', '| !mp!5, x/ - | [5,5] 0 1 |\nq: 散勾一 名九勾三,绰,吟 | 散撮一六 _'],
    ['{mp} {散勾一} 0{吟}', '!mp!x "^吟"0 |\nq: 散勾一'],
    ['5{gq:san-gou-1} 1{vib}', '5 !vib!1 |\nq: gq:san-gou-1 _']
  ])('turns guqin markings into a q: line: %s', (old, converted) => {
    expect(music(`@instrument: guqin\n${old}`)).toBe(converted);
  });
});
