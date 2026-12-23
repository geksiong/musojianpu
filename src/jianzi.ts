/** Guqin 减字: reading tokens such as 名九勾六, working out what they sound, and spelling them for the JianZiPu font. */
import type { Jianzi, JianziActionName, JianziFinger, JianziStroke, Pitch } from './types.js';

const FINGERS: Record<string, JianziFinger> = { 大: 'thumb', 食: 'index', 中: 'middle', 名: 'ring', 跪: 'kneeling' };
const STROKES: Record<string, JianziStroke> = {
  勾: 'gou', 剔: 'ti', 抹: 'mo', 挑: 'tiao', 打: 'da', 摘: 'zhai', 劈: 'pi', 托: 'tuo', 历: 'li', 撮: 'cuo', 反撮: 'fancuo',
  轮: 'lun', 滚: 'gun', 拂: 'fu', 锁: 'suo', 拨: 'bo', 如一: 'ruyi'
};
const ACTIONS: Record<string, JianziActionName> = {
  上: 'shang', 下: 'xia', 绰: 'chuo', 注: 'zhu', 吟: 'yin', 猱: 'nao', 撞: 'zhuang', 掐起: 'qiaqi', 掐: 'qiaqi',
  进复: 'jinfu', 退复: 'tuifu', 罨: 'yan', 带起: 'daiqi', 泛起: 'fanqi', 泛止: 'fanzhi'
};
const NUMERALS = '一二三四五六七八九';
const TRADITIONAL: Record<string, string> = { 綽: '绰', 進: '进', 復: '复', 帶: '带', 歷: '历', 輪: '轮', 滾: '滚', 鎖: '锁', 撥: '拨', 徽: '' };

/** Pinyin spellings, for the hyphenated form ming-9-gou-6. */
const PINYIN: Record<string, string> = { san: '散', fan: '泛', shi: '食', zhong: '中', ming: '名', gui: '跪', an: '' };
for (const table of [STROKES, ACTIONS]) for (const [zh, name] of Object.entries(table)) if (zh !== '掐') PINYIN[name] = zh;

const HUI = '十[一二三](?:[一二三四五六七八九半])?|十[四五六七八九半外]?|[一二三四五六七八九][一二三四五六七八九半外]?|外|\\d{1,2}(?:\\.\\d)?';
const CORE = new RegExp(
  `^([散泛大食中名跪])?(${HUI})?(反撮|如一|掐起|带起|[勾剔抹挑打摘劈托历撮轮滚拂锁拨罨掐])?([一二三四五六七1-7]{0,2})$`
);
const SLIDE = new RegExp(`^([上下])(${HUI})$`);

/** 九 → 9, 七六 → 7.6, 十八 → 10.8, 十三 → 13. */
function readHui(raw: string): string | undefined {
  if (raw === '外') return raw;
  let hui = raw;
  if (!/^\d/.test(raw)) {
    const m = raw.match(/^(十[一二三]?|.)(.?)$/)!;
    const whole = m[1]![0] === '十' ? 10 + (NUMERALS.indexOf(m[1]![1] ?? '') + 1) * Number(m[1]!.length > 1) : NUMERALS.indexOf(m[1]!) + 1;
    const part = m[2] === '半' ? 5 : m[2] === '外' ? 9 : m[2] ? NUMERALS.indexOf(m[2]) + 1 : 0;
    hui = part ? `${whole}.${part}` : String(whole);
  }
  return +hui >= 1 && +hui < 14 ? hui.replace(/\.0$/, '') : undefined;
}

/** Turns san-gou-1 into 散勾1. Pinyin "da" is both 大 and 打; it is the finger when it comes first. */
function fromPinyin(part: string): string | undefined {
  if (!/^[a-z]/i.test(part)) return part;
  const segments = part.toLowerCase().replace(/^(?:gq|jz)[:：]/, '').split(/[-_/]+/).filter(Boolean);
  let out = '';
  for (const s of segments) {
    const glued = s.match(/^(shang|xia)(\d.*)$/);
    if (glued) out += PINYIN[glued[1]!]! + glued[2];
    else if (/^s[1-7]$/.test(s)) out += s[1];
    else if (/^\d+(\.\d)?$/.test(s)) out += s;
    else if (s === 'wai') out += '外';
    else if (s === 'da') out += out ? '打' : '大';
    else if (s in PINYIN) out += PINYIN[s];
    else return undefined;
  }
  return out;
}

