import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { midiFile, parse, playback } from '../src/index.js';

interface Event { tick: number; status: number; data: number[] }

/** Reads a file back, and fails on anything that is not as the standard says. */
function read(file: Uint8Array) {
  const view = new DataView(file.buffer);
  const ascii = (at: number) => String.fromCharCode(...file.slice(at, at + 4));
  expect([ascii(0), view.getUint32(4), view.getUint16(8), view.getUint16(12)]).toEqual(['MThd', 6, 1, 480]);
  const tracks: Event[][] = [];
  let at = 14;
  while (at < file.length) {
    expect(ascii(at)).toBe('MTrk');
    const end = at + 8 + view.getUint32(at + 4);
    at += 8;
    const variable = () => {
      let n = 0;
      for (;;) {
        const b = file[at++]!;
        n = n * 128 + (b & 127);
        if (b < 128) return n;
      }
    };
    const events: Event[] = [];
    let tick = 0;
    while (at < end) {
      tick += variable();
      let status = file[at++]!;
      expect(status).toBeGreaterThanOrEqual(0x80);
      let size = status >> 4 === 0xc ? 1 : 2;
      if (status === 0xff) {
        status = 0xff00 | file[at++]!;
        size = variable();
      }
      const data = [...file.slice(at, at += size)];
      if (status < 0xff) expect(data.every(b => b < 128)).toBe(true);
      events.push({ tick, status, data });
    }
    expect(at).toBe(end);
    expect(events.at(-1)!.status).toBe(0xff2f);
    tracks.push(events);
  }
  expect(tracks.length).toBe(view.getUint16(10));
  return tracks;
}

const write = (text: string) => read(midiFile(parse(text)));
const kind = (events: Event[], status: number) => events.filter(e => (e.status < 0xff ? e.status >> 4 : e.status) === status);
const notes = (events: Event[]) => kind(events, 9).map(e => [e.tick, e.data[0]]);
const tempos = (events: Event[]) => kind(events, 0xff51).map(e => [e.tick, Math.round(60e6 / (e.data[0]! * 65536 + e.data[1]! * 256 + e.data[2]!))]);
const signatures = (events: Event[]) => kind(events, 0xff58).map(e => [e.tick, `${e.data[0]}/${2 ** e.data[1]!}`]);
const keys = (events: Event[]) => kind(events, 0xff59).map(e => [e.tick, e.data[0]! << 24 >> 24, e.data[1]]);
const bends = (events: Event[]) => kind(events, 14).map(e => (e.data[0]! + e.data[1]! * 128 - 8192) / 8192);

