/** Works out what a score sounds like: which notes, when and how loud, with repeats played out. */
import { add, compare, frac, toNumber, type Fraction } from './fraction.js';
import { fluteTonic, JianziReader, openStrings, stoppedInterval, tonic, toMidi, type HeldString } from './jianzi.js';
import type { Change, GraceGroup, Hairpin, JianziActionName, Measure, Meter, NavigationMark, Note, Pitch, Score, Tempo } from './types.js';
import { joinBars } from './voices.js';

export interface PlaybackNote {
  /** The note in the score. Notes that are tied, or reached by sliding along a guqin string, sound on under the id of the first one. */
  id: string;
  voice: string;
  /** In seconds. */
  start: number;
  duration: number;
  midi: number;
  /** 1 to 127, as in MIDI. */
  velocity: number;
  /** For notes that get louder or softer while they sound, in order of time. Starts at `velocity`, moves evenly from point to point, and stays at the last. */
  swell?: SwellPoint[];
  grace?: true;
  /** For slides: how far the sound is from `midi`, in order of time. It moves evenly from point to point, and stays at the last. */
  bend?: BendPoint[];
  /** Comes on top of `bend`. More than one only where a guqin note changes on the way. */
  vibrato?: Vibrato[];
  /** For 花舌: how many times a second the tongue interrupts the sound. */
  flutter?: number;
  /** For 飞指: each time a finger passes over an open hole. The note is lower, duller and softer until the finger has gone by. */
  covered?: Covered[];
  /** For notes that do not have the usual sound: 泛音, 绞弦 and 煞音. */
  colour?: 'harmonic' | 'twisted' | 'choked';
}

export interface Covered {
  /** Seconds from the start of the note. */
  at: number;
  duration: number;
  /** How far the pitch drops, on top of `bend`. Below 0. */
  semitones: number;
}

/** Two points at the same time are a sudden change. */
export interface SwellPoint {
  /** Seconds from the start of the note. */
  at: number;
  velocity: number;
}

/** The pitch swings between `low` and `high`, in semitones from where it would be. */
export interface Vibrato {
  /** Seconds from the start of the note. */
  at: number;
  duration: number;
  /** Swings per second. */
  rate: number;
  low: number;
  high: number;
}

export interface BendPoint {
  /** Seconds from the start of the note. */
  at: number;
  semitones: number;
}

/** A note, rest or `-` as playback passes it, for highlighting. Comes back once for every time it is played. */
export interface PlaybackEvent {
  id: string;
  voice: string;
  start: number;
  duration: number;
}

export interface Playback {
  /** In order of time. */
  notes: PlaybackNote[];
  events: PlaybackEvent[];
  /** The bars in the order they are played, repeats and all. */
  bars: PlaybackBar[];
  /** In seconds. */
  duration: number;
}

export interface PlaybackBar {
  /** As in the score. */
  number: number;
  /** In seconds. */
  start: number;
  /** Length in quarter notes. */
  beats: number;
  /** The key in force, such as `Bb`. */
  key: string;
  /** The meter in force. The bar can be shorter or longer. */
  meter?: Meter | 'free';
  /** Where its beats fall, from its start to its end. Time moves evenly from point to point. */
  tempo: TempoPoint[];
}

export interface TempoPoint {
  /** Quarter notes from the start of the bar. */
  beat: number;
  /** Seconds from the start of the bar. */
  at: number;
}

export interface PlaybackOptions {
  /** Quarter notes per minute until the score gives a tempo. Default 80. */
  tempo?: number;
}

const FERMATA = 1.75;
const GRACE = 0.11;
const SLASHED_GRACE = 0.07;
const DYNAMICS: Record<string, number> = { ppp: 20, pp: 34, p: 48, mp: 62, mf: 76, f: 92, ff: 108, fff: 120 };
const HAIRPIN = 18;
/** How far a rit or accel changes the tempo, unless the score says where it leads. */
const GRADUAL: Record<string, number> = { rit: 2 / 3, accel: 1.4 };
/** Seconds for each note of a trill and each stroke of a tremolo. */
const TRILL = 0.075;
const STROKE = 0.08;
/** A half roll (半轮) is over after this. */
const HALF_ROLL = 0.35;
const SLIDE = 0.2;
/** Seconds from note to note of a 刮奏 or 历音, and the least there can be. A sweep takes up to half of its note. */
const SWEEP = 0.05;
const FASTEST = 0.035;
/** How much softer the notes on the way are. */
const PASSING = -12;
/** A 花指 passes this many strings. */
const FLOWER = 4;
/** Seconds from note to note of a spread chord. */
const SPREAD = 0.07;
/** The same for 扫 and 拂, which sound almost like one stroke. */
const STRUM = 0.018;
const FLUTTER = 22;
/** Seconds that a 剁音 takes to fall to its note, and how much louder it is. */
const CHOP = 0.06;
const CHOP_ACCENT = 12;
/** Seconds until the string is let go after a 点音. */
const TOUCH = 0.07;
/** Seconds for a 撞 to go up, and again to come back. */
const BUMP = 0.07;
/** For 飞指: seconds for the hand to go to and fro, from one pass over the hole to the one on the way back, and that the hole is covered. */
const RUB = 0.18;
const RUB_BACK = 0.075;
const COVERED = 0.04;
const ROLLS = new Set(['trem', 'lun', 'yao', 'gun']);
const COLOURS: Record<string, PlaybackNote['colour']> = { harm: 'harmonic', aharm: 'harmonic', jiao: 'twisted', sha: 'choked' };
type Swing = Pick<Vibrato, 'rate' | 'low' | 'high'>;
const VIBRATO: Record<string, Swing> = {
  vib: { rate: 5.5, low: -0.3, high: 0.3 },
  // Pressing a string only makes it higher.
  pvib: { rate: 5, low: 0, high: 0.7 },
  qizhen: { rate: 5.5, low: -0.2, high: 0.2 },
  yin: { rate: 5, low: -0.25, high: 0.25 },
  nao: { rate: 3.5, low: -0.5, high: 0.5 }
};
const YURI: Swing = { rate: 4.5, low: -0.35, high: 0.35 };
const PENTATONIC = [0, 2, 4, 7, 9];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
/** Movements along a guqin string that sound on without another stroke. */
const GLIDES = new Set<JianziActionName>(['shang', 'xia', 'chuo', 'zhu', 'yin', 'nao', 'zhuang', 'jinfu', 'tuifu', 'fanqi', 'fanzhi']);

