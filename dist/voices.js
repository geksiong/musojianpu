/** Lines up several voices by bar number and beat, however the lines are ordered in the source. */
import { add, compare, frac, toNumber } from './fraction.js';
import { line } from './svg.js';
export const INSTRUMENT_NAMES = { erhu: '二胡', pipa: '琵琶', guzheng: '古筝', dizi: '笛子', xiao: '洞箫', guqin: '古琴', shakuhachi: '尺八' };
export const isTwoHanded = (instrument) => /^(guzheng|古[筝箏])$/i.test(instrument ?? '');
export function lineUp(score) {
    const voices = score.voices.flatMap(({ id, name }) => {
        const lines = score.blocks.flatMap(b => (b.kind === 'music' && b.voice === id ? [b] : []));
        if (!lines.length)
            return [];
        const measures = new Map();
        for (const m of lines.flatMap(l => l.measures)) {
            const begun = measures.get(m.number);
            measures.set(m.number, begun ? joinBars(begun, m) : m);
        }
        return [{ id, name, verses: Math.max(...lines.map(l => l.verses)), measures, starts: new Set(lines.map(l => l.measures[0].number)) }];
    });
    const last = Math.max(...voices.flatMap(v => [...v.measures.keys()]));
    const texts = textsByBar(score, last + 1);
    const parts = [];
    for (let n = 1; n <= last + 1; n++) {
        parts.push(...(texts.get(n) ?? []));
        const given = voices.map(v => v.measures.get(n));
        if (!given.some(Boolean))
            continue;
        // The first voice that has this bar decides where lines end.
        const leader = voices.find(v => v.measures.has(n));
        const open = parts.at(-1);
        const bar = alignBar(n, given);
        if (open?.kind === 'bars' && !leader.starts.has(n))
            open.bars.push(bar);
        else
            parts.push({ kind: 'bars', bars: [bar] });
    }
    return { voices: voices.map(({ id, name, verses }) => ({ id, name, verses })), parts };
}
/** The two halves of a bar that is split over two lines. */
export const joinBars = (a, b) => ({
    ...a, items: [...a.items, ...b.items], endBarline: b.endBarline, volta: a.volta ?? b.volta,
    startMarks: [...a.startMarks, ...b.startMarks], endMarks: [...a.endMarks, ...b.endMarks]
});
/**
 * The bar each heading or remark goes before. A heading belongs to the music after it, a remark to the music before it.
 * Headings repeated for every voice are shown once.
 */
function textsByBar(score, end) {
    const texts = new Map();
    let next = 1;
    score.blocks.forEach((block, i) => {
        if (block.kind === 'music') {
            next = block.measures.at(-1).number + 1;
            return;
        }
        const { kind, text } = block;
        const following = score.blocks.slice(i).find(b => b.kind === 'music');
        const at = kind === 'text' ? next : following?.kind === 'music' ? following.measures[0].number : end;
        const there = texts.get(at) ?? [];
        if (!there.some(t => t.kind === kind && t.text === text))
            texts.set(at, [...there, { kind, text }]);
    });
    return texts;
}
function alignBar(number, given) {
    const present = given.filter((m) => m !== undefined);
    // A repeat sign counts for everyone, even if some voices only have a plain bar line.
    const end = present.find(m => m.endBarline && m.endBarline !== '|')?.endBarline ?? present.find(m => m.endBarline)?.endBarline;
    const start = present.find(m => m.startBarline && m.startBarline !== '|')?.startBarline;
    const moments = new Map();
    let length = frac(0);
    const seen = new Set();
    const once = (key) => !seen.has(key) && Boolean(seen.add(key));
    const measures = given.map((m, v) => {
        if (!m)
            return { number, endBarline: end, startMarks: [], endMarks: [], items: [], source: present[0].source };
        let time = frac(0);
        let changes = 0;
        const signs = new Set();
        const items = m.items.flatMap(item => {
            const at = time;
            let shown = item;
            if (item.kind === 'change') {
                // Everyone has to write key and tempo changes, but they are printed only above the first voice.
                const { key, tempo, ...rest } = item;
                const sign = `${at}:${key}:${JSON.stringify(tempo)}`;
                if ((key || tempo) && seen.has(sign)) {
                    if (!rest.meter)
                        return [];
                    shown = rest;
                }
                signs.add(sign);
                changes++;
            }
            else {
                time = add(time, item.duration);
                changes = 0;
            }
            const order = item.kind === 'change' ? changes : Infinity;
            const id = `${at}:${order}`;
            const moment = moments.get(id) ?? { time: at, order, sources: given.map(() => undefined) };
            moment.sources[v] = shown;
            moments.set(id, moment);
            return [shown];
        });
        signs.forEach(s => seen.add(s));
        if (compare(time, length) > 0)
            length = time;
        const marks = (list, side) => list.filter(k => once(`${side}:${JSON.stringify(k)}`));
        return {
            ...m, items, endBarline: end, volta: m.volta !== undefined && once(`volta:${m.volta}`) ? m.volta : undefined,
            startMarks: marks(m.startMarks, 'start'), endMarks: marks(m.endMarks, 'end')
        };
    });
    const sorted = [...moments.values()].sort((a, b) => compare(a.time, b.time) || (a.order === b.order ? 0 : a.order - b.order));
    const columns = sorted.map(({ time, order, sources }, i) => ({
        sources, stretch: order === Infinity ? Math.sqrt(Math.max(0, toNumber(sorted[i + 1]?.time ?? length) - toNumber(time))) : 0
    }));
    return { measures, columns, start, end };
}
/** Square bracket at the left of the voices it joins. */
export const bracket = (x, top, bottom, color) => line(x, top, x, bottom, 2.2, color) + line(x - 1.1, top, x + 6, top, 1.4, color) + line(x - 1.1, bottom, x + 6, bottom, 1.4, color);
//# sourceMappingURL=voices.js.map