/** Reads one part of a token into `jianzi`. Returns false if it is not 减字. */
export function readJianziPart(raw: string, jianzi: Jianzi): boolean {
  const simplified = [...raw].map(c => TRADITIONAL[c] ?? c).join('');
  const part = fromPinyin(simplified);
  if (!part) return false;
  if (ACTIONS[part]) {
    jianzi.actions.push({ name: ACTIONS[part] });
    return true;
  }
  const slide = part.match(SLIDE);
  if (slide) {
    const hui = readHui(slide[2]!);
    if (!hui) return false;
    jianzi.actions.push({ name: ACTIONS[slide[1]!]!, hui });
    return true;
  }
  const m = part.match(CORE);
  if (!m) return false;
  const [, how, huiText, stroke, strings] = m;
  const hui = huiText ? readHui(huiText) : undefined;
  // A bare numeral says too little, and an open string is not stopped anywhere.
  if ((huiText && !hui) || (how === '散' && hui) || (!how && !stroke)) return false;
  if (how === '散') jianzi.sound = 'open';
  else if (how === '泛') jianzi.sound = 'harmonic';
  else if (how || hui) jianzi.sound = 'stopped';
  if (how && FINGERS[how]) jianzi.finger = FINGERS[how];
  if (hui) jianzi.hui = hui;
  if (stroke && STROKES[stroke]) jianzi.stroke = STROKES[stroke];
  else if (stroke) jianzi.actions.push({ name: ACTIONS[stroke]! });
  if (strings) jianzi.strings = [...strings].map(s => (NUMERALS.includes(s) ? NUMERALS.indexOf(s) + 1 : +s));
  return true;
}

export const emptyJianzi = (text: string): Jianzi => ({ text, strings: [], actions: [] });

// ---- Pitch ----

const DEGREES = [0, 2, 4, 5, 7, 9, 11];
const SPELLING: [degree: number, accidental?: '#' | 'b'][] =
  [[1], [1, '#'], [2], [3, 'b'], [3], [4], [4, '#'], [5], [5, '#'], [6], [7, 'b'], [7]];
/** 正调: C D F G A c d. */
const STANDARD = [48, 50, 53, 55, 57, 60, 62];
/** Sounding share of the string when it is stopped at each 徽, then at 外. */
const LENGTHS = [1 / 8, 1 / 6, 1 / 5, 1 / 4, 1 / 3, 2 / 5, 1 / 2, 3 / 5, 2 / 3, 3 / 4, 4 / 5, 5 / 6, 7 / 8, 0.92];
const OUTSIDE = 8 / 9;
const HARMONICS = [36, 31, 28, 24, 19, 28, 12, 28, 19, 24, 28, 31, 36];

function tonic(key: string): number {
  const pc = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[key[0]!]! + (key[1] === '#' ? 1 : key[1] === 'b' ? -1 : 0);
  return 48 + ((pc + 12) % 12);
}

/**
 * Open strings as MIDI numbers. A tuning is seven jianpu digits, lowest string first. Without octave marks they rise
 * from the first string, which is always tuned near C.
 */