export function playback(score: Score, options: PlaybackOptions = {}): Playback {
  const voices = score.voices.map(({ id }) => readVoice(score, id)).filter(v => v.bars.size);
  const numbers = [...new Set(voices.flatMap(v => [...v.bars.keys()]))].sort((a, b) => a - b);
  const tempo = quarters(score.header.tempo) ?? (options.tempo && options.tempo > 0 ? options.tempo : 80);
  const together = numbers.map(n => voices.flatMap(v => v.bars.get(n) ?? []));
  const clocks = timeBars(together, tempo);
  const bars = together.map((measures, i): Bar => {
    return {
      ...clocks[i]!,
      opens: measures.some(m => m.startBarline === '|:'), closes: measures.some(m => m.endBarline === ':|'),
      endsSection: measures.some(m => m.endBarline && m.endBarline !== '|'),
      endings: readEndings(measures.find(m => m.volta !== undefined)?.volta),
      marks: new Set(measures.flatMap(m => [...m.startMarks, ...m.endMarks]))
    };
  });
  const order = playingOrder(bars);

  const meters = inForce(together, 'meter', score.header.meter);
  const keys = inForce(together, 'key', score.header.key);
  let begin = 0;
  const played = order.map((b): PlaybackBar => {
    const { at, length, tempo: points } = bars[b]!;
    const start = begin;
    begin += at(toNumber(length));
    return { number: numbers[b]!, start, beats: toNumber(length), key: keys[b]!, ...(meters[b] && { meter: meters[b] }), tempo: points.map(beat => ({ beat, at: at(beat) })) };
  });

  const events: PlaybackEvent[] = [];
  const notes: PlaybackNote[] = [];
  let duration = 0;
  for (const voice of voices) {
    let from = 0;
    const player = new Player(voice.id, notes);
    for (const b of order) {
      const { at, length } = bars[b]!;
      let time = frac(0);
      for (const item of voice.bars.get(numbers[b]!)?.items ?? []) {
        if (item.kind === 'change') continue;
        const begun = time;
        time = add(time, item.duration);
        const start = from + at(toNumber(begun));
        const end = from + at(toNumber(time));
        events.push({ id: item.id, voice: voice.id, start, duration: end - start });
        const levels = voice.levels.get(item.id)!.map(({ at: beats, velocity }) => ({ at: from + at(toNumber(begun) + beats), velocity }));
        const added = voice.added.get(item.id);
        if (added) player.change(added.note, added.sound, start, end, levels);
        else if (item.kind === 'extension') player.hold(end, levels);
        else player.play(item, voice.sounds.get(item.id)!, start, end, levels);
      }
      from += at(toNumber(length));
    }
    player.finish();
    duration = Math.max(duration, from);
  }
  const byTime = (a: PlaybackEvent, b: PlaybackEvent) => a.start - b.start;
  return { notes: notes.sort(byTime), events: events.sort(byTime), bars: played, duration };
}

/** The key or meter of each bar. A change after its first note is for the next one. */
export function inForce<K extends 'key' | 'meter'>(bars: Measure[][], what: K, first: Change[K]): Change[K][] {
  let now = first;
  return bars.map(measures => {
    let here = now;
    for (const { items } of measures) {
      items.forEach((item, i) => {
        if (item.kind !== 'change' || !item[what]) return;
        now = item[what];
        if (items.slice(0, i).every(o => o.kind === 'change')) here = now;
      });
    }
    return here;
  });
}

// ---- Pitch and loudness ----

interface Sound {
  midi: number[];
  before: number[];
  after: number[];
  /** Added to the loudness of `after`. */
  afterAccent: number;
  velocity: number;
  /** How much louder an accent makes it. */
  accent: number;
  ornament: Ornament;
  sweep?: Sweep;
  colour?: PlaybackNote['colour'];
  /** A chord whose notes begin one after the other, this many seconds apart. */
  spread?: { up: boolean; each: number };
  /** Reached by a guqin slide from the note before. */
  glides?: boolean;
}

/** A run that leads into a note, or through a chord. */
interface Sweep {
  up: boolean;
  /** Strings that were passed ring on, as on the guzheng. */
  rings: boolean;
  /** From one end of a chord to the other. */
  through: boolean;
  /** The notes on the way, the closest to the written one first. */
  passing: number[];
}

/** What happens to a note while it sounds. Pitches are in semitones from the note. */
interface Ornament {
  /** Slides in from here. */
  from?: number;
  /** How long that takes, if it is quicker than usual. */
  slide?: number;
  /** Goes there and comes back. */
  turn?: number;
  /** The same, but at once and quickly. */
  bump?: number;
  /** Goes on to these, one after the other. */
  through?: number[];
  /** Slides away to here at the end. */
  to?: number;
  /** Alternates with this, for the highest note of a chord. */
  trill?: number;
  roll?: 'full' | 'half';
  /** Tongued this many times. */
  strokes?: number;
  flutter?: boolean;
  /** Fingers rub over the open holes. */
  rub?: boolean;
  vibrato?: Swing;
}

interface VoiceMusic {
  id: string;
  bars: Map<number, Measure>;
  /** By note id. Keys and dynamics hold as written, however often a passage is repeated. */
  sounds: Map<string, Sound>;
  /** What the markings on a `-` do to the note it belongs to, by the id of the `-`. */
  added: Map<string, { note: Note; sound: Sound }>;
  /** How loud the voice is from the beginning to the end of each note, rest and `-`, by id. `at` is in beats from its start. */
  levels: Map<string, SwellPoint[]>;
}

/** 减字 are for the guqin, even if the score does not name it. */
export function instrumentOf(score: Score, voice: string): string | undefined {
  const hasJianzi = () => score.blocks.some(b => b.kind === 'music' && b.voice === voice && b.measures.some(m => m.items.some(i => i.kind === 'note' && i.jianzi)));
  return score.header.settings.instrument ?? (hasJianzi() ? 'guqin' : undefined);
}

