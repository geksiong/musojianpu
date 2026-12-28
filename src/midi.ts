/** Writes a score as a Standard MIDI File, for other music software. */
import { playback, type Playback, type PlaybackBar, type PlaybackNote, type PlaybackOptions } from './playback.js';
import type { Score } from './types.js';

/** In browsers and Node alike, but not known to TypeScript without the types of either. */
declare const TextEncoder: new () => { encode(text: string): Uint8Array };

const TICKS = 480;
/** Seconds between the steps of a slide, vibrato or swell. */
const STEP = 0.02;
/** The same for 花舌 and 飞指, and how loud a note is while a hole is covered. */
const QUICK_STEP = 0.01;
const MUFFLED = 0.7;

/** The closest sounds of General MIDI, counted from 0. Held ones can swell. */
const PROGRAMS: [name: RegExp, program: number, held?: true][] = [
  [/erhu|huqin|gaohu|zhonghu|banhu|jinghu|胡/i, 110, true],
  [/cello|大提琴/i, 42, true],
  [/violin|提琴/i, 40, true],
  [/shakuhachi|尺八/i, 77, true],
  [/suona|[唢嗩]/i, 111, true],
  [/sheng(?!\w)|笙/i, 20, true],
  [/dizi|xiao|flute|[笛箫簫]/i, 73, true],
  [/voice|vocal|[唱声聲]/i, 52, true],
  [/yangqin|[扬揚洋]琴/i, 15],
  [/guqin|古琴|七弦琴|guzheng|[筝箏]/i, 107],
  [/pipa|琵琶|liuqin|柳琴|ruan(?!\w)|阮/i, 106]
];

interface MidiEvent {
  tick: number;
  /** Among events at the same time: notes end, then controls change, then notes begin. */
  rank: number;
  bytes: number[];
}

/** A file of format 1: a track with the tempo and bars, and one for each voice. */
export function midiFile(score: Score, options: PlaybackOptions = {}): Uint8Array<ArrayBuffer> {
  const music = playback(score, options);
  const tickAt = clock(music.bars);
  const end = tickAt(music.duration);
  const voices = score.voices.filter(({ id }) => music.events.some(e => e.voice === id));
  const tracks = [
    track(score.header.title, timing(music), end),
    ...voices.map(({ id, name }, i) => {
      // The tenth channel is for drums.
      const channel = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15][i % 15]!;
      return track(name ?? (voices.length > 1 ? id : score.header.settings.instrument) ?? id, voiceEvents(music, id, channel, soundOf(score, id, name), tickAt), end);
    })
  ];
  return new Uint8Array([...chunk('MThd', [0, 1, ...bytes16(tracks.length), ...bytes16(TICKS)]), ...tracks.flat()]);
}

export function soundOf(score: Score, id: string, name = ''): { program: number; held: boolean } {
  for (const hint of [`${id} ${name}`, score.header.settings.instrument ?? '']) {
    const found = PROGRAMS.find(([pattern]) => pattern.test(hint));
    if (found) return { program: found[1], held: found[2] ?? false };
  }
  const jianzi = score.blocks.some(b => b.kind === 'music' && b.voice === id && b.measures.some(m => m.items.some(i => i.kind === 'note' && i.jianzi)));
  return { program: jianzi ? 107 : 0, held: false };
}

/** Seconds to ticks. */
function clock(bars: PlaybackBar[]): (seconds: number) => number {
  const points: { at: number; beat: number }[] = [];
  let beat = 0;
  for (const bar of bars) {
    for (const p of bar.tempo) points.push({ at: bar.start + p.at, beat: beat + p.beat });
    beat += bar.beats;
  }
  return seconds => {
    let [low, high] = [0, points.length - 1];
    if (high < 1) return 0;
    while (high - low > 1) {
      const middle = (low + high) >> 1;
      if (points[middle]!.at <= seconds) low = middle;
      else high = middle;
    }
    const [a, b] = [points[low]!, points[high]!];
    const part = b.at > a.at ? Math.min(1, Math.max(0, (seconds - a.at) / (b.at - a.at))) : 1;
    return Math.round((a.beat + (b.beat - a.beat) * part) * TICKS);
  };
}

