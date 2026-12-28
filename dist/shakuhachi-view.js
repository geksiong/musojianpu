/** Shakuhachi scores as the Kinko and Tozan schools print them: kana in columns, with the rhythm beside them. */
import { Columns, verticalLength, verticalText } from './columns.js';
import { toNumber } from './fraction.js';
import { KANA_FONT, sideMark, smallKana, spellFingerings, techniqueLabel } from './shakuhachi.js';
import { dot, el, escapeXml, line, plainDigits, text } from './svg.js';
const COLUMN = 92;
const KANA = 25;
/** Height of a quarter note where nothing needs more. */
const BEAT = 46;
const FREE_BEAT = 40;
const SIDE = 10.5;
/** Where the rhythm of 都山 stands, clear of 甲 and 乙. */
const BESIDE = 24;
const EPSILON = 0.01;
const NAVIGATION = {
    segno: '𝄋', coda: '𝄌', toCoda: 'To Coda', fine: 'Fine', dc: 'D.C.', dcAlFine: 'D.C. al Fine', dcAlCoda: 'D.C. al Coda',
    ds: 'D.S.', dsAlFine: 'D.S. al Fine', dsAlCoda: 'D.S. al Coda', segue: 'segue', attacca: 'attacca'
};
export const hasFingerings = (score) => score.blocks.some(b => b.kind === 'music' && b.measures.some(m => m.items.some(i => i.kind === 'note' && i.shakuhachi)));
export class ShakuhachiView {
    score;
    school;
    ink;
    accent;
    fingerings;
    slurs;
    /** Where the last remark in the current column ends, measured from the next note. */
    remark = 0;
    constructor(score, school, ink, accent) {
        this.score = score;
        this.school = school;
        this.ink = ink;
        this.accent = accent;
        this.fingerings = spellFingerings(score, school);
        this.slurs = new Map(score.slurs.map(s => [s.start, s.end]));
    }
    draw(left, top, width, columnHeight, setup) {
        const page = new Columns(this.ink, this.accent, columnHeight, COLUMN);
        if (setup !== undefined)
            page.header(this.score.header, setup);
        const { meter } = this.score.header;
        let bar = meter && meter !== 'free' ? (meter.numerator * 4) / meter.denominator : undefined;
        let first = true;
        for (const block of this.score.blocks) {
            if (block.kind === 'section') {
                page.section(block.text);
                this.remark = 0;
            }
            if (block.kind !== 'music')
                continue;
            for (const measure of block.measures) {
                const change = measure.items.find(i => i.kind === 'change' && i.meter);
                if (change?.kind === 'change' && change.meter)
                    bar = change.meter === 'free' ? undefined : (change.meter.numerator * 4) / change.meter.denominator;
                this.measure(page, measure, bar, first);
                first = false;
            }
        }
        return page.draw(left, top, width);
    }
    sounds(measure) {
        const sounds = [];
        let at = 0;
        for (const item of measure.items) {
            if (item.kind === 'change')
                continue;
            const beats = toNumber(item.duration);
            const last = sounds.at(-1);
            if (item.kind === 'extension') {
                if (last)
                    last.beats += beats;
            }
            else
                sounds.push({ note: item, fingering: this.fingerings.get(item.id), at, beats, lines: item.underlines });
            at += beats;
        }
        return sounds;
    }
    measure(page, measure, bar, first) {
        const sounds = this.sounds(measure);
        const free = bar === undefined;
        const last = sounds.at(-1);
        // An upbeat belongs to the end of its bar.
        const upbeat = first && last && bar ? Math.max(0, bar - (last.at + last.beats)) : 0;
        for (const s of sounds)
            s.at += upbeat;
        const before = [
            ...(measure.startBarline === '|:' ? [this.repeat('open')] : []),
            ...(measure.volta ? [this.words(`${measure.volta.replace(/,/g, '・')}.`)] : []),
            ...measure.startMarks.map(m => this.words(NAVIGATION[m]))
        ];
        const after = [
            ...measure.endMarks.map(m => this.words(NAVIGATION[m])),
            ...(measure.endBarline === ':|' ? [this.repeat('close')] : measure.endBarline ? this.barline(measure.endBarline, free) : [])
        ];
        const layOut = () => sounds.map((sound, i) => ({ sound, next: sounds[i + 1], ...this.heights(sound, free) }));
        let bodies = layOut();
        const total = [...before, ...after, ...bodies].reduce((h, p) => h + p.height, 0) + bodies.reduce((h, b) => h + b.wait, 0);
        // Keep a bar in one column, with its remarks, if it fits in one at all.
        if (!page.fits(total + this.remark) && total <= page.room) {
            page.endColumn();
            this.remark = 0;
            bodies = layOut();
        }
        let waiting = before;
        bodies.forEach(({ sound, next, height, wait }, i) => {
            const piece = this.sound(sound, next, height, free, bodies.slice(i + 1).map(b => ({ id: b.sound.note.id, height: b.height, wait: b.wait })));
            if (wait)
                waiting.push({ height: wait, draw: () => '' });
            page.add([...waiting, piece, ...(i === bodies.length - 1 ? after : [])]);
            waiting = [];
        });
        if (!bodies.length && (before.length || after.length))
            page.add([...before, ...after]);
    }
    side(s) {
        return (s.fingering?.techniques ?? []).map(techniqueLabel);
    }
    remarks(s) {
        return s.note.annotations.map(a => a.text).join(' ');
    }
    dynamics(s) {
        return s.note.decorations.filter(d => d.category === 'dynamic').map(d => d.name).join(' ');
    }
    /** `wait` is the space above a note whose remark would run into the one before it. */
    heights(s, free) {
        const beside = this.side(s).reduce((h, t) => h + verticalLength(t, SIDE) + 3, 0) + (this.dynamics(s) ? 13 : 0);
        const height = Math.max(s.beats * (free ? FREE_BEAT : BEAT), KANA + (free ? 12 : 3), beside + 4);
        const remark = this.remarks(s);
        const wait = remark ? this.remark : 0;
        this.remark = Math.max(0, (remark ? verticalLength(remark, SIDE) + 8 : this.remark) - height);
        return { height, wait };
    }
    sound(s, next, height, free, later) {
        return {
            height, draw: (x, y) => {
                const { note, fingering } = s;
                const middle = y + KANA * 0.52;
                const rest = !note.pitches.length && !fingering;
                let svg = '';
                if (rest)
                    svg += el('circle', { cx: x, cy: middle, r: 6.5, fill: 'none', stroke: this.ink, 'stroke-width': 1 });
                else
                    svg += fingering ? this.kana(fingering, x, y) : plainDigits(note.pitches.slice(0, 1), x, y + KANA * 0.8, this.ink);
                if (free) {
                    // Without a beat, the length of the line shows how long to hold.
                    if (!rest && height > KANA + 22)
                        svg += line(x, y + KANA + 4, x, y + height - 6, 1.1, this.ink);
                }
                else
                    svg += this.school === 'kinko' ? this.dots(s, x, y, height) : this.beats(s, next, x, y, height, rest);
                let left = y + 2;
                for (const label of this.side(s)) {
                    svg += verticalText(label, x - 33, left, { size: SIDE, color: this.accent, bold: false });
                    left += verticalLength(label, SIDE) + 3;
                }
                const dynamics = this.dynamics(s);
                // Below メ, which stands beside the top of the kana.
                if (left < y + 13 && fingering && sideMark(fingering, this.school))
                    left = y + 13;
                if (dynamics)
                    svg += text(x - 33, left + 9, dynamics, { size: 11, color: this.ink, italic: true, bold: true, anchor: 'middle' });
                const remark = this.remarks(s);
                if (remark)
                    svg += verticalText(remark, x + 38, y + 2, { size: SIDE, color: this.accent, bold: false });
                if (note.decorations.some(d => d.name === 'breath'))
                    svg += text(x + 14, y + height - 2, 'V', { size: 10, color: this.accent, anchor: 'middle' });
                if (note.decorations.some(d => d.name === 'fermata')) {
                    svg += el('path', { d: `M${x + 29} ${y + 8}a5 5 0 0 1 0 10`, fill: 'none', stroke: this.accent, 'stroke-width': 1.2 }) + dot(x + 30.5, y + 13, 1.1, this.accent);
                }
                svg += this.slur(note.id, x + 31, middle, height, later);
                return el('g', { class: 'mj-event', 'data-id': note.id, 'data-start': note.source.start, 'data-end': note.source.end }, el('rect', { x: x - 40, y: y - 1, width: 72, height: Math.max(KANA + 2, height - 2), rx: 4, fill: 'none', 'pointer-events': 'all' }) +
                    el('g', { class: 'mj-fingering' }, (fingering ? el('title', {}, escapeXml(fingering.text)) : '') + svg));
            }
        };
    }
    kana(f, x, y) {
        const style = { font: KANA_FONT, color: this.ink };
        const size = f.mark === 'half' ? KANA * smallKana : KANA;
        const mark = sideMark(f, this.school);
        const numbers = f.name.slice(0, -1);
        return text(x - size / 2, y + KANA * 0.88, f.name.at(-1), { ...style, size }) +
            (mark ? verticalText(mark, x - KANA / 2 - 5, y, { size: 9.5, color: this.ink, bold: false }) : '') +
            (numbers ? text(x + KANA / 2 - 3, y + KANA, numbers, { ...style, size: 9 }) : '') +
            (f.register ? text(x + KANA / 2 - 2, y + 7, { otsu: '乙', kan: '甲', daikan: '大甲' }[f.register], { ...style, size: 9.5, color: this.accent }) : '');
    }
    /** 琴古: dots at the right on the beat and at the left between beats, and a line through the kana for each halving. */
    dots(s, x, y, height) {
        let svg = '';
        const middle = y + KANA * 0.6;
        const place = (beat) => middle + ((beat - s.at) / s.beats) * height;
        const start = s.at % 1;
        if (Math.abs(start - 0.5) < EPSILON)
            svg += dot(x - 19, middle + 3, 1.9, this.ink);
        for (let beat = Math.ceil(s.at - EPSILON); beat < s.at + s.beats - EPSILON; beat++)
            svg += dot(x + 20, place(beat), 1.9, this.ink);
        const rest = !s.fingering && !s.note.pitches.length;
        if (!rest)
            for (let i = 0; i < Math.min(s.lines, 3); i++) {
                const offset = (i - (Math.min(s.lines, 3) - 1) / 2) * 4;
                svg += line(x + offset, y - 1, x + offset, y + height - 1, 0.9, this.ink);
            }
        return svg;
    }
    /** 都山: a line at the right for every beat, doubled for quarter-beats, and a stroke for each beat that is held. */
    beats(s, next, x, y, height, rest) {
        if (rest)
            return '';
        let svg = '';
        const end = s.at + s.beats;
        const place = (beat) => y + ((beat - s.at) / s.beats) * height;
        for (let from = s.at; from < end - EPSILON;) {
            const to = Math.min(end, Math.floor(from + EPSILON) + 1);
            const breaks = Math.abs(to - Math.round(to)) < EPSILON;
            svg += line(x + BESIDE, place(from), x + BESIDE, place(to) - (breaks ? 5 : 0), 1, this.ink);
            if (from > s.at + EPSILON && to - from > 1 - EPSILON)
                svg += line(x, place(from) + 9, x, place(to) - 13, 1.4, this.ink);
            from = to;
        }
        for (let i = 1; i < Math.min(s.lines, 3); i++) {
            const joined = next !== undefined && next.lines > i && Math.abs(end - Math.round(end)) > EPSILON;
            svg += line(x + BESIDE + i * 3, y, x + BESIDE + i * 3, y + height - (joined ? 0 : 5), 1, this.ink);
        }
        return svg;
    }
    /** Drawn only within a bar, where both ends are sure to be in the same column. */
    slur(id, x, from, height, later) {
        const end = this.slurs.get(id);
        const index = later.findIndex(l => l.id === end);
        if (index < 0)
            return '';
        const to = from + height + later.slice(0, index).reduce((h, l) => h + l.height + l.wait, later[index].wait);
        return el('path', { d: `M${x} ${from}Q${x + 9} ${(from + to) / 2} ${x} ${to}`, fill: 'none', stroke: this.ink, 'stroke-width': 1 });
    }
    words(value) {
        return { height: 18, draw: (x, y) => text(x, y + 11, value, { size: 11, color: this.accent, anchor: 'middle', bold: true }) };
    }
    rule(y, x, width, thick = 0.9) {
        return line(x - width / 2, y, x + width / 2, y, thick, this.ink);
    }
    barline(kind, free) {
        if (kind === '||' || kind === '|]') {
            return [{ height: 14, draw: (x, y) => this.rule(y + 3, x, 56) + this.rule(y + 6.5, x, 56, kind === '|]' ? 2.4 : 0.9) }];
        }
        if (free)
            return [{ height: 16, draw: (x, y) => this.rule(y + 3, x, 14) }];
        // 琴古 counts beats and has no bars.
        return this.school === 'kinko' ? [] : [{ height: 9, draw: (x, y) => this.rule(y + 1, x, 56) }];
    }
    repeat(kind) {
        return {
            height: 20, draw: (x, y) => {
                const [thick, thin, dots] = kind === 'open' ? [y + 2, y + 6, y + 11] : [y + 13, y + 9, y + 4];
                return this.rule(thick, x, 56, 2.4) + this.rule(thin, x, 56) + dot(x - 9, dots, 1.8, this.ink) + dot(x + 9, dots, 1.8, this.ink);
            }
        };
    }
}
//# sourceMappingURL=shakuhachi-view.js.map