/** Shakuhachi fingerings: reading tokens such as 甲ツメ,ユリ, working out what they sound, and drawing them. */
import { fluteTonic, toMidi } from './jianzi.js';
import { textWidth } from './svg.js';
import type { Note, Score, Shakuhachi, ShakuhachiMark, ShakuhachiRegister, ShakuhachiTechnique } from './types.js';

export type School = 'kinko' | 'tozan';

/** The same signs mean different things in the two schools, so everything below depends on this. */
export const schoolOf = (setting: string | undefined): School => (/tozan|都山/i.test(setting ?? '') ? 'tozan' : 'kinko');
export const isShakuhachi = (instrument: string | undefined) => /shakuhachi|尺八/i.test(instrument ?? '');

interface Fingering {
  /** Semitones above the lowest ロ, in 乙 and in 甲. */
  otsu: number;
  kan: number;
  /** For names that belong to one register whatever came before. */
  only?: 'otsu' | 'kan';
  /** What メ (and 半, for 都山) and 大メ take away, where that is not one and two semitones. */
  meri?: number;
  daimeri?: number;
}

const both = (otsu: number, more: Partial<Fingering> = {}): Fingering => ({ otsu, kan: otsu + 12, ...more });
const wide = { meri: 2 };

/**
 * Pitches for each name. 琴古 follows Masayuki Koga's chart, with other published charts where it is silent;
 * 都山 follows John Kaizan Neptune's.
 */
const FINGERINGS: Record<School, Record<string, Fingering>> = {
  kinko: {
    ロ: both(0), ツ: both(3, { meri: 2, daimeri: 3 }), レ: both(5), 二レ: both(4), ル: both(5), ウ: both(6), チ: both(7),
    リ: both(10, { ...wide, only: 'otsu' }), ヒ: both(10, { ...wide, only: 'kan' }), 四ヒ: both(9, { only: 'kan' }),
    ハ: { otsu: 10, kan: 24 }, 五ヒ: both(12), 五ハ: both(12), 四五ハ: both(12), イ: both(12), ア: both(12),
    二四五ハ: { otsu: 10, kan: 25 }, 二ハ: both(13, { only: 'kan' }), 三ハ: both(13, { only: 'kan' }), 四ハ: both(14, { only: 'kan' })
  },
  tozan: {
    ロ: both(0), ツ: both(3, { meri: 2, daimeri: 3 }), ル: both(3), レ: both(5), ウ: both(6), チ: both(7), イ: both(7),
    ハ: both(10, wide), ラ: both(10), ヒ: both(12), ピ: both(12, { only: 'kan' }), タ: both(13, { only: 'kan' }),
    四: both(14, { only: 'kan' })
  }
};
const REGISTERS: Record<string, ShakuhachiRegister> = { 乙: 'otsu', 甲: 'kan', 大甲: 'daikan' };
const MARKS: Record<string, ShakuhachiMark> = { 大メ: 'daimeri', 中メ: 'chumeri', 中: 'chumeri', メ: 'meri', カ: 'kari', 半: 'half' };
const TOKEN = /^(大甲|甲|乙)?(?:([二三四五]+)の?)?([ロツレチリハヒピウイルタアラ]|四$|四(?=半|メ|大メ|カ))([二三四五]*)(大メ|中メ|中|メ|カ|半)?$/;

const TECHNIQUES: [name: ShakuhachiTechnique, label: string, aliases: string][] = [
  ['atari', '当', '当り 当たり 当 アタリ'], ['uchi', '打', '打ち 打'], ['oshi', '押', '押し 押'], ['kiri', '切', '切り 切'],
  ['yuri', 'ユリ', 'ユ 揺り'], ['yokoyuri', '横ユリ', '横揺り'], ['tateyuri', '縦ユリ', '縦揺り'], ['mawashi', '回ユリ', '回しユリ 廻しユリ mawashiyuri'],
  ['korokoro', 'コロコロ', 'コロ koro'], ['karakara', 'カラカラ', 'カラ kara'], ['komi', 'コミ', 'コミ吹き komibuki'],
  ['muraiki', 'ムラ息', 'ムラ ムライキ 村息'], ['tamane', '玉音', 'タマ タマネ'], ['suri', 'スリ', '擦り'],
  ['nayashi', 'ナヤシ', '萎し 萎'], ['suriage', 'スリ上', '擦り上げ スリ上げ 擦上 suri-up'], ['surisage', 'スリ下', '擦り下げ スリ下げ 擦下 suri-down'],
  ['merikomi', 'メリ込', 'メリ込み メ込'], ['sori', 'ソリ', '反り'], ['otoshi', 'オトシ', '落とし 落']
];
const LABELS = Object.fromEntries(TECHNIQUES.map(([name, label]) => [name, label])) as Record<ShakuhachiTechnique, string>;
const ALIASES = new Map(TECHNIQUES.flatMap(([name, label, more]) => [name, label, ...more.split(' ')].map(a => [a, name] as const)));