function timing({ bars }: Playback): MidiEvent[] {
  const events: MidiEvent[] = [];
  let beat = 0;
  let tempo = 0;
  let signature = '';
  let key = '';
  for (const bar of bars) {
    const signed = signatureOf(bar);
    if (signed && signed.join('/') !== signature) {
      signature = signed.join('/');
      const [numerator, denominator] = signed;
      events.push({ tick: Math.round(beat * TICKS), rank: 1, bytes: [0xff, 0x58, 4, numerator, Math.log2(denominator), 24, 8] });
    }
    if (bar.key !== key) {
      key = bar.key;
      events.push({ tick: Math.round(beat * TICKS), rank: 1, bytes: [0xff, 0x59, 2, sharps(key) & 255, 0] });
    }
    bar.tempo.forEach((p, i) => {
      const next = bar.tempo[i + 1];
      if (!next) return;
      const micros = Math.min(0xffffff, Math.max(1, Math.round((next.at - p.at) / (next.beat - p.beat) * 1e6)));
      if (micros === tempo) return;
      tempo = micros;
      events.push({ tick: Math.round((beat + p.beat) * TICKS), rank: 1, bytes: [0xff, 0x51, 3, micros >> 16, (micros >> 8) & 255, micros & 255] });
    });
    beat += bar.beats;
  }
  return events;
}

/** How many sharps a major key has, or flats below 0. Past seven it is written as the same key with flats, and the other way round. */
export function sharps(key: string): number {
  const n = 'FCGDAEB'.indexOf(key[0]!) - 1 + (key[1] === '#' ? 7 : key[1] === 'b' ? -7 : 0);
  return n > 7 ? n - 12 : n < -7 ? n + 12 : n;
}

/** As long as the bar really is, so that barlines fall in the right place after a pickup or in free time. */
function signatureOf({ beats, meter }: PlaybackBar): [number, number] | undefined {
  const written = meter && meter !== 'free' ? meter.denominator : 4;
  for (const denominator of [written, 4, 8, 16, 32]) {
    const numerator = beats * denominator / 4;
    if (Math.abs(numerator - Math.round(numerator)) < 1e-6 && numerator >= 1 && numerator < 256 && Number.isInteger(Math.log2(denominator))) {
      return [Math.round(numerator), denominator];
    }
  }
  return undefined;
}

