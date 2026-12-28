import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parse, playback } from '../src/index.js';

/** At 60 quarters a minute, so that a second is a beat. */
const play = (text: string) => {
  const score = parse(`Q:60\n${text}`);
  expect(score.diagnostics.filter(d => d.severity === 'error')).toEqual([]);
  return playback(score);
};
const rounded = (n: number) => +n.toFixed(3);
const midi = (text: string) => play(text).notes.map(n => n.midi);
const times = (text: string) => play(text).notes.map(n => [rounded(n.start), rounded(n.duration)]);
/** Degrees in the order they sound, for scores in C. */
const order = (text: string) => play(text).notes.map(n => ({ 60: 1, 62: 2, 64: 3, 65: 4, 67: 5, 69: 6, 71: 7 })[n.midi]).join('');

describe('pitch', () => {
  it('follows keys, octaves and accidentals', () => {
    expect(midi("1 #1 b3' 7,")).toEqual([60, 61, 75, 59]);
    expect(midi('K:G\n1 [K:D] 1 5,')).toEqual([67, 62, 57]);
    expect(midi('[135]').sort()).toEqual([60, 64, 67]);
  });
  it.each([
    ['lasts until the end of the bar', '#4 4 | 4', [66, 66, 65]],
    ['holds in the same octave only', "#4 4' 4", [66, 77, 66]],
    ['can be cancelled or changed', '#4 =4 4 b4 4', [66, 65, 65, 64, 64]],
    ['goes on in the next line within a bar', 'M:4/4\n#4 4\n4 4 | 4', [66, 66, 66, 66, 65]],
    ['ends with a key change', '#4 [K:D] 4', [66, 67]],
    ['does not affect the rest of its chord', '[#44] 4', [66, 65, 66]],
    ['counts from and for grace notes', '{#4}5 4 {4}5', [66, 67, 66, 66, 67]],
    ['starts afresh when a bar is repeated', '4 #4 :|', [65, 66, 65, 66]]
  ])('an accidental %s', (_, text, expected) => expect(midi(text)).toEqual(expected));
  it('ties an accidental across the bar line, for the tied note alone', () => {
    const { notes } = play('#4~ | 4 4 |');
    expect(notes.map(n => [n.midi, n.start, n.duration])).toEqual([[66, 0, 2], [65, 2, 1]]);
  });
  it('keeps the accidentals of voices apart', () => {
    expect(play('[V:1] #4 4 |\n[V:2] 0 4 |').notes.map(n => n.midi)).toEqual([66, 66, 65]);
  });
  it('uses the register of the instrument', () => {
    expect(midi('I:instrument erhu\nK:G\n5, 2')).toEqual([62, 69]); // the open strings D4 and A4
    expect(midi('I:instrument dizi\nK:D\n1')).toEqual([74]);
    expect(midi('I:instrument guqin\nK:F\nx x\nq: 散勾一 散挑七')).toEqual([36, 50]); // C2 and D3
    expect(midi('I:instrument shakuhachi\nI:flute 1.8尺\nK:F\nx x\nq: ロ 甲ロ')).toEqual([62, 74]); // D4 and D5
  });
});