/** Pitch of the digit 1 without dots, in the register of the instrument. */
export function middleOne(key: string, instrument = ''): number {
  if (/^(guqin|古琴|七弦琴)$/i.test(instrument)) return tonic(key) - 12;
  if (/^(dizi|笛子?|曲笛|梆笛|竹笛)$/i.test(instrument)) return fluteTonic(key) + 12;
  return fluteTonic(key);
}

/** Distance to the next note of a scale, up or down. */
function neighbour(midi: number, one: number, scale: number[], direction: 1 | -1): number {
  let steps: number = direction;
  while (!scale.includes((((midi + steps - one) % 12) + 12) % 12)) steps += direction;
  return steps;
}

function readSweep(note: Note, midi: number[], one: number): Sweep | undefined {
  const name = note.decorations.map(d => d.name).find(n => /^(gua|li)(down)?$|^huazhi$/.test(n));
  if (!name || !midi.length) return undefined;
  const up = name === 'gua' || name === 'li';
  const rings = !name.startsWith('li');
  const through = name.startsWith('gua') && midi.length > 1;
  const [low, high] = [Math.min(...midi), Math.max(...midi)];
  const goal = up === through ? high : low;
  // A chord says how far to go; otherwise it is an octave.
  const far = through ? high - low : 12;
  const passing: number[] = [];
  let at = goal;
  while (name !== 'huazhi' || passing.length < FLOWER) {
    at += neighbour(at, one, rings ? PENTATONIC : MAJOR, up ? -1 : 1);
    if (Math.abs(at - goal) > far) break;
    if (!midi.includes(at)) passing.push(at);
  }
  return { up, rings, through, passing };
}

/** Quick notes of ornaments: a touch of the note above or below, before the note or as it ends. */
function readTouches(note: Note, midi: number | undefined, one: number): { before: number[]; after: number[] } {
  const before: number[] = [];
  const after: number[] = [];
  if (midi !== undefined) {
    for (const { name } of note.decorations) {
      if (name === 'da') before.push(midi, midi + neighbour(midi, one, MAJOR, -1));
      else if (name === 'bo') before.push(midi, midi + neighbour(midi, one, MAJOR, 1));
      else if (name === 'die') before.push(midi + neighbour(midi, one, MAJOR, 1));
      else if (name === 'zeng') after.push(midi + neighbour(midi, one, PENTATONIC, 1));
    }
  }
  return { before, after };
}

function readSpread(note: Note): Sound['spread'] {
  const has = (name: string) => note.decorations.some(d => d.name === name);
  if (has('sao')) return { up: true, each: STRUM };
  if (has('fu')) return { up: false, each: STRUM };
  return has('arp') ? { up: true, each: SPREAD } : undefined;
}

function readOrnament(note: Note, midi: number | undefined, one: number, held: HeldString | undefined): Ornament {
  const ornament: Ornament = {};
  if (midi === undefined) return ornament;
  const above = neighbour(midi, one, PENTATONIC, 1);
  const below = neighbour(midi, one, PENTATONIC, -1);
  for (const { name } of note.decorations) {
    ornament.vibrato = VIBRATO[name] ?? ornament.vibrato;
    if (name === 'su') ornament.from = below;
    else if (name === 'sd') ornament.from = above;
    else if (name === 'sr' || name === 'tuixian' || name === 'laxian') ornament.turn = above;
    else if (name === 'duo') Object.assign(ornament, { from: above, slide: CHOP });
    else if (name === 'dian') Object.assign(ornament, { from: neighbour(midi, one, MAJOR, 1), slide: TOUCH });
    else if (name === 'huashe') ornament.flutter = true;
    else if (name === 'feizhi') ornament.rub = true;
    else if (name === 'dtu') ornament.strokes = 2;
    else if (name === 'ttu') ornament.strokes = 3;
    else if (name === 'tr') ornament.trill = neighbour(midi, one, MAJOR, 1);
    else if (name === 'banlun') ornament.roll ??= 'half';
    else if (ROLLS.has(name)) ornament.roll = 'full';
  }
  for (const { name, hui } of note.jianzi?.actions ?? []) {
    ornament.vibrato = VIBRATO[name] ?? ornament.vibrato;
    if (name === 'chuo') ornament.from = below;
    else if (name === 'zhu') ornament.from = above;
    else if (name === 'jinfu') ornament.turn = above;
    else if (name === 'zhuang') ornament.bump = neighbour(midi, one, MAJOR, 1);
    else if (name === 'tuifu') ornament.turn = below;
    else if (hui && held?.hui && !held.harmonic) (ornament.through ??= []).push(stoppedInterval(hui) - stoppedInterval(held.hui));
  }
  for (const name of note.shakuhachi?.techniques ?? []) {
    if (/yuri$|^mawashi$/.test(name)) ornament.vibrato = YURI;
    if (name === 'nayashi') ornament.from = -1;
    else if (name === 'merikomi') ornament.to = -1;
    else if (name === 'sori') ornament.to = 1;
    else if (name === 'surisage' || name === 'otoshi') ornament.to = below;
    else if (name === 'suriage') ornament.to = above;
  }
  return ornament;
}

