/** Moves the signs in `q:` lines by steps of the scale, to go with digits that are moved the same way. */
import {
  emptyJianzi, fluteTonic, HARMONICS, huiName, JianziReader, openStrings, PINCHES, readJianziPart, stoppedInterval, strokeName, toMidi, tonic,
  toPitches, type HeldString
} from './jianzi.js';
import { isShakuhachi, respellNotes, schoolOf } from './shakuhachi.js';
import type { Jianzi, JianziFinger, Note, Pitch, Score } from './types.js';

export interface ShiftedSign {
  /** The new token; empty if nothing is left of it. */
  token: string;
  /** No sign gives the new pitch, so `token` only has 泛起 or 泛止, or the shakuhachi techniques. An `x` needs digits instead. */
  unplayable?: true;
}

const shiftPitch = (p: Pitch, steps: number): Pitch => {
  const at = p.octave * 7 + p.degree - 1 + steps;
  return { ...p, degree: ((at % 7) + 7) % 7 + 1, octave: Math.floor(at / 7) };
};

/** Moves a pitch within the key. `written` tells ♭3 from ♯2, which go different ways. */
function mover(key: string, one: number, written: Pitch[], steps: number): (midi: number) => number {
  return midi => {
    const same = written.find(p => (toMidi(p, one) - midi) % 12 === 0);
    const pitch = same ?? toPitches([midi], key, one)[0]!;
    return toMidi(shiftPitch(pitch, steps), one) + midi - toMidi(pitch, one);
  };
}

/** New signs by note id, for all notes that have one. */
export function shiftFingerings(score: Score, steps: number): Map<string, ShiftedSign> {
  const { settings, key: firstKey } = score.header;
  const found = new Map<string, ShiftedSign>();
  const keys = new Map<string, string>();
  const byVoice = score.voices.map(({ id }) => {
    let key = firstKey;
    const notes: Note[] = [];
    for (const block of score.blocks) {
      if (block.kind !== 'music' || block.voice !== id) continue;
      for (const item of block.measures.flatMap(m => m.items)) {
        if (item.kind === 'change') key = item.key ?? key;
        if (item.kind !== 'note') continue;
        keys.set(item.id, key);
        notes.push(item);
      }
    }
    return notes;
  });
  const add = (note: Note, token: string | undefined, rest: string) =>
    found.set(note.id, token === undefined ? { token: rest, unplayable: true } : { token });

  if (isShakuhachi(settings.instrument)) {
    const moved = respellNotes(score, schoolOf(settings.school), (note, midi) => {
      const key = keys.get(note.id)!;
      return mover(key, fluteTonic(key), note.pitches, steps)(midi);
    });
    for (const { note, token, rest } of moved) add(note, token, rest);
    return found;
  }
  for (const notes of byVoice) {
    const open = openStrings(settings.strings, firstKey);
    const signed = notes.filter(n => n.jianzi);
    for (const { note, token, rest } of shiftJianzi(signed, open, note => {
      const key = keys.get(note.id)!;
      return mover(key, tonic(key), note.pitches, steps);
    })) add(note, token, rest);
  }
  return found;
}

// ---- Guqin ----

const FINGER_NAMES: Record<JianziFinger, string> = { thumb: '大', index: '食', middle: '中', ring: '名', kneeling: '跪' };

/** Where to stop a string for each number of semitones: at a 徽 if it is close enough, or else between two. */
const POSITIONS = Array.from({ length: 25 }, (_, semitones) => {
  const off = (hui: string) => Math.abs(stoppedInterval(hui, false) - semitones);
  const best = (list: string[]) => list.filter(h => stoppedInterval(h) === semitones).sort((a, b) => off(a) - off(b))[0];
  const whole = best(Array.from({ length: 13 }, (_, i) => String(i + 1)));
  return whole && off(whole) < 0.2 ? whole : best(['外', ...Array.from({ length: 130 }, (_, i) => String((i + 10) / 10))]);
});

interface Place {
  string: number;
  kind: 'open' | 'stopped' | 'harmonic';
  hui?: string;
  cost: number;
}

