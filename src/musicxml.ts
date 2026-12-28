/** Writes a score as MusicXML 4.0, for programs that work with staff notation. */
import { chineseName } from './decorations.js';
import { add, compare, frac, mul, toNumber, type Fraction } from './fraction.js';
import { toMidi } from './jianzi.js';
import { sharps, soundOf } from './midi.js';
import { inForce, instrumentOf, middleOne, readEndings } from './playback.js';
import { escapeXml } from './svg.js';
import type { Decoration, Extension, GraceGroup, Measure, Meter, NavigationMark, Note, Pitch, Score, Tempo } from './types.js';
import { INSTRUMENT_NAMES, joinBars, lineUp } from './voices.js';

const ZERO = frac(0);
const ONE = frac(1);
const minus = (a: Fraction, b: Fraction) => add(a, [-b[0], b[1]]);

/** Lengths in quarter notes, the longest first. */
const TYPES: [name: string, quarters: Fraction][] = [
  ['breve', frac(8)], ['whole', frac(4)], ['half', frac(2)], ['quarter', frac(1)], ['eighth', frac(1, 2)], ['16th', frac(1, 4)],
  ['32nd', frac(1, 8)], ['64th', frac(1, 16)], ['128th', frac(1, 32)]
];
const BEAMS: Record<string, number> = { eighth: 1, '16th': 2, '32nd': 3, '64th': 4 };
const DOTTED = [ONE, frac(3, 2), frac(7, 4)];

const STEPS = 'CDEFGAB';
const SEMITONES = [0, 2, 4, 5, 7, 9, 11];
const FIFTHS = 'FCGDAEB';
const SIGNS: Record<string, string> = { '-2': 'flat-flat', '-1': 'flat', 0: 'natural', 1: 'sharp', 2: 'double-sharp' };
const ALTERS: Record<string, number> = { '#': 1, '##': 2, b: -1, bb: -2 };

const TREMOLO = '<tremolo type="single">3</tremolo>';
/** Markings that staff notation has a sign for, by where they belong. */
const NOTATIONS: Record<string, ['ornaments' | 'technical' | 'articulations', string]> = {
  tr: ['ornaments', '<trill-mark/>'], da: ['ornaments', '<mordent/>'], bo: ['ornaments', '<inverted-mordent/>'],
  trem: ['ornaments', TREMOLO], lun: ['ornaments', TREMOLO], yao: ['ornaments', TREMOLO], gun: ['ornaments', TREMOLO],
  push: ['technical', '<up-bow/>'], pull: ['technical', '<down-bow/>'],
  harm: ['technical', '<harmonic><natural/></harmonic>'], aharm: ['technical', '<harmonic><artificial/></harmonic>'],
  0: ['technical', '<open-string/>'],
  1: ['technical', '<fingering>1</fingering>'], 2: ['technical', '<fingering>2</fingering>'],
  3: ['technical', '<fingering>3</fingering>'], 4: ['technical', '<fingering>4</fingering>'],
  s1: ['technical', '<string>1</string>'], s2: ['technical', '<string>2</string>'],
  s3: ['technical', '<string>3</string>'], s4: ['technical', '<string>4</string>'],
  dtu: ['technical', '<double-tongue/>'], ttu: ['technical', '<triple-tongue/>'],
  accent: ['articulations', '<accent/>'], stacc: ['articulations', '<staccato/>'], spicc: ['articulations', '<spiccato/>'],
  su: ['articulations', '<scoop/>'], sd: ['articulations', '<plop/>'], breath: ['articulations', '<breath-mark/>']
};
/** These have a sign that sounds right, but does not tell which one it is. */
const NAMED_TOO = new Set(['lun', 'yao', 'gun', 'sao', 'fu']);
const ARPEGGIOS: Record<string, string> = {
  arp: '<arpeggiate/>', sao: '<arpeggiate direction="up"/>', fu: '<arpeggiate direction="down"/>'
};
const TEMPO_WORDS: Record<string, string> = { cresc: 'cresc.', dim: 'dim.', rit: 'rit.', accel: 'accel.', atempo: 'a tempo' };
const NAVIGATION: Record<NavigationMark, [type: string, sound?: string]> = {
  segno: ['<segno/>', 'segno="segno"'], coda: ['<coda/>', 'coda="coda"'],
  toCoda: ['<words>To Coda</words>', 'tocoda="coda"'], fine: ['<words>Fine</words>', 'fine="yes"'],
  dc: ['<words>D.C.</words>', 'dacapo="yes"'], dcAlFine: ['<words>D.C. al Fine</words>', 'dacapo="yes"'], dcAlCoda: ['<words>D.C. al Coda</words>', 'dacapo="yes"'],
  ds: ['<words>D.S.</words>', 'dalsegno="segno"'], dsAlFine: ['<words>D.S. al Fine</words>', 'dalsegno="segno"'], dsAlCoda: ['<words>D.S. al Coda</words>', 'dalsegno="segno"'],
  segue: ['<words>segue</words>'], attacca: ['<words>attacca</words>']
};