const ROMAJI: Record<string, string> = {
  otsu: '乙', kan: '甲', daikan: '大甲', ro: 'ロ', tsu: 'ツ', re: 'レ', chi: 'チ', ri: 'リ', ha: 'ハ', hi: 'ヒ', pi: 'ピ', u: 'ウ', i: 'イ',
  ru: 'ル', ta: 'タ', a: 'ア', ra: 'ラ', meri: 'メ', chumeri: '中メ', daimeri: '大メ', kari: 'カ', half: '半', ni: '二', san: '三', shi: '四', yon: '四', go: '五', no: 'の'
};

/** Turns kan-tsu-meri into 甲ツメ. */
function fromRomaji(part: string): string {
  const m = part.toLowerCase().match(/^(?:sh[:：])?([a-z]+(?:[-_][a-z]+)*)$/);
  if (!m) return part;
  const segments = m[1]!.split(/[-_]/).map(s => ROMAJI[s]);
  return segments.every(Boolean) ? segments.join('') : part;
}

export const emptyShakuhachi = (text: string): Shakuhachi => ({ text, techniques: [] });

/** Reads one part of a token into `target`. Returns false if this school has no such sign. */
export function readShakuhachiPart(raw: string, target: Shakuhachi, school: School): boolean {
  const technique = ALIASES.get(raw) ?? ALIASES.get(raw.toLowerCase());
  if (technique) {
    target.techniques.push(technique);
    return true;
  }
  const m = fromRomaji(raw).replace(/リ$/, (s, at: number, all: string) => (/[メカ]/.test(all[at - 1] ?? '') ? '' : s)).match(TOKEN);
  if (!m || (m[2] && m[4])) return false;
  const [, register, before = '', kana, after = '', mark] = m;
  const name = before + after + kana;
  if (!FINGERINGS[school][name] || (mark === '半' && school === 'kinko')) return false;
  target.name = name;
  if (register) target.register = REGISTERS[register]!;
  if (mark) target.mark = MARKS[mark]!;
  return true;
}

/** MIDI number of the lowest ロ. A flute of 1.8 尺 is in D, and each 寸 more is about a semitone lower. */
export function lowestRo(flute: string | undefined): number {
  const digit = (s: string | undefined) => (s ? '一二三四五六七八九'.indexOf(s) + 1 || +s : 0);
  const words = (flute ?? '').match(/([12一二])\s*尺\s*(?:([1-9一二三四五六七八九])\s*寸)?/);
  const decimal = (flute ?? '').match(/[12]\.\d+/);
  const tenths = decimal ? +decimal[0] * 10 : words ? digit(words[1]) * 10 + digit(words[2]) : 18;
  return 62 - Math.round(tenths - 18);
}

/** Follows the register, which holds until the next 乙, 甲 or 大甲. */
export class ShakuhachiReader {
  private register: ShakuhachiRegister = 'otsu';
  private last?: number;

  get now(): ShakuhachiRegister {
    return this.register;
  }

  constructor(private readonly school: School, private readonly ro: number) {}

  /** The sounding pitch, or undefined if no fingering has been given yet. */
  read(s: Shakuhachi): number | undefined {
    const fingering = s.name ? FINGERINGS[this.school][s.name] : undefined;
    if (!fingering) return this.last;
    this.register = s.register ?? fingering.only ?? this.register;
    const base = this.register === 'otsu' ? fingering.otsu : fingering.kan + (this.register === 'daikan' ? 12 : 0);
    const { meri = 1, daimeri = 2 } = fingering;
    // 都山 calls the deep one 半音 and the shallow one メリ, where 琴古 says メリ and 中メリ.
    const change = { half: -meri, meri: this.school === 'tozan' ? -1 : -meri, chumeri: -1, daimeri: -daimeri, kari: 1 };
    this.last = this.ro + base + (s.mark ? change[s.mark] : 0);
    return this.last;
  }
}