const kindOf = (h: HeldString): Place['kind'] => (h.open ? 'open' : h.harmonic ? 'harmonic' : 'stopped');

/** Ways to play a pitch like the old one, best first. `slides` are pitches that must be on the same string. */
function places(old: HeldString, midi: number, slides: number[], open: number[]): Place[] {
  const kind = kindOf(old);
  return open.flatMap((base, i): Place[] => {
    const string = i + 1;
    const far = Math.abs(string - old.string);
    const up = midi - base;
    if (kind === 'harmonic') {
      return HARMONICS.flatMap((interval, h) => (interval !== up ? [] : [{
        string, kind, hui: String(h + 1), cost: far + 2 * Math.abs(h + 1 - +(old.hui === '外' ? 13 : old.hui!)) + (h < 3 || h > 9 ? 3 : 0)
      }]));
    }
    if (slides.some(s => !POSITIONS[s - base])) return [];
    if (kind === 'open' && up === 0 && !slides.length) return [{ string, kind, cost: far }];
    const hui = POSITIONS[up];
    const reach = up >= 5 && up <= 12 ? 0 : up === 3 || up === 4 ? 1 : up > 19 ? 4 : 2;
    return hui ? [{ string, kind: 'stopped', hui, cost: 3 * far + reach + (kind === 'open' ? 20 : 0) }] : [];
  }).sort((a, b) => a.cost - b.cost);
}

/** Places for all strings of one stroke. Only a 撮 can hold its strings in different ways. */
function choose(options: Place[][], isPinch: boolean): Place[] | undefined {
  let best: Place[] | undefined;
  const cost = (p: Place[]) => p.reduce((sum, { cost }) => sum + cost, 0);
  const extend = (chosen: Place[]) => {
    if (best && cost(chosen) >= cost(best)) return;
    if (chosen.length === options.length) {
      best = chosen;
      return;
    }
    for (const p of options[chosen.length]!) {
      if (chosen.some(c => c.string === p.string || (!isPinch && (c.kind !== p.kind || c.hui !== p.hui)))) continue;
      extend([...chosen, p]);
    }
  };
  extend([]);
  return best;
}

const usualFinger = (hui: string): JianziFinger => (hui === '外' || +hui >= 9 ? 'ring' : 'thumb');

interface Part {
  text: string;
  read: Jianzi;
  isMain: boolean;
  slide?: string;
}

function splitToken(token: string): Part[] {
  return token.split(/[,，]/).filter(Boolean).map(text => {
    const read = emptyJianzi(text);
    readJianziPart(text, read);
    return { text, read, isMain: Boolean(read.sound || read.stroke || read.strings.length), slide: read.actions.find(a => a.hui)?.hui };
  });
}