type Event = Note | Extension;

interface StaffPitch {
  step: number;
  alter: number;
  octave: number;
  midi: number;
}

/** What one note and the `-` after it come to, as far as one sign on the staff can show it. */
interface Sign {
  begin: Fraction;
  duration: Fraction;
  /** Missing if no sign has this length. */
  type?: string;
  dots: number;
  /** Lowest first. Empty for a rest. */
  pitches: StaffPitch[];
  /** A rest that fills the bar. */
  wholeBar?: true;
  key: string;
  tuplet?: { actual: number; normal: number };
  tieFrom: Set<number>;
  tieTo: Set<number>;
  marks: Decoration[];
  /** Notations that are written as they are: slurs, tuplets, fermatas. */
  notations: string[];
  before?: GraceNotes;
  after?: GraceNotes;
  lyrics: string[];
  beam?: number;
}

interface GraceNotes {
  slashed: boolean;
  notes: { pitch: StaffPitch; type: string }[];
}

interface Direction {
  at: Fraction;
  xml: string;
  sound?: string;
  placement?: 'above' | 'below';
}

interface StaffBar {
  signs: Sign[];
  directions: Direction[];
  /** In force where the bar begins. */
  key: string;
}

/** Things that count for all voices, by bar. They are written in the first part. */
interface Frame {
  numbers: number[];
  lengths: Fraction[];
  meters: (Meter | 'free' | undefined)[];
  directions: Direction[][];
  left: string[];
  right: string[];
  /** Remarks after the music. */
  remarks: string[];
}

export function musicXml(score: Score): string {
  const { header } = score;
  const voices = score.voices.flatMap(({ id, name }) => {
    const bars = new Map<number, Measure>();
    for (const m of score.blocks.flatMap(b => (b.kind === 'music' && b.voice === id ? b.measures : []))) {
      const begun = bars.get(m.number);
      bars.set(m.number, begun ? joinBars(begun, m) : m);
    }
    return bars.size ? [{ id, name, bars }] : [];
  });
  const frame = readFrame(score, voices.map(v => v.bars));
  const parts = voices.map(v => new Staff(score, v.id, v.bars, frame).bars);

  const lengths = [...frame.lengths, ...frame.directions.flat().map(d => d.at),
    ...parts.flat().flatMap(b => [...b.signs.flatMap(s => [s.begin, s.duration]), ...b.directions.map(d => d.at)])];
  const divisions = lengths.reduce((all, [, d]) => all * d / gcd(all, d), 1);

  const sounds = voices.map(v => soundOf(score, v.id, v.name));
  const list = voices.map(({ id, name }, i) => {
    const instrument = header.settings.instrument ?? '';
    const label = escapeXml(name ?? (voices.length > 1 ? id : INSTRUMENT_NAMES[instrument.toLowerCase()] ?? instrument));
    const channel = i % 15 + (i % 15 > 8 ? 2 : 1);
    return `<score-part id="P${i + 1}"><part-name>${label}</part-name>`
      + `<score-instrument id="P${i + 1}-I1"><instrument-name>${label}</instrument-name></score-instrument>`
      + `<midi-instrument id="P${i + 1}-I1"><midi-channel>${channel}</midi-channel><midi-program>${sounds[i]!.program + 1}</midi-program></midi-instrument></score-part>`;
  });
  const grouped = list.length > 1
    ? ['<part-group type="start" number="1"><group-symbol>bracket</group-symbol><group-barline>yes</group-barline></part-group>', ...list, '<part-group type="stop" number="1"/>']
    : list;
  const fields = [
    ...header.subtitles.map(s => ['subtitle', s]), ...Object.entries(header.settings), ...frame.remarks.map(r => ['remark', r])
  ].map(([name, value]) => `<miscellaneous-field name="${escapeXml(name!)}">${escapeXml(value!)}</miscellaneous-field>`);
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">',
    '<score-partwise version="4.0">',
    ...(header.title ? [`<work><work-title>${escapeXml(header.title)}</work-title></work>`] : []),
    '<identification>',
    ...header.composers.map(c => `<creator type="composer">${escapeXml(c)}</creator>`),
    ...(header.arranger ? [`<creator type="arranger">${escapeXml(header.arranger)}</creator>`] : []),
    '<encoding><software>musojianpu</software><supports element="accidental" type="yes"/><supports element="beam" type="yes"/></encoding>',
    ...(fields.length ? ['<miscellaneous>', ...fields, '</miscellaneous>'] : []),
    '</identification>',
    '<part-list>', ...(list.length ? grouped : ['<score-part id="P1"><part-name/></score-part>']), '</part-list>',
    ...(parts.length ? parts.flatMap((bars, i) => [`<part id="P${i + 1}">`, ...writePart(bars, frame, divisions, i === 0), '</part>'])
      : ['<part id="P1"><measure number="1"><attributes><divisions>1</divisions></attributes><note><rest measure="yes"/><duration>4</duration></note></measure></part>']),
    '</score-partwise>', ''
  ].join('\n');
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

