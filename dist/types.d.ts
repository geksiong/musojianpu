import type { Fraction } from './fraction.js';
/** Half-open range of character offsets into the source text. */
export interface SourceRange {
    start: number;
    end: number;
}
export type Accidental = '#' | 'b' | '=' | '##' | 'bb';
export interface Pitch {
    degree: number;
    octave: number;
    /** The sign in front of the digit. */
    accidental?: Accidental;
    /** A sign that still counts here without being repeated: from earlier in the bar, or from the note this one is tied to. */
    carried?: Accidental;
}
export type DecorationCategory = 'bowing' | 'finger' | 'string' | 'position' | 'ornament' | 'technique' | 'dynamic';
export interface Decoration {
    name: string;
    category: DecorationCategory;
}
export interface Annotation {
    text: string;
    placement: 'above' | 'below';
}
export interface GraceNote extends Pitch {
    /** Duration underlines; 2 (sixteenth) unless written explicitly. */
    underlines: number;
}
export interface GraceGroup {
    notes: GraceNote[];
    slashed: boolean;
}
export interface Syllable {
    text: string;
    /** The word continues on the next syllable. */
    hyphen?: boolean;
}
export type JianziFinger = 'thumb' | 'index' | 'middle' | 'ring' | 'kneeling';
export type JianziStroke = 'gou' | 'ti' | 'mo' | 'tiao' | 'da' | 'zhai' | 'pi' | 'tuo' | 'li' | 'cuo' | 'fancuo' | 'lun' | 'gun' | 'fu' | 'suo' | 'bo' | 'ruyi';
export type JianziActionName = 'shang' | 'xia' | 'chuo' | 'zhu' | 'yin' | 'nao' | 'zhuang' | 'qiaqi' | 'jinfu' | 'tuifu' | 'yan' | 'daiqi' | 'fanqi' | 'fanzhi';
/** One string of a 撮 that spells out both, as in 撮名十六｜三. */
export interface JianziSide {
    string: number;
    open?: true;
    finger?: JianziFinger;
    hui?: string;
}
/** Guqin tablature for one note, as written. Anything left out carries over from earlier notes. */
export interface Jianzi {
    text: string;
    sound?: 'open' | 'stopped' | 'harmonic';
    finger?: JianziFinger;
    /** Position such as "9", "7.6" or "外". */
    hui?: string;
    stroke?: JianziStroke;
    /** 1-7; two for 撮, 历, 滚 and the like. */
    strings: number[];
    /**
     * Left and right side of a 撮 written with ｜. `finger` and `hui` above are then those of the last stopped string.
     * Without this, a stopped 撮 is taken to have its first string open.
     */
    sides?: [JianziSide, JianziSide];
    /** Left-hand movements; `hui` is where a slide ends. */
    actions: {
        name: JianziActionName;
        hui?: string;
    }[];
}
export type ShakuhachiRegister = 'otsu' | 'kan' | 'daikan';
/** `half` is the 半音 of 都山流, written as a smaller sign. */
export type ShakuhachiMark = 'meri' | 'chumeri' | 'daimeri' | 'kari' | 'half';
export type ShakuhachiTechnique = 'atari' | 'uchi' | 'oshi' | 'kiri' | 'yuri' | 'yokoyuri' | 'tateyuri' | 'mawashi' | 'korokoro' | 'karakara' | 'komi' | 'muraiki' | 'tamane' | 'suri' | 'nayashi' | 'suriage' | 'surisage' | 'merikomi' | 'sori' | 'otoshi';
/** Shakuhachi fingering for one note, as written. The register carries over from earlier notes. */
export interface Shakuhachi {
    text: string;
    /** Kana, after the numbers of the holes if it has any: "ツ", "五ヒ". */
    name?: string;
    register?: ShakuhachiRegister;
    mark?: ShakuhachiMark;
    techniques: ShakuhachiTechnique[];
}
interface EventBase {
    id: string;
    source: SourceRange;
    /** Sounding length in quarter notes, with tuplets applied. */
    duration: Fraction;
    decorations: Decoration[];
    annotations: Annotation[];
}
export interface Note extends EventBase {
    kind: 'note';
    /** Highest first. Empty for a rest, more than one for a chord. */
    pitches: Pitch[];
    /** Written as `x`: the pitches come from the `q:` line, and are empty if that doesn't settle them. */
    placeholder?: true;
    jianzi?: Jianzi;
    shakuhachi?: Shakuhachi;
    underlines: number;
    dots: number;
    /** Tied to the next note. */
    tie: boolean;
    /** Notes sharing a beam number are joined by continuous underlines. */
    beam?: number;
    graceBefore?: GraceGroup;
    graceAfter?: GraceGroup;
    /** Indexed by verse; `undefined` where a verse has nothing under this note. */
    lyrics: (Syllable | undefined)[];
}
/** A `-` that prolongs the previous note by one quarter. */
export interface Extension extends EventBase {
    kind: 'extension';
}
export interface Meter {
    numerator: number;
    denominator: number;
}
export interface Tempo {
    text?: string;
    /** Beat unit as a fraction of a whole note. */
    beat?: Fraction;
    bpm?: number;
}
/** Key, meter or tempo change inside the music. `meter: 'free'` means unmeasured. */
export interface Change {
    kind: 'change';
    source: SourceRange;
    key?: string;
    meter?: Meter | 'free';
    tempo?: Tempo;
}
export type MeasureItem = Note | Extension | Change;
export type StartBarline = '|' | '||' | '|:';
export type EndBarline = '|' | '||' | '|]' | ':|';
export type NavigationMark = 'segno' | 'coda' | 'toCoda' | 'fine' | 'dc' | 'dcAlFine' | 'dcAlCoda' | 'ds' | 'dsAlFine' | 'dsAlCoda' | 'segue' | 'attacca';
export interface Measure {
    /** Counted per voice. A bar split over two lines keeps the same number. */
    number: number;
    startBarline?: StartBarline;
    /** Missing when the bar continues on the next line. */
    endBarline?: EndBarline;
    /** Label of an ending that starts here, e.g. "1" or "1,2". */
    volta?: string;
    startMarks: NavigationMark[];
    endMarks: NavigationMark[];
    items: MeasureItem[];
    source: SourceRange;
}
export interface MusicLine {
    kind: 'music';
    voice: string;
    measures: Measure[];
    verses: number;
    source: SourceRange;
}
export interface TextBlock {
    kind: 'section' | 'text';
    text: string;
    source: SourceRange;
}
export type Block = MusicLine | TextBlock;
/** Slurs, tuplets and hairpins refer to events by id, so they can cross bars and lines. */
export interface Slur {
    start: string;
    end: string;
    /** 0 for the innermost slur, higher for slurs that enclose others. */
    tier: number;
}
export interface Tuplet {
    start: string;
    end: string;
    number: number;
}
export interface Hairpin {
    type: 'crescendo' | 'diminuendo';
    start: string;
    end: string;
}
export interface Header {
    title?: string;
    subtitles: string[];
    composers: string[];
    arranger?: string;
    /** Pitch of degree 1, e.g. "G", "Bb", "F#". */
    key: string;
    meter?: Meter | 'free';
    tempo?: Tempo;
    /** `I:` settings, e.g. `{ instrument: 'erhu', strings: '5-2' }`. */
    settings: Record<string, string>;
}
export interface Voice {
    id: string;
    name?: string;
}
export interface Diagnostic {
    severity: 'error' | 'warning';
    code: string;
    message: string;
    source: SourceRange;
    /** 1-based. */
    line: number;
    column: number;
}
export interface Score {
    header: Header;
    voices: Voice[];
    blocks: Block[];
    slurs: Slur[];
    tuplets: Tuplet[];
    hairpins: Hairpin[];
    diagnostics: Diagnostic[];
}
export {};
