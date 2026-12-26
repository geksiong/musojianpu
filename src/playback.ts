/** Works out what a score sounds like: which notes, when and how loud, with repeats played out. */
import { add, compare, frac, toNumber, type Fraction } from './fraction.js';
import { fluteTonic, tonic, toMidi } from './jianzi.js';
import type { GraceGroup, Measure, NavigationMark, Note, Pitch, Score, Tempo } from './types.js';
import { joinBars } from './voices.js';

export interface PlaybackNote {
  /** The note in the score. A tied note sounds on under the id of the first one. */
  id: string;
  voice: string;
  /** In seconds. */
  start: number;
  duration: number;
  midi: number;
  /** 1 to 127, as in MIDI. */
  velocity: number;
  grace?: true;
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
  /** In seconds. */
  duration: number;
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

export function playback(score: Score, options: PlaybackOptions = {}): Playback {
  const voices = score.voices.map(({ id }) => readVoice(score, id)).filter(v => v.bars.size);
  const numbers = [...new Set(voices.flatMap(v => [...v.bars.keys()]))].sort((a, b) => a - b);
  let tempo = quarters(score.header.tempo) ?? (options.tempo && options.tempo > 0 ? options.tempo : 80);
  const bars = numbers.map((n): Bar => {
    const measures = voices.flatMap(v => v.bars.get(n) ?? []);
    const clock = timeBar(measures, tempo);
    tempo = clock.tempo;
    return {
      at: clock.at, length: clock.length,
      opens: measures.some(m => m.startBarline === '|:'), closes: measures.some(m => m.endBarline === ':|'),
      endsSection: measures.some(m => m.endBarline && m.endBarline !== '|'),
      endings: readEndings(measures.find(m => m.volta !== undefined)?.volta),
      marks: new Set(measures.flatMap(m => [...m.startMarks, ...m.endMarks]))
    };
  });
  const order = playingOrder(bars);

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
        const start = from + at(time);
        time = add(time, item.duration);
        const end = from + at(time);
        events.push({ id: item.id, voice: voice.id, start, duration: end - start });
        if (item.kind === 'extension') player.hold(end);
        else player.play(item, voice.sounds.get(item.id)!, start, end);
      }
      from += at(length);
    }
    player.finish();
    duration = Math.max(duration, from);
  }
  const byTime = (a: PlaybackEvent, b: PlaybackEvent) => a.start - b.start;
  return { notes: notes.sort(byTime), events: events.sort(byTime), duration };
}

// ---- Pitch and loudness ----

interface Sound {
  midi: number[];
  before: number[];
  after: number[];
  velocity: number;
}

interface VoiceMusic {
  id: string;
  bars: Map<number, Measure>;
  /** By note id. Keys and dynamics hold as written, however often a passage is repeated. */
  sounds: Map<string, Sound>;
}

/** Pitch of the digit 1 without dots, in the register of the instrument. */
function middleOne(key: string, instrument = ''): number {
  if (/^(guqin|古琴|七弦琴)$/i.test(instrument)) return tonic(key) - 12;
  if (/^(dizi|笛子?|曲笛|梆笛|竹笛)$/i.test(instrument)) return fluteTonic(key) + 12;
  return fluteTonic(key);
}

function readVoice(score: Score, id: string): VoiceMusic {
  const { settings, key: firstKey } = score.header;
  // 减字 are for the guqin, even if the score does not name it.
  const hasJianzi = score.blocks.some(b => b.kind === 'music' && b.voice === id && b.measures.some(m => m.items.some(i => i.kind === 'note' && i.jianzi)));
  const instrument = settings.instrument ?? (hasJianzi ? 'guqin' : undefined);
  const bars = new Map<number, Measure>();
  const written: { note: Note; sound: Sound }[] = [];
  const position = new Map<string, number>();
  let key = firstKey;
  for (const block of score.blocks) {
    if (block.kind !== 'music' || block.voice !== id) continue;
    for (const m of block.measures) {
      const begun = bars.get(m.number);
      bars.set(m.number, begun ? joinBars(begun, m) : m);
      for (const item of m.items) {
        if (item.kind === 'change') key = item.key ?? key;
        else position.set(item.id, item.kind === 'note' ? written.length : written.length - 1);
        if (item.kind !== 'note') continue;
        const one = middleOne(key, instrument);
        const pitch = (p: Pitch) => toMidi(p, one);
        const group = (g?: GraceGroup) => (g?.notes ?? []).map(pitch);
        written.push({
          note: item, sound: { midi: [...new Set(item.pitches.map(pitch))], before: group(item.graceBefore), after: group(item.graceAfter), velocity: 0 }
        });
      }
    }
  }

  const given = written.map(({ note }) => note.decorations.map(d => DYNAMICS[d.name]).find(v => v !== undefined));
  const hairpins = score.hairpins.flatMap(({ type, start, end }) => {
    const from = position.get(start);
    const to = position.get(end);
    return from === undefined || to === undefined || to <= from ? [] : [{ type, from, to }];
  });
  let level = DYNAMICS.mf!;
  let swell: { from: number; to: number; begin: number; target: number } | undefined;
  written.forEach(({ note, sound }, i) => {
    if (swell && i > swell.to) {
      level = swell.target;
      swell = undefined;
    }
    level = given[i] ?? level;
    const opening = hairpins.find(h => h.from === i);
    if (opening) {
      const louder = opening.type === 'crescendo';
      const target = given[opening.to] ?? given[opening.to + 1];
      // A dynamic that goes the other way belongs to what comes next.
      const reached = target !== undefined && (louder ? target > level : target < level) ? target : level + (louder ? HAIRPIN : -HAIRPIN);
      swell = { ...opening, begin: level, target: reached };
    }
    const now = swell ? swell.begin + (swell.target - swell.begin) * (i - swell.from) / (swell.to - swell.from) : level;
    const has = (name: string) => note.decorations.some(d => d.name === name);
    sound.velocity = Math.round(Math.min(127, Math.max(10, now + (has('sfz') ? 30 : has('accent') ? 16 : 0))));
  });
  return { id, bars, sounds: new Map(written.map(({ note, sound }) => [note.id, sound])) };
}