describe('time', () => {
  it('adds up lengths, dots, rests, extensions and tuplets', () => {
    expect(times('1 2/ 3/. 0 4 - 5 (3:1/2/3/')).toEqual([
      [0, 1], [1, 0.5], [1.5, 0.75], [3.25, 2], [5.25, 1], [6.25, 0.333], [6.583, 0.333], [6.917, 0.333]
    ]);
  });
  it('joins ties, also across bars and within chords', () => {
    expect(times('M:2/4\n1 2~ | 2 - | 3 0 |')).toEqual([[0, 1], [1, 3], [4, 1]]);
    expect(times('[13]~ [15]')).toEqual([[0, 1], [0, 2], [1, 1]]);
    expect(times('1~ 1 1')).toEqual([[0, 2], [2, 1]]);
  });
  it('follows tempo changes, for all voices', () => {
    expect(times('1 [Q:120] 1 1')).toEqual([[0, 1], [1, 0.5], [1.5, 0.5]]);
    expect(times('1 [Q:1/8=60] 1')).toEqual([[0, 1], [1, 2]]);
    const { notes } = play('[V:1] 1 [Q:120] 1 | 1 |\n[V:2] 2 - | 2 |');
    expect(notes.filter(n => n.voice === '2').map(n => [n.start, n.duration])).toEqual([[0, 1.5], [1.5, 0.5]]);
  });
  it('takes a default tempo, which the score overrides', () => {
    expect(playback(parse('1')).duration).toBe(0.75);
    expect(playback(parse('1'), { tempo: 120 }).duration).toBe(0.5);
    expect(playback(parse('Q:60\n1'), { tempo: 120 }).duration).toBe(1);
  });
  describe('gradual changes', () => {
    const lengths = (text: string) => play(text).events.map(e => rounded(e.duration));
    const ln = (from: number, to: number, beats: number) => rounded(beats * Math.log(to / from) / (to - from));
    it('slows down until atempo', () => {
      const [a, b, c, d] = lengths('1 !rit!1 1 | !atempo!1 |');
      expect([a, d]).toEqual([1, 1]);
      expect(b).toBe(ln(1, 5 / 6, 1));
      expect(c).toBe(ln(5 / 6, 2 / 3, 1));
    });
    it('speeds up, and goes on over barlines', () => {
      expect(lengths('!accel!1 | 1 | !atempo!1')).toEqual([ln(1, 1.2, 1), ln(1.2, 1.4, 1), 1]);
    });
    it('leads to the next tempo if that lies ahead', () => {
      expect(lengths('!rit!1 1 [Q:30] 1')).toEqual([ln(1, 0.75, 1), ln(0.75, 0.5, 1), 2]);
      expect(lengths('!rit!1 | [Q:120] 1')).toEqual([ln(1, 2 / 3, 1), 0.5]);
      expect(lengths('!accel!1 || [Q:120] 1')).toEqual([ln(1, 2, 1), 0.5]);
    });
    it.each(['!rit!1 || 1', '!rit!1 |: 1 :|', '!rit!1 :| 1'])('ends with the section: %s', text => {
      const { events } = play(text);
      expect(rounded(events[0]!.duration)).toBe(ln(1, 2 / 3, 1));
      expect(rounded(events.at(-1)!.duration)).toBe(1);
    });
    it('slows down again when repeated', () => {
      const [a, b, c, d] = lengths('1 !rit!1 :|');
      expect([c, d]).toEqual([a, b]);
      expect(b).toBeGreaterThan(1.2);
    });
    it('goes from one into the other, and back to the usual tempo', () => {
      expect(lengths('!rit!1 !accel!1 !atempo!1')).toEqual([ln(1, 2 / 3, 1), ln(2 / 3, 2 / 3 * 1.4, 1), 1]);
      expect(lengths('[Q:120] !rit!1 !atempo!1')[1]).toBe(0.5);
    });
    it('counts once for all voices', () => {
      const one = play('[V:1] !rit!1 1 |]\n[V:2] 3 3 |]');
      const both = play('[V:1] !rit!1 1 |]\n[V:2] !rit!3 !rit!3 |]');
      expect(both.events).toEqual(one.events);
      expect(rounded(one.duration)).toBe(ln(1, 2 / 3, 2));
    });
    it('goes together with a fermata and long notes', () => {
      expect(lengths('!rit!1 - !fermata!1 |]')).toEqual([ln(1, 8 / 9, 1), ln(8 / 9, 7 / 9, 1), rounded(1.75 * 9 * Math.log(7 / 6))]);
      expect(rounded(play('!rit!1 - - |]').notes[0]!.duration)).toBe(ln(1, 2 / 3, 3));
      expect(lengths('1 !rit!- |]')).toEqual([1, ln(1, 2 / 3, 1)]);
    });
  });
  it('holds a fermata with its extensions, for all voices', () => {
    expect(times('1 H2 - 3')).toEqual([[0, 1], [1, 3.5], [4.5, 1]]);
    expect(play('[V:1] H1 | 1 |\n[V:2] 1/ 1/ | 1 |').notes.filter(n => n.voice === '2').map(n => n.start)).toEqual([0, 0.875, 1.75]);
  });
  it('shortens staccato notes', () => expect(times('!stacc!1 2')).toEqual([[0, 0.5], [1, 1]]));
  it('takes the time for grace notes from their note', () => {
    expect(times('1 {23}4')).toEqual([[0, 1], [1, 0.11], [1.11, 0.11], [1.22, 0.78]]);
    expect(times('1{2} | 3')).toEqual([[0, 0.89], [0.89, 0.11], [1, 1]]);
    expect(times('1{2} - | 3')).toEqual([[0, 1.89], [1.89, 0.11], [2, 1]]);
    // Never more than half of it.
    expect(times('{2345}1//')).toEqual([[0, 0.031], [0.031, 0.031], [0.063, 0.031], [0.094, 0.031], [0.125, 0.125]]);
  });
  it('keeps voices together when one is short of a bar', () => {
    const { notes, duration } = play('[V:1] 1 1 | 1 1 | 1 |\n[V:2] 2 | 2 |');
    expect(notes.filter(n => n.voice === '2').map(n => n.start)).toEqual([0, 2]);
    expect(duration).toBe(5);
  });
});

