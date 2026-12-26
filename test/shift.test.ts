import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse, shiftFingerings, type Note, type Pitch, type Score } from '../src/index.js';

const notes = (s: Score) => s.blocks.flatMap(b => (b.kind === 'music' ? b.measures.flatMap(m => m.items) : [])).filter((i): i is Note => i.kind === 'note');
const GUQIN = 'I:instrument guqin\nK:F\n';
const FLUTE = 'I:instrument shakuhachi\nK:F\n';
const score = (q: string, header: string) => parse(`${header}${q.replace(/\S+/g, 'x')}\nq: ${q}`);
const shift = (q: string, steps: number, header = GUQIN) => {
  const moved = shiftFingerings(score(q, header), steps);
  return [...moved.values()].map(v => (v.token || '_') + (v.unplayable ? '!' : '')).join(' ');
};
const semitones = (p: Pitch, steps = 0) => {
  const at = p.octave * 7 + p.degree - 1 + steps;
  return 12 * Math.floor(at / 7) + [0, 2, 4, 5, 7, 9, 11][((at % 7) + 7) % 7]! + ({ '#': 1, '##': 2, b: -1, bb: -2, '=': 0 }[p.accidental ?? p.carried ?? '=']);
};

describe('moving signs by steps of the scale', () => {
  it.each([
    ['散勾一 散挑二 散勾三', 1, '散勾二 名外挑二 散勾四'],
    ['名十勾五,绰,吟 大九挑七,上七六', 1, '名九勾五,绰,吟 大八四挑七,上七'],
    ['名十勾五 勾六 大九挑七', -1, '名十二勾五 名十一勾六 大十挑七'],
    ['散撮一六', 1, '散撮二七'],
    ['撮名十六｜三 上九', 1, '撮名九六｜四 上八'],
    ['泛七挑一,泛起 泛七抹三 泛七勾一,泛止', 1, '泛七挑二,泛起 泛七抹四 泛七勾二,泛止'],
    // 正调 in F has no harmonic for 4.
    ['泛七挑一,泛起 泛七抹四 泛七勾一,泛止', -1, '泛起! 泛七抹三 泛止!'],
    ['散勾一', -1, '_!'],
    ['散勾一,吟', -1, '_!']
  ] as const)('%s by %i', (q, steps, expected) => expect(shift(q, steps)).toBe(expected));
  it.each([
    ['ロ ツ,ユリ 甲ロ 乙リ', 1, 'ツ中メ レ,ユリ 甲ツ中メ ロ'],
    ['乙ロ 甲ロ ロ', -1, 'ロ大メ リ リ'],
    ['大甲ヒ,ユリ 乙ロ', 1, 'ユリ! ツ中メ']
  ] as const)('shakuhachi %s by %i', (q, steps, expected) => expect(shift(q, steps, FLUTE)).toBe(expected));

  it('gives every note the pitch the digits get', () => {
    const texts = ['guqin-pure', 'guqin-dual', 'shakuhachi-honkyoku', 'shakuhachi-modern']
      .map(n => readFileSync(new URL(`../examples/${n}.jianpu`, import.meta.url), 'utf8').replace(/^\|.*/gm, l => l.replace(/\[[^\]]*\]|[1-7][',]*/g, 'x')));
    const strings = [...'一二三四五六七'];
    texts.push(...['C', 'F', 'G', 'Bb'].map(key => `I:instrument guqin\nK:${key}\n${'x '.repeat(133)}\nq: ${
      strings.flatMap(s => [`散挑${s}`, ...['七', '七六', '八', '八五', '九', '九五', '十', '十一', '十二', '外'].flatMap(h => [`大${h}挑${s}`, h === '九' ? `上七六` : '勾' + s]).slice(0, 18)]).join(' ')}`));
    let checked = 0;
    for (const text of texts) for (const steps of [-2, -1, 1, 2, 7]) {
      const before = notes(parse(text));
      const moved = shiftFingerings(parse(text), steps);
      const tokens = before.flatMap(n => (moved.has(n.id) ? [n] : []));
      // One line with all signs; notes without a playable one are left out of the comparison.
      const flat = `${text.split('\n').filter(l => /^[IK]:/.test(l)).join('\n')}\n${tokens.map(n => (moved.get(n.id)!.unplayable ? '1' : 'x')).join(' ')}\nq: ${tokens.map(n => moved.get(n.id)!.token || '_').join(' ')}`;
      const after = parse(flat);
      expect(after.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
      notes(after).forEach((n, i) => {
        if (moved.get(tokens[i]!.id)!.unplayable) return;
        const set = (pitches: Pitch[], by = 0) => [...new Set(pitches.map(p => semitones(p, by)))].sort((a, b) => a - b);
        expect(set(n.pitches), `${tokens[i]!.jianzi?.text ?? tokens[i]!.shakuhachi?.text} by ${steps}`).toEqual(set(tokens[i]!.pitches, steps));
        checked++;
      });
    }
    expect(checked).toBeGreaterThan(1500);
  });
});
