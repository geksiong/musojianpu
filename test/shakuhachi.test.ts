import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { convertLegacy, parse, render, type Note, type Score } from '../src/index.js';
import { lowestRo } from '../src/shakuhachi.js';

const notes = (s: Score): Note[] =>
  s.blocks.flatMap(b => (b.kind === 'music' ? b.measures.flatMap(m => m.items) : [])).filter((i): i is Note => i.kind === 'note');
const show = (n: Note) => n.pitches.map(p => (p.accidental ?? '') + p.degree + (p.octave < 0 ? ',' : "'").repeat(Math.abs(p.octave))).join('+');
const score = (q: string, settings = '') => parse(`I:instrument shakuhachi\n${settings}K:C\n${q.replace(/[^\s|]+/g, 'x')}\nq: ${q}`);
const sounds = (q: string, settings = '') => notes(score(q, settings)).map(show).join(' ');
const codes = (s: Score) => s.diagnostics.map(d => d.code);
const TOZAN = 'I:school tozan\n';

describe('shakuhachi fingerings', () => {
  it('reads every part of a token', () => {
    expect(notes(score('甲ツ中メ,ユリ,萎し'))[0]!.shakuhachi).toEqual({
      text: '甲ツ中メ,ユリ,萎し', name: 'ツ', register: 'kan', mark: 'chumeri', techniques: ['yuri', 'nayashi']
    });
  });
  it.each([['五のヒ', 'ヒ五'], ['甲ツメ', 'kan-tsu-meri'], ['ロ大メリ', 'ロ大メ'], ['レ,ユリ', 're,yuri'], ['四のハ', 'ハ四']])('%s = %s', (a, b) => {
    const read = (t: string) => ({ ...notes(score(t))[0]!.shakuhachi, text: '' });
    expect(read(a)).toEqual(read(b));
    expect(codes(score(b))).toEqual([]);
  });
  // K:C, so the digits are the notes C4 to B4 without dots.
  it.each([
    ['ロ ツ レ ウ チ リ', "2 4 5 #5 6 1'"],
    ['ロメ ロ大メ ツメ ツ中メ レメ チメ リメ リ中メ', '#1 1 b3 3 #4 #5 b7 7'],
    ['甲ロ ツ レ チ ヒメ ヒ 五のヒ', "2' 4' 5' 6' b7' 1'' 2''"],
    ['リ ヒ リ ロ', "1' 1'' 1' 2"],
    ['甲ル 三のハ 四のハ 大甲ツ', "5' b3'' 3'' 4''"]
  ])('琴古 %s', (q, expected) => {
    expect(sounds(q)).toBe(expected);
    expect(codes(score(q))).toEqual([]);
  });
  it.each([
    ['ロ ツ レ チ ハ', "2 4 5 6 1'"],
    ['ツ半 ツメ レ半 チ半 ハ半 ハメ', 'b3 3 #4 #5 b7 7'],
    ['甲ハ ピ半 ピ タ 四', "1'' #1'' 2'' b3'' 3''"]
  ])('都山 %s', (q, expected) => {
    expect(sounds(q, TOZAN)).toBe(expected);
    expect(codes(score(q, TOZAN))).toEqual([]);
  });
  it('keeps a register until the next sign', () => {
    expect(sounds('ロ 甲ロ ツ 乙ツ | ロ')).toBe("2 2' 4' 4 2");
  });
  it('follows the length of the flute', () => {
    expect([undefined, '1.8尺 (D)', '一尺八寸', '1.6尺 (E)', '二尺', '2.4尺 (Ab)', '二尺一寸管'].map(lowestRo)).toEqual([62, 62, 62, 64, 60, 56, 59]);
    expect(sounds('ロ', 'I:flute 2.0尺 (C)\n')).toBe('1');
  });
  it('repeats the last pitch when only a technique is written', () => {
    expect(sounds('ツ ユリ')).toBe('4 4');
    expect(codes(score('ユリ'))).toEqual(['unknown-pitch']);
  });
  it('points at signs the school does not have', () => {
    const message = (s: Score) => s.diagnostics.find(d => d.code === 'bad-fingering')?.message;
    expect(message(score('ツ半'))).toContain('Kinko');
    expect(message(score('リ', TOZAN))).toContain('Tozan');
    for (const bad of ['foo', '散勾一', '甲', 'ツツ', '七のハ']) expect(codes(score(bad)), bad).toContain('bad-fingering');
  });
  it('leaves guqin scores alone', () => {
    expect(codes(parse('I:instrument guqin\nx\nq: ロ'))).toContain('bad-jianzi');
  });
  it('draws a readable row', () => {
    const svg = render(parse(`I:instrument shakuhachi\n${TOZAN}K:F\n6, x 0\nw: a b\nq: ロ,ユリ 甲ツメ`));
    expect(svg).toContain('<title>甲ツメ</title>');
    for (const t of ['ロ', 'ユリ', '甲', 'ツ', 'メ', '都山流']) expect(svg).toContain(t);
    expect(svg).not.toMatch(/NaN|undefined|>x</);
    expect(render(parse('I:instrument shakuhachi\n1\nq: ロ'), { showJianzi: false })).not.toContain('mj-fingering');
  });
});

describe('old shakuhachi scores', () => {
  const old = (name: string) => convertLegacy(readFileSync(new URL(`fixtures/legacy/shakuhachi-${name}.txt`, import.meta.url), 'utf8'));
  it('keeps the metrical sample in step with its written digits', () => {
    const { text, problems } = old('modern');
    expect(problems).toEqual([]);
    const written = parse(text);
    const worked = notes(parse(text.replace(/^\|.*$/gm, l => l.replace(/![^!]*!|"[^"]*"|[1-7][',]*/g, m => (/^\d/.test(m) ? 'x' : m)))));
    expect(written.diagnostics).toEqual([]);
    const differences = notes(written).flatMap((n, i) => (show(n) === show(worked[i]!) ? [] : [`${n.shakuhachi!.text}: ${show(n)} / ${show(worked[i]!)}`]));
    // A mistake in the sample: between ロ and ロ in 甲, 7 is ツメ.
    expect(differences).toEqual(['乙ハメ: 7 / #4']);
  });
  it('turns free rhythm into x notes with dashes for 長', () => {
    const { text, problems } = old('honkyoku');
    expect(problems.map(p => p.message)).toEqual([expect.stringContaining('ウ')]);
    expect(parse(text).diagnostics).toEqual([]);
    expect(text).toContain('q: ロ,萎し ロ,ムラ息,コミ ツ中メ,スリ上');
    expect(text).toContain('x- 0 |');
  });
  it('writes registers only where they change', () => {
    const q = (m: string, h = '') => convertLegacy(`@instrument: shakuhachi\n${h}| ${m} |`).text.split('q: ')[1];
    expect(q('{甲ロ} {甲ツ} {ロ} {甲レ} {リ} {ツ}')).toBe('甲ロ ツ 乙ロ 甲レ リ ツ');
    expect(q('{リ} {ロ}', '@school: tozan\n')).toBe('ハ ロ');
  });
});