describe('order', () => {
  it.each([
    ['1 | 2 :| 3 |', '12123'],
    ['1 |: 2 | 3 :| 4 |', '123234'],
    ['|: 1 :: 2 :| 3', '11223'],
    ['1 :| 2 :| 3', '11223'],
    ['|: 1 | [1. 2 :| [2. 3 | 4 |]', '12134'],
    ['|: 1 | [1. 2 | 3 :| [2. 4 || 5 | 6 :| 7', '1231456567'],
    ['|: 1 | [1,2. 2 :| [3. 3 |]', '121213'],
    ['|: 1 | [1-3. 2 :| [4. 3 |]', '12121213'],
    ['|: 1 | [1. 2 :| [2. 3 :| 4', '12134'],
    ['|: 1 | [1. 2 :| [2. 3 | 4 |: 5 :| 6', '12134556'],
    ['1 | 2 !fine! | 3 !D.C. al fine! |]', '12312'],
    ['1 | !segno!2 | 3 !fine! | 4 !D.S. al fine! |]', '123423'],
    ['1 | 2 !tocoda! | 3 !D.C. al coda! | !coda!4 | 5 |]', '1231245'],
    ['1 | !segno!2 !tocoda! | 3 !D.S. al coda! | !coda!4 | 5 |]', '123245'],
    ['|: 1 :| 2 !D.C.! |]', '11212'],
    ['|: 1 | [1. 2 :| [2. 3 | 4 !D.C.! |]', '12134134']
  ])('%s', (music, expected) => expect(order(music)).toBe(expected));
  it('takes repeats from any voice', () => {
    expect(play('[V:1] |: 1 :| 1 |\n[V:2] 2 | 2 |').notes.filter(n => n.voice === '2')).toHaveLength(3);
  });
  it('returns to the key and tempo of the passage', () => {
    const { notes } = play('K:C\n|: 1 | [K:D] [Q:120] 1 :| 1');
    expect(notes.map(n => [n.midi, n.start])).toEqual([[60, 0], [62, 1], [60, 1.5], [62, 2.5], [62, 3]]);
  });
});

