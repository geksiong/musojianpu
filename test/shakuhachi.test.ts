import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { convertLegacy, parse, render, type Note, type Score } from '../src/index.js';
import { lowestRo, respellShakuhachi, shakuhachiRegisters, spellFingerings, usualFingering } from '../src/shakuhachi.js';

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
    ['ロメ ロ大メ ツメ ツ中メ レメ チメ リメ リ中メ', '#1 =1 b3 =3 #4 #5 b7 =7'],
    ['甲ロ ツ レ チ ヒメ ヒ 五のヒ', "2' 4' 5' 6' b7' 1'' 2''"],
    ['リ ヒ リ ロ', "1' 1'' 1' 2"],
    ['甲ル 三のハ 四のハ 大甲ツ', "5' b3'' =3'' 4''"]
  ])('琴古 %s', (q, expected) => {
    expect(sounds(q)).toBe(expected);
    expect(codes(score(q))).toEqual([]);
  });
  it.each([
    ['ロ ツ レ チ ハ', "2 4 5 6 1'"],
    ['ツ半 ツメ レ半 チ半 ハ半 ハメ', 'b3 =3 #4 #5 b7 =7'],
    ['甲ハ ピ半 ピ タ 四', "1'' #1'' 2'' b3'' =3''"]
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

describe('switching schools', () => {
  const pitches = (s: Score) => notes(s).map(n => n.pitches);
  const respell = (s: Score, school: 'kinko' | 'tozan') => {
    const tokens = respellShakuhachi(s, school);
    return notes(s).map(n => tokens.get(n.id)).join(' ');
  };
  it('rewrites the tokens so that they sound the same', () => {
    const kinko = score('ロ,ユリ リ ヒ ロ 大甲ツ ヒ 乙ウ 甲チメ 五ヒ ユリ');
    const q = respell(kinko, 'tozan');
    expect(q).toBe('ロ,ユリ ハ 甲ハ ロ 大甲ツ 甲ハ 乙チ半 甲チ半 ピ ユリ');
    const tozan = score(q, TOZAN);
    expect(tozan.diagnostics).toEqual([]);
    expect(pitches(tozan)).toEqual(pitches(kinko));
    expect(pitches(score(respell(tozan, 'kinko')))).toEqual(pitches(kinko));
    expect(respell(kinko, 'kinko')).toBe(kinko.blocks.flatMap(b => b.kind === 'music' ? b.measures : []).flatMap(m => m.items).map(i => i.kind === 'note' ? i.shakuhachi?.text : '').join(' '));
  });
  it('tells the register of every note', () => {
    const s = score('ロ 甲ツ レ ユリ リ ツ');
    expect([...shakuhachiRegisters(s).values()]).toEqual(['otsu', 'kan', 'kan', 'otsu', 'otsu']);
  });
});

describe('shakuhachi columns', () => {
  const spelled = (s: Score, school: 'kinko' | 'tozan') => {
    const all = spellFingerings(s, school);
    return notes(s).map(n => all.get(n.id)).map(f => (f ? ({ otsu: '乙', kan: '甲', daikan: '大甲' }[f.register!] ?? '') + f.name + (f.mark ?? '') : '-')).join(' ');
  };
  it('has a usual fingering that sounds right for every pitch in range', () => {
    for (const school of ['kinko', 'tozan'] as const) for (let steps = -2; steps <= 34; steps++) {
      const { register, text } = usualFingering(steps, school)!;
      const q = { otsu: '乙', kan: '甲', daikan: '大甲' }[register!] + text;
      const [n] = notes(score(q, `I:school ${school}\n`));
      const p = n!.pitches[0]!;
      const midi = 60 + [0, 2, 4, 5, 7, 9, 11][p.degree - 1]! + 12 * p.octave + (p.accidental === '#' ? 1 : p.accidental === 'b' ? -1 : 0);
      expect(midi - 62, `${school} ${q}`).toBe(steps);
    }
    expect(usualFingering(-3, 'kinko')).toBeUndefined();
  });
  it('puts one school into the signs of the other', () => {
    expect(spelled(score('ロ ツメ ツ中メ リ 甲ロ ヒメ 五のヒ'), 'tozan')).toBe('ロ ツhalf ツmeri ハ 甲ロ ハhalf ピ');
    expect(spelled(score('ロ ツ半 ツメ ハ 甲ロ ハ半 ピ', TOZAN), 'kinko')).toBe('ロ ツmeri ツchumeri リ 甲ロ ヒmeri 五ヒ');
    expect(spelled(score('ウ 甲三のハ ツ'), 'kinko')).toBe('ウ 甲三ハ ツ');
  });
  it('finds fingerings for plain digits', () => {
    expect(spelled(parse("I:instrument shakuhachi\nK:F\n6, 1 2 3 5 6 1' 0 1 3,,"), 'kinko')).toBe('ロ ツ レ チ リ 甲ロ ツ - 乙ツ -');
  });

  const beat = parse('T:曲\nI:instrument shakuhachi\nK:F\nM:4/4\nP:一\n| 6,/ 1/ 2 3 - | 0 2//3//2//1// 6, 1 |]\nq: ロ,ユリ ツ');
  const column = (school: 'kinko' | 'tozan', s = beat) => render(s, { view: 'shakuhachi', school });
  const count = (svg: string, pattern: RegExp) => svg.match(pattern)?.length ?? 0;
  it('marks beats with dots for 琴古', () => {
    const svg = column('kinko');
    // Eight beats at the right, and the two off-beats that have a note at the left.
    expect(count(svg, /r="1.9"/g)).toBe(10);
    expect(svg).toContain('>古</text>');
  });
  it('marks beats with lines for 都山', () => {
    const svg = column('tozan');
    expect(count(svg, /r="1.9"/g)).toBe(0);
    // One for each note or held beat, a second for the four sixteenths, and a stroke under the held チ.
    expect(count(svg, /<line x1="([\d.]+)" y1="[\d.]+" x2="\1" [^>]*stroke-width="1"/g)).toBe(15);
    expect(count(svg, /stroke-width="1.4"/g)).toBe(1);
    expect(svg).toContain('>都</text>');
  });
  it('keeps every note clickable, and the words', () => {
    for (const school of ['kinko', 'tozan'] as const) {
      const svg = column(school);
      expect([...svg.matchAll(/class="mj-event" data-id="(\w+)"/g)].map(m => m[1])).toEqual(notes(beat).map(n => n.id));
      for (const word of ['曲', '一', 'ロ', 'ユ']) expect(svg).toContain(`>${word}</text>`);
      expect(svg).not.toMatch(/NaN|undefined/);
    }
  });
  it('stays inside the frame', () => {
    const { text } = convertLegacy(readFileSync(new URL('fixtures/legacy/shakuhachi-honkyoku.txt', import.meta.url), 'utf8'));
    const long = parse(text + ('\n' + text.split('\n').filter(l => /^(\||q:)/.test(l)).join('\n')).repeat(4));
    for (const columnHeight of [200, 300, 520]) for (const school of ['kinko', 'tozan'] as const) {
      const svg = render(long, { view: 'shakuhachi', school, columnHeight, width: 500 });
      const frames = [...svg.matchAll(/<g class="mj-system"><rect x="[\d.]+" y="([\d.]+)" width="[\d.]+" height="([\d.]+)"/g)].map(m => [+m[1]!, +m[1]! + +m[2]!]);
      for (const m of svg.matchAll(/class="mj-event"[^>]*><rect x="[\d.]+" y="([\d.]+)" width="72" height="([\d.]+)"/g)) {
        const [top, bottom] = [+m[1]!, +m[1]! + +m[2]!];
        expect(frames.some(([a, b]) => top >= a! && bottom <= b!), `${columnHeight} ${top}-${bottom}`).toBe(true);
      }
    }
  });
  it('shows jianpu for other instruments', () => {
    expect(render(parse('K:F\n1'), { view: 'shakuhachi' })).toBe(render(parse('K:F\n1')));
  });
});
