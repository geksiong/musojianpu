/** What each instrument sounds like, as numbers for the player. */
import type { Score } from './types.js';

/** A resonance that stays where it is whatever the note: Hz, dB, and how narrow. */
export type Resonance = [frequency: number, gain: number, q: number];

interface Common {
  /** The body, skin or mouth that all notes of a voice go through. */
  body?: Resonance[];
  /** Evens out how loud the instruments are. 1 if left out. */
  level?: number;
}

/** A string that is plucked or struck, and then fades by itself. */
export interface StringSound extends Common {
  kind: 'string';
  /** Seconds until a note is gone: `most`, or less for high notes, `base + fall / Hz`. */
  ring: { most: number; base: number; fall: number };
  /** Seconds to work out. */
  length: number;
  /** How fast the high overtones fade, from 0 to 0.5. */
  dull: number;
  /** Where it is touched, as a part of its length, and how soft that is, from 0 for a hard nail. Overtones that have no movement at that place are missing. A burst of noise if left out. */
  touch?: { place: number; soft: number };
  /** For several strings to a note: how far each is out of tune, in cents. */
  course?: number[];
  /** Harmonics last longer, as on the guqin. */
  long?: true;
}

/** A sound that is held by a bow or breath. */
export interface HeldSound extends Common {
  kind: 'held';
  /** How loud each overtone is, from the first, or a wave that every browser has. */
  wave: 'sawtooth' | number[];
  /** Overtones above this many times the note are weakened. */
  open: number;
  /** Seconds. */
  attack: number;
  /** How much rushing air there is, and how many times that at the start of a note. */
  air?: number;
  chiff?: number;
  /** The swing of a long note where none is written, in semitones to each side. */
  swing: number;
}

export type Sound = StringSound | HeldSound;

const bow = { kind: 'held', wave: 'sawtooth', open: 5, attack: 0.06, swing: 0.06 } as const;

const SOUNDS = {
  erhu: { ...bow },
  gaohu: { ...bow, open: 7, body: [[1500, 5, 1.5], [3200, 6, 1.5]] },
  zhonghu: { ...bow, open: 3.5, attack: 0.08, body: [[320, 5, 1], [2500, -8, 0.7]] },
  banhu: { ...bow, open: 8, attack: 0.045, body: [[400, -8, 0.8], [1250, 11, 2.5], [2600, 6, 2]] },
  jinghu: { ...bow, open: 10, attack: 0.035, body: [[600, -9, 0.7], [2300, 10, 2], [4200, 8, 2]] },
  violin: { ...bow, open: 7, attack: 0.07, swing: 0.12, body: [[480, 4, 2], [1100, -4, 1.5], [2700, 5, 1.2]] },
  cello: { ...bow, open: 6, attack: 0.09, swing: 0.1, body: [[220, 5, 1.5], [600, 3, 1.5], [2000, -5, 0.8]], level: 0.8 },

  dizi: { kind: 'held', wave: [1, 0.75, 0.6, 0.5, 0.42, 0.34, 0.28, 0.2, 0.15, 0.1, 0.07, 0.05], open: 9, attack: 0.025, air: 0.1, chiff: 3, swing: 0.05, body: [[4500, 7, 1]] },
  xiao: { kind: 'held', wave: [1, 0.16, 0.08, 0.02], open: 3, attack: 0.09, air: 0.22, chiff: 1.5, swing: 0.08, level: 0.8 },
  shakuhachi: { kind: 'held', wave: [1, 0.5, 0.22, 0.12, 0.05, 0.03], open: 4, attack: 0.07, air: 0.5, chiff: 4, swing: 0.12, body: [[1100, 4, 1]], level: 0.8 },
  flute: { kind: 'held', wave: [1, 0.45, 0.2, 0.08, 0.04, 0.02], open: 6, attack: 0.045, air: 0.1, chiff: 2, swing: 0.12 },
  suona: { kind: 'held', wave: [0.5, 0.8, 1, 0.95, 0.8, 0.65, 0.5, 0.4, 0.32, 0.25, 0.2, 0.15, 0.1, 0.08], open: 14, attack: 0.03, air: 0.02, swing: 0.1, body: [[500, -5, 0.8], [2400, 8, 1.5]] },
  sheng: { kind: 'held', wave: [1, 0.3, 0.7, 0.2, 0.5, 0.15, 0.32, 0.1, 0.2, 0.06, 0.12], open: 9, attack: 0.05, air: 0.015, swing: 0 },
  voice: { kind: 'held', wave: 'sawtooth', open: 12, attack: 0.08, air: 0.04, swing: 0.2, body: [[750, 13, 3], [1150, 10, 4], [2100, -10, 1], [2900, 8, 4]] },

  guqin: { kind: 'string', ring: { most: 14, base: 14, fall: 0 }, length: 8, dull: 0.5, long: true },
  guzheng: { kind: 'string', ring: { most: 6, base: 1.2, fall: 900 }, length: 4, dull: 0.5 },
  pipa: { kind: 'string', ring: { most: 2.6, base: 0.9, fall: 400 }, length: 2.5, dull: 0.35, touch: { place: 0.09, soft: 0.5 }, body: [[260, -7, 0.8], [620, 6, 2], [1700, 5, 1.5]] },
  liuqin: { kind: 'string', ring: { most: 1.8, base: 0.7, fall: 300 }, length: 2, dull: 0.25, touch: { place: 0.07, soft: 0.3 }, body: [[400, -9, 0.8], [1100, 6, 2], [3000, 6, 1.5]], level: 1.2 },
  ruan: { kind: 'string', ring: { most: 3.5, base: 1, fall: 500 }, length: 3, dull: 0.5, touch: { place: 0.22, soft: 1.3 }, body: [[210, 6, 1.5], [2400, -9, 0.7]], level: 0.65 },
  yangqin: { kind: 'string', ring: { most: 5, base: 1.8, fall: 900 }, length: 4, dull: 0.2, touch: { place: 0.125, soft: 0.8 }, course: [-5, 0, 6], body: [[350, -4, 0.8], [2600, 4, 1]], level: 0.65 }
} satisfies Record<string, Sound>;