// ---- Reading ----

const barLength = (m: Measure | undefined) => (m?.items ?? []).reduce((sum, i) => (i.kind === 'change' ? sum : add(sum, i.duration)), ZERO);

function readFrame(score: Score, voices: Map<number, Measure>[]): Frame {
  const { header } = score;
  const numbers = [...new Set(voices.flatMap(bars => [...bars.keys()]))].sort((a, b) => a - b);
  const together = numbers.map(n => voices.flatMap(bars => bars.get(n) ?? []));
  const directions: Direction[][] = numbers.map(() => []);
  const remarks: string[] = [];

  const waiting: Direction[] = [];
  for (const part of lineUp(score).parts) {
    if (part.kind === 'bars') directions[numbers.indexOf(part.bars[0]!.measures[0]!.number)]!.push(...waiting.splice(0));
    else waiting.push({ at: ZERO, xml: words(part.text, part.kind === 'section' ? 'font-weight="bold"' : 'font-style="italic"'), sound: part.text, placement: 'above' });
  }
  remarks.push(...waiting.map(d => d.sound!));
  // Only used to pass the text on.
  for (const d of directions.flat()) delete d.sound;

  if (header.tempo && numbers.length) directions[0]!.push(...tempoMark(header.tempo, ZERO));
  const lengths = together.map(measures => measures.map(barLength).reduce((a, b) => (compare(a, b) < 0 ? b : a), ZERO));
  const seen = new Set<string>();
  const once = (key: string) => !seen.has(key) && Boolean(seen.add(key));
  together.forEach((measures, b) => {
    for (const m of measures) {
      for (const mark of m.startMarks) if (once(`${b} start ${mark}`)) directions[b]!.push(navigation(mark, ZERO));
      let at = ZERO;
      for (const item of m.items) {
        if (item.kind !== 'change') at = add(at, item.duration);
        else if (item.tempo && once(`${b} ${at} ${JSON.stringify(item.tempo)}`)) directions[b]!.push(...tempoMark(item.tempo, at));
      }
    }
    for (const mark of measures.flatMap(m => m.endMarks)) if (once(`${b} end ${mark}`)) directions[b]!.push(navigation(mark, lengths[b]!));
  });

  // A sign in one voice counts for all.
  const strongest = <T extends string>(list: (T | undefined)[]) => list.find(s => s && s !== '|') ?? list.find(Boolean);
  const starts = together.map(ms => strongest(ms.map(m => m.startBarline)));
  const ends = together.map((ms, b) => {
    const end = strongest(ms.map(m => m.endBarline));
    return starts[b + 1] === '||' && (!end || end === '|') ? '||' : end;
  });
  const voltas = together.map(ms => ms.find(m => m.volta !== undefined)?.volta);
  let open: string | undefined;
  const left: string[] = [];
  const right: string[] = [];
  numbers.forEach((_, b) => {
    const label = voltas[b];
    if (label !== undefined) open = (readEndings(label) ?? [1]).join(',');
    const ending = (type: string) => `<ending number="${open}" type="${type}"${type === 'start' ? `>${escapeXml(label!)}.</ending>` : '/>'}`;
    const repeats = starts[b] === '|:';
    left.push(repeats || label !== undefined
      ? `<barline location="left">${repeats ? '<bar-style>heavy-light</bar-style>' : ''}${label !== undefined ? ending('start') : ''}${repeats ? '<repeat direction="forward"/>' : ''}</barline>` : '');
    const end = ends[b];
    const plain = !end || end === '|';
    const closes = open !== undefined && (!plain || voltas[b + 1] !== undefined || b === numbers.length - 1);
    right.push(!plain || closes
      ? `<barline location="right">${plain ? '' : `<bar-style>${end === '||' ? 'light-light' : 'light-heavy'}</bar-style>`}${closes ? ending(plain ? 'discontinue' : 'stop') : ''}${end === ':|' ? '<repeat direction="backward"/>' : ''}</barline>` : '');
    if (closes) open = undefined;
  });
  return { numbers, lengths, meters: inForce(together, 'meter', header.meter), directions, left, right, remarks };
}