/** Usual fingerings, by semitones above the lowest ロ within a register. The first two only go below 乙ロ. */
const USUAL: Record<School, Record<ShakuhachiRegister, string[]>> = {
  kinko: {
    otsu: ['ロ大メ', 'ロメ', 'ロ', 'ツメ', 'ツ中メ', 'ツ', 'レメ', 'レ', 'ウ', 'チ', 'リメ', 'リ中メ', 'リ'],
    kan: ['', 'ロメ', 'ロ', 'ツメ', 'ツ中メ', 'ツ', 'レメ', 'レ', 'チメ', 'チ', 'ヒメ', 'ヒ中メ', 'ヒ', '五ヒメ', '五ヒ', '三ハ', '四ハ'],
    daikan: ['', '', '', '', '', 'ツ', 'レメ', 'レ', 'チメ', 'チ', 'ヒメ', 'ヒ中メ', 'ヒ']
  },
  tozan: {
    otsu: ['ロ大メ', 'ロ半', 'ロ', 'ツ半', 'ツメ', 'ツ', 'レ半', 'レ', 'チ半', 'チ', 'ハ半', 'ハメ', 'ハ'],
    kan: ['', 'ロ半', 'ロ', 'ツ半', 'ツメ', 'ツ', 'レ半', 'レ', 'チ半', 'チ', 'ハ半', 'ハメ', 'ハ', 'ピ半', 'ピ', 'タ', '四'],
    daikan: ['', '', '', '', '', 'ツ', 'レ半', 'レ', 'チ半', 'チ', 'ハ半', 'ハメ', 'ハ']
  }
};

/** The usual fingering for a pitch, given in semitones above the lowest ロ. */
export function usualFingering(steps: number, school: School): Shakuhachi | undefined {
  for (const [register, base] of [['otsu', 0], ['kan', 12], ['daikan', 24]] as const) {
    const text = USUAL[school][register][steps - base + 2];
    if (!text) continue;
    const s = emptyShakuhachi(text);
    readShakuhachiPart(text, s, school);
    return { ...s, register };
  }
  return undefined;
}

/**
 * Fingerings by note id for a score that shows nothing else: as written, or put into the other school's signs. Notes
 * without one get the usual fingering for their pitch. `register` is only set where it changes.
 */
export function spellFingerings(score: Score, school: School): Map<string, Shakuhachi> {
  const { settings, key: firstKey } = score.header;
  const written = schoolOf(settings.school);
  const ro = lowestRo(settings.flute);
  const found = new Map<string, Shakuhachi>();
  for (const { id } of score.voices) {
    const reader = new ShakuhachiReader(written, ro);
    let key = firstKey;
    let register: ShakuhachiRegister | undefined;
    for (const block of score.blocks) {
      if (block.kind !== 'music' || block.voice !== id) continue;
      for (const item of block.measures.flatMap(m => m.items)) {
        if (item.kind === 'change') key = item.key ?? key;
        if (item.kind !== 'note') continue;
        const given = item.shakuhachi;
        const blown = given && reader.read(given);
        const pitch = item.pitches[0];
        if (given?.name && written === school) {
          const now = reader.now;
          found.set(item.id, { ...given, register: given.register ?? (now === (register ?? 'otsu') ? undefined : now) });
          register = now;
          continue;
        }
        const midi = blown ?? (pitch && toMidi(pitch, fluteTonic(key)));
        const usual = midi === undefined ? undefined : usualFingering(midi - ro, school);
        if (!usual) {
          if (given) found.set(item.id, given);
          continue;
        }
        const changed = usual.register !== (register ?? 'otsu');
        register = usual.register;
        found.set(item.id, {
          ...usual, text: [usual.text, given?.text].filter(Boolean).join(' = '), techniques: given?.techniques ?? [],
          register: changed ? register : undefined
        });
      }
    }
  }
  return found;
}

const SIGNS: Record<ShakuhachiRegister, string> = { otsu: '乙', kan: '甲', daikan: '大甲' };

/** Fingered notes of one voice after another, each with the register it is in and its pitch. */
function* blownNotes(score: Score): Generator<{ voice: string; note: Note; given: Shakuhachi; register: ShakuhachiRegister; steps?: number }> {
  const ro = lowestRo(score.header.settings.flute);
  for (const { id } of score.voices) {
    const reader = new ShakuhachiReader(schoolOf(score.header.settings.school), ro);
    for (const block of score.blocks) {
      if (block.kind !== 'music' || block.voice !== id) continue;
      for (const note of block.measures.flatMap(m => m.items)) {
        if (note.kind !== 'note' || !note.shakuhachi) continue;
        const midi = reader.read(note.shakuhachi);
        yield { voice: id, note, given: note.shakuhachi, register: reader.now, steps: midi === undefined ? undefined : midi - ro };
      }
    }
  }
}

