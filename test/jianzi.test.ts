import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { convertLegacy, JianziFont, parse, playback, render, spellJianzi, type Note, type Score } from '../src/index.js';
import { openStrings } from '../src/jianzi.js';

const notes = (s: Score): Note[] =>
  s.blocks.flatMap(b => (b.kind === 'music' ? b.measures.flatMap(m => m.items) : [])).filter((i): i is Note => i.kind === 'note');
const show = (n: Note) => n.pitches.map(p =>
  (p.accidental ?? '') + p.degree + (p.octave < 0 ? ',' : "'").repeat(Math.abs(p.octave))).join('+');
const codes = (s: Score) => s.diagnostics.map(d => d.code);
/** What `x` notes sound like, given their 减字. */
const sounds = (q: string, header = 'K:F') => {
  const s = parse(`${header}\n${q.replace(/[^\s|]+/g, 'x')}\nq: ${q}`);
  return notes(s).map(show).join(' ');
};
const spell = (token: string) => {
  const { before, core, after } = spellJianzi(notes(parse(`x\nq: ${token}`))[0]!.jianzi!);
  return [...before, core ?? '·', ...after].join(' ');
};

describe('reading 减字', () => {
  it('reads every part of a token', () => {
    expect(notes(parse('x\nq: 大七六挑七,绰,上七,吟'))[0]!.jianzi).toEqual({
      text: '大七六挑七,绰,上七,吟', sound: 'stopped', finger: 'thumb', hui: '7.6', stroke: 'tiao', strings: [7],
      actions: [{ name: 'chuo' }, { name: 'shang', hui: '7' }, { name: 'yin' }]
    });
  });
  it.each([
    ['名九勾六', '名9勾6'], ['名十勾五', 'ming-10-gou-5'], ['名十八勾五', '名10.8勾5'], ['大十三打一', 'da-13-da-1'],
    ['散撮一六', 'gq:san-cuo-1-6'], ['散历七六', '散歷七六'], ['名外勾一', '名徽外勾一'], ['上七半', 'shang7.5']
  ])('%s = %s', (a, b) => {
    const read = (t: string) => ({ ...notes(parse(`x\nq: ${t}`))[0]!.jianzi, text: '' });
    expect(read(a)).toEqual(read(b));
    expect(codes(parse(`1\nq: ${b}`))).toEqual([]);
  });
  it('points at tokens it cannot read', () => {
    const s = parse('1 2\nq: 散勾一 名九,foo');
    expect(s.diagnostics).toMatchObject([{ code: 'bad-jianzi', line: 2, column: 8, message: expect.stringContaining('"foo"') }]);
    for (const bad of ['九', '散九勾一', '名十四五勾八', '名0勾1']) expect(codes(parse(`1\nq: ${bad}`)), bad).toEqual(['bad-jianzi']);
  });
});