const words = (text: string, style = '') => `<words${style && ` ${style}`}>${escapeXml(text)}</words>`;

function navigation(mark: NavigationMark, at: Fraction): Direction {
  const [xml, sound] = NAVIGATION[mark];
  return { at, xml, ...(sound && { sound }), placement: 'above' };
}

function tempoMark({ text, beat, bpm }: Tempo, at: Fraction): Direction[] {
  const quarters = beat ? mul(beat, frac(4)) : ONE;
  const unit = signOf(quarters);
  const types = [
    ...(text ? [words(text, 'font-weight="bold"')] : []),
    ...(bpm && unit ? [`<metronome><beat-unit>${unit.type}</beat-unit>${'<beat-unit-dot/>'.repeat(unit.dots)}<per-minute>${bpm}</per-minute></metronome>`] : [])
  ];
  if (!types.length) return [];
  return [{ at, xml: types.join('</direction-type><direction-type>'), ...(bpm && { sound: `tempo="${+(bpm * toNumber(quarters)).toFixed(3)}"` }), placement: 'above' }];
}

/** The sign for a length in quarter notes, if there is one. */
function signOf(length: Fraction): { type: string; dots: number } | undefined {
  for (const [type, quarters] of TYPES) {
    const dots = DOTTED.findIndex(d => compare(mul(quarters, d), length) === 0);
    if (dots >= 0) return { type, dots };
  }
  return undefined;
}

/** Signs that add up to a length, the longest first. */
function split(length: Fraction): { length: Fraction; type?: string; dots: number }[] {
  const signs: { length: Fraction; type?: string; dots: number }[] = [];
  let left = length;
  while (compare(left, ZERO) > 0) {
    const all = TYPES.flatMap(([type, quarters]) => DOTTED.map((d, dots) => ({ length: mul(quarters, d), type, dots })));
    const next = all.filter(s => compare(s.length, left) <= 0).sort((a, b) => compare(b.length, a.length))[0];
    if (!next) return [...signs, { length: left, dots: 0 }];
    signs.push(next);
    left = minus(left, next.length);
  }
  return signs;
}

/** Numbers for things that can overlap, such as slurs. One that begins where another ends gets a number of its own. */
function numbered<T extends { start: string; end: string }>(list: T[], place: Map<string, number>): (T & { number: number })[] {
  const ends: number[] = [];
  return list.filter(s => place.has(s.start) && place.has(s.end))
    .sort((a, b) => place.get(a.start)! - place.get(b.start)! || place.get(b.end)! - place.get(a.end)!)
    .map(s => {
      const free = ends.findIndex(end => end < place.get(s.start)!);
      const at = free < 0 ? ends.length : free;
      ends[at] = place.get(s.end)!;
      return { ...s, number: at + 1 };
    });
}

/** A key as it is written on a staff, where G♯ major has to be A♭ major. */
const fifthsOf = (key: string) => sharps(key);
const keyAlter = (step: number, fifths: number) => {
  const place = FIFTHS.indexOf(STEPS[step]!);
  return fifths > place ? 1 : fifths < place - 6 ? -1 : 0;
};
/** The key of n sharps begins on this step. */
const tonicStep = (fifths: number) => STEPS.indexOf(FIFTHS[(fifths + 8) % 7]!);