describe('loudness', () => {
  const loud = (text: string) => play(text).notes.map(n => n.velocity);
  it('holds until it changes', () => {
    const [a, b, c] = loud('!p!1 2 !f!3');
    expect(a).toBe(b);
    expect(c).toBeGreaterThan(b!);
  });
  it('grows and fades through hairpins', () => {
    expect(loud('!p!1 !<(!2 3 !<)!4 !f!5')).toEqual([48, 48, 70, 92, 92]);
    const [a, b, c] = loud('!f!!>(!1 2 !>)!3');
    expect(a! > b! && b! > c!).toBe(true);
  });
  it('accents single notes', () => {
    const [a, b, c] = loud('1 !accent!2 3');
    expect(b).toBeGreaterThan(a!);
    expect(c).toBe(a);
  });
  it('keeps the peak where two hairpins meet', () => {
    expect(loud('!<(!1 2 !<)!!>(!3 2 !>)!1')).toEqual([76, 85, 94, 85, 76]);
  });
  it.each([
    ['to the next dynamic', '!p!1 !cresc!2 3 !f!4 5', [48, 48, 70, 92, 92]],
    ['to a dynamic that goes the other way', '!cresc!1 2 3 !p!4 5', [76, 85, 94, 48, 48]],
    ['to the end of the section, over barlines', '!dim!1 2 | 3 || 4', [76, 67, 58, 58]],
    ['to the start of a repeat', '!dim!1 2 |: 3 :|', [76, 58, 58, 58]],
    ['to a dynamic that begins the next section', '!dim!1 2 || !pp!3', [76, 34, 34]],
    ['afresh in a repeat', '!dim!1 2 :|', [76, 58, 76, 58]],
    ['into the opposite', '!cresc!1 2 !dim!3 2 1 |]', [76, 85, 94, 85, 76]],
    ['into a hairpin', '!cresc!1 2 !>(!3 2 !>)!1', [76, 85, 94, 85, 76]],
    ['once, though written twice', '!cresc!1 !cresc!2 3', [76, 85, 94]],
    ['once, together with its hairpin', '!cresc,<(!1 !cresc!2 !<)!3', [76, 85, 94]],
    ['from a -', '1 !dim!- 2 3', [76, 67, 58]],
    ['nowhere on the last note', '1 !dim!2 |]', [76, 76]]
  ])('takes cresc and dim %s', (_, text, expected) => expect(loud(text)).toEqual(expected));
  it('takes cresc and dim for one voice only', () => {
    expect(play('[V:1] !cresc!1 1\n[V:2] 3 3').notes.filter(n => n.midi === 64).map(n => n.velocity)).toEqual([76, 76]);
  });
  describe('within a note', () => {
    const swells = (text: string) => play(text).notes.map(n => n.swell?.map(p => [rounded(p.at), p.velocity]));
    it.each([
      ['a hairpin on one held note', '!<(!1 - - !<)!- 2', [[[0, 76], [4, 94]], undefined]],
      ['a swell and its fading', '!<(!1 - !<)!!>(!- !>)!-', [[[0, 76], [2, 94], [4, 76]]]],
      ['a hairpin towards the next dynamic', '!p!!<(!1 !<)!- !f!2', [[[0, 48], [2, 92]], undefined]],
      ['dim on the last note', '!dim!1 - |]', [[[0, 76], [2, 58]]]],
      ['dim up to the next note', '!mp!1 !dim!2 !p!3 -', [undefined, [[0, 62], [1, 48]], undefined]],
      ['dim from a -', '1 !dim!- - |]', [[[0, 76], [1, 76], [3, 58]]]],
      ['a hairpin through several notes', '!<(!1 2 !<)!3 4', [[[0, 76], [1, 85]], [[0, 85], [1, 94]], undefined, undefined]],
      ['a sudden change on a -', '!f!1 !p!-', [[[0, 92], [1, 92], [1, 48], [2, 48]]]],
      ['a tie', '!<(!1~ | !<)!1 2', [[[0, 76], [1, 94], [2, 94]], undefined]],
      ['an accent, on top', '!accent,<(!1 !<)!-', [[[0, 92], [2, 110]]]],
      ['a hairpin that a dynamic divides', '!p!!<(!1 !mf!2 !<)!3', [[[0, 48], [1, 76]], [[0, 76], [1, 94]], undefined]],
      ['only what is heard of a short note', '!stacc,<(!1 !<)!-', [[[0, 76], [1, 85]]]],
      ['nothing that is steady', '!p!1 - !f!2~ | 2', [undefined, undefined]]
    ])('follows %s', (_, text, expected) => expect(swells(text)).toEqual(expected));
    it('goes by time, not by the number of notes', () => {
      expect(play('!<(!1 - - 2 !<)!3').notes.map(n => n.velocity)).toEqual([76, 90, 94]);
    });
    it('makes the strokes of a tremolo louder', () => {
      const { notes } = play('!trem,<(!1 !<)!-');
      const strong = notes.filter((_, i) => i % 2 === 0).map(n => n.velocity);
      expect(strong).toEqual([...strong].sort((a, b) => a - b));
      expect(strong.at(-1)! - strong[0]!).toBeGreaterThan(15);
      expect(notes.some(n => n.swell)).toBe(false);
    });
    it('starts after grace notes', () => {
      const note = play('!<(!{2}1 !<)!-').notes.at(-1)!;
      expect(note.swell![0]).toEqual({ at: 0, velocity: note.velocity });
      expect(rounded(note.swell!.at(-1)!.at)).toBe(rounded(note.duration));
    });
    it('is there every time in a repeat', () => {
      const [a, b] = swells('!<(!1 !<)!- :|');
      expect(b).toEqual(a);
    });
  });
});