function readVoice(score: Score, id: string): VoiceMusic {
  const { settings, key: firstKey } = score.header;
  const instrument = instrumentOf(score, id);
  const bars = new Map<number, Measure>();
  const written: { note: Note; sound: Sound }[] = [];
  const added: VoiceMusic['added'] = new Map();
  const moments: Moment[] = [];
  let beats = 0;
  const reader = new JianziReader();
  const open = openStrings(settings.strings, firstKey);
  let key = firstKey;
  for (const block of score.blocks) {
    if (block.kind !== 'music' || block.voice !== id) continue;
    for (const m of block.measures) {
      const begun = bars.get(m.number);
      bars.set(m.number, begun ? joinBars(begun, m) : m);
      if (m.startBarline === '|:' && moments.length) moments.at(-1)!.last = true;
      for (const item of m.items) {
        if (item.kind === 'change') key = item.key ?? key;
        else {
          const start = beats;
          beats += toNumber(item.duration);
          const names = item.decorations.map(d => d.name);
          moments.push({
            id: item.id, start, end: beats, note: item.kind === 'note' ? written.length : written.length - 1,
            given: names.map(name => DYNAMICS[name]).find(v => v !== undefined),
            word: names.includes('cresc') ? 'crescendo' : names.includes('dim') ? 'diminuendo' : undefined
          });
        }
        if (item.kind === 'change') continue;
        const one = middleOne(key, instrument);
        const read = (note: Note, midi: number[], held?: HeldString) => {
          const touches = readTouches(note, midi[0], one);
          return {
            midi, before: touches.before, after: touches.after, afterAccent: touches.after.length ? PASSING : 0,
            colour: note.decorations.map(d => COLOURS[d.name]).find(Boolean), spread: readSpread(note), sweep: readSweep(note, midi, one), ornament: readOrnament(note, midi[0], one, held), velocity: 0, accent: 0
          };
        };
        if (item.kind === 'extension') {
          const held = written.at(-1);
          if (!held?.sound.midi.length || !item.decorations.length) continue;
          const note: Note = { ...held.note, decorations: item.decorations, jianzi: undefined, shakuhachi: undefined, graceBefore: undefined, graceAfter: undefined };
          added.set(item.id, { note, sound: read(note, held.sound.midi) });
          continue;
        }
        const pitch = (p: Pitch) => toMidi(p, one);
        const group = (g?: GraceGroup) => (g?.notes ?? []).map(pitch);
        const midi = [...new Set(item.pitches.map(pitch))];
        const { jianzi } = item;
        const plucked = !jianzi || Boolean(jianzi.stroke || jianzi.strings.length || jianzi.sound);
        if (jianzi) reader.read(jianzi, open);
        const sound = read(item, midi, plucked && jianzi ? reader.held.findLast(h => !h.open) : undefined);
        written.push({
          note: item, sound: {
            ...sound, ...(jianzi && plucked && reader.held.some(h => h.harmonic) && { colour: 'harmonic' as const }),
            before: [...group(item.graceBefore), ...sound.before], after: [...group(item.graceAfter), ...sound.after],
            glides: !plucked && jianzi.actions.length > 0 && jianzi.actions.every(a => GLIDES.has(a.name))
          }
        });
      }
      if (m.endBarline && m.endBarline !== '|' && moments.length) moments.at(-1)!.last = true;
    }
  }

  const levels = readLevels(moments, score.hairpins);
  for (const { id, note } of moments) {
    const own = written[note];
    if (own?.note.id !== id) continue;
    const { sound } = own;
    const has = (name: string) => own.note.decorations.some(d => d.name === name);
    sound.accent = has('sfz') ? 30 : has('accent') ? 16 : has('duo') ? CHOP_ACCENT : 0;
    sound.velocity = audible(levels.get(id)![0]!.velocity + sound.accent);
  }
  for (const [own, { sound }] of added) sound.velocity = audible(levels.get(own)![0]!.velocity);
  return { id, bars, levels, added, sounds: new Map(written.map(({ note, sound }) => [note.id, sound])) };
}

const audible = (velocity: number) => Math.round(Math.min(127, Math.max(10, velocity)));

/** A note, rest or `-` as it is written, for working out how loud it is. */
interface Moment {
  id: string;
  /** In beats from the start of the voice. */
  start: number;
  end: number;
  /** Which note it is or belongs to. */
  note: number;
  given?: number;
  /** `cresc` and `dim`. */
  word?: Hairpin['type'];
  /** At the end of a section. */
  last?: boolean;
}

/** Follows dynamics, hairpins, `cresc` and `dim` through a voice. */
function readLevels(moments: Moment[], hairpins: Hairpin[]): Map<string, SwellPoint[]> {
  const index = new Map(moments.map((m, i) => [m.id, i]));
  const opens = new Map<number, { type: Hairpin['type']; end: number }>();
  for (const { type, start, end } of hairpins) {
    const [from, to] = [index.get(start), index.get(end)];
    if (from !== undefined && to !== undefined && to >= from) opens.set(from, { type, end: to });
  }
  /** Where a swell stops: as its last note begins, or if it has no other note, at the end of it. */
  const until = (from: number, end: number) => {
    const { note, start, end: over } = moments[end]!;
    if (end > from && (opens.has(end) || moments[end]!.given !== undefined)) return start;
    return note === moments[from]!.note || moments[end - 1]?.note === note ? over : start;
  };
  /** A word lasts until the next dynamic, hairpin or opposite word, or the end of the section. */
  const wordFrom = (from: number, type: Hairpin['type'], level: number) => {
    let end = from;
    while (end + 1 < moments.length && !moments[end]!.last) {
      const { given, word } = moments[end + 1]!;
      // A dynamic that goes the other way starts afresh.
      if (given !== undefined && !leads(type, level, given)) break;
      end++;
      if (given !== undefined || opens.has(end) || (word && word !== type)) return { end, to: moments[end]!.start };
    }
    const { note } = moments[end]!;
    return { end, to: note === moments[from]!.note ? moments[end]!.end : moments.find(m => m.note === note)!.start };
  };

  const points: SwellPoint[] = [];
  let level = DYNAMICS.mf!;
  let swell: { type: Hairpin['type']; word: boolean; from: number; to: number; begin: number; target: number } | undefined;
  let hairpin: { type: Hairpin['type']; end: number } | undefined;
  const levelAt = (at: number) => (swell ? swell.begin + (swell.target - swell.begin) * Math.min(1, (at - swell.from) / (swell.to - swell.from)) : level);
  moments.forEach(({ start, given, word }, i) => {
    if (swell && start >= swell.to - 1e-9) {
      level = swell.target;
      points.push({ at: swell.to, velocity: level });
      swell = undefined;
    }
    if (hairpin && i >= hairpin.end) hairpin = undefined;
    const opened = opens.get(i);
    hairpin = opened ?? hairpin;
    // A dynamic on the way is passed through, and the hairpin goes on from there.
    const goesOn = opened ?? (given !== undefined ? hairpin : undefined);
    const type = goesOn?.type ?? (word && !hairpin && !(swell?.word && swell.type === word) ? word : undefined);
    if (given === undefined && !type) return;
    points.push({ at: start, velocity: levelAt(start) });
    level = given ?? levelAt(start);
    points.push({ at: start, velocity: level });
    swell = undefined;
    if (!type) return;
    let end: number;
    let to: number;
    if (goesOn) {
      const stop = moments.findIndex((m, n) => n > i && n <= goesOn.end && m.given !== undefined);
      end = stop < 0 ? goesOn.end : stop;
      to = until(i, end);
    } else ({ end, to } = wordFrom(i, type, level));
    if (to <= start) return;
    // A dynamic that goes the other way belongs to what comes next.
    const lead = moments[end]!.given !== undefined && end > i ? moments[end]!.given : moments[end + 1]?.given;
    const target = lead !== undefined && leads(type, level, lead) ? lead : level + (type === 'crescendo' ? HAIRPIN : -HAIRPIN);
    swell = { type, word: !goesOn, from: start, to, begin: level, target };
  });
  if (swell) points.push({ at: swell.to, velocity: swell.target });

  const levels = new Map<string, SwellPoint[]>();
  let next = 0;
  for (const { id, start, end } of moments) {
    // Points before this one are over, except the last, where the level comes from.
    while (next + 1 < points.length && points[next + 1]!.at <= start) next++;
    const near: SwellPoint[] = [];
    for (let i = next; i < points.length; i++) {
      near.push(points[i]!);
      if (points[i]!.at >= end) break;
    }
    levels.set(id, cut(near.length ? near : [{ at: 0, velocity: DYNAMICS.mf! }], start, end).map(p => ({ at: p.at - start, velocity: p.velocity })));
  }
  return levels;
}