/** One voice, turned from digits into signs on a staff. */
class Staff {
  readonly bars: StaffBar[];
  private readonly instrument?: string;
  private readonly events: Event[] = [];
  private readonly place = new Map<string, number>();
  private readonly tuplets = new Map<string, { actual: number; normal: number; ratio: Fraction; own: object }>();
  private key: string;
  /** The note that a `-` prolongs. */
  private held?: { note: Note; pitches: StaffPitch[] };
  private graceAfter?: GraceNotes;
  private readonly hyphens: boolean[] = [];
  private readonly verses: number;

  constructor(private readonly score: Score, voice: string, measures: Map<number, Measure>, frame: Frame) {
    this.instrument = instrumentOf(score, voice);
    this.key = score.header.key;
    this.verses = Math.max(0, ...score.blocks.map(b => (b.kind === 'music' && b.voice === voice ? b.verses : 0)));
    for (const n of frame.numbers) for (const item of measures.get(n)?.items ?? []) {
      if (item.kind === 'change') continue;
      this.place.set(item.id, this.events.length);
      this.events.push(item);
    }
    for (const t of score.tuplets) {
      const [from, to] = [this.place.get(t.start), this.place.get(t.end)];
      if (from === undefined || to === undefined) continue;
      for (const e of this.events.slice(from, to + 1)) {
        const ratio = mul(e.duration, frac(written(e)[1], written(e)[0]));
        const normal = mul(ratio, frac(t.number));
        this.tuplets.set(e.id, { ratio, own: t, ...(normal[1] === 1 ? { actual: t.number, normal: normal[0] } : { actual: ratio[1], normal: ratio[0] }) });
      }
    }
    const slurs = numbered(score.slurs, this.place);
    const hairpins = numbered(score.hairpins, this.place);
    this.bars = frame.numbers.map((n, b) => this.readBar(measures.get(n), frame.lengths[b]!, slurs, hairpins));
  }

  private spell(p: Pitch, key = this.key): StaffPitch {
    const midi = toMidi(p, middleOne(key, this.instrument));
    const fifths = fifthsOf(key);
    let step = (tonicStep(fifths) + p.degree - 1) % 7;
    let alter = keyAlter(step, fifths) + (ALTERS[p.accidental ?? p.carried ?? ''] ?? 0);
    if (Math.abs(alter) > 2) {
      step = (step + Math.sign(alter) + 7) % 7;
      alter = ((midi - SEMITONES[step]!) % 12 + 18) % 12 - 6;
    }
    return { step, alter, octave: Math.round((midi - alter - SEMITONES[step]!) / 12) - 1, midi };
  }

  private graces(group: GraceGroup | undefined): GraceNotes | undefined {
    if (!group?.notes.length) return undefined;
    return { slashed: group.slashed, notes: group.notes.map(n => ({ pitch: this.spell(n), type: TYPES[Math.min(7, 3 + n.underlines)]![0] })) };
  }