function voiceEvents(music: Playback, voice: string, channel: number, { program, held }: { program: number; held: boolean }, tickAt: (seconds: number) => number): MidiEvent[] {
  const notes = music.notes.filter(n => n.voice === voice);
  const events: MidiEvent[] = [{ tick: 0, rank: 0, bytes: [0xc0 | channel, program] }];
  const control = (tick: number, number: number, value: number) => events.push({ tick, rank: 1, bytes: [0xb0 | channel, number, value] });
  const reach = (n: PlaybackNote) => Math.max(0, ...(n.bend ?? []).map(b => Math.abs(b.semitones))) + Math.max(0, ...(n.vibrato ?? []).flatMap(v => [-v.low, v.high]), ...(n.covered ?? []).map(c => -c.semitones));
  // Instruments bend by two semitones unless told otherwise.
  const range = Math.min(24, Math.max(2, ...notes.map(n => Math.ceil(reach(n)))));
  if (range > 2) for (const [number, value] of [[101, 0], [100, 0], [6, range], [38, 0], [101, 127], [100, 127]] as const) control(0, number, value);

  let pitch = 8192;
  let expression = 127;
  const setPitch = (tick: number, semitones: number) => {
    const value = Math.min(16383, Math.max(0, Math.round(8192 + semitones / range * 8192)));
    if (value !== pitch) events.push({ tick, rank: 1, bytes: [0xe0 | channel, value & 127, value >> 7] });
    pitch = value;
  };
  const setExpression = (tick: number, part: number) => {
    const value = Math.min(127, Math.max(1, Math.round(127 * part)));
    if (value !== expression) control(tick, 11, value);
    expression = value;
  };
  let busy = -1;
  for (const note of notes) {
    const { start, duration, midi, flutter } = note;
    if (midi < 0 || midi > 127) continue;
    const swell = held ? note.swell : undefined;
    const covered = held ? note.covered : undefined;
    // Controls can only turn a note down, so it starts as loud as it will get.
    const peak = Math.max(note.velocity, ...(swell ?? []).map(p => p.velocity));
    const from = tickAt(start);
    const to = Math.max(from + 1, tickAt(start + duration));
    events.push({ tick: from, rank: 2, bytes: [0x90 | channel, midi, peak] }, { tick: to, rank: 0, bytes: [0x80 | channel, midi, 64] });
    // Bends and loudness count for the whole channel, so the notes of a chord share those of the first.
    if (start >= busy - 1e-6) {
      const moves = note.bend || note.vibrato || swell || covered || (held && flutter);
      const step = flutter || covered ? QUICK_STEP : STEP;
      const count = moves ? Math.max(1, Math.ceil(duration / step)) : 0;
      for (let i = 0; i <= count; i++) {
        const at = Math.min(duration, i * step);
        const tick = Math.min(tickAt(start + at), to - 1);
        const cover = covered?.find(c => at >= c.at && at < c.at + c.duration);
        setPitch(tick, (cover?.semitones ?? 0) + along(note.bend?.map(b => [b.at, b.semitones]), at, 0) + swing(note, at));
        const tongue = held && flutter ? 0.65 + 0.35 * Math.sin(2 * Math.PI * flutter * at) : 1;
        setExpression(tick, along(swell?.map(p => [p.at, p.velocity]), at, note.velocity) / peak * tongue * (cover ? MUFFLED : 1));
      }
    }
    busy = Math.max(busy, start + duration);
  }
  return events;
}

/** The value of a curve at a time. */
function along(points: [at: number, value: number][] | undefined, at: number, otherwise: number): number {
  if (!points?.length) return otherwise;
  const next = points.findIndex(p => p[0] > at);
  if (next < 0) return points.at(-1)![1];
  if (!next) return points[0]![1];
  const [a, b] = [points[next - 1]!, points[next]!];
  return a[1] + (b[1] - a[1]) * (at - a[0]) / (b[0] - a[0]);
}

function swing({ vibrato }: PlaybackNote, at: number): number {
  const v = vibrato?.find(v => at >= v.at && at < v.at + v.duration);
  if (!v) return 0;
  const ease = Math.min(1, (at - v.at) / Math.min(0.25, v.duration / 3));
  return ease * ((v.high + v.low) / 2 + (v.high - v.low) / 2 * Math.sin(2 * Math.PI * v.rate * (at - v.at)));
}

// ---- Bytes ----

const bytes16 = (n: number) => [n >> 8 & 255, n & 255];
const chunk = (type: string, data: number[]) => [...type].map(c => c.charCodeAt(0)).concat(bytes16(data.length >>> 16), bytes16(data.length & 0xffff), data);

/** Seven bits to a byte, with the high bit on all but the last. */
function variable(n: number): number[] {
  const bytes = [n & 127];
  while ((n >>= 7)) bytes.unshift(n & 127 | 128);
  return bytes;
}

function track(name: string | undefined, events: MidiEvent[], end: number): number[] {
  const data: number[] = [];
  if (name) {
    const text = [...new TextEncoder().encode(name)];
    data.push(0, 0xff, 3, ...variable(text.length), ...text);
  }
  let tick = 0;
  for (const e of [...events].sort((a, b) => a.tick - b.tick || a.rank - b.rank)) {
    data.push(...variable(e.tick - tick), ...e.bytes);
    tick = e.tick;
  }
  data.push(...variable(Math.max(0, end - tick)), 0xff, 0x2f, 0);
  return chunk('MTrk', data);
}