/** The register each fingered note is in, by note id, whether it is written there or carried over. */
export const shakuhachiRegisters = (score: Score): Map<string, ShakuhachiRegister> =>
  new Map([...blownNotes(score)].filter(b => b.given.name).map(b => [b.note.id, b.register]));

/**
 * Writes the fingerings of all notes again in the signs of a school, after `move` has changed their pitch. A token is
 * undefined if there is no fingering for it; `rest` is what it has besides the fingering.
 */
export function respellNotes(score: Score, school: School, move: (note: Note, midi: number) => number) {
  const { settings } = score.header;
  const written = schoolOf(settings.school);
  const ro = lowestRo(settings.flute);
  const registers = new Map<string, ShakuhachiRegister>();
  return [...blownNotes(score)].map(({ voice, note, given, steps }): { note: Note; token?: string; rest: string } => {
    if (!given.name || steps === undefined) return { note, token: given.text, rest: given.text };
    const rest = given.text.split(/[,，]/).filter(part => {
      const read = emptyShakuhachi(part);
      return part && !(readShakuhachiPart(part, read, written) && read.name);
    });
    const usual = usualFingering(move(note, steps + ro) - ro, school);
    if (!usual) return { note, rest: rest.join(',') };
    const carried = FINGERINGS[school][usual.name!]!.only ?? registers.get(voice) ?? 'otsu';
    registers.set(voice, usual.register!);
    const sign = carried === usual.register ? '' : SIGNS[usual.register!];
    return { note, token: [sign + usual.text, ...rest].join(','), rest: rest.join(',') };
  });
}

/** The tokens of all `q:` lines in the signs of a school, by note id. They sound the same. */
export function respellShakuhachi(score: Score, school: School): Map<string, string> {
  if (schoolOf(score.header.settings.school) === school) return new Map([...blownNotes(score)].map(b => [b.note.id, b.given.text]));
  return new Map(respellNotes(score, school, (_, midi) => midi).map(({ note, token }) => [note.id, token ?? note.shakuhachi!.text]));
}

// ---- Drawing ----

export const KANA_FONT = "'Noto Serif JP', 'Noto Serif CJK JP', 'Hiragino Mincho ProN', 'Yu Mincho', serif";
/** 都山 writes a 半音 as the same sign, only smaller. */
export const smallKana = 0.66;
export const techniqueLabel = (name: ShakuhachiTechnique) => LABELS[name];

/** What stands to the left of the kana. */
export const sideMark = (s: Shakuhachi, school: School) =>
  ({ half: '', meri: 'メ', chumeri: school === 'tozan' ? 'メ' : '中', daimeri: '大メ', kari: 'カ' })[s.mark ?? 'half'];

const SIZE = 24;
const SMALL = 10.5;
const LINE = 12;

export interface FingeringText {
  text: string;
  x: number;
  /** Baseline, counted down from the top. */
  y: number;
  size: number;
  accent?: boolean;
}

/** A fingering centred on 0: the kana with its register and メリ beside it, and techniques underneath. */
export function shakuhachiGlyphs(s: Shakuhachi, school: School): { texts: FingeringText[]; extent: [number, number]; height: number } {
  const texts: FingeringText[] = [];
  let left = 0;
  let right = 0;
  let y = 0;
  if (s.name) {
    const kana = s.name.at(-1)!;
    const size = s.mark === 'half' ? SIZE * smallKana : SIZE;
    const mark = sideMark(s, school);
    const register = { otsu: '乙', kan: '甲', daikan: '大甲' }[s.register ?? 'otsu'];
    const beside = s.name.slice(0, -1);
    texts.push({ text: kana, x: -size / 2, y: SIZE * 0.88, size });
    left = right = size / 2;
    if (mark) {
      left += textWidth(mark, SMALL);
      texts.push({ text: mark, x: -left, y: SIZE * 0.88, size: SMALL });
    }
    if (s.register) texts.push({ text: register, x: size / 2, y: SMALL * 0.85, size: SMALL, accent: true });
    if (beside) texts.push({ text: beside, x: size / 2, y: SIZE * 0.95, size: SMALL });
    right += Math.max(s.register ? textWidth(register, SMALL) : 0, textWidth(beside, SMALL));
    y = SIZE;
  }
  for (const name of s.techniques) {
    const label = LABELS[name];
    const width = textWidth(label, SMALL);
    texts.push({ text: label, x: -width / 2, y: y + LINE * 0.85, size: SMALL, accent: true });
    left = Math.max(left, width / 2);
    right = Math.max(right, width / 2);
    y += LINE;
  }
  return { texts, extent: [left, right], height: y };
}