  private readBar(measure: Measure | undefined, length: Fraction, slurs: { start: string; end: string; number: number }[], hairpins: { type: string; start: string; end: string; number: number }[]): StaffBar {
    interface Group { events: Event[]; begin: Fraction; length: Fraction; key: string; held?: Staff['held']; before?: GraceNotes }
    const { place, tuplets } = this;
    const directions: Direction[] = [];
    const groups: Group[] = [];
    const first = measure?.items.findIndex(i => i.kind !== 'change') ?? -1;
    for (const item of measure?.items.slice(0, Math.max(0, first)) ?? []) if (item.kind === 'change') this.key = item.key ?? this.key;
    const key = this.key;
    let at = ZERO;
    let open: Group | undefined;
    for (const item of measure?.items ?? []) {
      if (item.kind === 'change') {
        if (item.key && item.key !== this.key) {
          this.key = item.key;
          open = undefined;
        }
        continue;
      }
      const joins = item.kind === 'extension' && open && tuplets.get(item.id)?.own === tuplets.get(open.events[0]!.id)?.own
        && !item.decorations.some(d => d.name in NOTATIONS || d.name in ARPEGGIOS);
      if (joins) {
        open!.events.push(item);
        open!.length = add(open!.length, written(item));
      } else {
        if (item.kind === 'note') this.held = { note: item, pitches: item.pitches.map(p => this.spell(p)).sort((a, b) => a.midi - b.midi) };
        groups.push(open = { events: [item], begin: at, length: written(item), key: this.key, held: this.held, before: item.kind === 'note' ? this.graces(item.graceBefore) : undefined });
      }
      directions.push(...this.directionsOf(item, at));
      const end = add(at, item.duration);
      for (const h of hairpins) {
        const wedge = (type: string, at: Fraction) => directions.push({ at, xml: `<wedge type="${type}" number="${h.number}"/>`, placement: 'below' });
        // It arrives as its last note begins, or at the end of a `-`.
        if (h.end === item.id) wedge('stop', item.kind === 'note' && h.start !== h.end ? at : end);
        if (h.start === item.id) wedge(h.type, at);
      }
      at = end;
    }

    const signs: Sign[] = [];
    for (const { events, begin, length: value, key, held, before } of groups) {
      const pitches = held?.pitches ?? [];
      const [start, last] = [events[0]!, events.at(-1)!];
      const tuplet = tuplets.get(start.id);
      const next = this.events[place.get(last.id)! + 1];
      const all = new Set(pitches.map(p => p.midi));
      const back = next?.kind === 'extension' ? all
        : new Set(held?.note.tie && next?.kind === 'note' ? next.pitches.map(p => this.spell(p, this.key).midi).filter(m => all.has(m)) : []);
      let from = begin;
      const own: Sign[] = split(value).map((s, i, list) => {
        const duration = tuplet ? mul(s.length, tuplet.ratio) : s.length;
        const sign: Sign = {
          begin: from, duration, type: s.type, dots: s.dots, pitches, key, ...(tuplet && { tuplet }),
          tieFrom: i ? all : start.kind === 'extension' ? all : this.tiedInto, tieTo: i < list.length - 1 ? all : back, marks: [], notations: [], lyrics: []
        };
        from = add(from, duration);
        return sign;
      });
      this.tiedInto = back;
      const [one, end] = [own[0]!, own.at(-1)!];
      one.marks = events.flatMap(e => e.decorations);
      one.before = before;
      if (start.kind === 'note') {
        one.beam = own.length === 1 ? start.beam : undefined;
        if (pitches.length) one.lyrics = this.lyricsOf(start);
        this.graceAfter = this.graces(start.graceAfter);
      }
      if (events.some(e => e.decorations.some(d => d.name === 'fermata'))) end.notations.push('<fermata/>');
      const has = (id: string) => events.some(e => e.id === id);
      for (const s of slurs) {
        if (has(s.start) && has(s.end)) continue;
        if (has(s.end)) end.notations.push(`<slur type="stop" number="${s.number}"/>`);
        if (has(s.start)) one.notations.push(`<slur type="start" number="${s.number}"/>`);
      }
      for (const t of this.score.tuplets) {
        if (has(t.start)) one.notations.push('<tuplet type="start" bracket="yes"/>');
        if (has(t.end)) end.notations.push('<tuplet type="stop"/>');
      }
      if (this.graceAfter && next?.kind !== 'extension') {
        end.after = this.graceAfter;
        this.graceAfter = undefined;
      }
      signs.push(...own);
    }

    const rest = { dots: 0, pitches: [], key: this.key, tieFrom: new Set<number>(), tieTo: new Set<number>(), marks: [], notations: [], lyrics: [] };
    if (!signs.length) signs.push({ ...rest, begin: ZERO, duration: compare(length, ZERO) > 0 ? length : frac(4), wholeBar: true });
    else for (const s of split(minus(length, at))) {
      signs.push({ ...rest, begin: at, duration: s.length, type: s.type, dots: s.dots });
      at = add(at, s.length);
    }
    return { signs, directions, key };
  }

  /** Pitches that the note before is tied to. */
  private tiedInto = new Set<number>();

  /** Markings that stand beside the note instead of on it. */
  private directionsOf({ decorations, annotations }: Event, at: Fraction): Direction[] {
    const found: Direction[] = [];
    const names: string[] = [];
    for (const d of decorations) {
      const { name, category } = d;
      if (TEMPO_WORDS[name]) found.push({ at, xml: words(TEMPO_WORDS[name], 'font-style="italic"'), placement: name === 'cresc' || name === 'dim' ? 'below' : 'above' });
      else if (category === 'dynamic') found.push({ at, xml: `<dynamics><${name}/></dynamics>`, placement: 'below' });
      else if (name !== 'fermata' && name !== 'arp' && (!NOTATIONS[name] || NAMED_TOO.has(name))) names.push(chineseName(d) ?? name.replace('ktu', 'K'));
    }
    if (names.length) found.push({ at, xml: words(names.join(' '), 'font-size="8"'), placement: 'above' });
    for (const { text, placement } of annotations) found.push({ at, xml: words(text), placement });
    return found;
  }