function shiftJianzi(notes: Note[], open: number[], moverOf: (note: Note) => (midi: number) => number) {
  const reader = new JianziReader();
  let onString: number | undefined;
  const steps = notes.map(note => {
    const move = moverOf(note);
    const parts = splitToken(note.jianzi!.text);
    const sounds = reader.read(note.jianzi!, open);
    const held = parts.some(p => p.isMain) ? reader.held : [];
    onString = held.filter(h => !h.open).at(-1)?.string ?? held.at(-1)?.string ?? onString;
    const at = onString;
    return {
      note, parts, sounds, held: held.map(h => ({ ...h, midi: move(h.midi) })), wanted: sounds.map(move),
      slides: parts.flatMap(p => (p.slide && at ? [move(open[at - 1]! + stoppedInterval(p.slide))] : [])),
      // What is left when the note cannot be played: only signs that other notes depend on.
      rest: parts.filter(p => p.read.actions.some(a => a.name === 'fanqi' || a.name === 'fanzhi')).map(p => p.text).join(',')
    };
  });

  let string: number | undefined;
  let finger: JianziFinger | undefined;
  let stopped: string | undefined;
  const tokens = steps.map(({ note, parts, sounds, held, slides, rest }, i): string | undefined => {
    if (!sounds.length) return note.jianzi!.text;
    const j = note.jianzi!;
    let main = '';
    if (parts.some(p => p.isMain)) {
      const isPinch = PINCHES.has(j.stroke);
      const later = steps.slice(i + 1);
      const next = later.findIndex(s => s.held.length);
      const ahead = [...slides, ...later.slice(0, next < 0 ? undefined : next).flatMap(s => s.slides)];
      const sliding = held.findLastIndex(h => !h.open);
      const chosen = held.length ? choose(held.map((h, n) => places(h, h.midi, n === sliding ? ahead : [], open)), isPinch) : undefined;
      if (!chosen) return undefined;
      const oldFinger = j.finger ?? finger;
      const fingers = chosen.map((p, n) => (p.kind !== 'stopped' ? undefined
        : j.sides?.[n]?.finger ?? (kindOf(held[n]!) === 'stopped' ? oldFinger : undefined) ?? usualFinger(p.hui!)));
      if (fingers.length > 1 && fingers[0] && fingers[0] === fingers[1] && isPinch) {
        // Two fingers, the thumb nearer the bridge.
        const first = +chosen[0]!.hui!.replace('外', '14') <= +chosen[1]!.hui!.replace('外', '14');
        fingers.splice(0, 2, first ? 'thumb' : 'ring', first ? 'ring' : 'thumb');
      }
      const how = (p: Place, n: number) => (p.kind === 'stopped' ? FINGER_NAMES[fingers[n]!] + huiName(p.hui!) : '');
      const stroke = strokeName(parts.find(p => p.isMain)!.text);
      const { kind, hui } = chosen[0]!;
      const alike = chosen.every(p => p.kind === kind && p.hui === hui);
      const strings = chosen.map(p => huiName(String(p.string)));
      if (alike && kind === 'open') main = `散${stroke}${strings.join('')}`;
      else if (alike && kind === 'harmonic') main = `泛${huiName(hui!)}${stroke}${strings.join('')}`;
      else if (chosen.length === 1) {
        const carried = !j.finger && !j.hui && hui === stopped;
        main = `${carried ? '' : how(chosen[0]!, 0)}${stroke}${strings[0]}`;
      } else if (!isPinch) main = `${how(chosen[0]!, 0)}${stroke}${strings.join('')}`;
      else if (kind === 'harmonic') main = `泛${stroke}${chosen.map((p, n) => huiName(p.hui!) + strings[n]).join('｜')}`;
      else main = stroke + chosen.map((p, n) => how(p, n) + strings[n]).join('｜');

      const last = chosen.findLastIndex(p => p.kind !== 'open');
      string = (chosen[last] ?? chosen.at(-1)!).string;
      if (last >= 0 && chosen[last]!.kind === 'stopped') {
        stopped = chosen[last]!.hui;
        finger = fingers[last];
      }
    }
    let slide = 0;
    let failed = false;
    const written = parts.map(p => {
      if (p.isMain) return main;
      if (!p.slide) return p.text;
      const hui = string ? POSITIONS[slides[slide++]! - open[string - 1]!] : undefined;
      if (!hui) failed = true;
      stopped = hui ?? stopped;
      return `${p.read.actions[0]!.name === 'shang' ? '上' : '下'}${hui && huiName(hui)}`;
    });
    return failed ? undefined : written.join(',') || rest;
  });

  // Read it all back. What does not sound as it should loses its sign, which can change what later ones mean.
  for (let again = true; again;) {
    again = false;
    const check = new JianziReader();
    steps.forEach(({ rest, wanted, sounds, note }, i) => {
      const read = emptyJianzi('');
      for (const part of (tokens[i] ?? rest).split(',').filter(Boolean)) readJianziPart(part, read);
      const now = check.read(read, open);
      if (tokens[i] === undefined || !sounds.length) return;
      if (tokens[i] === rest && !note.placeholder) return;
      if ([...now].sort().join() !== [...new Set(wanted)].sort().join()) {
        tokens[i] = undefined;
        again = true;
      }
    });
  }
  return steps.map(({ note, rest }, i) => ({ note, token: tokens[i], rest }));
}
