import { emptyJianzi, spellJianzi } from './jianzi.js';
import { Columns, verticalLength, verticalText } from './columns.js';
import { DIGIT_WIDTH, el, escapeXml, jianziText, plainDigits, text, textWidth } from './svg.js';
export const JIANZI_SIZE = 38;
const JIANZI_SIGN_SIZE = 26;
const JIANZI_DEPTH = 0.38;
const PUNCTUATION = 14;
const WORDS = 12;
const COLUMN = 66;
export const hasJianzi = (score) => score.blocks.some(b => b.kind === 'music' && b.measures.some(m => m.items.some(i => i.kind === 'note' && i.jianzi)));
/** 减字 centred on 0, with smaller signs to the left and right. Widths are fixed by the font. */
export function jianziGlyphs(jianzi) {
    const { before, core, after } = spellJianzi(jianzi);
    // Signs sit in the middle of a full-width cell; this is the part that has ink, apart from the wider 掐起.
    const sign = (value) => (value === 'c+' ? { from: 0.16, width: 0.68 } : { from: 0.25, width: 0.5 });
    const coreWidth = core ? JIANZI_SIZE * (/^(?:fy)?(?:F?C|B)/.test(core) ? 1.5 : 0.95) : 0;
    const widths = (list) => list.reduce((w, s) => w + sign(s).width * JIANZI_SIGN_SIZE, 0);
    const alone = core ? 0 : (widths(before) + widths(after)) / 2;
    const left = core ? coreWidth / 2 + widths(before) : alone;
    const right = core ? coreWidth / 2 + widths(after) : alone;
    const glyphs = [];
    let x = -left;
    const add = (value) => {
        const { from, width } = sign(value);
        glyphs.push({ text: value, x: x - from * JIANZI_SIGN_SIZE, size: JIANZI_SIGN_SIZE });
        x += width * JIANZI_SIGN_SIZE;
    };
    before.forEach(add);
    if (core)
        glyphs.push({ text: core, x, size: JIANZI_SIZE });
    x += coreWidth;
    after.forEach(add);
    // The canopy of a harmonic 撮 reaches higher than anything else.
    const height = JIANZI_SIZE * (core?.startsWith('fyC') || core?.startsWith('fyF') ? 1.28 : 1.08);
    return { glyphs, height, extent: [left, right] };
}
/** Ink above and below the baseline, in em. The font gives every sign a full cell, however small it is. */
function signInk(sign) {
    const slide = sign.match(/^:(?:shang|xia)(.*)\+$/);
    if (slide)
        return !slide[1] ? [0.5, 0] : /^(?:\d|1[0-3]|wai)$/.test(slide[1]) ? [0.68, 0.1] : [0.86, 0.29];
    if (/^:(?:jinfu|tuifu|daiqi)/.test(sign) || sign === 'c+')
        return [0.67, 0.1];
    return /^:fan/.test(sign) ? [0.52, 0.09] : [0.47, -0.04];
}
function coreInk(core) {
    if (core[0] === ':')
        return [0.88, 0.16];
    const pinch = /^(?:fy)?(?:F?C|B)/.test(core);
    return [pinch ? (core.startsWith('fy') ? 1.28 : 1.1) : 1.02, pinch ? JIANZI_DEPTH : 0.32];
}
const NAVIGATION = {
    segno: '※', coda: '尾声', toCoda: '转尾声', fine: '终', dc: '从头再作', dcAlFine: '从头再作至终', dcAlCoda: '从头再作转尾声',
    ds: '从※再作', dsAlFine: '从※再作至终', dsAlCoda: '从※再作转尾声', segue: '接', attacca: '接'
};
const DIGITS = '零一二三四五六七八九';
const chinese = (digits) => digits.replace(/\d/g, d => DIGITS[+d]);
/** Notes with digits but nothing that says how to play them. 泛起 and 泛止 are about the notes around them. */
const isPlain = ({ jianzi: j, pitches, placeholder }) => pitches.length > 0 && !placeholder &&
    (!j || (!j.sound && !j.stroke && !j.strings.length && j.actions.every(a => a.name === 'fanqi' || a.name === 'fanzhi')));