  private lyricsOf(note: Note): string[] {
    const lyrics = Array.from({ length: Math.max(this.verses, note.lyrics.length) }, (_, v) => {
      const syllable = note.lyrics[v];
      if (!syllable?.text) return '';
      const begun = this.hyphens[v];
      const goes = this.hyphens[v] = Boolean(syllable.hyphen);
      const syllabic = begun ? goes ? 'middle' : 'end' : goes ? 'begin' : 'single';
      return `<lyric number="${v + 1}"><syllabic>${syllabic}</syllabic><text>${escapeXml(syllable.text)}</text></lyric>`;
    });
    const sign = note.jianzi?.text ?? note.shakuhachi?.text;
    if (sign) lyrics.push(`<lyric number="${this.verses + 1}" name="${note.jianzi ? '减字' : '運指'}"><syllabic>single</syllabic><text>${escapeXml(sign)}</text></lyric>`);
    return lyrics.filter(Boolean);
  }
}

/** Length as written, before a tuplet shortens it. */
const written = (e: Event): Fraction => (e.kind === 'extension' ? ONE : mul(frac(1, 2 ** e.underlines), DOTTED[e.dots] ?? ONE));

// ---- Writing ----

function writePart(bars: StaffBar[], frame: Frame, divisions: number, leads: boolean): string[] {
  const time = (f: Fraction) => Math.round(toNumber(f) * divisions);
  const pitched = bars.flatMap(b => b.signs.flatMap(s => s.pitches.map(p => p.midi)));
  const low = pitched.length > 0 && pitched.reduce((a, b) => a + b, 0) / pitched.length < 57;
  const clef = low ? '<clef><sign>F</sign><line>4</line></clef>' : '<clef><sign>G</sign><line>2</line></clef>';
  let shownKey: string | undefined;
  let shownMeter: string | undefined;

  return bars.flatMap((bar, b) => {
    const out = [`<measure number="${frame.numbers[b]}">`, frame.left[b]!];
    const attributes = (key: string) => {
      const keyed = key !== shownKey ? `<key><fifths>${fifthsOf(key)}</fifths><mode>major</mode></key>` : '';
      shownKey = key;
      return keyed;
    };
    const meter = JSON.stringify(frame.meters[b] ?? 'free');
    const opening = (b ? '' : `<divisions>${divisions}</divisions>`) + attributes(bar.key) + (meter !== shownMeter ? meterOf(frame.meters[b]) : '') + (b ? '' : clef);
    shownMeter = meter;
    if (opening) out.push(`<attributes>${opening}</attributes>`);

    const directions = [...(leads ? frame.directions[b]! : []), ...bar.directions].sort((x, y) => compare(x.at, y.at));
    /** Accidentals that count until the end of the bar. */
    let signs = new Map<string, number>();
    const accidental = ({ step, alter, octave }: StaffPitch) => {
      const place = `${step} ${octave}`;
      if ((signs.get(place) ?? keyAlter(step, fifthsOf(shownKey!))) === alter) return '';
      signs.set(place, alter);
      return `<accidental>${SIGNS[alter]}</accidental>`;
    };
    const beams = beamsOf(bar.signs.map(s => (s.pitches.length ? { group: s.beam, levels: BEAMS[s.type ?? ''] ?? 0 } : undefined)));
    bar.signs.forEach((sign, i) => {
      const changed = attributes(sign.key);
      if (changed) {
        out.push(`<attributes>${changed}</attributes>`);
        signs = new Map();
      }
      const end = add(sign.begin, sign.duration);
      while (directions.length && compare(directions[0]!.at, end) < 0) {
        const d = directions.shift()!;
        out.push(direction(d, time(minus(d.at, sign.begin))));
      }
      if (sign.before) out.push(...graceNotes(sign.before, accidental, false));
      out.push(...writeSign(sign, time(sign.duration), beams[i]!, accidental));
      if (sign.after) out.push(...graceNotes(sign.after, accidental, true));
    });
    out.push(...directions.map(d => direction(d, 0)), frame.right[b]!, '</measure>');
    return out.filter(Boolean);
  });
}