const leads = (type: Hairpin['type'], level: number, to: number) => (type === 'crescendo' ? to > level : to < level);

/** The part of a swell between two times, with a point at either end. */
function cut(points: SwellPoint[], from: number, to: number): SwellPoint[] {
  const at = (time: number, after: boolean) => {
    const next = points.findIndex(p => (after ? p.at > time : p.at >= time));
    if (next <= 0) return points.at(next)!.velocity;
    const [a, b] = [points[next - 1]!, points[next]!];
    return a.velocity + (b.velocity - a.velocity) * (time - a.at) / (b.at - a.at);
  };
  return [{ at: from, velocity: at(from, true) }, ...points.filter(p => p.at > from && p.at < to), { at: to, velocity: at(to, false) }];
}

/** A swell for a note, without the points that change nothing. None if it stays as loud as it is. */
function swellOf(points: SwellPoint[], start: number): Pick<PlaybackNote, 'swell'> {
  const kept: SwellPoint[] = [];
  const distinct = points.filter((p, i) => !i || p.at > points[i - 1]!.at + 1e-9 || Math.abs(p.velocity - points[i - 1]!.velocity) > 1e-6);
  distinct.forEach((p, i) => {
    const [a, b] = [kept.at(-1), distinct[i + 1]];
    if (a && b && p.at > a.at && b.at > p.at && Math.abs(a.velocity + (b.velocity - a.velocity) * (p.at - a.at) / (b.at - a.at) - p.velocity) < 0.01) return;
    kept.push(p);
  });
  const swell = kept.map(p => ({ at: Math.max(0, p.at - start), velocity: audible(p.velocity) }));
  return swell.some(p => p.velocity !== swell[0]!.velocity) ? { swell } : {};
}

/** A note that has begun and not yet ended. */
interface Sounding {
  note: PlaybackNote;
  ornament: Ornament;
  /** Where the current part of the note began. A slide along the string starts a new part. */
  since: number;
  /** Where the string is held at that moment, in semitones from the start of the note. */
  offset: number;
  bend: BendPoint[];
  vibrato: Vibrato[];
  covered: Covered[];
  /** In seconds of the whole. */
  levels: SwellPoint[];
  accent: number;
}

/** Joins up what one voice plays, in the order it is played. */
class Player {
  private sounding: Sounding[] = [];
  private end = 0;
  private tied = false;
  private short = false;
  private after?: { note: Note; sound: Sound };

  constructor(private voice: string, private notes: PlaybackNote[]) {}

  hold(end: number, levels: SwellPoint[]) {
    this.end = end;
    for (const s of this.sounding) s.levels.push(...levels);
  }

  /** Follows the markings on a `-`: the note goes on in another way, or begins again if it cannot do that in one breath. */
  change(note: Note, sound: Sound, start: number, end: number, levels: SwellPoint[]) {
    const { ornament, before, sweep } = sound;
    const { sounding, after, tied, short } = this;
    if (!sounding.length) return this.hold(end, levels);
    const again = before.length || sweep || ornament.trill !== undefined || ornament.roll || ornament.strokes || ornament.flutter;
    if (again) {
      this.after = undefined;
      this.tied = false;
      this.short = false;
      this.play(note, sound, start, end, levels);
      this.tied = tied;
      this.short = short;
    } else {
      for (const s of sounding) {
        bendUntil(s, start);
        Object.assign(s, { since: start, ornament: { ...s.ornament, ...ornament } });
      }
      this.hold(end, levels);
      if (sound.after.length) this.after = { note, sound };
    }
    // Grace notes at the end of the written note come after all of it.
    this.after = after ?? this.after;
  }