/** Draws scores from their 减字, with digits only for notes that have none. */
export class JianziView {
    ink;
    accent;
    font;
    /** A repeat sign has been opened, so the next one goes back there and not to the beginning. */
    repeating = false;
    tied = false;
    constructor(ink, accent, font) {
        this.ink = ink;
        this.accent = accent;
        this.font = font;
    }
    cells(block) {
        const cells = [];
        const words = (value, belongsTo) => cells.push({ kind: 'words', words: value, belongsTo });
        block.measures.forEach((m, i) => {
            if (m.startBarline === '|:') {
                this.repeating = true;
                words('「', 'next');
            }
            if (m.volta)
                words(chinese(m.volta).replace(/[,-]/g, '、') + '遍', 'next');
            m.startMarks.forEach(k => words(NAVIGATION[k], 'next'));
            const notes = m.items.filter((n) => {
                if (n.kind !== 'note')
                    return false;
                const held = this.tied;
                this.tied = n.tie;
                return n.jianzi !== undefined || (!held && isPlain(n));
            });
            notes.forEach((note, n) => {
                const endsBar = n === notes.length - 1;
                const cell = { kind: 'note', note, jianzi: note.jianzi ?? emptyJianzi(''), plain: isPlain(note), endsBar };
                // Bars stand in for phrases; a line of music ends a sentence.
                if (endsBar && m.endBarline)
                    cell.mark = i === block.measures.length - 1 ? '。' : '、';
                cells.push(cell);
            });
            m.endMarks.forEach(k => words(NAVIGATION[k], 'previous'));
            if (m.endBarline === ':|') {
                words(this.repeating ? '从「再作' : '从头再作', 'previous');
                this.repeating = false;
            }
        });
        return cells;
    }
    event(note, jianzi, box, svg) {
        const [x, y, width, height] = box;
        return el('g', { class: 'mj-event', 'data-id': note.id, 'data-start': note.source.start, 'data-end': note.source.end }, el('rect', { x, y, width, height, rx: 4, fill: 'none', 'pointer-events': 'all' }) +
            el('g', { class: 'mj-jianzi' }, el('title', {}, escapeXml(jianzi.text)) + svg));
    }
    glyph(value, x, baseline, size) {
        return jianziText(x, baseline, value, size, this.ink, this.font);
    }
    /** One line of music, wrapped between bars where possible. */
    rows(block, left, top, width) {
        const cells = this.cells(block).map(cell => {
            if (cell.kind === 'words')
                return { cell, width: textWidth(cell.words, WORDS) + 8, height: 0 };
            const { extent, height } = jianziGlyphs(cell.jianzi);
            const digits = cell.plain ? cell.note.pitches.length * DIGIT_WIDTH : 0;
            return { cell, width: digits + extent[0] + extent[1] + (cell.mark ? PUNCTUATION + 10 : 8), height };
        });
        if (!cells.length)
            return [];
        const bars = [[]];
        let ended = false;
        for (const c of cells) {
            const closes = c.cell.kind === 'words' && c.cell.belongsTo === 'previous';
            if (ended && !closes)
                bars.push([]);
            ended = closes ? ended : c.cell.kind === 'note' && c.cell.endsBar;
            bars.at(-1).push(c);
        }
        const rows = [[]];
        let used = 0;
        for (const bar of bars) {
            const total = bar.reduce((w, c) => w + c.width, 0);
            const breaksAnyway = total > width;
            if (used && !breaksAnyway && used + total > width) {
                rows.push([]);
                used = 0;
            }
            for (const c of bar) {
                if (used && used + c.width > width) {
                    rows.push([]);
                    used = 0;
                }
                rows.at(-1).push(c);
                used += c.width;
            }
        }
        let y = top;
        return rows.map((row, i) => {
            let svg = '';
            const from = y;
            const height = Math.max(JIANZI_SIZE * 1.08, ...row.map(c => c.height));
            const baseline = y + 12 + height;
            let x = left;
            for (const { cell, width: cellWidth } of row) {
                if (cell.kind === 'words')
                    svg += text(x, baseline, cell.words, { size: WORDS, color: this.accent });
                else {
                    const { glyphs, extent } = jianziGlyphs(cell.jianzi);
                    const digits = cell.plain ? cell.note.pitches.length * DIGIT_WIDTH : 0;
                    const centre = x + digits + extent[0];
                    const inked = digits + extent[0] + extent[1];
                    svg += this.event(cell.note, cell.jianzi, [x - 2, baseline - height, inked + 4, height + JIANZI_SIZE * JIANZI_DEPTH], (cell.plain ? plainDigits(cell.note.pitches, x + digits / 2, baseline - 6, this.ink) : '') +
                        glyphs.map(g => this.glyph(g.text, centre + g.x, baseline, g.size)).join(''));
                    if (cell.mark)
                        svg += this.punctuation(cell.mark, x + inked + 1, baseline + 2);
                }
                x += cellWidth;
            }
            y = baseline + JIANZI_SIZE * JIANZI_DEPTH + (i === rows.length - 1 ? 6 : 0);
            return { svg: el('g', { class: 'mj-system' }, svg), height: y - from };
        });
    }
    punctuation(mark, x, baseline) {
        return text(x, baseline, mark, { size: PUNCTUATION, color: mark === '。' ? this.accent : this.ink });
    }
    /** The whole score in ruled columns, read from the right. Goes on in another frame below when the width is used up. */
    columns(score, left, top, width, columnHeight, showHeader) {
        const page = new Columns(this.ink, this.accent, columnHeight, COLUMN);
        if (showHeader) {
            const tuning = score.header.settings.strings?.replace(/[1-7](?:[-\s]?[1-7]){6}/, m => chinese(m.replace(/\D/g, '')));
            page.header(score.header, tuning);
        }
        for (const block of score.blocks) {
            if (block.kind === 'section')
                page.section(block.text);
            if (block.kind !== 'music')
                continue;
            // Signs such as 「 must not be left at the foot of a column without their note.
            let waiting = [];
            for (const cell of this.cells(block)) {
                waiting.push(cell.kind === 'note' ? this.standing(cell) : {
                    height: verticalLength(cell.words, WORDS) + 12,
                    draw: (x, y) => verticalText(cell.words, x, y, { size: WORDS, color: this.accent, bold: false })
                });
                if (cell.kind === 'note' || cell.belongsTo === 'previous')
                    page.add(waiting.splice(0));
            }
            if (waiting.length)
                page.add(waiting);
        }
        return page.draw(left, top, width);
    }
    /** A 减字 with its signs above and below. */
    standing({ note, jianzi, plain, mark }) {
        const { before, core, after } = spellJianzi(jianzi);
        const parts = [
            ...before.map(value => ({ value, size: JIANZI_SIGN_SIZE, ink: signInk(value), width: 1 })),
            ...(core ? [{ value: core, size: JIANZI_SIZE, ink: coreInk(core), width: /^(?:fy)?(?:F?C|B)/.test(core) ? 1.5 : 0.95 }] : []),
            ...after.map(value => ({ value, size: JIANZI_SIGN_SIZE, ink: signInk(value), width: 1 }))
        ];
        const digits = plain ? 34 : 0;
        const height = digits + parts.reduce((h, p) => h + (p.ink[0] + p.ink[1]) * p.size, 0) + Math.max(0, parts.length - 1) * 2;
        return {
            height: height + 15,
            draw: (centre, top) => {
                let y = top + digits;
                const svg = (plain ? plainDigits(note.pitches, centre, top + 22, this.ink) : '') + parts.map(p => {
                    const baseline = y + p.ink[0] * p.size;
                    y = baseline + p.ink[1] * p.size + 2;
                    return this.glyph(p.value, centre - (p.width / 2) * p.size, baseline, p.size);
                }).join('');
                return this.event(note, jianzi, [centre - 29, top - 3, 58, height + 6], svg) +
                    (mark ? this.punctuation(mark, centre + 19, top + height + 8) : '');
            }
        };
    }
}
//# sourceMappingURL=jianzi-view.js.map