describe('撮 with both sides written out', () => {
  it('reads each side', () => {
    expect(notes(parse('x\nq: 撮名十六｜三,吟'))[0]!.jianzi).toEqual({
      text: '撮名十六｜三,吟', sound: 'stopped', finger: 'ring', hui: '10', stroke: 'cuo', strings: [6, 3],
      sides: [{ string: 6, finger: 'ring', hui: '10' }, { string: 3, open: true }], actions: [{ name: 'yin' }]
    });
  });
  it.each([
    ['撮名十六｜三', "1'+1", 'Cs10,6|03+'],
    ['撮三｜名十六', "1'+1", 'C03|s10,6+'],
    ['撮名十三｜六', '5+4', 'Cs10,3|06+'],
    ['撮大九七｜名十四', "3'+5", 'Cv9,7|s10,4+'],
    ['撮名九四六｜散二', "#1'+6,", 'Cs9.4,6|02+'],
    ['撮名十六弦｜三', "1'+1", 'Cs10,6|03+'],
    ['撮名10六｜3', "1'+1", 'Cs10,6|03+'],
    ['cuo-ming-10-6｜san-3', "1'+1", 'Cs10,6|03+'],
    ['泛撮七一｜七六', "5'+5", 'fyC7,1|7,6+'],
    ['撮一｜六', '5+5,', 'C01|06+'],
    ['反撮名十六｜三,绰', "1'+1", 'FCs10/6|03+']
  ])('%s', (token, pitches, keys) => {
    expect(codes(parse(`K:F\nx\nq: ${token}`))).toEqual([]);
    expect(sounds(token)).toBe(pitches);
    expect(spell(token)).toBe(keys);
  });
  it('goes on from the stopped string', () => {
    expect(sounds('撮名十六｜三 上九 勾六 掐起')).toBe("1'+1 2' 2' 1'");
    expect(sounds('名九勾六 撮名六｜三')).toBe("2' 2'+1");
  });
  it('warns when the short form leaves it open', () => {
    const [d, ...more] = parse('K:F\nx x\nq: 散勾一 名十撮三六,吟').diagnostics;
    expect(more).toEqual([]);
    expect(d).toMatchObject({ severity: 'warning', code: 'unclear-pinch', line: 3, column: 8 });
    expect(d!.message).toContain('撮三｜名十六');
    expect(d!.message).toContain('撮名十三｜六');
    expect(codes(parse('K:F\nx x x x\nq: 散撮一六 泛七撮一六,泛起 撮二七,泛止 散勾一'))).toEqual([]);
  });
  it('rejects half-written ones', () => {
    for (const bad of ['撮名十六｜', '撮｜三', '名十撮六｜三', '撮名十六｜三｜二', '勾名十六｜三', '散撮名十六｜三', '撮散十六｜三', '撮名十六|三']) {
      const errors = parse(`K:F\nx\nq: ${bad}`).diagnostics.filter(d => d.code === 'bad-jianzi');
      expect(errors.length, bad).toBeGreaterThan(0);
      if (bad.includes('撮')) expect(errors[0]!.message).toContain('｜');
    }
  });
  it('is what old scores turn into, with the same sound', () => {
    const { text, problems } = convertLegacy('@instrument: guqin\n@key: 1=F\n| {名十撮三六,吟} {散撮一六} |');
    expect(problems).toEqual([]);
    expect(text).toContain('q: 撮三｜名十六,吟 散撮一六');
    expect(notes(parse(text)).map(show)).toEqual(["1'+1", '5+5,']);
    expect(codes(parse(text))).toEqual([]);
  });
});

describe('lining up with the music', () => {
  const place = (text: string) => notes(parse(text)).map(n => n.jianzi?.text ?? '.').join(' ');
  it('skips rests and dashes, and follows bar lines', () => {
    expect(place('| 1 0 2 - | 3 4 |\nq: | 散勾一 _ | 散勾三')).toBe('散勾一 . . 散勾三 .');
  });
  it('works together with lyrics', () => {
    const [n] = notes(parse('x\nw: 山\nq: 散勾一'));
    expect([n!.lyrics[0]!.text, n!.jianzi!.text]).toEqual(['山', '散勾一']);
  });
  it('reports what does not fit', () => {
    expect(codes(parse('1\nq: 吟 吟'))).toEqual(['jianzi-overflow']);
    expect(codes(parse('q: 吟\n1'))).toEqual(['stray-jianzi']);
    expect(codes(parse('1\nq: 吟\nq: 猱'))).toEqual(['duplicate-jianzi']);
    expect(codes(parse('x x\nq: _ 吟'))).toEqual(['unknown-pitch', 'unknown-pitch']);
  });
});