describe('midiFile', () => {
  it('puts notes on the beat, whatever the tempo', () => {
    const [timing, voice] = write('M:3/4\nQ:90\n1 2/ 3/ 5 | [Q:50] !fermata!1 - 2 |]');
    expect(notes(voice!)).toEqual([[0, 60], [480, 62], [720, 64], [960, 67], [1440, 60], [2400, 62]]);
    expect(kind(voice!, 8).map(e => e.tick)).toEqual([480, 720, 960, 1440, 2400, 2880]);
    expect(tempos(timing!)).toEqual([[0, 90], [1440, 29], [2400, 50]]);
    expect(signatures(timing!)).toEqual([[0, '3/4']]);
  });
  it('keeps barlines in place after a pickup, and in new meters', () => {
    const [timing] = write('M:4/4\n5 | 1 2 3 4 | [M:6/8] 1/ 2/ 3/ 4/ 5/ 6/ |]');
    expect(signatures(timing!)).toEqual([[0, '1/4'], [480, '4/4'], [2400, '6/8']]);
  });
  it.each([['C', 0], ['G', 1], ['Bb', -2], ['F#', 6], ['Cb', -7], ['G#', -4], ['Fb', 4], ['A#', -2]])('writes the signature of %s', (key, sharps) => {
    expect(keys(write(`K:${key}\n1`)[0]!)).toEqual([[0, sharps, 0]]);
  });
  it('changes key at the barline', () => {
    expect(keys(write('K:G\n1 2 | [K:D] 1 2 | 1 [K:F] 1 | 1 2 |]')[0]!)).toEqual([[0, 1, 0], [960, 2, 0], [2880, -1, 0]]);
  });
  it('slows down step by step', () => {
    const [timing, voice] = write('Q:60\n!rit!1 2 | !atempo!3');
    const steps = tempos(timing!);
    expect(steps.map(s => s[0])).toEqual([0, 240, 480, 720, 960]);
    expect(steps.at(-1)![1]).toBe(60);
    expect(steps.slice(0, -1).every(([, bpm], i) => !i || bpm! < steps[i - 1]![1]!)).toBe(true);
    expect(notes(voice!).map(n => n[0])).toEqual([0, 480, 960]);
  });
  it('plays repeats out', () => expect(notes(write('1 2 :|')[1]!).map(n => n[1])).toEqual([60, 62, 60, 62]));
  it('has a track for each voice, with its name and sound', () => {
    const tracks = write('T:二重奏\nV:a name="二胡"\nV:b name="扬琴"\n[V:a] 1 |\n[V:b] 3 |');
    const text = (events: Event[]) => new TextDecoder().decode(new Uint8Array(kind(events, 0xff03)[0]!.data));
    expect(tracks.map(text)).toEqual(['二重奏', '二胡', '扬琴']);
    expect(tracks.slice(1).map(t => kind(t, 12)[0]!)).toMatchObject([{ status: 0xc0, data: [110] }, { status: 0xc1, data: [15] }]);
  });
  it.each([['erhu', 110], ['pipa', 106], ['guzheng', 107], ['dizi', 73], ['shakuhachi', 77], ['nothing known', 0]])('gives %s a sound', (name, program) => {
    expect(kind(write(`I:instrument ${name}\n1`)[1]!, 12)[0]!.data).toEqual([program]);
  });
  it('bends for slides and vibrato, and comes back for the next note', () => {
    const [, voice] = write('I:instrument erhu\nQ:60\n!vib!1 - 2');
    const all = bends(voice!);
    expect([Math.max(...all), Math.min(...all)].map(b => +(b * 2).toFixed(1))).toEqual([0.3, -0.3]);
    expect(all.at(-1)).toBe(0);
    expect(bends(write('1 2')[1]!)).toEqual([]);
  });
  it('drops and softens under the finger in 飞指', () => {
    const [, voice] = write('I:instrument dizi\n!feizhi!1 -');
    expect([...new Set(bends(voice!))]).toEqual([-0.5, 0]);
    expect([...new Set(kind(voice!, 11).filter(e => e.data[0] === 11).map(e => e.data[1]))]).toEqual([89, 127]);
  });
  it('widens the range for long slides', () => {
    const [, voice] = write('K:F\nx - x\nq: 大九勾一,上五 散挑七');
    const range = kind(voice!, 11).find(e => e.data[0] === 6)!.data[1]!;
    const far = Math.max(...playback(parse('K:F\nx - x\nq: 大九勾一,上五 散挑七')).notes[0]!.bend!.map(b => b.semitones));
    expect(range).toBeGreaterThan(2);
    expect(Math.max(...bends(voice!)) * range).toBeCloseTo(far, 1);
  });
  it('swells on held notes only', () => {
    const expression = (instrument: string) => kind(write(`I:instrument ${instrument}\n!<(!1 - !<)!- 2`)[1]!, 11).filter(e => e.data[0] === 11).map(e => e.data[1]!);
    const erhu = expression('erhu');
    expect(erhu[0]).toBeLessThan(110);
    expect(erhu).toEqual([...erhu].sort((a, b) => a - b));
    expect(erhu.at(-1)).toBe(127);
    expect(expression('guzheng')).toEqual([]);
  });
  it('writes a score without notes', () => expect(write('T:x').length).toBeGreaterThan(0));
  it.each(readdirSync('examples').filter(f => f.endsWith('.jianpu')))('agrees with playback in %s', name => {
    const score = parse(readFileSync(`examples/${name}`, 'utf8'));
    const music = playback(score);
    const [timing, ...voices] = write(readFileSync(`examples/${name}`, 'utf8'));
    // Back from ticks to seconds.
    const changes = kind(timing!, 0xff51).map(e => ({ tick: e.tick, each: (e.data[0]! * 65536 + e.data[1]! * 256 + e.data[2]!) / 1e6 / 480 }));
    const seconds = (tick: number) => changes.reduce((sum, c, i) => sum + Math.max(0, Math.min(tick, changes[i + 1]?.tick ?? Infinity) - c.tick) * c.each, 0);
    const heard = voices.flatMap(v => {
      const sounding = new Map<number, number>();
      for (const e of v) {
        const pitch = e.data[0]!;
        if (e.status >> 4 === 9) {
          expect(sounding.has(pitch)).toBe(false);
          sounding.set(pitch, e.tick);
        } else if (e.status >> 4 === 8) sounding.delete(pitch);
      }
      expect(sounding.size).toBe(0);
      return kind(v, 9).map(e => ({ at: seconds(e.tick), midi: e.data[0]! }));
    }).sort((a, b) => a.at - b.at || a.midi - b.midi);
    const expected = music.notes.map(n => ({ at: n.start, midi: n.midi }));
    expect(heard.length).toBe(expected.length);
    expect(heard.map(h => h.midi).sort()).toEqual(expected.map(h => h.midi).sort());
    const starts = expected.map(e => e.at).sort((a, b) => a - b);
    heard.forEach((h, i) => expect(Math.abs(h.at - starts[i]!)).toBeLessThan(0.004));
    expect(seconds(timing!.at(-1)!.tick)).toBeCloseTo(music.duration, 2);
  });
});