export type Instrument = keyof typeof SOUNDS;

export const soundOf = (instrument: Instrument): Sound => SOUNDS[instrument];

/** The first that fits counts, so 琴 and 胡 come after the names that hold them. */
const NAMES: [RegExp, Instrument][] = [
  [/gaohu|高胡/i, 'gaohu'],
  [/zhonghu|中胡/i, 'zhonghu'],
  [/banhu|板胡/i, 'banhu'],
  [/jinghu|京胡/i, 'jinghu'],
  [/erhu|huqin|胡/i, 'erhu'],
  [/cello|大提琴/i, 'cello'],
  [/violin|提琴/i, 'violin'],
  [/shakuhachi|尺八/i, 'shakuhachi'],
  [/suona|[唢嗩]/i, 'suona'],
  [/sheng(?!\w)|笙/i, 'sheng'],
  [/xiao|[箫簫]/i, 'xiao'],
  [/dizi|笛/i, 'dizi'],
  [/flute/i, 'flute'],
  [/voice|vocal|[唱声聲]/i, 'voice'],
  [/guqin|古琴|七弦琴/i, 'guqin'],
  [/yangqin|[扬揚洋]琴/i, 'yangqin'],
  [/liuqin|柳琴/i, 'liuqin'],
  [/pipa|琵琶/i, 'pipa'],
  [/ruan(?!\w)|阮/i, 'ruan'],
  [/guzheng|[筝箏琴]/i, 'guzheng']
];

/** From the name of the voice, or else `I:instrument`, or else the signs under the notes. */
export function instrumentOf(score: Score, voice: string): Instrument {
  const { name } = score.voices.find(v => v.id === voice) ?? {};
  for (const hint of [`${voice} ${name ?? ''}`, score.header.settings.instrument ?? '']) {
    const found = NAMES.find(([pattern]) => pattern.test(hint));
    if (found) return found[1];
  }
  const jianzi = score.blocks.some(b => b.kind === 'music' && b.voice === voice && b.measures.some(m => m.items.some(i => i.kind === 'note' && i.jianzi)));
  return jianzi ? 'guqin' : 'guzheng';
}