  play(note: Note, sound: Sound, start: number, end: number, levels: SwellPoint[]) {
    const { velocity, midi, before, ornament } = sound;
    const [only] = this.sounding;
    if (sound.glides && !before.length && !this.after && only && this.sounding.length === 1 && midi.length === 1) {
      bendUntil(only, start);
      const target = midi[0]! - only.note.midi;
      const time = Math.min(SLIDE, (end - start) * 0.5);
      const slides = target !== only.offset;
      if (slides) only.bend.push({ at: start - only.note.start, semitones: only.offset }, { at: start + time - only.note.start, semitones: target });
      // The slide has been made, so what is left are movements around the new place.
      Object.assign(only, { offset: target, since: slides ? start + time : start, ornament: { turn: ornament.turn, bump: ornament.bump, vibrato: ornament.vibrato } });
      this.hold(end, levels);
      this.tied = note.tie;
      return;
    }

    // Only what is tied and comes back goes on; the rest of a chord ends here.
    const kept = this.tied && !this.after ? this.sounding.filter(s => midi.includes(s.note.midi + s.offset)) : [];
    this.sounding = this.sounding.filter(s => !kept.includes(s));
    this.finish();
    const fresh = midi.filter(m => !kept.some(s => s.note.midi + s.offset === m));
    let begin = start;
    if (fresh.length && before.length) {
      const each = Math.min(note.graceBefore?.slashed ?? true ? SLASHED_GRACE : GRACE, (end - start) / 2 / before.length);
      this.graces(note.id, before, begin, each, velocity);
      begin += each * before.length;
    }
    const begins = new Map<number, number>();
    const rung: number[] = [];
    if (fresh.length && sound.sweep) {
      const { up, rings, through, passing } = sound.sweep;
      const time = (end - begin) / 2;
      const ascending = (a: number, b: number) => (up ? a - b : b - a);
      const run = through ? passing : passing.slice(0, Math.max(1, Math.floor(time / FASTEST)));
      if (rings) {
        const strings = [...run, ...(through ? fresh : [])].sort(ascending);
        const each = Math.min(SWEEP, time / strings.length);
        strings.forEach((m, i) => begins.set(m, begin + i * each));
        if (!through) begin += each * run.length;
        rung.push(...run);
      } else {
        const each = Math.min(SWEEP, time / run.length);
        this.graces(note.id, run.sort(ascending), begin, each, audible(velocity + PASSING));
        begin += each * run.length;
      }
    } else if (sound.spread) {
      const { up } = sound.spread;
      const each = Math.min(sound.spread.each, (end - begin) / 2 / fresh.length);
      [...fresh].sort((a, b) => (up ? a - b : b - a)).forEach((m, i) => begins.set(m, begin + i * each));
    }
    const { trill, ...others } = ornament;
    const sounding = (m: number, own: Ornament, accent: number): Sounding => {
      const since = begins.get(m) ?? begin;
      return {
        note: { id: note.id, voice: this.voice, start: since, duration: 0, midi: m, velocity, ...(own.flutter && { flutter: FLUTTER }), ...(sound.colour && !rung.includes(m) && { colour: sound.colour }) },
        ornament: own, since, offset: 0, bend: [], vibrato: [], covered: [], levels: [], accent
      };
    };
    const added = fresh.map(m => sounding(m, m === midi[0] ? ornament : others, sound.accent));
    for (const m of rung) {
      const passed = sounding(m, {}, sound.accent + PASSING);
      passed.note.grace = true;
      added.push(passed);
    }
    this.sounding = [...kept, ...added];
    this.hold(end, levels);
    this.tied = note.tie;
    this.short = note.decorations.some(d => d.name === 'stacc' || d.name === 'spicc');
    this.after = sound.after.length ? { note, sound } : undefined;
  }

  /** Ends whatever is sounding, with the grace notes that lead away from it. */
  finish() {
    let end = this.end;
    if (this.after && this.sounding.length) {
      const { note, sound } = this.after;
      const start = Math.max(...this.sounding.map(s => s.note.start));
      const each = Math.min(note.graceAfter?.slashed ?? true ? SLASHED_GRACE : GRACE, (end - start) / 2 / sound.after.length);
      end -= each * sound.after.length;
      this.graces(note.id, sound.after, end, each, audible(sound.velocity + sound.afterAccent));
    }
    for (const s of this.sounding) {
      s.note.duration = (end - s.note.start) * (this.short ? 0.5 : 1);
      bendUntil(s, s.note.start + s.note.duration);
      this.notes.push(...split(s));
    }
    this.sounding = [];
    this.after = undefined;
  }

  private graces(id: string, midi: number[], start: number, each: number, velocity: number) {
    midi.forEach((m, i) => this.notes.push({ id, voice: this.voice, start: start + i * each, duration: each, midi: m, velocity, grace: true }));
  }
}

/** Works out how the pitch moves in the current part of a note, now that its end is known. */
function bendUntil(sounding: Sounding, end: number) {
  const { note, since, bend, ornament: { from, slide = SLIDE, bump, turn, through = [], to } } = sounding;
  const length = end - since;
  const start = since - note.start;
  const move = (at: number, time: number, target: number) => {
    bend.push({ at: start + at, semitones: sounding.offset }, { at: start + at + time, semitones: target });
    sounding.offset = target;
  };
  if (from !== undefined) bend.push({ at: start, semitones: sounding.offset + from }, { at: start + Math.min(slide, length * 0.4), semitones: sounding.offset });
  // A held note is steady at first.
  let steady = from !== undefined ? Math.min(slide, length * 0.4) : Math.min(0.15, length * 0.2);
  if (bump !== undefined) {
    const home = sounding.offset;
    const time = Math.min(BUMP, length * 0.1);
    move(steady, time, home + bump);
    move(steady + time, time, home);
    steady += 2 * time;
  }
  if (turn !== undefined) {
    const home = sounding.offset;
    const time = Math.min(SLIDE, length * 0.2);
    move(length * 0.4, time, home + turn);
    move(length * 0.4 + time, time, home);
  }
  through.forEach((target, i) => move(length * (i + 1) / (through.length + 1), Math.min(SLIDE, length / (through.length + 1) / 2), target));
  if (to !== undefined) {
    const time = Math.min(0.4, length * 0.4);
    move(length - time, time, sounding.offset + to);
  }
  const { trill, roll, strokes, vibrato, rub } = sounding.ornament;
  if (rub) {
    const first = from !== undefined ? steady : Math.min(0.06, length * 0.2);
    for (let i = 0; ; i++) {
      const at = first + (i >> 1) * RUB + (i % 2) * RUB_BACK;
      if (at + COVERED > length) break;
      sounding.covered.push({ at: start + at, duration: COVERED, semitones: -1 });
    }
  }
  if (vibrato && length - steady > 0.15) sounding.vibrato.push({ at: start + steady, duration: length - steady, ...vibrato });
  sounding.ornament = { trill, roll, strokes };
}