describe('ornaments', () => {
  const bends = (text: string) => play(text).notes.map(n => n.bend?.map(b => [rounded(b.at), rounded(b.semitones)]));
  const covers = (notes: { start: number; duration: number }[], from: number, to: number) => {
    let at = from;
    for (const n of notes) {
      expect(n.start).toBeCloseTo(at);
      at = n.start + n.duration;
    }
    expect(at).toBeCloseTo(to);
  };
  it('trills with the next note of the scale, and ends on the note itself', () => {
    const { notes } = play('!tr!3 - 1');
    const trill = notes.slice(0, -1);
    expect(new Set(trill.map(n => n.midi))).toEqual(new Set([64, 65]));
    expect(trill.map(n => n.midi)).toEqual(trill.map((_, i) => (i % 2 ? 65 : 64)));
    expect(trill.at(-1)!.midi).toBe(64);
    expect(trill.length).toBeGreaterThan(20);
    expect(new Set(trill.map(n => n.id)).size).toBe(1);
    covers(trill, 0, 2);
    expect(midi('!tr!2//')).toEqual([62, 64, 62]);
    expect(midi('!tr!#4/').slice(0, 2)).toEqual([66, 67]);
  });
  it('trills only the top of a chord', () => {
    const { notes } = play('!tr![13]');
    expect(notes.filter(n => n.midi === 60)).toHaveLength(1);
    expect(notes.filter(n => n.midi === 65).length).toBeGreaterThan(3);
  });
  it.each(['trem', 'lun', 'yao', 'gun'])('repeats the note for %s, over extensions and ties', name => {
    const { notes } = play(`!${name}!1 - 2`);
    covers(notes.slice(0, -1), 0, 2);
    expect(notes.length).toBeGreaterThan(20);
    covers(play(`M:1/4\n!${name}!1~ | 1 |`).notes, 0, 2);
    expect(play(`!${name}![13]`).notes.filter(n => n.midi === 60).length).toBeGreaterThan(8);
  });
  it('lets a half roll ring on', () => {
    const { notes } = play('!banlun!1 -');
    covers(notes, 0, 2);
    expect(notes).toHaveLength(4);
    expect(notes.at(-1)!.duration).toBeGreaterThan(1.5);
  });
  it('gives time to grace notes first', () => {
    const { notes } = play('{2}!tr!1');
    expect(notes[0]).toMatchObject({ midi: 62, grace: true });
    covers(notes, 0, 1);
  });
  it('slides in from the pentatonic neighbour, or away and back', () => {
    expect(bends('!su!1 !sd!1 !su!5 2')).toEqual([[[0, -3], [0.2, 0]], [[0, 2], [0.2, 0]], [[0, -3], [0.2, 0]], undefined]);
    expect(bends('!sr!1')).toEqual([[[0.4, 0], [0.6, 2], [0.6, 2], [0.8, 0]]]);
    // Not longer than a part of a short note.
    expect(bends('!su!2//')).toEqual([[[0, -2], [0.1, 0]]]);
  });
  it('slides within a tremolo', () => {
    const { notes } = play('!su,trem!2');
    expect(notes[0]!.bend).toEqual([{ at: 0, semitones: -2 }, { at: notes[0]!.duration, semitones: expect.closeTo(-1.23, 2) }]);
    expect(notes.at(-1)!.bend).toBeUndefined();
  });
  describe('sweeps', () => {
    const run = (text: string) => play(text).notes.map(n => (n.grace ? -n.midi : n.midi));
    it.each([
      ['up through a chord', "!gua![1351']", [60, -62, 64, 67, -69, 72]],
      ['down through a chord', '!guadown![1,5,1]', [60, -57, 55, -52, -50, 48]],
      ['up into a single note', "!gua!1' -", [-60, -62, -64, -67, -69, 72]],
      ['down into a single note', '!guadown!1 -', [-72, -69, -67, -64, -62, 60]],
      ['up the scale', "!li!1'", [-60, -62, -64, -65, -67, -69, -71, 72]],
      ['down the scale', '!lidown!1', [-72, -71, -69, -67, -65, -64, -62, 60]],
      ['only as far as there is time', '!lidown!6//', [-74, -72, -71, 69]]
    ])('goes %s', (_, text, expected) => expect(run(text)).toEqual(expected));
    it('follows the key', () => expect(run("K:D\n!li!1'").slice(0, 3)).toEqual([-62, -64, -66]));
    it('lets the strings ring', () => {
      const { notes } = play("!gua![1351'] - 2");
      expect(notes.slice(0, 6).map(n => rounded(n.start))).toEqual([0, 0.05, 0.1, 0.15, 0.2, 0.25]);
      expect(notes.slice(0, 6).every(n => rounded(n.start + n.duration) === 2)).toBe(true);
      expect(notes[1]!.velocity).toBeLessThan(notes[0]!.velocity);
    });
    it('plays a run note by note, within the written time', () => {
      const { notes, duration } = play('!li!5 1');
      notes.slice(1).forEach((n, i) => expect(rounded(notes[i]!.start + notes[i]!.duration)).toBe(rounded(n.start)));
      expect(rounded(notes[7]!.start)).toBe(0.35);
      expect(duration).toBe(2);
    });
    it('leaves half of a short note', () => {
      const note = play('!li!5//').notes.at(-1)!;
      expect(note.duration).toBeGreaterThanOrEqual(0.125 - 1e-9);
    });
    it('sweeps once through tied notes', () => expect(run("!gua!1'~ 1'").length).toBe(6));
  });
  describe('quick notes', () => {
    const quick = (text: string) => play(text).notes.map(n => (n.grace ? -n.midi : n.midi));
    it.each([
      ['touches the note below', '!da!3', [-64, -62, 64]],
      ['touches the note above', '!bo!3', [-64, -65, 64]],
      ['starts from the note above', '!die!3', [-65, 64]],
      ['ends with a higher note', '!zeng!3', [64, -67]],
      ['come after written grace notes', '{1}!die!3', [-60, -65, 64]],
      ['do nothing on a rest', '!da!0', []]
    ])('%s', (_, text, expected) => expect(quick(text)).toEqual(expected));
    it('stay within the written time', () => {
      expect(times('!da!3 1')).toEqual([[0, 0.07], [0.07, 0.07], [0.14, 0.86], [1, 1]]);
      expect(times('!da!3//')).toEqual([[0, 0.063], [0.063, 0.063], [0.125, 0.125]]);
      const [note, end] = play('!zeng!3').notes;
      expect([rounded(end!.start), rounded(end!.duration)]).toEqual([0.93, 0.07]);
      expect(end!.velocity).toBeLessThan(note!.velocity);
    });
    it('spreads a chord from below', () => {
      const { notes } = play("!arp![51'3] 2");
      expect(notes.map(n => [n.midi, rounded(n.start), rounded(n.start + n.duration)])).toEqual([[64, 0, 1], [67, 0.07, 1], [72, 0.14, 1], [62, 1, 2]]);
      expect(times('!arp!1')).toEqual([[0, 1]]);
    });
    it('runs down over a few strings, which ring on', () => {
      const { notes } = play('!huazhi!1 -');
      expect(notes.map(n => n.midi)).toEqual([69, 67, 64, 62, 60]);
      expect(notes.every(n => rounded(n.start + n.duration) === 2)).toBe(true);
      const chord = play('!huazhi![15]').notes;
      expect(chord.map(n => n.midi).slice(0, 4)).toEqual([76, 74, 72, 69]);
      expect(chord.slice(4).map(n => rounded(n.start))).toEqual([0.2, 0.2]);
    });
  });
  it('strums a chord up and down', () => {
    const starts = (text: string) => play(text).notes.map(n => [n.midi, rounded(n.start)]);
    expect(starts('!sao![135]')).toEqual([[60, 0], [64, 0.018], [67, 0.036]]);
    expect(starts('!fu![135]')).toEqual([[67, 0], [64, 0.018], [60, 0.036]]);
  });
  it('tongues a note twice and three times', () => {
    const tongued = (text: string) => play(text).notes.map(n => [rounded(n.start), n.midi, n.velocity]);
    expect(tongued('!dtu!1')).toEqual([[0, 60, 76], [0.5, 60, 65]]);
    expect(tongued('!ttu!1 -')).toEqual([[0, 60, 76], [0.667, 60, 76], [1.333, 60, 65]]);
  });
  it('flutters', () => {
    const [a, b] = play('!huashe!1 - 2').notes;
    expect([a!.flutter, b!.flutter]).toEqual([22, undefined]);
  });
  it('falls onto a 剁音, louder', () => {
    const [note, next] = play('!duo!1 1').notes;
    expect(note!.bend).toEqual([{ at: 0, semitones: 2 }, { at: 0.06, semitones: 0 }]);
    expect(note!.velocity).toBe(next!.velocity + 12);
  });
  it('touches a string for 点音, and leaves 按音 as written', () => {
    expect(bends('!dian!1')[0]).toEqual([[0, 2], [0.07, 0]]);
    const [pressed] = play('!an!4').notes;
    expect(pressed).toMatchObject({ midi: 65 });
    expect(pressed!.bend).toBeUndefined();
  });
  it('rubs over the open holes for 飞指', () => {
    const [note] = play('I:instrument dizi\n!feizhi!1 -').notes;
    const covered = note!.covered!;
    expect(covered.slice(0, 3).map(c => rounded(c.at))).toEqual([0.06, 0.135, 0.24].map(rounded));
    expect(covered.every((c, i) => c.semitones === -1 && c.at >= (i ? covered[i - 1]!.at + covered[i - 1]!.duration : 0) && c.at + c.duration <= note!.duration)).toBe(true);
    expect(note!.vibrato).toBeUndefined();
  });
  it('starts 飞指 on a -', () => {
    const { notes } = play('Q:60\n1 !feizhi!- 2');
    expect(notes).toHaveLength(2);
    expect(notes[0]!.covered![0]!.at).toBeGreaterThan(1);
  });
  it('pushes and pulls a string', () => {
    expect(bends('!tuixian!1')).toEqual(bends('!sr!1'));
    expect(bends('!laxian!1')).toEqual(bends('!sr!1'));
  });
  describe('on a -', () => {
    it('bends or swings the note as it goes on', () => {
      const { notes } = play('1 !sr!- 2');
      expect(notes.length).toBe(2);
      expect(notes[0]!.bend![0]!.at).toBeCloseTo(1.4);
      const vibrato = play('1 !vib!- -').notes[0]!.vibrato!;
      expect(vibrato.map(v => [rounded(v.at), rounded(v.duration)])).toEqual([[1.15, 1.85]]);
      expect(times('1 !vib!-')).toEqual([[0, 2]]);
    });
    it('begins again for a trill or tremolo', () => {
      const { notes } = play('1 !trem!- - 2');
      expect([notes[0]!.duration, rounded(notes[1]!.start)]).toEqual([1, 1]);
      const strokes = notes.filter(n => n.midi === 60);
      expect(strokes.length).toBeGreaterThan(20);
      expect(strokes.every(n => n.id === 'n1')).toBe(true);
      expect(play('1 !tr!- 0').notes.some(n => n.midi === 62 && n.start < 1)).toBe(false);
    });
    it('keeps a tremolo going', () => {
      expect(play('!trem!1 !vib!-').notes.length).toBe(play('!trem!1 -').notes.length);
    });
    it('keeps ties and closing grace notes', () => {
      const tied = play('1~ | 1 !da!- | 2').notes.map(n => [n.midi, rounded(n.start)]);
      expect(tied).toEqual([[60, 0], [60, 2], [59, 2.07], [60, 2.14], [62, 3]]);
      expect(times('1~ !da!- | 1 2')).toEqual([[0, 1], [1, 0.07], [1.07, 0.07], [1.14, 1.86], [3, 1]]);
      const graced = play('1{2} !vib!- 3').notes;
      expect(graced.filter(n => n.grace).map(n => rounded(n.start + n.duration))).toEqual([2]);
      expect(play('1 !zeng!-').notes.map(n => rounded(n.start))).toEqual([0, 1.93]);
    });
    it('does nothing to a rest', () => expect(play('0 !vib!- !tr!-').notes).toEqual([]));
  });
  describe('vibrato', () => {
    const swings = (text: string) => play(text).notes.map(n => n.vibrato?.map(v => [rounded(v.at), rounded(v.duration), v.low, v.high]));
    it('begins a little into the note and lasts to its end, with extensions', () => {
      expect(swings('!vib!1 - 2')).toEqual([[[0.15, 1.85, -0.3, 0.3]], undefined]);
      expect(swings('!pvib!1')).toEqual([[[0.15, 0.85, 0, 0.7]]]);
      expect(swings('!vib!1///')).toEqual([undefined]);
    });
    it('waits for a slide', () => expect(swings('!su,vib!1')).toEqual([[[0.2, 0.8, -0.3, 0.3]]]));
    it('swings all of a chord', () => expect(swings('!vib![13]').filter(Boolean)).toHaveLength(2));
    it('leaves tremolo and trills alone, but not the end of a half roll', () => {
      expect(swings('!vib,trem!1 -').some(Boolean)).toBe(false);
      expect(swings('!vib,tr!1 -').some(Boolean)).toBe(false);
      const { notes } = play('!vib,banlun!1 -');
      const last = notes.at(-1)!;
      expect(last.vibrato![0]!.at + last.vibrato![0]!.duration).toBeCloseTo(last.duration);
      expect(notes.slice(0, -1).some(n => n.vibrato)).toBe(false);
    });
    it('follows a guqin note as it changes', () => {
      const q = '名九勾六,猱 上七六 吟';
      const [swing] = swings(`I:instrument guqin\nK:F\nx x x\nq: ${q}`);
      expect(swing).toEqual([[0.15, 0.85, -0.5, 0.5], [2.15, 0.85, -0.25, 0.25]]);
    });
    it('comes from the ユリ of the shakuhachi', () => {
      const flute = (q: string) => swings(`I:instrument shakuhachi\nK:F\nx\nq: ${q}`)[0];
      for (const q of ['ロ,ユリ', 'ロ,横ユリ', 'ロ,縦ユリ', 'ロ,回ユリ']) expect(flute(q)).toHaveLength(1);
      expect(flute('ロ')).toBeUndefined();
    });
  });
  it('gives notes a colour', () => {
    const colours = (text: string) => play(text).notes.map(n => n.colour);
    expect(colours('!harm!1 !aharm!1 !jiao!1 !sha!1 1')).toEqual(['harmonic', 'harmonic', 'twisted', 'choked', undefined]);
    expect(colours('K:F\nx x x\nq: 泛七勾三 大九勾三 散挑七')).toEqual(['harmonic', undefined, undefined]);
  });
  describe('on the guqin', () => {
    it('goes up and back in a 撞', () => {
      const [note] = play('I:instrument guqin\nK:F\nx -\nq: 大七勾一,撞').notes;
      const steps = note!.bend!.map(b => rounded(b.semitones));
      expect(Math.max(...steps)).toBeGreaterThan(0);
      expect([steps[0], steps.at(-1)]).toEqual([0, 0]);
      expect(note!.bend!.at(-1)!.at).toBeLessThan(0.4);
    });
    const guqin = (q: string) => `I:instrument guqin\nK:F\n${q.replace(/\S+/g, 'x')}\nq: ${q}`;
    it('slides into a note and on to another 徽', () => {
      expect(bends(guqin('名九勾六,绰'))).toEqual([[[0, -2], [0.2, 0]]]);
      expect(bends(guqin('名九勾六,上七六'))).toEqual([[[0.5, 0], [0.7, 3]]]);
      expect(bends(guqin('名九勾六,上七六,下九'))[0]!.at(-1)).toEqual([0.833, 0]);
    });
    it('goes on without a new stroke', () => {
      const { notes, events } = play(guqin('名九勾六 上七六 下九 吟 散勾一'));
      expect(notes).toHaveLength(2);
      expect(notes[0]).toMatchObject({ midi: 55, start: 0, duration: 4 });
      expect(notes[0]!.bend!.map(b => [rounded(b.at), b.semitones])).toEqual([[1, 0], [1.2, 3], [2, 3], [2.2, 0]]);
      expect(events).toHaveLength(5);
    });
    it('needs a stroke after a rest and for 带起', () => {
      expect(play('I:instrument guqin\nK:F\nx 0 x\nq: 名九勾六 上七六').notes).toHaveLength(2);
      expect(play(guqin('名九勾六 带起')).notes).toHaveLength(2);
    });
  });
  it('bends shakuhachi notes at their end', () => {
    const [bend] = bends('I:instrument shakuhachi\nK:F\nx\nq: ロ,メリ込');
    expect(bend).toEqual([[0.6, 0], [1, -1]]);
  });
});