describe('pitch of x notes', () => {
  it('knows the open strings of 正调', () => {
    expect(sounds('散勾一 散勾二 散勾三 散勾四 散勾五 散挑六 散挑七')).toBe('5, 6, 1 2 3 5 6');
  });
  it('follows the tuning', () => {
    expect(openStrings(undefined, 'C')).toEqual([48, 50, 53, 55, 57, 60, 62]);
    expect(openStrings('正调 5-6-1-2-3-5-6', 'F')).toEqual(openStrings(undefined, 'F'));
    expect(openStrings('1-2-3-5-6-1-2', 'C')).toEqual([48, 50, 52, 55, 57, 60, 62]); // 慢三
    expect(openStrings('2 3 5 6 1 2 3', 'Bb')).toEqual([48, 50, 53, 55, 58, 60, 62]); // 蕤宾
    expect(openStrings("5,6,12356", 'F')).toEqual(openStrings(undefined, 'F'));
  });
  it.each([
    ['名七勾一 名九勾一 名十勾一 名十三勾一', '5 2 1 6,'],
    ['大七六挑七 大七九挑七 大十八挑七', "5' #4' #1'"],
    ['泛七挑一 泛九挑一 泛十挑一 泛五挑一', "5 2' 5' 2'"],
    ['散撮一六 名十撮三六 泛七撮一六', "5+5, 1'+1 5'+5"],
    ['名九勾六 勾五 散勾一 勾六', "2' 7 5, 2'"],
    ['名九勾六 上七六 下九 吟', "2' 4' 2' 2'"],
    ['名九勾六,上七 勾六', "2' 5'"],
    ['泛七挑一,泛起 挑六 九挑一,泛止 名九勾一', "5 5' 2' 2"],
    ['名九勾四 大七九勾四 掐起 带起', "6 7 6 2"]
  ])('%s', (q, expected) => expect(sounds(q)).toBe(expected));
  it('follows key changes, ties and other voices', () => {
    expect(notes(parse('K:F\nx [K:C] x~ x\nq: 散勾三 散勾三')).map(show)).toEqual(['1', '4', '4']);
    expect(codes(parse('K:F\nx [K:C] x~ x\nq: 散勾三 散勾三'))).toEqual([]);
    expect(codes(parse('K:F\nx~ x\nq: 散勾三 散勾四'))).toEqual(['bad-tie']);
    const s = parse('K:F\n[V:1] x\nq: 名九勾六\n[V:2] x\nq: 勾六');
    expect(notes(s).map(show)).toEqual(["2'", '']);
  });
  it('leaves out signs that are in force already, and cancels them where needed', () => {
    const pitches = (text: string) => notes(parse(text)).map(show).join(' ');
    // 大七九挑七 is #4', and 大八四挑七 is 4'.
    expect(sounds('大七九挑七 挑七 大八四挑七 挑七')).toBe("#4' 4' =4' 4'");
    expect(pitches("K:F\n#4' x | x\nq: _ 大七九挑七 | 大七九挑七")).toBe("#4' 4' #4'");
    expect(pitches('K:F\nM:1/4\nx~ | x x |\nq: 大七九挑七 _ 大七九挑七')).toBe("#4' 4' #4'");
    const midi = (text: string) => playback(parse(text)).notes.map(n => n.midi);
    expect(midi('K:F\nx x x x\nq: 大七九挑七 挑七 大八四挑七 挑七')).toEqual([59, 59, 58, 58]);
  });
  it('shows a carried sign on digits among 减字', () => {
    expect(render(parse("K:F\nx 4'\nq: 大七九挑七 _"), { view: 'jianzi' })).toContain('♯');
  });
  it('agrees with the jianpu written in the old sample', () => {
    const { text, problems } = convertLegacy(readFileSync(new URL('fixtures/legacy/guqin-dual.txt', import.meta.url), 'utf8'));
    expect(problems).toEqual([]);
    const written = parse(text);
    const worked = parse(text.replace(/^\|.*$/gm, l => l.replace(/\[[^\].]+\]|[1-7][',]*/g, 'x')));
    expect(worked.diagnostics).toEqual([]);
    const differences = notes(written).flatMap((n, i) =>
      (show(n) === show(notes(worked)[i]!) ? [] : [`${n.jianzi!.text}: ${show(n)} / ${show(notes(worked)[i]!)}`]));
    // The one difference is a mistake in the sample: 大指十徽 on the seventh string sounds 2', not 6.
    expect(differences).toEqual(["大十抹七,猱: 6 / 2'"]);
  });
});

const SHAPED: [string, number[][]][] = [
  ['0k1+', [[413, 0, 500, 450], [228, 0, 170, -200], [251, 0, 298, -71], [221, 1000, 0, 0]]],
  ['s9/k6+', [[406, 0, 150, 495], [383, 0, 500, 495], [435, 0, 400, 295], [228, 0, 170, -245], [350, 0, 298, -116], [221, 1000, 0, 0]]],
  ['s10.8k6+', [[406, 0, 150, 450], [259, 0, 500, 450], [228, 0, 170, -200], [350, 0, 298, -71], [221, 1000, 0, 0]]],
  ['C03|s10,6+', [[444, 0, 250, -200], [413, 0, 350, 220], [317, 0, 175, -165], [219, 500, 0, 0], [406, 0, 275, 220], [262, 0, 625, 220], [350, 0, 450, -165], [221, 1000, 0, 0]]],
  ['fyC7,1|7,6+', [[436, 0, 575, 1050], [444, 0, 250, -200], [361, 0, 350, 220], [251, 0, 175, -165], [219, 500, 0, 0], [361, 0, 618, 220], [350, 0, 443, -165], [221, 1000, 0, 0]]],
  [':gun1,3+', [[220, 0, 0, 0], [401, 0, 325, 510], [251, 0, 325, 125], [317, 0, 325, -260], [221, 1000, 0, 0]]],
  [':xia7ban+', [[220, 0, 0, 0], [424, 0, 325, 510], [361, 0, 325, 125], [385, 0, 325, -260], [221, 1000, 0, 0]]],
  ['swaik1+', [[406, 0, 150, 450], [421, 0, 500, 450], [228, 0, 170, -200], [251, 0, 298, -71], [221, 1000, 0, 0]]],
  [':fanqi+', [[220, 0, 0, 0], [396, 0, 325, 318], [410, 0, 325, -68], [221, 1000, 0, 0]]]
];

describe('drawing 减字', () => {
  it.each([
    ['散勾一', '0k1+'], ['名九勾六,绰', 's9/k6+'], ['泛七挑五', 'fy7u5+'], ['散撮一六', 'C01|06+'], ['名十撮三六', 'C03|s10,6+'],
    ['泛七撮一六', 'fyC7,1|7,6+'], ['散滚一六', ':gun16+'], ['散滚一三', ':gun1,3+'], ['名九历七六', 's9U76+'], ['大九罨六', 'v9V6+'],
    ['大九掐起六', 'v9c6+'], ['掐起', '· c+'], ['上七六', '· :shang76+'], ['名九勾六,泛起,下十三,猱,泛止', ':fanqi+ s9k6+ :xia13+ :nao+ :fanzhi+'],
    ['下1.2', '· :xia1,2+'], ['名外勾一', 'swaik1+'], ['绰', '/+']
  ])('%s is %s in the font', (token, keys) => expect(spell(token)).toBe(keys));

  const svg = (options = {}) => render(parse('K:F\n5, x 0\nw: a b\nq: 散勾一 名九勾六,吟'), options);
  it('adds a row with readable titles', () => {
    expect(svg()).toContain('<title>名九勾六,吟</title>');
    expect(svg()).not.toMatch(/NaN|undefined|>x</);
    expect(svg({ showJianzi: false })).not.toContain('JianZiPu');
  });
  describe('without jianpu', () => {
    const piece = "T:流水\nC:A & B\nI:strings 5-6-1-2-3-5-6\nK:F\nM:2/4\nP:其一\n|: x 5 | [1. x 1, :| [2. x~ x !fine! |]\n" +
      'q: 散勾一 名九勾六,泛起,上七六 | 散挑三 _ | 泛七撮一六\nw: 山\nN:注';
    const views = ['jianzi', 'jianzi-vertical'] as const;
    it.each(views)('%s keeps the 减字, texts and repeats, and digits without 减字', view => {
      const score = parse(piece);
      const out = render(score, { view });
      const ids = [...out.matchAll(/class="mj-event" data-id="(\w+)"/g)].map(m => m[1]);
      // All but the x that is tied over.
      expect(ids).toEqual(notes(score).filter(n => n.jianzi || !n.placeholder).map(n => n.id));
      const plain = [...out.replace(/<title>.*?<\/title>/g, '').matchAll(/>([^<>]+)<\/text>/g)].map(m => m[1]).join('');
      for (const words of ['流水', 'A &amp; B', '其一', '「', '一遍', '从「再作', '二遍', '终', '注', '0k1+', ':shang76+']) expect(plain).toContain(words);
      expect(plain).not.toMatch(/山|1=F/);
      expect(out).not.toMatch(/NaN|undefined/);
    });
    it('goes back to the beginning without a repeat sign, and only once to 「', () => {
      const out = (text: string) => render(parse(text), { view: 'jianzi' });
      expect(out('x :|\nq: 散勾一')).toContain('从头再作');
      expect(out('|: x :| x :|\nq: 散勾一 散勾一')).toMatch(/从「再作.*从头再作/s);
    });
    const long = 'K:F\nM:none\n' + '|: x x x x x x x x :|\nq: 散勾一 名七六勾六,绰,上七,猱,下九 泛七撮一六 散勾一 散勾一 散勾一 散勾一 散勾一\n'.repeat(12);
    it.each(views)('%s stays on the page', view => {
      for (const width of [200, 360, 800]) {
        const out = render(parse(long), { view, width });
        const height = +out.match(/height="(\d+)"/)![1]!;
        expect(out.match(/mj-event/g)).toHaveLength(96);
        for (const [, x, y, w, h] of out.matchAll(/class="mj-event"[^>]*><rect x="([-\d.]+)" y="([-\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)) {
          expect(+x!).toBeGreaterThanOrEqual(0);
          expect(+x! + +w!).toBeLessThanOrEqual(width);
          expect(+y! + +h!).toBeLessThanOrEqual(height);
        }
      }
    });
    it('reads from right to left', () => {
      const out = render(parse(long), { view: 'jianzi-vertical', columnHeight: 300 });
      const xs = [...out.matchAll(/class="mj-event"[^>]*><rect x="([-\d.]+)"/g)].map(m => +m[1]!);
      expect(xs[0]).toBeGreaterThan(xs[10]!);
    });
    it('falls back to jianpu when there are no 减字', () => {
      expect(render(parse('1 2'), { view: 'jianzi' })).toBe(render(parse('1 2')));
    });
  });
  describe('as outlines', () => {
    const file = readFileSync(new URL('../fonts/JianZiPu.ttf', import.meta.url));
    const jianziFont = new JianziFont(file);
    it.each(['jianpu', 'jianzi', 'jianzi-vertical'] as const)('needs no font in the %s view', view => {
      const out = svg({ jianziFont, view });
      expect(out).not.toMatch(/JianZiPu|@font-face|NaN|undefined/);
      expect(out.match(/<path transform="[^"]+" d="M[^"]+z"/g)).toHaveLength(3);
      expect(out).toContain('<title>名九勾六,吟</title>');
    });
    // Glyph, advance, x and y, as HarfBuzz gives them.
    it.each(SHAPED)('places the parts of %s like HarfBuzz', (keys, expected) => {
      expect(jianziFont.shape(keys).map(g => [g.id, g.advance, g.x, g.y])).toEqual(expected);
    });
    it('reads an ArrayBuffer too', () => {
      const copy = new Uint8Array(file).buffer;
      expect(new JianziFont(copy).path('0k1+')).toBe(jianziFont.path('0k1+'));
    });
    it('turns down other files', () => {
      expect(() => new JianziFont(new Uint8Array(4))).toThrow('Not a TrueType font');
      expect(() => new JianziFont(new TextEncoder().encode('wOF2 and so on'))).toThrow('Not a TrueType font');
    });
  });
  it('embeds the font only when asked to and needed', () => {
    expect(svg()).not.toContain('@font-face');
    const font = 'a"b)</style>.ttf';
    expect(svg({ jianziFont: font })).toContain('src:url("a%22b)%3C/style%3E.ttf")');
    expect(render(parse('1 2'), { jianziFont: font })).not.toContain('@font-face');
  });
});