/** Joins up what one voice plays, in the order it is played. */
class Player {
  private sounding: PlaybackNote[] = [];
  private end = 0;
  private tied = false;
  private short = false;
  private after?: { note: Note; sound: Sound };

  constructor(private voice: string, private notes: PlaybackNote[]) {}

  hold(end: number) {
    this.end = end;
  }

  play(note: Note, sound: Sound, start: number, end: number) {
    // Only what is tied and comes back goes on; the rest of a chord ends here.
    const kept = this.tied && !this.after ? this.sounding.filter(n => sound.midi.includes(n.midi)) : [];
    const ending = this.sounding.filter(n => !kept.includes(n));
    this.sounding = ending;
    this.finish();
    const { velocity, midi, before } = sound;
    const fresh = midi.filter(m => !kept.some(n => n.midi === m));
    let begin = start;
    if (fresh.length && before.length) {
      const each = Math.min(note.graceBefore!.slashed ? SLASHED_GRACE : GRACE, (end - start) / 2 / before.length);
      this.graces(note.id, before, begin, each, velocity);
      begin += each * before.length;
    }
    const added = fresh.map((m): PlaybackNote => ({ id: note.id, voice: this.voice, start: begin, duration: 0, midi: m, velocity }));
    this.notes.push(...added);
    this.sounding = [...kept, ...added];
    this.end = end;
    this.tied = note.tie;
    this.short = note.decorations.some(d => d.name === 'stacc' || d.name === 'spicc');
    this.after = sound.after.length ? { note, sound } : undefined;
  }

  /** Ends whatever is sounding, with the grace notes that lead away from it. */
  finish() {
    let end = this.end;
    if (this.after && this.sounding.length) {
      const { note, sound } = this.after;
      const start = Math.max(...this.sounding.map(n => n.start));
      const each = Math.min(note.graceAfter!.slashed ? SLASHED_GRACE : GRACE, (end - start) / 2 / sound.after.length);
      end -= each * sound.after.length;
      this.graces(note.id, sound.after, end, each, sound.velocity);
    }
    for (const n of this.sounding) n.duration = (end - n.start) * (this.short ? 0.5 : 1);
    this.after = undefined;
  }

  private graces(id: string, midi: number[], start: number, each: number, velocity: number) {
    midi.forEach((m, i) => this.notes.push({ id, voice: this.voice, start: start + i * each, duration: each, midi: m, velocity, grace: true }));
  }
}

// ---- Time ----

/** Turns beats of a bar into seconds, for all voices together: a tempo or fermata in one of them counts for everyone. */
function timeBar(measures: Measure[], tempoBefore: number) {
  const tempos: { from: Fraction; bpm: number }[] = [{ from: frac(0), bpm: tempoBefore }];
  const holds: { from: Fraction; to: Fraction }[] = [];
  let length = frac(0);
  for (const m of measures) {
    let time = frac(0);
    let hold: { from: Fraction; to: Fraction } | undefined;
    for (const item of m.items) {
      if (item.kind === 'change') {
        const bpm = quarters(item.tempo);
        if (bpm) tempos.push({ from: time, bpm });
        continue;
      }
      const from = time;
      time = add(time, item.duration);
      if (item.decorations.some(d => d.name === 'fermata')) holds.push(hold = { from, to: time });
      else if (item.kind === 'extension' && hold) hold.to = time;
      else hold = undefined;
    }
    if (compare(time, length) > 0) length = time;
  }
  tempos.sort((a, b) => compare(a.from, b.from));

  const cuts = [frac(0), length, ...tempos.map(t => t.from), ...holds.flatMap(h => [h.from, h.to])].sort(compare);
  const pieces: { from: number; to: number; seconds: number }[] = [];
  let seconds = 0;
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [from, to] = [cuts[i]!, cuts[i + 1]!];
    if (!compare(from, to)) continue;
    const { bpm } = tempos.findLast(t => compare(t.from, from) <= 0)!;
    const held = holds.some(h => compare(h.from, from) <= 0 && compare(h.to, to) >= 0);
    const each = 60 / bpm * (held ? FERMATA : 1);
    pieces.push({ from: toNumber(from), to: seconds, seconds: each });
    seconds += (toNumber(to) - toNumber(from)) * each;
  }
  const at = (time: Fraction): number => {
    const t = toNumber(time);
    const piece = pieces.findLast(p => p.from <= t);
    return piece ? piece.to + (t - piece.from) * piece.seconds : 0;
  };
  return { at, length, tempo: tempos.at(-1)!.bpm };
}

/** Quarter notes per minute. */
const quarters = (tempo: Tempo | undefined) => (tempo?.bpm ? tempo.bpm * (tempo.beat ? toNumber(tempo.beat) * 4 : 1) : undefined);

// ---- Order ----

interface Bar {
  /** Seconds from the start of the bar to a beat of it. */
  at: (time: Fraction) => number;
  length: Fraction;
  opens: boolean;
  closes: boolean;
  endsSection: boolean;
  /** Which times through this bar is played, if an ending starts here. */
  endings?: number[];
  marks: Set<NavigationMark>;
}

/** "1,2" and "1-3" as numbers. */
function readEndings(label: string | undefined): number[] | undefined {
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