describe('bars', () => {
  it('come in the order they are played, with their beats', () => {
    const { bars, duration } = play('M:2/4\n1 2 :| [M:3/4] 1 !fermata!2 3 |]');
    expect(bars.map(b => [b.number, b.start, b.beats, b.meter])).toEqual([
      [1, 0, 2, { numerator: 2, denominator: 4 }], [1, 2, 2, { numerator: 2, denominator: 4 }], [2, 4, 3, { numerator: 3, denominator: 4 }]
    ]);
    expect(bars[2]!.tempo).toEqual([{ beat: 0, at: 0 }, { beat: 1, at: 1 }, { beat: 2, at: 2.75 }, { beat: 3, at: 3.75 }]);
    expect(duration).toBe(7.75);
  });
});

describe('events', () => {
  it('lists rests, extensions and tied notes too, each time they come by', () => {
    const score = parse('Q:60\n|: 1~ 1 - 0 :|');
    const ids = playback(score).events.map(e => e.id);
    expect(ids).toHaveLength(8);
    expect(ids.slice(4)).toEqual(ids.slice(0, 4));
  });
  it('has nothing for an empty score', () => {
    expect(playback(parse(''))).toEqual({ notes: [], events: [], bars: [], duration: 0 });
  });
});

describe('the scores in examples/', () => {
  const folder = new URL('../examples/', import.meta.url);
  it.each(readdirSync(folder).filter(f => f.endsWith('.jianpu')))('%s can be played', name => {
    const { notes, events, duration } = playback(parse(readFileSync(new URL(name, folder), 'utf8')));
    expect(notes.length).toBeGreaterThan(5);
    for (const n of notes) {
      expect(n.midi).toBeGreaterThan(30);
      expect(n.midi).toBeLessThan(105);
      expect(n.duration).toBeGreaterThan(0);
      expect(n.start + n.duration).toBeLessThanOrEqual(duration + 1e-9);
    }
    expect(Math.max(...events.map(e => e.start + e.duration))).toBeCloseTo(duration);
  });
});