/** The strokes of a tremolo or of the tongue, and the notes of a trill, or else just the note. */
function split({ note, ornament: { trill, roll, strokes }, bend, vibrato, covered, levels, accent }: Sounding): PlaybackNote[] {
  const { start, duration } = note;
  const swell = (from: number, to: number) => cut(levels, start + from, start + to).map(p => ({ ...p, velocity: p.velocity + accent }));
  const whole = swell(0, duration);
  note.velocity = audible(whole[0]!.velocity);
  const rolling = roll === 'half' ? Math.min(HALF_ROLL, duration / 2) : duration;
  const each = roll ? STROKE : TRILL;
  // A trill ends on its own note, so it has an odd number.
  const count = roll ? Math.round(rolling / each) : strokes ?? (trill !== undefined ? Math.max(3, 2 * Math.round((duration / each - 1) / 2) + 1) : 1);
  if (count < 2) return [{ ...note, ...swellOf(whole, start), ...(bend.length && { bend }), ...(vibrato.length && { vibrato }), ...(covered.length && { covered }) }];
  const step = rolling / count;
  return Array.from({ length: count }, (_, i): PlaybackNote => {
    const at = i * step;
    const until = i === count - 1 ? duration : at + step;
    // Every stroke is as loud as the swell is by then.
    const part = swell(at, until);
    const [from, to] = [bendAt(bend, at), bendAt(bend, until)];
    // Double tonguing goes strong and weak, triple tonguing strong, strong and weak.
    const weight = (strokes && !roll ? i === count - 1 : i % 2) ? 0.85 : 1;
    const long = roll ? roll === 'half' && i === count - 1 : strokes !== undefined;
    return {
      ...note, start: note.start + at, duration: until - at, midi: note.midi + (trill !== undefined && !strokes && i % 2 ? trill : 0),
      velocity: Math.max(1, Math.round(audible(part[0]!.velocity) * weight)),
      ...(long && swellOf(part.map(p => ({ ...p, velocity: p.velocity * weight })), start + at)),
      // Single strokes are too short to swing, but a half roll rings on.
      ...(vibrato.length && roll === 'half' && i === count - 1 && {
        vibrato: vibrato.map(v => ({ ...v, at: Math.max(0, v.at - at), duration: Math.min(v.duration, v.at + v.duration - at) }))
      }),
      ...((from || to) && { bend: [{ at: 0, semitones: from }, { at: until - at, semitones: to }] })
    };
  });
}

const bendAt = (bend: BendPoint[], at: number): number => {
  const next = bend.findIndex(p => p.at > at);
  if (next <= 0) return (next ? bend.at(-1) : bend[0])?.semitones ?? 0;
  const [a, b] = [bend[next - 1]!, bend[next]!];
  return a.semitones + (b.semitones - a.semitones) * (at - a.at) / (b.at - a.at);
};

// ---- Time ----

interface TempoChange {
  bar: number;
  from: Fraction;
  /** `end` is the end of a section. Several at one place count in this order. */
  kind: 'end' | 'tempo' | 'atempo' | 'rit' | 'accel';
  bpm?: number;
}
const TEMPO_CHANGES: TempoChange['kind'][] = ['end', 'tempo', 'atempo', 'rit', 'accel'];

/** Turns the beats of each bar into seconds, for all voices together: a tempo or fermata in one of them counts for everyone. */
function timeBars(bars: Measure[][], firstTempo: number): Pick<Bar, 'at' | 'length' | 'tempo'>[] {
  const changes: TempoChange[] = [];
  const read = bars.map((measures, bar) => {
    const holds: { from: Fraction; to: Fraction }[] = [];
    let length = frac(0);
    for (const m of measures) {
      let time = frac(0);
      let hold: { from: Fraction; to: Fraction } | undefined;
      for (const item of m.items) {
        if (item.kind === 'change') {
          const bpm = quarters(item.tempo);
          if (bpm) changes.push({ bar, from: time, kind: 'tempo', bpm });
          continue;
        }
        const from = time;
        time = add(time, item.duration);
        for (const { name } of item.decorations) {
          if (name === 'rit' || name === 'accel' || name === 'atempo') changes.push({ bar, from, kind: name });
        }
        if (item.decorations.some(d => d.name === 'fermata')) holds.push(hold = { from, to: time });
        else if (item.kind === 'extension' && hold) hold.to = time;
        else hold = undefined;
      }
      if (compare(time, length) > 0) length = time;
    }
    if (measures.some(m => m.startBarline === '|:')) changes.push({ bar, from: frac(0), kind: 'end' });
    if (bar + 1 === bars.length || measures.some(m => m.endBarline && m.endBarline !== '|')) changes.push({ bar: bar + 1, from: frac(0), kind: 'end' });
    return { holds, length };
  });
  changes.sort((a, b) => a.bar - b.bar || compare(a.from, b.from) || TEMPO_CHANGES.indexOf(a.kind) - TEMPO_CHANGES.indexOf(b.kind));

  /** In quarter notes from the start of the score. */
  const starts = [0];
  for (const { length } of read) starts.push(starts.at(-1)! + toNumber(length));
  const place = (c: TempoChange) => starts[c.bar]! + toNumber(c.from);

  /** What `atempo` and a new section return to. */
  let usual = firstTempo;
  let now = firstTempo;
  let gradual: { kind: 'rit' | 'accel'; from: number; to: number; begin: number; target: number } | undefined;
  const tempoAt = (at: number) => {
    if (!gradual) return now;
    const { from, to, begin, target } = gradual;
    return to > from ? begin + (target - begin) * Math.min(1, (at - from) / (to - from)) : begin;
  };
  let next = 0;
  /** Takes in the changes up to a place. */
  const follow = (bar: number, from: Fraction) => {
    for (let c = changes[next]; c && (c.bar < bar || (c.bar === bar && compare(c.from, from) <= 0)); c = changes[++next]) {
      const { kind } = c;
      if (kind !== 'rit' && kind !== 'accel') {
        now = usual = c.bpm ?? usual;
        gradual = undefined;
      } else if (gradual?.kind !== kind) {
        // Written again on the way, or in another voice, it is still the same one.
        const to = place(changes.slice(next + 1).find(o => o.kind !== kind)!);
        const begin = tempoAt(place(c));
        const slower = kind === 'rit';
        const lead = changes.find(o => o.bpm && Math.abs(place(o) - to) < 1e-6)?.bpm;
        const target = lead && (slower ? lead < begin : lead > begin) ? lead : begin * GRADUAL[kind]!;
        gradual = { kind, from: place(c), to, begin, target };
      }
    }
  };

  return read.map(({ holds, length }, bar) => {
    const cuts = [frac(0), length, ...changes.filter(c => c.bar === bar).map(c => c.from), ...holds.flatMap(h => [h.from, h.to])].sort(compare);
    const pieces: { from: number; seconds: (beats: number) => number; before: number }[] = [];
    let before = 0;
    const tempo = [0];
    cuts.forEach((from, i) => {
      follow(bar, from);
      const to = cuts[i + 1];
      if (!to || !compare(from, to)) return;
      const beats = toNumber(to) - toNumber(from);
      const begin = tempoAt(starts[bar]! + toNumber(from));
      const change = (tempoAt(starts[bar]! + toNumber(to)) - begin) / beats;
      const held = holds.some(h => compare(h.from, from) <= 0 && compare(h.to, to) >= 0) ? FERMATA : 1;
      // The tempo changes evenly with the beats, which adds up to a logarithm.
      const seconds = (b: number) => held * (change ? 60 / change * Math.log(1 + change * b / begin) : b * (60 / begin));
      pieces.push({ from: toNumber(from), seconds, before });
      before += seconds(beats);
      // A gradual change is close to even within half a beat.
      const parts = change ? Math.ceil(beats * 2) : 1;
      for (let part = 1; part <= parts; part++) tempo.push(toNumber(from) + beats * part / parts);
    });
    const at = (t: number): number => {
      const piece = pieces.findLast(p => p.from <= t);
      return piece ? piece.before + piece.seconds(t - piece.from) : 0;
    };
    return { at, length, tempo };
  });
}