export function openStrings(tuning: string | undefined, key: string): number[] {
  const digits = [...(tuning ?? '').matchAll(/([#b]?)([1-7])([',]*)/g)];
  if (digits.length !== 7) return STANDARD;
  const base = tonic(key);
  const marked = digits.some(d => d[3]);
  let previous: number | undefined;
  return digits.map(([, accidental, degree, marks]) => {
    let midi = base + DEGREES[+degree! - 1]! + (accidental === '#' ? 1 : accidental === 'b' ? -1 : 0);
    if (marked) for (const c of marks!) midi += c === "'" ? 12 : -12;
    else if (previous === undefined) midi -= 12 * Math.round((midi - STANDARD[0]!) / 12);
    else midi += 12 * (Math.floor((previous - midi) / 12) + 1);
    previous = midi;
    return midi;
  });
}

function stoppedInterval(hui: string): number {
  if (hui === '外') return Math.round(-12 * Math.log2(OUTSIDE));
  const at = Math.floor(+hui);
  const from = LENGTHS[at - 1]!;
  return Math.round(-12 * Math.log2(from + (LENGTHS[at]! - from) * (+hui - at)));
}

const harmonicInterval = (hui: string) => HARMONICS[Math.min(13, Math.max(1, Math.round(hui === '外' ? 13 : +hui))) - 1]!;

/** Follows the hand through a piece, since 减字 leave out whatever stays the same as before. */
export class JianziReader {
  private string?: number;
  private stopped?: string;
  private harmonic?: string;
  private inHarmonics = false;
  private ring?: { string: number; hui: string };
  private last: number[] = [];

  /** Sounding pitches, or an empty list if the 减字 so far don't settle them. */
  read(j: Jianzi, open: number[]): number[] {
    const has = (name: JianziActionName) => j.actions.some(a => a.name === name);
    if (has('fanqi')) this.inHarmonics = true;
    let sounding: number[] | undefined;
    const plucked = Boolean(j.stroke || j.strings.length || j.sound);
    if (plucked) {
      const strings = j.strings.length ? j.strings : this.string ? [this.string] : [];
      const harmonic = j.sound === 'harmonic' || (this.inHarmonics && j.sound !== 'open');
      const hui = j.hui ?? (harmonic ? this.harmonic : this.stopped);
      const isPinch = j.stroke === 'cuo' || j.stroke === 'fancuo' || j.stroke === 'bo';
      sounding = strings.flatMap((s, i) => {
        // In a stopped 撮 the first string is open and the second one stopped.
        if (j.sound === 'open' || (isPinch && !harmonic && i === 0 && strings.length > 1)) return [open[s - 1]!];
        if (!hui) return [];
        return [open[s - 1]! + (harmonic ? harmonicInterval(hui) : stoppedInterval(hui))];
      });
      if (sounding.length < strings.length) sounding = [];
      if (j.sound !== 'open' && hui) {
        if (harmonic) this.harmonic = hui;
        else this.stopped = hui;
      }
      this.string = strings.at(-1) ?? this.string;
      if (this.string && hui && !harmonic && (j.finger === 'ring' || j.finger === 'kneeling')) this.ring = { string: this.string, hui };
    }
    for (const { hui } of j.actions) {
      if (!hui) continue;
      this.stopped = hui;
      if (!plucked && this.string) sounding = [open[this.string - 1]! + stoppedInterval(hui)];
    }
    if (!plucked && this.string && has('daiqi')) sounding = [open[this.string - 1]!];
    // The thumb plucks away and leaves the note under the ring finger.
    if (!plucked && has('qiaqi') && this.ring && this.ring.string === this.string) {
      this.stopped = this.ring.hui;
      sounding = [open[this.string - 1]! + stoppedInterval(this.stopped)];
    }
    if (has('fanzhi')) this.inHarmonics = false;
    this.last = [...new Set(sounding ?? this.last)];
    return this.last;
  }
}

/** Highest first, like a chord. */
export const toPitches = (midi: number[], key: string): Pitch[] =>
  [...midi].sort((a, b) => b - a).map(m => {
    const steps = m - tonic(key);
    const [degree, accidental] = SPELLING[((steps % 12) + 12) % 12]!;
    const pitch: Pitch = { degree, octave: Math.floor(steps / 12) };
    if (accidental) pitch.accidental = accidental;
    return pitch;
  });

// ---- Font ----

const FINGER_KEYS: Record<JianziFinger, string> = { thumb: 'v', index: 'f', middle: 'd', ring: 's', kneeling: 'x' };
const STROKE_KEYS: Partial<Record<JianziStroke, string>> = {
  gou: 'k', ti: 'i', mo: 'j', tiao: 'u', da: 'l', zhai: 'o', pi: 'n', tuo: 'h', li: 'U', lun: 'lun'
};
const PINCH_KEYS: Partial<Record<JianziStroke, string>> = { cuo: 'C', fancuo: 'FC', bo: 'B' };
const SWEEP_KEYS: Partial<Record<JianziStroke, string>> = { gun: 'gun', fu: 'fu', suo: 'suo' };
const ACTION_KEYS: Partial<Record<JianziActionName, string>> = {
  yin: ':yin', nao: ':nao', zhuang: ':zhuang', daiqi: ':daiqi', qiaqi: 'c', jinfu: ':jinfu4', tuifu: ':tuifu4', yan: ':V',
  fanqi: ':fanqi', fanzhi: ':fanzhi'
};

/** The font writes 1,2 where 12 would be read as twelve. */
const pair = (a: number | string, b: number | string) => (String(a) === '1' && +b <= 3 ? `1,${b}` : `${a}${b}`);

function slideKey(hui: string): string {
  if (hui === '外') return 'wai';
  const [whole, part] = hui.split('.');
  return !part ? whole! : part === '5' ? `${whole}ban` : pair(whole!, part);
}

/** What to type in the JianZiPu font: signs before the character, the character itself, and signs after it. */
export function spellJianzi(j: Jianzi): { before: string[]; core?: string; after: string[] } {
  const names = j.actions.map(a => a.name);
  const before = names.includes('fanqi') ? [':fanqi+'] : [];
  let approach = names.includes('chuo') ? '/' : names.includes('zhu') ? '\\' : '';
  const strings = j.strings;
  const harmonic = j.sound === 'harmonic' ? 'fy' : '';
  const finger = j.finger ? FINGER_KEYS[j.finger] : '';
  const hui = j.sound === 'open' ? '0' : j.hui === '外' ? 'wai' : j.hui ?? '';
  let core: string | undefined;
  let merged: JianziActionName | undefined;

  if (j.stroke === 'ruyi') core = ':ru1+';
  else if (j.stroke && SWEEP_KEYS[j.stroke]) {
    core = `:${SWEEP_KEYS[j.stroke]}${strings.length > 1 ? pair(strings[0]!, strings[1]!) : strings[0] ?? ''}+`;
  } else if (j.stroke && PINCH_KEYS[j.stroke]) {
    const side = (s: number | undefined) => finger + hui + approach + (hui && hui !== '0' && !approach && s ? ',' : '') + (s ?? '');
    const first = strings.length < 2 || j.sound === 'open' || harmonic || !(finger || hui) ? side(strings[0]) : `0${strings[0]}`;
    core = harmonic + PINCH_KEYS[j.stroke] + first + (strings.length > 1 ? `|${side(strings[1])}` : '') + '+';
    approach = '';
  } else if (j.stroke || j.sound || strings.length) {
    // 掐起 and 罨 take the place of a stroke when they have a string of their own.
    let stroke = j.stroke ? STROKE_KEYS[j.stroke]! : '';
    if (!stroke) {
      merged = names.find(n => n === 'qiaqi' || n === 'yan');
      if (merged) stroke = merged === 'yan' ? 'V' : 'c';
    }
    const comma = hui && hui !== '0' && !approach && !stroke && strings.length ? ',' : '';
    const text = strings.length > 1 ? pair(strings[0]!, strings[1]!) : strings[0] ?? '';
    core = `${harmonic}${finger}${hui}${approach}${stroke}${comma}${text}+`;
  } else if (approach) core = `${approach}+`;

  const after = j.actions.flatMap(({ name, hui: target }) => {
    if (name === 'fanqi' || name === 'fanzhi' || name === 'chuo' || name === 'zhu' || name === merged) return [];
    if (name === 'shang' || name === 'xia') return [`:${name}${target ? slideKey(target) : ''}+`];
    return [`${ACTION_KEYS[name]}+`];
  });
  if (names.includes('fanzhi')) after.push(':fanzhi+');
  return core ? { before, core, after } : { before, after };
}
