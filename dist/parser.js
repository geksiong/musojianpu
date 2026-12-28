import { DEFAULT_SHORTHANDS, lookupDecoration, lookupNavigation, suggestDecoration } from './decorations.js';
import { add, compare, frac, mul, toNumber } from './fraction.js';
import { emptyJianzi, fluteTonic, JianziReader, openStrings, readJianziPart, spellOutPinch, toPitches } from './jianzi.js';
import { tokenizeLyrics } from './lyrics.js';
import { emptyShakuhachi, isShakuhachi, lowestRo, readShakuhachiPart, schoolOf, ShakuhachiReader } from './shakuhachi.js';
const PITCH = "(##|bb|[#b=])?([1-7])([',]*)";
const PITCH_G = new RegExp(PITCH, 'g');
const NOTE = /^(##|bb|[#b=])?([0-7])([',]*)([/.]*)(~?)/;
const PLACEHOLDER = /^x([/.]*)(~?)/;
const CHORD = new RegExp(`^\\[((?:${PITCH})+)\\]([/.]*)(~?)`);
const GRACE = new RegExp(`^(?:${PITCH}/*|\\s)*$`);
const BARLINE = /^(?::\|\|:|:\|:|::|:\|\||:\||\|\]|\|\||\|:|\|)/;
const VOLTA = /^\[(\d+(?:[,-]\d+)*)\.\]?/;
/** `(p:`, `(p:q:` or `(p:q:r:`; a colon before `|` belongs to a repeat sign. */
const TUPLET = /^\(([2-9]):(?:([1-9]?):(?:([1-9]?):)?)?(?!\|)/;
/** How many normal notes a tuplet of p replaces when q is not given. */
const TUPLET_NORMAL = { 2: 3, 3: 2, 4: 3, 5: 4, 6: 4, 7: 4, 8: 6, 9: 8 };
const START_MARKS = new Set(['segno', 'coda']);
const isRest = (note) => !note.pitches.length && !note.placeholder;
/** Parses a score. Never throws: problems are listed in `diagnostics` and the rest is still parsed. */
export function parse(text) {
    return new Parser(text).run();
}
class Parser {
    text;
    header = { subtitles: [], composers: [], key: 'C', settings: {} };
    voices = [];
    blocks = [];
    slurs = [];
    tuplets = [];
    hairpins = [];
    diagnostics = [];
    shorthands = new Map(Object.entries(DEFAULT_SHORTHANDS));
    states = new Map();
    voice = '1';
    lastLine;
    pendingChanges = [];
    inBody = false;
    nextId = 1;
    nextBeam = 1;
    constructor(text) {
        this.text = text;
    }
    run() {
        let start = 0;
        for (const raw of this.text.split('\n')) {
            const line = raw.replace(/(^|[^\\])%.*$/, '$1').trimEnd();
            const indent = line.length - line.trimStart().length;
            if (line.trim())
                this.line(line.slice(indent), start + indent);
            start += raw.length + 1;
        }
        this.finish();
        if (this.voices.length === 0)
            this.voices.push({ id: '1' });
        this.diagnostics.sort((a, b) => a.source.start - b.source.start);
        const { header, voices, blocks, slurs, tuplets, hairpins, diagnostics } = this;
        return { header, voices, blocks, slurs, tuplets, hairpins, diagnostics };
    }
    report(severity, code, message, source) {
        const lineStart = this.text.lastIndexOf('\n', source.start - 1) + 1;
        const line = this.text.slice(0, lineStart).split('\n').length;
        this.diagnostics.push({ severity, code, message, source, line, column: source.start - lineStart + 1 });
    }
    state() {
        let s = this.states.get(this.voice);
        if (!s) {
            s = { meter: this.header.meter, number: 0, bars: [], afterSplit: false, slurs: [] };
            this.states.set(this.voice, s);
            if (!this.voices.some(v => v.id === this.voice))
                this.voices.push({ id: this.voice });
        }
        return s;
    }
    // ---- Lines and fields ----
    line(line, start) {
        const field = line.match(/^([A-Za-z]):(?!\|)\s*(.*)$/);
        if (field?.[1] === 'q')
            this.jianzi(field[2], start + line.length - field[2].length, { start, end: start + line.length });
        else if (field)
            this.field(field[1], field[2].replaceAll('\\%', '%'), { start, end: start + line.length });
        else
            this.music(line, start);
    }
    field(name, value, source) {
        const h = this.header;
        switch (name) {
            case 'X': return;
            case 'T':
                if (h.title === undefined)
                    h.title = value;
                else
                    h.subtitles.push(value);
                return;
            case 'C':
                h.composers.push(value);
                return;
            case 'Z':
                h.arranger = value;
                return;
            case 'K':
            case 'M':
            case 'Q': {
                const change = this.change(name, value, source);
                if (!change)
                    return;
                if (this.inBody)
                    this.pendingChanges.push(change);
                else {
                    if (change.key)
                        h.key = change.key;
                    if (change.meter)
                        h.meter = change.meter;
                    if (change.tempo)
                        h.tempo = change.tempo;
                }
                return;
            }
            case 'I': {
                const m = value.match(/^([\w-]+)\s+(.+)$/);
                if (m)
                    h.settings[m[1].toLowerCase()] = m[2];
                else
                    this.report('error', 'bad-field', 'Write settings as "I:name value", e.g. "I:instrument erhu"', source);
                return;
            }
            case 'U': {
                const m = value.match(/^([A-Za-z])\s*=\s*!([^!]+)!$/);
                if (m && !/[bx]/.test(m[1]))
                    this.shorthands.set(m[1], m[2]);
                else
                    this.report('error', 'bad-field', 'Write shorthands as "U:n = !name,name!"; b and x are reserved for flats and 减字 notes', source);
                return;
            }
            case 'V':
                this.selectVoice(value, source);
                return;
            case 'P':
            case 'N':
                this.blocks.push({ kind: name === 'P' ? 'section' : 'text', text: value, source });
                return;
            case 'w':
                this.lyrics(value, source);
                return;
            case 'L':
                this.report('error', 'unknown-field', 'There is no L: field: a plain digit is always a quarter note. For lyrics use w:', source);
                return;
            default:
                this.report('warning', 'unknown-field', `Unknown field "${name}:" was ignored`, source);
        }
    }
    selectVoice(value, source) {
        const m = value.match(/^([^\s"=]+)(?:\s+name="([^"]*)")?\s*$/);
        if (!m)
            return this.report('error', 'bad-field', 'Write voices as V:1 or V:1 name="二胡"', source);
        this.voice = m[1];
        const known = this.voices.find(v => v.id === this.voice);
        if (!known)
            this.voices.push(m[2] ? { id: this.voice, name: m[2] } : { id: this.voice });
        else if (m[2])
            known.name = m[2];
    }
    change(field, value, source) {
        const bad = (hint) => this.report('error', 'bad-field', `Cannot read "${field}:${value}"; ${hint}`, source);
        const v = value.trim();
        if (field === 'K') {
            const m = v.replace('♯', '#').replace('♭', 'b').match(/^(?:1\s*=\s*)?(?:([A-G])([#b]?)|([#b])([A-G]))$/);
            if (m)
                return { kind: 'change', source, key: (m[1] ?? m[4]) + (m[2] || m[3] || '') };
            bad('write a key such as K:G, K:Bb or K:1=G');
        }
        else if (field === 'M') {
            if (v === 'none' || v === 'free')
                return { kind: 'change', source, meter: 'free' };
            const m = (v === 'C' ? '4/4' : v === 'C|' ? '2/2' : v).match(/^([1-9]\d*)\/(1|2|4|8|16|32)$/);
            if (m)
                return { kind: 'change', source, meter: { numerator: +m[1], denominator: +m[2] } };
            bad('write a meter such as M:4/4, or M:none for free rhythm');
        }
        else {
            const m = v.match(/^(?:"([^"]*)")?\s*(?:(?:([1-9]\d*)\/([1-9]\d*)\s*=\s*)?([1-9]\d*))?$/);
            if (m && v) {
                const tempo = {};
                if (m[1])
                    tempo.text = m[1];
                if (m[4]) {
                    tempo.beat = m[2] ? frac(+m[2], +m[3]) : frac(1, 4);
                    tempo.bpm = +m[4];
                }
                return { kind: 'change', source, tempo };
            }
            bad('write a tempo such as Q:84, Q:1/8=120 or Q:"Andante" 72');
        }
        return undefined;
    }
    // ---- Music ----
    music(line, lineStart) {
        this.inBody = true;
        const inlineVoice = line.match(/^\[V:([^\]]*)\]\s*/);
        let i = 0;
        if (inlineVoice) {
            i = inlineVoice[0].length;
            this.selectVoice(inlineVoice[1].trim(), { start: lineStart, end: lineStart + i });
        }
        const vs = this.state();
        const measures = [];
        let measure;
        let previous;
        let lastNote;
        let beam = [];
        let tuplet;
        let volta;
        let grace;
        let decorations = [];
        let annotations = [];
        let decorationSource;
        let hairpinStart;
        let hairpinEnd = false;
        const at = (length) => ({ start: lineStart + i, end: lineStart + i + length });
        const hasEvents = (m) => m.items.some(x => x.kind !== 'change');
        const ensureMeasure = (startBarline) => {
            if (!measure) {
                if (!vs.openBar)
                    vs.number++;
                const begin = startBarline === '|' || !startBarline ? vs.nextStart ?? startBarline : startBarline;
                vs.nextStart = undefined;
                measure = { number: vs.number, startMarks: [], endMarks: [], items: [], source: at(0) };
                if (begin)
                    measure.startBarline = begin;
                measures.push(measure);
            }
            if (volta) {
                if (hasEvents(measure))
                    this.report('error', 'misplaced-ending', 'An ending must start at the beginning of a bar', volta.source);
                else
                    measure.volta = volta.label;
                volta = undefined;
            }
            for (const c of this.pendingChanges.splice(0))
                applyChange(c, measure);
            return measure;
        };
        const applyChange = (c, m) => {
            m.items.push(c);
            if (c.meter)
                vs.meter = c.meter;
        };
        const endBeam = () => {
            if (beam.length > 1) {
                for (const n of beam)
                    n.beam = this.nextBeam;
                this.nextBeam++;
            }
            beam = [];
        };
        const endTuplet = () => {
            if (!tuplet)
                return;
            if (tuplet.left > 0) {
                this.report('warning', 'incomplete-tuplet', `This tuplet needs ${tuplet.left} more note(s) before the bar or line ends`, tuplet.source);
            }
            if (tuplet.first && tuplet.last) {
                this.tuplets.push({ start: tuplet.first.id, end: tuplet.last.id, number: tuplet.number });
            }
            tuplet = undefined;
        };
        const attachGraceAfter = () => {
            if (!grace)
                return;
            if (lastNote && !isRest(lastNote))
                lastNote.graceAfter = grace.group;
            else
                this.report('warning', 'stray-grace', 'These grace notes have no note to attach to', grace.source);
            grace = undefined;
        };
        /** Common handling for anything that takes up time. */
        const place = (event) => {
            const m = ensureMeasure();
            if (!hasEvents(m) && !vs.openBar) {
                const split = vs.afterSplit || m.startBarline === '|:' || m.startBarline === '||' || m.volta !== undefined;
                vs.openBar = { duration: frac(0), meter: vs.meter, mayBeShort: split, source: { ...event.source } };
            }
            const bar = vs.openBar;
            bar.duration = add(bar.duration, event.duration);
            bar.source.end = event.source.end;
            m.items.push(event);
            m.source.end = event.source.end;
            event.decorations = decorations;
            event.annotations = annotations;
            decorations = [];
            annotations = [];
            if (hairpinEnd) {
                if (vs.hairpin)
                    this.hairpins.push({ type: vs.hairpin.type, start: vs.hairpin.start.id, end: event.id });
                vs.hairpin = undefined;
                hairpinEnd = false;
            }
            if (hairpinStart) {
                vs.hairpin = { type: hairpinStart, start: event, source: decorationSource };
                hairpinStart = undefined;
            }
            decorationSource = undefined;
        };
        const placeNote = (pitches, lengthMarks, tie, source, placeholder = false) => {
            const underlines = lengthMarks.split('/').length - 1;
            const dots = lengthMarks.length - underlines;
            if (underlines > 4 || dots > 2) {
                this.report('error', 'bad-length', 'A note can have at most four "/" and two "."', source);
            }
            // One dot multiplies by 3/2, two by 7/4.
            let duration = frac(2 ** (dots + 1) - 1, 2 ** dots * 2 ** underlines);
            if (tuplet)
                duration = mul(duration, tuplet.ratio);
            const note = {
                kind: 'note', id: `n${this.nextId++}`, source, duration, decorations: [], annotations: [],
                pitches, underlines, dots, tie, lyrics: []
            };
            if (placeholder)
                note.placeholder = true;
            if (grace) {
                if (!isRest(note))
                    note.graceBefore = grace.group;
                else
                    attachGraceAfter();
                grace = undefined;
            }
            if (underlines === 0)
                endBeam();
            place(note);
            if (underlines > 0)
                beam.push(note);
            if (tuplet) {
                tuplet.first ??= note;
                tuplet.last = note;
                if (--tuplet.left === 0)
                    endTuplet();
            }
            for (const slur of vs.slurs) {
                slur.start ??= note;
                slur.end = note;
            }
            if (vs.tie) {
                const from = vs.tie.note.pitches;
                const unknown = (placeholder || vs.tie.note.placeholder) && !isRest(note);
                if (!unknown && !pitches.some(p => from.some(q => p.degree === q.degree && p.octave === q.octave))) {
                    this.report('warning', 'bad-tie', 'A tie "~" must lead to the same pitch; use ( ) for a slur', vs.tie.source);
                    vs.tie.note.tie = false;
                }
                vs.tie = undefined;
            }
            if (tie)
                vs.tie = { note, source };
            lastNote = note;
        };
        const decorate = (names, source) => {
            decorationSource ??= source;
            for (const raw of names.split(/[,，]/).map(s => s.trim()).filter(Boolean)) {
                const known = lookupDecoration(raw);
                if (known) {
                    if (!decorations.some(d => d.name === known.name))
                        decorations.push(known);
                    continue;
                }
                if (raw === '<(' || raw === '>(') {
                    if (vs.hairpin && !hairpinEnd) {
                        this.report('warning', 'open-hairpin', 'The previous hairpin was never closed', vs.hairpin.source);
                        vs.hairpin = undefined;
                    }
                    hairpinStart = raw === '<(' ? 'crescendo' : 'diminuendo';
                    continue;
                }
                if (raw === '<)' || raw === '>)') {
                    if (vs.hairpin?.type === (raw === '<)' ? 'crescendo' : 'diminuendo'))
                        hairpinEnd = true;
                    else
                        this.report('error', 'unmatched-hairpin', `"${raw}" has no matching "${raw[0]}("`, source);
                    continue;
                }
                const mark = lookupNavigation(raw);
                if (mark) {
                    navigate(mark, source);
                    continue;
                }
                const guess = suggestDecoration(raw);
                this.report('error', 'unknown-decoration', `Unknown marking "${raw}"${guess ? `; did you mean "${guess}"?` : '; for free text use "..."'}`, source);
            }
        };
        const navigate = (mark, source) => {
            if (START_MARKS.has(mark)) {
                const m = ensureMeasure();
                if (hasEvents(m))
                    this.report('error', 'misplaced-mark', `"${mark}" must be at the beginning of a bar`, source);
                else if (!m.startMarks.includes(mark))
                    m.startMarks.push(mark);
                return;
            }
            const target = measure && hasEvents(measure) ? measure : previous;
            if (target) {
                if (!target.endMarks.includes(mark))
                    target.endMarks.push(mark);
            }
            else
                this.report('error', 'misplaced-mark', `"${mark}" must come at the end of a bar`, source);
        };
        const closeBar = (end, start, length) => {
            endBeam();
            endTuplet();
            attachGraceAfter();
            const isEmpty = !measure || !hasEvents(measure);
            if (isEmpty && !previous && vs.openBar && !measure) {
                // The previous line stopped without a barline and this line opens with one.
                this.finishBar(vs, end !== '|' || start === '|:');
                const lastMeasure = this.blocks.findLast((b) => b.kind === 'music' && b.voice === this.voice)?.measures.at(-1);
                if (lastMeasure)
                    lastMeasure.endBarline = end;
                if (start)
                    ensureMeasure(start);
            }
            else if (isEmpty) {
                const wanted = start ?? (end === '||' ? '||' : '|');
                if (end === ':|' || end === '|]') {
                    this.report('error', 'empty-bar', `"${end}" has no bar to close`, at(length));
                }
                else if (measure) {
                    if (!measure.startBarline || wanted !== '|')
                        measure.startBarline = wanted;
                }
                else
                    ensureMeasure(wanted);
            }
            else {
                measure.endBarline = end;
                measure.source.end = lineStart + i + length;
                this.finishBar(vs, end !== '|' || start === '|:');
                previous = measure;
                measure = undefined;
                if (start)
                    vs.nextStart = start;
            }
        };
        while (i < line.length) {
            const ch = line[i];
            const rest = line.slice(i);
            let m;
            if (/\s/.test(ch)) {
                endBeam();
                i++;
            }
            else if ((m = rest.match(BARLINE))) {
                const bar = m[0];
                if (bar === '|:')
                    closeBar('|', '|:', bar.length);
                else if (bar === ':||:' || bar === ':|:' || bar === '::')
                    closeBar(':|', '|:', bar.length);
                else
                    closeBar(bar === ':||' ? ':|' : bar, undefined, bar.length);
                i += bar.length;
            }
            else if (ch === '-') {
                attachGraceAfter();
                endBeam();
                const duration = tuplet ? tuplet.ratio : frac(1);
                place({ kind: 'extension', id: `n${this.nextId++}`, source: at(1), duration, decorations: [], annotations: [] });
                i++;
            }
            else if ((m = rest.match(NOTE))) {
                const source = at(m[0].length);
                const pitch = toPitch(m[1], m[2], m[3]);
                const silent = pitch.degree === 0;
                if (silent && (m[1] || m[3] || m[5])) {
                    this.report('warning', 'bad-rest', 'A rest cannot have an accidental, octave mark or tie', source);
                }
                placeNote(silent ? [] : [pitch], m[4], !silent && m[5] === '~', source);
                i += m[0].length;
            }
            else if ((m = rest.match(PLACEHOLDER))) {
                placeNote([], m[1], m[2] === '~', at(m[0].length), true);
                i += m[0].length;
            }
            else if ((m = rest.match(CHORD))) {
                const pitches = readPitches(m[1]);
                if (pitches.length === 1) {
                    this.report('warning', 'single-chord', `A chord needs two or more notes; for an ending write "[${pitches[0].degree}."`, at(m[0].length));
                }
                pitches.sort((a, b) => semitones(b) - semitones(a));
                placeNote(pitches, m[5], m[6] === '~', at(m[0].length));
                i += m[0].length;
            }
            else if ((m = rest.match(VOLTA))) {
                volta = { label: m[1], source: at(m[0].length) };
                if (measure)
                    ensureMeasure();
                i += m[0].length;
            }
            else if ((m = rest.match(/^\[([A-Za-z]):([^\]]*)\]/))) {
                const source = at(m[0].length);
                if (/[KMQ]/.test(m[1])) {
                    const change = this.change(m[1], m[2], source);
                    if (change)
                        applyChange(change, ensureMeasure());
                }
                else {
                    this.report('error', 'bad-inline-field', m[1] === 'V'
                        ? '[V:...] must be at the start of a line'
                        : `Only K, M and Q can be changed inline, not "${m[1]}"`, source);
                }
                i += m[0].length;
            }
            else if ((m = rest.match(TUPLET))) {
                const source = at(m[0].length);
                if (tuplet)
                    this.report('error', 'nested-tuplet', 'Tuplets cannot be nested', source);
                else {
                    const p = +m[1];
                    tuplet = { number: p, ratio: frac(+(m[2] || TUPLET_NORMAL[p]), p), left: +(m[3] || p), source };
                }
                i += m[0].length;
            }
            else if (ch === '(') {
                vs.slurs.push({ tier: 0, source: at(1) });
                i++;
            }
            else if (ch === ')') {
                const slur = vs.slurs.pop();
                if (!slur)
                    this.report('error', 'unmatched-slur', '")" has no matching "("', at(1));
                else if (!slur.start || slur.start === slur.end) {
                    this.report('warning', 'short-slur', 'A slur needs at least two notes', { start: slur.source.start, end: lineStart + i + 1 });
                }
                else {
                    this.slurs.push({ start: slur.start.id, end: slur.end.id, tier: slur.tier });
                    const parent = vs.slurs.at(-1);
                    if (parent)
                        parent.tier = Math.max(parent.tier, slur.tier + 1);
                }
                i++;
            }
            else if ((m = rest.match(/^\{(\/?)([^}]*)\}/))) {
                const notes = GRACE.test(m[2]) ? readGrace(m[2]) : [];
                if (notes.length)
                    grace = { group: { notes, slashed: m[1] === '/' }, source: at(m[0].length) };
                else
                    this.report('error', 'bad-grace', 'Grace notes hold only pitches, e.g. {56}; for markings use !name!', at(m[0].length));
                i += m[0].length;
            }
            else if ((m = rest.match(/^!([^!]*)!/))) {
                decorate(m[1], at(m[0].length));
                i += m[0].length;
            }
            else if ((m = rest.match(/^"([_^]?)([^"]*)"/))) {
                decorationSource ??= at(m[0].length);
                annotations.push({ text: m[2], placement: m[1] === '_' ? 'below' : 'above' });
                i += m[0].length;
            }
            else if (this.shorthands.has(ch)) {
                decorate(this.shorthands.get(ch), at(1));
                i++;
            }
            else {
                const length = String.fromCodePoint(rest.codePointAt(0)).length;
                const hint = '{["!'.includes(ch) ? ` (is a closing ${{ '{': '}', '[': ']' }[ch] ?? ch} missing?)`
                    : ch === '_' ? '; shorten notes with "/"' : '';
                this.report('error', 'unexpected-character', `Unexpected "${rest.slice(0, length)}"${hint}`, at(length));
                i += length;
            }
        }
        endBeam();
        endTuplet();
        attachGraceAfter();
        if (decorations.length || annotations.length || hairpinStart || hairpinEnd) {
            this.report('warning', 'stray-marking', 'This marking has no note after it on the line', decorationSource);
        }
        if (volta)
            this.report('warning', 'misplaced-ending', 'This ending has no bar after it on the line', volta.source);
        // A trailing barline can leave an empty bar behind; its opening sign belongs to the next line.
        const last = measures.at(-1);
        if (last && last.items.length === 0 && last.startMarks.length === 0 && last.volta === undefined) {
            measures.pop();
            vs.number--;
            if (last.startBarline && last.startBarline !== '|')
                vs.nextStart = last.startBarline;
        }
        if (measures.length) {
            const block = {
                kind: 'music', voice: this.voice, measures, verses: 0, source: { start: lineStart, end: lineStart + line.length }
            };
            this.blocks.push(block);
            this.lastLine = block;
        }
    }
    finishBar(vs, split) {
        if (!vs.openBar)
            return;
        vs.openBar.mayBeShort ||= split;
        vs.bars.push(vs.openBar);
        vs.openBar = undefined;
        vs.afterSplit = split;
    }
    // ---- Lyrics ----
    lyrics(text, source) {
        const line = this.lastLine;
        if (!line)
            return this.report('error', 'stray-lyrics', 'Lyrics (w:) must follow a line of music', source);
        const verse = line.verses++;
        const slots = soundingNotes(line);
        let slot = 0;
        let bar = 0;
        let extra = 0;
        for (const token of tokenizeLyrics(text.replace(/^\s*\|/, ''))) {
            if (token.kind === 'bar') {
                bar++;
                const target = slots.findIndex(s => s.bar >= bar);
                const next = target === -1 ? slots.length : target;
                if (slot > next)
                    this.report('warning', 'lyrics-overflow', `Verse ${verse + 1} has too many syllables in bar ${bar} of this line`, source);
                slot = next;
            }
            else if (slot >= slots.length) {
                if (token.kind === 'syllable')
                    extra++;
            }
            else {
                if (token.kind === 'syllable') {
                    slots[slot].note.lyrics[verse] = token.hyphen ? { text: token.text, hyphen: true } : { text: token.text };
                }
                slot++;
            }
        }
        if (extra)
            this.report('warning', 'lyrics-overflow', `Verse ${verse + 1} has ${extra} more syllable(s) than notes`, source);
    }
    // ---- Guqin tablature and shakuhachi fingerings ----
    jianziAt = new Map();
    jianzi(value, start, source) {
        const line = this.lastLine;
        if (!line)
            return this.report('error', 'stray-jianzi', 'A q: line must follow a line of music', source);
        const { instrument, school } = this.header.settings;
        const flute = isShakuhachi(instrument);
        const what = flute ? 'fingerings' : '减字';
        const slots = soundingNotes(line);
        let slot = 0;
        let bar = 0;
        let extra = 0;
        let begun = false;
        for (const m of value.matchAll(/\||[^\s|]+/g)) {
            const at = { start: start + m.index, end: start + m.index + m[0].length };
            if (m[0] === '|') {
                if (!begun)
                    continue; // An opening bar line, as in the music above.
                bar++;
                const target = slots.findIndex(s => s.bar >= bar);
                const next = target === -1 ? slots.length : target;
                if (slot > next)
                    this.report('warning', 'jianzi-overflow', `There are more ${what} than notes in bar ${bar} of this line`, at);
                slot = next;
                continue;
            }
            begun = true;
            const note = slots[slot++]?.note;
            if (!note)
                extra++;
            else if (/^[_*]$/.test(m[0]))
                continue;
            else if (flute) {
                const fingering = emptyShakuhachi(m[0]);
                const unknown = m[0].split(/[,，]/).filter(part => part && !readShakuhachiPart(part, fingering, schoolOf(school)));
                if (unknown.length) {
                    const [name, example] = schoolOf(school) === 'tozan' ? ['Tozan', 'ロ, 甲ツ半 or ハ,ユリ'] : ['Kinko', 'ロ, 甲ツメ or リ,ユリ'];
                    this.report('error', 'bad-fingering', `Cannot read "${unknown.join(',')}" as a ${name} fingering; write e.g. ${example}`, at);
                }
                if (note.shakuhachi)
                    this.report('warning', 'duplicate-jianzi', 'This note already has a fingering from another q: line', at);
                note.shakuhachi = fingering;
            }
            else {
                const jianzi = emptyJianzi(m[0]);
                const unknown = m[0].split(/[,，]/).filter(part => part && !readJianziPart(part, jianzi));
                if (unknown.length) {
                    const example = /[撮拨]/.test(unknown.join()) ? '撮名十六｜三 (with a full-width ｜) or 散撮一六' : '散勾一, 名九勾六 or 吟';
                    this.report('error', 'bad-jianzi', `Cannot read "${unknown.join(',')}" as 减字; write e.g. ${example}`, at);
                }
                if (note.jianzi)
                    this.report('warning', 'duplicate-jianzi', 'This note already has 减字 from another q: line', at);
                note.jianzi = jianzi;
                this.jianziAt.set(jianzi, at);
            }
        }
        if (extra)
            this.report('warning', 'jianzi-overflow', `This line has ${extra} more ${what} than notes`, source);
    }
    /**
     * Gives `x` notes their pitches, and works out how far accidentals reach. Waits for the whole score, because q: lines
     * come after the music they belong to.
     */
    resolvePitches() {
        const { key: firstKey, settings } = this.header;
        for (const { id } of this.voices) {
            const reader = new JianziReader();
            const flute = isShakuhachi(settings.instrument) ? new ShakuhachiReader(schoolOf(settings.school), lowestRo(settings.flute)) : undefined;
            const open = openStrings(settings.strings, firstKey);
            let key = firstKey;
            let tied;
            const accidentals = new Accidentals();
            let bar;
            for (const block of this.blocks) {
                if (block.kind !== 'music' || block.voice !== id)
                    continue;
                for (const m of block.measures) {
                    // A bar can go on in the next line.
                    if (m.number !== bar)
                        accidentals.clear();
                    bar = m.number;
                    for (const item of m.items) {
                        if (item.kind === 'change' && item.key) {
                            key = item.key;
                            accidentals.clear();
                        }
                        if (item.kind !== 'note')
                            continue;
                        if (item.jianzi && reader.isUnclear(item.jianzi)) {
                            const [firstOpen, secondOpen] = item.jianzi.text.split(/[,，]/).map(spellOutPinch).find(Boolean) ?? ['撮三｜名十六', '撮名十三｜六'];
                            this.report('warning', 'unclear-pinch', `"${item.jianzi.text}" does not say which string is stopped. Write ${firstOpen} if it is the second one (assumed here), or ${secondOpen} if it is the first`, this.jianziAt.get(item.jianzi) ?? item.source);
                        }
                        const blown = item.shakuhachi && flute?.read(item.shakuhachi);
                        const sounding = blown !== undefined ? toPitches([blown], key, fluteTonic(key))
                            : item.jianzi ? toPitches(reader.read(item.jianzi, open), key) : [];
                        if (item.placeholder) {
                            item.pitches = sounding.length ? sounding : !item.jianzi && !item.shakuhachi && tied ? tied.pitches.map(p => ({ ...p })) : [];
                            if (!item.pitches.length) {
                                this.report('warning', 'unknown-pitch', item.jianzi
                                    ? `"${item.jianzi.text}" does not say which string or 徽 to play`
                                    : item.shakuhachi ? `"${item.shakuhachi.text}" does not name a fingering`
                                        : `This x needs ${flute ? 'a fingering' : '减字'} in a q: line to have a pitch`, item.source);
                            }
                        }
                        if (tied && (tied.placeholder || item.placeholder) && tied.pitches.length && item.pitches.length &&
                            !item.pitches.some(p => tied.pitches.some(q => p.degree === q.degree && p.octave === q.octave))) {
                            tied.tie = false;
                            this.report('warning', 'bad-tie', 'A tie "~" must lead to the same pitch; use ( ) for a slur', tied.source);
                        }
                        item.graceBefore?.notes.forEach(n => accidentals.settle([n]));
                        accidentals.settle(item.pitches, { tied: tied?.tie ? tied.pitches : [], derived: item.placeholder });
                        item.graceAfter?.notes.forEach(n => accidentals.settle([n]));
                        tied = item.tie ? item : undefined;
                    }
                }
            }
        }
    }
    // ---- End of score ----
    finish() {
        for (const c of this.pendingChanges)
            this.report('warning', 'stray-change', 'This change has no music after it', c.source);
        for (const vs of this.states.values()) {
            this.finishBar(vs, true);
            for (const s of vs.slurs)
                this.report('warning', 'open-slur', 'This slur is never closed', s.source);
            if (vs.hairpin)
                this.report('warning', 'open-hairpin', 'This hairpin is never closed', vs.hairpin.source);
            if (vs.tie) {
                vs.tie.note.tie = false;
                this.report('warning', 'bad-tie', 'This tie leads nowhere', vs.tie.source);
            }
            this.checkBars(vs.bars);
        }
        this.resolvePitches();
    }
    checkBars(bars) {
        bars.forEach((bar, i) => {
            if (!bar.meter || bar.meter === 'free')
                return;
            const expected = frac(bar.meter.numerator * 4, bar.meter.denominator);
            const difference = compare(bar.duration, expected);
            const mayBeShort = bar.mayBeShort || i === 0 || i === bars.length - 1;
            if (difference === 0 || (difference < 0 && mayBeShort))
                return;
            const show = (f) => String(+toNumber(f).toFixed(3));
            this.report('warning', difference > 0 ? 'bar-too-long' : 'bar-too-short', `This bar lasts ${show(bar.duration)} quarter notes, but ${bar.meter.numerator}/${bar.meter.denominator} needs ${show(expected)}`, bar.source);
        });
    }
}
/** Notes that lyrics and 减字 line up with, and the bar each is in. */
const soundingNotes = (line) => line.measures.flatMap((m, bar) => m.items.filter((x) => x.kind === 'note' && !isRest(x)).map(note => ({ note, bar })));
// ---- Pitches ----
/** The accidentals of a bar. Each counts for its digit in the same octave until the bar ends. */
class Accidentals {
    inForce = new Map();
    clear() {
        this.inForce.clear();
    }
    /**
     * Marks pitches that a sign carries over to. `derived` pitches come from tablature and have every sign they would
     * need alone; they lose those that are in force already, and gain naturals.
     */
    settle(pitches, { tied = [], derived = false } = {}) {
        // The notes of a chord do not affect each other.
        const before = new Map(this.inForce);
        for (const p of pitches) {
            const id = `${p.degree}/${p.octave}`;
            const held = tied.find(t => t.degree === p.degree && t.octave === p.octave);
            const current = (held ? held.accidental ?? held.carried : before.get(id)) ?? '=';
            if (derived) {
                const wanted = p.accidental ?? p.carried ?? '=';
                delete p.accidental;
                delete p.carried;
                if (wanted !== current)
                    p.accidental = wanted;
            }
            if (p.accidental)
                this.inForce.set(id, p.accidental);
            else if (current !== '=')
                p.carried = current;
        }
    }
}
function toPitch(accidental, degree, marks) {
    let octave = 0;
    for (const c of marks)
        octave += c === "'" ? 1 : -1;
    const pitch = { degree: +degree, octave };
    if (accidental)
        pitch.accidental = accidental;
    return pitch;
}
const readPitches = (text) => [...text.matchAll(PITCH_G)].map(m => toPitch(m[1], m[2], m[3]));
const readGrace = (text) => [...text.matchAll(new RegExp(`${PITCH}(/*)`, 'g'))].map(m => ({
    ...toPitch(m[1], m[2], m[3]),
    underlines: m[4].length || 2
}));
const SEMITONES = [0, 0, 2, 4, 5, 7, 9, 11];
const SHIFT = { '#': 1, b: -1, '=': 0, '##': 2, bb: -2 };
function semitones(p) {
    return p.octave * 12 + SEMITONES[p.degree] + (p.accidental ? SHIFT[p.accidental] : 0);
}
//# sourceMappingURL=parser.js.map