/** Quarter notes per minute. */
const quarters = (tempo: Tempo | undefined) => (tempo?.bpm ? tempo.bpm * (tempo.beat ? toNumber(tempo.beat) * 4 : 1) : undefined);

// ---- Order ----

interface Bar {
  /** Seconds from the start of the bar to a beat of it. */
  at: (beats: number) => number;
  length: Fraction;
  /** Beats between which the tempo is even. */
  tempo: number[];
  opens: boolean;
  closes: boolean;
  endsSection: boolean;
  /** Which times through this bar is played, if an ending starts here. */
  endings?: number[];
  marks: Set<NavigationMark>;
}

/** "1,2" and "1-3" as numbers. */
export function readEndings(label: string | undefined): number[] | undefined {
  const numbers = (label ?? '').split(',').flatMap(part => {
    const [from, to = from] = part.split('-').map(Number);
    return from && to && to >= from && to < 100 ? Array.from({ length: to - from + 1 }, (_, i) => from + i) : [];
  });
  return numbers.length ? numbers : undefined;
}

/** A passage that is repeated as a whole, with all its endings. */
interface Passage {
  first: number;
  times: number;
}

function passages(bars: Bar[]): Passage[] {
  const of: Passage[] = [];
  let current: Passage = { first: 0, times: 1 };
  let highest = 0;
  bars.forEach((bar, i) => {
    const previous = bars[i - 1];
    const restarts = bar.endings && Math.min(...bar.endings) <= highest;
    const over = previous && !bar.endings && (previous.closes || (highest > 0 && previous.endsSection));
    if (i && (bar.opens || over || restarts)) {
      current = { first: i, times: 1 };
      highest = 0;
    }
    if (bar.endings) highest = Math.max(highest, ...bar.endings);
    current.times = Math.max(current.times, highest, bar.closes ? 2 : 1);
    of.push(current);
  });
  return of;
}

/** Indices of the bars as they are played. */
function playingOrder(bars: Bar[]): number[] {
  const passage = passages(bars);
  const order: number[] = [];
  const taken = new Set<number>();
  /** After D.C. or D.S.: no more repeats, and only the last ending. */
  let returning: 'fine' | 'coda' | 'either' | undefined;
  let time = 1;
  let i = 0;
  while (i < bars.length) {
    const bar = bars[i]!;
    const { first, times } = passage[i]!;
    if (bar.endings && !bar.endings.includes(returning ? times : time)) {
      // On to the next ending, or past the last one.
      let end = i;
      while (end + 1 < bars.length && !bars[end]!.endsSection && !bars[end + 1]!.endings) end++;
      i = end + 1;
      if (passage[i]?.first === i) time = 1;
      continue;
    }
    order.push(i);
    if (returning && returning !== 'coda' && bar.marks.has('fine')) break;
    if (returning && returning !== 'fine' && bar.marks.has('toCoda')) {
      const coda = bars.findIndex(b => b.marks.has('coda'));
      if (coda >= 0) {
        i = coda;
        returning = undefined;
        time = 1;
        continue;
      }
    }
    if (bar.closes && !returning && time < times) {
      time++;
      i = first;
      continue;
    }
    const jump = JUMPS.find(([mark]) => bar.marks.has(mark));
    if (jump && !taken.has(i)) {
      taken.add(i);
      returning = jump[2];
      i = jump[1] ? Math.max(0, bars.findLastIndex((b, n) => n <= i && b.marks.has('segno'))) : 0;
      continue;
    }
    i++;
    if (passage[i]?.first === i) time = 1;
  }
  return order;
}

const JUMPS: [mark: NavigationMark, toSegno: boolean, until: 'fine' | 'coda' | 'either'][] = [
  ['dcAlFine', false, 'fine'], ['dcAlCoda', false, 'coda'], ['dc', false, 'either'],
  ['dsAlFine', true, 'fine'], ['dsAlCoda', true, 'coda'], ['ds', true, 'either']
];