const meterOf = (meter: Meter | 'free' | undefined) => (!meter || meter === 'free' ? '<time print-object="no"><senza-misura/></time>'
  : `<time><beats>${meter.numerator}</beats><beat-type>${meter.denominator}</beat-type></time>`);

const direction = ({ xml, sound, placement }: Direction, offset: number) =>
  `<direction${placement ? ` placement="${placement}"` : ''}><direction-type>${xml}</direction-type>${offset ? `<offset>${offset}</offset>` : ''}${sound ? `<sound ${sound}/>` : ''}</direction>`;

const pitchOf = ({ step, alter, octave }: StaffPitch) =>
  `<pitch><step>${STEPS[step]}</step>${alter ? `<alter>${alter}</alter>` : ''}<octave>${octave}</octave></pitch>`;

function writeSign(sign: Sign, duration: number, beam: string, accidental: (p: StaffPitch) => string): string[] {
  const { type, dots, pitches, tuplet, tieFrom, tieTo, marks, notations, lyrics } = sign;
  const shape = (type ? `<type>${type}</type>` : '') + '<dot/>'.repeat(dots);
  const ratio = tuplet ? `<time-modification><actual-notes>${tuplet.actual}</actual-notes><normal-notes>${tuplet.normal}</normal-notes></time-modification>` : '';
  const wrap = (list: string) => (list ? `<notations>${list}</notations>` : '');
  if (!pitches.length) {
    return [`<note><rest${sign.wholeBar ? ' measure="yes"' : ''}/><duration>${duration}</duration><voice>1</voice>${shape}${ratio}${wrap(notations.join(''))}</note>`];
  }
  const arpeggio = pitches.length > 1 ? marks.map(m => ARPEGGIOS[m.name]).find(Boolean) ?? '' : '';
  const kinds = (['ornaments', 'technical', 'articulations'] as const).map(kind => {
    const list = [...new Set(marks.flatMap(m => (NOTATIONS[m.name]?.[0] === kind ? [NOTATIONS[m.name]![1]] : [])))].join('');
    return list && `<${kind}>${list}</${kind}>`;
  }).join('');
  return pitches.map((p, i) => {
    const [stop, start] = [tieFrom.has(p.midi), tieTo.has(p.midi)];
    const ties = (tag: string) => (stop ? `<${tag} type="stop"/>` : '') + (start ? `<${tag} type="start"/>` : '');
    return `<note>${i ? '<chord/>' : ''}${pitchOf(p)}<duration>${duration}</duration>${ties('tie')}<voice>1</voice>${shape}`
      + `${stop ? '' : accidental(p)}${ratio}${i ? '' : beam}${wrap(ties('tied') + (i ? '' : notations.join('') + kinds) + arpeggio)}${i ? '' : lyrics.join('')}</note>`;
  });
}

function graceNotes({ slashed, notes }: GraceNotes, accidental: (p: StaffPitch) => string, after: boolean): string[] {
  const beams = beamsOf(notes.map(n => ({ group: 0, levels: BEAMS[n.type] ?? 0 })));
  return notes.map(({ pitch, type }, i) =>
    `<note><grace${after ? ' steal-time-previous="20"' : ''}${slashed ? ' slash="yes"' : ''}/>${pitchOf(pitch)}<voice>1</voice><type>${type}</type>${accidental(pitch)}${beams[i]}</note>`);
}

/** Beams for notes that are joined; rests in between are passed over. */
function beamsOf(notes: ({ group?: number; levels: number } | undefined)[]): string[] {
  const out = notes.map(() => '');
  const real = notes.flatMap((n, i) => (n ? [{ ...n, i }] : []));
  real.forEach((n, k) => {
    const joined = (o: typeof n | undefined) => (o && o.group !== undefined && o.group === n.group ? o.levels : 0);
    const [before, after] = [joined(real[k - 1]), joined(real[k + 1])];
    if (!n.levels || (!before && !after)) return;
    for (let level = 1; level <= n.levels; level++) {
      const [left, right] = [before >= level, after >= level];
      out[n.i] += `<beam number="${level}">${left ? right ? 'continue' : 'end' : right ? 'begin' : before ? 'backward hook' : 'forward hook'}</beam>`;
    }
  });
  return out;
}
