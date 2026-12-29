const CLOSE = 1e-6;
/** Fewer beats than this are too few to get ready. */
const LEAST = 3;
/** The time from one bar to another, both included, by the shortest way when repeats are played. */
export function loopRange(bars, duration, first, last) {
    // Bars that are never played, such as those after a Fine, are left out.
    const numbers = bars.map(b => b.number).filter(n => n >= first && n <= last);
    if (!numbers.length)
        return undefined;
    const end = bars.findIndex(b => b.number === Math.max(...numbers));
    const begin = bars.slice(0, end + 1).findLastIndex(b => b.number === Math.min(...numbers));
    const from = bars[Math.max(0, begin)].start;
    const to = bars[end + 1]?.start ?? duration;
    return to - from > 0.05 ? { from, to } : undefined;
}
/** Quarter notes in a beat and in a bar. In 6/8 and the like, a beat is three eighths. */
function pulse({ meter }) {
    if (!meter || meter === 'free')
        return { beat: 1, bar: 4, free: meter === 'free' };
    const { numerator, denominator } = meter;
    const compound = denominator >= 8 && numerator > 3 && numerator % 3 === 0;
    return { beat: (compound ? 12 : 4) / denominator, bar: numerator * 4 / denominator, free: false };
}
/** A pickup is the end of a bar, so its beats are not the first ones. */
function missing(bars, bar) {
    const { bar: full } = pulse(bar);
    return bar.meter && bar.number === bars[0].number ? Math.max(0, full - bar.beats) : 0;
}
/** Every beat of the score. Bars in free time have none. */
export function beatsOf(bars) {
    return bars.flatMap(bar => {
        const { beat, free } = pulse(bar);
        if (free)
            return [];
        const before = missing(bars, bar);
        const beats = [];
        for (let i = Math.ceil(before / beat - CLOSE); i * beat < before + bar.beats - CLOSE; i++) {
            beats.push({ at: bar.start + timeAt(bar, i * beat - before), strong: i === 0 });
        }
        return beats;
    });
}
function timeAt({ tempo }, beat) {
    const next = tempo.findIndex(p => p.beat > beat);
    if (next < 1)
        return next ? tempo.at(-1).at : 0;
    const [a, b] = [tempo[next - 1], tempo[next]];
    return a.at + (b.at - a.at) * (beat - a.beat) / (b.beat - a.beat);
}
/** The beats to count before playing starts at a time: a bar or more, and up to the right beat if it starts within one. */
export function countIn(bars, from) {
    const bar = bars.findLast(b => b.start <= from + CLOSE);
    if (!bar)
        return [];
    const { beat, bar: full, free } = pulse(bar);
    const next = Math.max(1, bar.tempo.findIndex(p => p.at > from - bar.start + CLOSE));
    const [a, b] = [bar.tempo[next - 1], bar.tempo[next]];
    if (!a || !b)
        return [];
    const each = (b.at - a.at) / (b.beat - a.beat);
    const place = free ? 0 : missing(bars, bar) + a.beat + (from - bar.start - a.at) / each;
    let begin = 0;
    while ((place - begin) / beat < LEAST - CLOSE)
        begin -= full;
    const beats = [];
    for (let i = 0; begin + i * beat < place - CLOSE; i++) {
        beats.push({ at: from - (place - begin - i * beat) * each, strong: Math.abs(i * beat / full - Math.round(i * beat / full)) < CLOSE });
    }
    return beats;
}
//# sourceMappingURL=practice.js.map