import { emptyJianzi, readJianziPart, spellOutPinch } from './jianzi.js';
import { lookupDecoration, lookupNavigation } from './decorations.js';
import { emptyShakuhachi, readShakuhachiPart, schoolOf } from './shakuhachi.js';
const PITCH = "([#b=]?)([1-7])([',]*)";
const NOTE = /^([#b=]?)([0-7])([',]*)([_/]*)(\.*)(~?)/;
const CHORD = new RegExp(`^(?:<([^<>()]+)>|([#b=]?[1-7][',]*(?:\\+[#b=]?[1-7][',]*)+))([_/]*)(\\.*)(~?)`);
const VOLTA = /^\[(\d+(?:[,-]\d+)*)\.?\]|^\[(\d+(?:[,-]\d+)*)\./;
const TUPLET_NORMAL = { 3: 2, 5: 4, 6: 4, 7: 4 };
/** Tags the old parser knew under names that mean something else, or nothing, in the new syntax. */
const OLD_TAGS = { v: 'push', 'π': 'pull', t: 'tu', k: 'ktu' };
const OLD_NAVIGATION = {
    s: 'segno', $: 'segno', 记号: 'segno', 反复记号: 'segno', o: 'coda', '⊕': 'coda', 尾声: 'coda', 结束句: 'coda',
    进尾声: 'tocoda', 至尾声: 'tocoda', end: 'fine', 结束: 'fine', 曲终: 'fine', 从头反复: 'D.C.', 从头反复至结束: 'D.C. al fine',
    从头反复进尾声: 'D.C. al coda', 从记号反复: 'D.S.', 从记号反复至结束: 'D.S. al fine', 从记号反复进尾声: 'D.S. al coda',
    紧接: 'segue', 紧接下段: 'attacca'
};
const INSTRUMENTS = [
    [/shakuhachi|尺八|しゃくはち|^(kinko|tozan)$/, 'shakuhachi'], [/guqin|qin|古琴|^琴$/, 'guqin'], [/pipa|琵琶/, 'pipa'],
    [/zheng|古筝|古箏|^筝$/, 'guzheng'], [/xiao|箫|簫/, 'xiao'], [/dizi|flute|笛/, 'dizi']
];
const FREE = /^(free|freely|honkyoku|sanban|sanhaku)$|散拍|散板|無拍子|无拍子|自由/i;
/** Short names for `@` directives, as the old parser accepted them. */
const DIRECTIVES = {};
for (const [name, aliases] of Object.entries({
    title: 't', subtitle: 'sub', composer: 'c artist', arranger: 'arr', instrument: 'inst', key: 'k', strings: 'tuning str',
    flute: 'tube flutekey length shaku', fingering: 'tongyin finger', school: 'notation ryu', rhythm: '', time: 'meter m',
    tempo: 'bpm q', expression: 'mood style', columns: 'cols bars'
}))
    for (const key of [name, ...aliases.split(' ').filter(Boolean)])
        DIRECTIVES[key] = name;
/**
 * Converts a score from musobuddy's original notation (`@title:`, `3_{pull,一}`) to the current syntax,
 * keeping comments and line breaks. The result plays and reads the way the old parser understood the text.
 */
export function convertLegacy(source) {
    const problems = [];
    const header = {};
    const input = source.split(/\r?\n/).map(l => l.trim());
    // Header lines count wherever they are, and the last one wins, so collect them before anything else.
    let headerAt = -1;
    const isHeader = input.map((line, i) => {
        const m = line.match(/^@([a-zA-Z_]+)\s*[:：]\s*(.*)$/);
        if (!m)
            return false;
        if (headerAt < 0)
            headerAt = i;
        const name = DIRECTIVES[m[1].toLowerCase()];
        if (name)
            header[name] = m[2].trim();
        else
            problems.push({ severity: 'warning', line: i + 1, message: `Unknown setting "@${m[1]}" was dropped` });
        return true;
    });
    const instrument = INSTRUMENTS.find(([re]) => re.test((header.instrument ?? '').toLowerCase()))?.[1] ?? 'erhu';
    const blown = { school: schoolOf(header.school), register: 'otsu', repitched: new Set() };
    const output = [];
    let bodyStarted = false;
    let hasMusicForLyrics = false;
    input.forEach((line, i) => {
        const warn = (message, severity = 'warning') => problems.push({ severity, line: i + 1, message });
        if (i === Math.max(0, headerAt))
            output.push(...headerLines(header, instrument, warn));
        if (isHeader[i])
            return;
        if (!line)
            return void output.push('');
        const comment = line.match(/^(?:#|\/\/)\s*(.*)$/);
        // "#4 5" is a comment to the old parser too, however unlikely that was meant.
        if (comment) {
            if (/^#[1-7][',_/.\s|]/.test(line))
                warn('The old notation treats a line starting with "#" as a comment, so this line is not music');
            return void output.push(`% ${comment[1]}`);
        }
        const field = line.match(/^([STL])[:：]\s*(.*)$/i);
        if (field) {
            const [, letter, value] = field;
            if (!value)
                return;
            if (/l/i.test(letter)) {
                if (hasMusicForLyrics)
                    output.push(`w:${convertLyrics(value, warn)}`);
                else
                    warn('Lyrics without a line of music above them were dropped');
                return;
            }
            if (/s/i.test(letter))
                hasMusicForLyrics = false;
            output.push(`${/s/i.test(letter) ? 'P' : 'N'}:${escapeField(value)}`);
            return;
        }
        const music = convertMusic(line, instrument, warn, blown);
        if (music) {
            output.push(music);
            hasMusicForLyrics = true;
            bodyStarted = true;
        }
    });
    if (headerAt > 0 && bodyStarted) {
        // The header has to come before any music to apply to all of it.
        const firstMusic = output.findIndex(l => l && !/^(%|[A-Za-z]:)/.test(l));
        const start = output.findIndex(l => l.startsWith('T:') || l.startsWith('I:'));
        if (start > firstMusic) {
            let end = start;
            while (/^[TCZIKMQ]:/.test(output[end] ?? ''))
                end++;
            output.unshift(...output.splice(start, end - start));
        }
    }
    return { text: output.join('\n'), problems };
}
const escapeField = (s) => s.replaceAll('%', '\\%');
function headerLines(h, instrument, warn) {
    const lines = [`T:${escapeField(h.title || 'Untitled')}`];
    const add = (field, value) => {
        if (value)
            lines.push(field + escapeField(value));
    };
    add('T:', h.subtitle);
    add('C:', h.composer);
    add('Z:', h.arranger);
    lines.push(`I:instrument ${instrument}`);
    add('I:strings ', h.strings?.replace(/弦$/, '').trim());
    add('I:flute ', h.flute);
    add('I:fingering ', h.fingering && (/^[1-7]$/.test(h.fingering) ? `筒音作${h.fingering}` : h.fingering));
    add('I:school ', h.school && (/tozan|都山/i.test(h.school) ? 'tozan' : 'kinko'));
    add('I:columns ', h.columns);
    // The old defaults were D, 4/4 and 80, so spell them out.
    const key = (h.key || 'D').replace(/^1\s*=\s*/, '').replace('♯', '#').replace('♭', 'b').trim();
    const k = key.match(/^([#b])([A-Ga-g])$/) ?? key.match(/^([A-Ga-g])([#bB]?)$/);
    if (!k)
        warn(`Unknown key "${h.key}"; the old parser used D`);
    const letters = !k ? 'D' : /^[#b]$/.test(k[1]) && k[2] ? k[2].toUpperCase() + k[1] : k[1].toUpperCase() + k[2].toLowerCase();
    lines.push(`K:${letters}`);
    const time = h.time || '4/4';
    const free = FREE.test(time) || FREE.test(h.rhythm ?? '');
    const meter = time.replace(/\s/g, '');
    if (free)
        lines.push('M:none');
    else if (/^[1-9]\d*\/(1|2|4|8|16|32)$/.test(meter))
        lines.push(`M:${meter}`);
    else {
        warn(`Cannot express the time signature "${time}"; the bars are left unmeasured`);
        lines.push('M:none');
    }
    const bpm = parseInt((h.tempo ?? '').replace(/\D/g, ''), 10);
    const text = h.expression?.replaceAll('"', '”');
    lines.push(`Q:${text ? `"${escapeField(text)}" ` : ''}${bpm >= 20 && bpm <= 320 ? bpm : 80}`);
    return lines;
}
/** Splits syllables as the old parser did, then writes them so the new one splits them the same way. */
function convertLyrics(value, warn) {
    const syllables = [];
    for (const [raw] of value.matchAll(/[\u4e00-\u9fff\u3400-\u4dbf][，。、！？；：,.!?;:]?|[^\s\u4e00-\u9fff\u3400-\u4dbf]+/g)) {
        if (/^[，。、！？；：,.!?;:]+$/.test(raw) && syllables.length)
            syllables[syllables.length - 1] += raw;
        else
            syllables.push(raw);
    }
    if (/[\u3040-\u30ff]{2}/.test(value))
        warn('Kana now count as one syllable each; check how these lyrics line up');
    return ' ' + escapeField(syllables.map(s => {
        if (s === '_' || s === '-')
            return '_';
        // A hyphen inside a word would now split it, so use the non-breaking one.
        return s.replace(/-(?=.)/g, '\u2011').replace(/[*_|~]/g, '') || '_';
    }).join(' '));
}
function convertMusic(line, instrument, warn, blown) {
    const symbolic = instrument === 'guqin' || instrument === 'shakuhachi';
    const out = [];
    const brackets = [];
    const slurs = [];
    let tuplet;
    let hairpin;
    let grace;
    let pendingTags;
    /** Signs the old parser moved to the start of the next bar. */
    let nextBar = [];
    let endMarks = [];
    let barHasEvents = false;
    let hadBar = false;
    /** Rests don't count: nothing trailing attaches to them. */
    let lastNote;
    let lostSymbols = 0;
    const stray = new Set();
    let i = 0;
    const newToken = (body, isNote) => ({ before: [], body, after: [], tags: [], jianzi: [], text: [], isNote });
    const graceText = () => {
        const s = grace ? `{${grace.slashed ? '/' : ''}${grace.notes}}` : '';
        grace = undefined;
        return s;
    };
    const place = (token) => {
        if (nextBar.length && !barHasEvents)
            out.push(nextBar.splice(0).join(''));
        out.push(token);
        if (token.isNote || lastNote) {
            const g = graceText();
            if (g)
                token.before.push(g);
        }
        for (const s of slurs)
            s.push(token);
        hairpin?.events.push(token);
        if (token.isNote) {
            tuplet?.notes.push(token);
            if (token.body[0] !== '0')
                lastNote = token;
        }
        if (endMarks.length)
            out.push(...endMarks.splice(0));
        barHasEvents = true;
    };
    const readTags = (raw, target) => {
        const custom = [];
        for (const [part] of raw.matchAll(/"[^"]*"|'[^']*'|「[^」]*」|『[^』]*』|“[^”]*”|[^,，;；\s]+/g)) {
            const quoted = part.length > 1 && /^(["']).*\1$/.test(part);
            if (instrument === 'guqin' && !quoted && readJianziPart(part, emptyJianzi(''))) {
                // The old notation always took the first string of a 撮 to be open.
                target.jianzi.push(spellOutPinch(part)?.[0] ?? part);
                continue;
            }
            if (instrument === 'shakuhachi' && !quoted) {
                const hold = /^(長|long)$/i.test(part) ? 1 : /^(長長|極長|xlong|verylong)$/i.test(part) ? 2 : 0;
                if (hold) {
                    target.hold = hold;
                    continue;
                }
                if (/^(間|ma)$/i.test(part)) {
                    target.silence = true;
                    continue;
                }
                if (/^(息|息継ぎ|∨|v)$/i.test(part)) {
                    target.tags.push(lookupDecoration('breath'));
                    continue;
                }
                const fingering = shakuhachiToken(part, blown, warn);
                if (fingering) {
                    if (fingering.name)
                        target.jianzi.unshift(fingering.text);
                    else
                        target.jianzi.push(fingering.text);
                    continue;
                }
            }
            const known = quoted ? undefined : lookupDecoration(OLD_TAGS[part.toLowerCase()] ?? part);
            if (!known) {
                custom.push(quoted ? part.slice(1, -1) : part);
                continue;
            }
            // One bowing, finger, string, position and dynamic per note; the last one written wins.
            const exclusive = !/^(ornament|technique)$/.test(known.category) && !/^shift(up|down)$/.test(known.name);
            target.tags = target.tags.filter(t => t.name !== known.name &&
                !(exclusive && t.category === known.category && !/^shift(up|down)$/.test(t.name)));
            target.tags.push(known);
        }
        if (custom.length)
            target.text.push(custom.join(' '));
    };
    /** Reads `{...}` directly after a note, plus markings waiting from before it. */
    const finishToken = (token, tie) => {
        if (pendingTags) {
            token.tags = pendingTags.tags;
            token.text = pendingTags.text;
            token.jianzi = pendingTags.jianzi;
            token.hold = pendingTags.hold;
            pendingTags = undefined;
        }
        let m;
        while ((m = line.slice(i).match(/^\{([^}]*)\}/))) {
            readTags(m[1], token);
            i += m[0].length;
        }
        if (token.isNote && line[i] === '~') {
            tie = true;
            i++;
        }
        if (tie && token.body[0] !== '0')
            token.body += '~';
        place(token);
        for (let n = token.isNote ? token.hold ?? 0 : 0; n > 0; n--)
            place(newToken('-', false));
    };
    const closeHairpin = () => {
        const events = hairpin?.events ?? [];
        if (events.length > 1) {
            events[0].before.push(`!${hairpin.type}(!`);
            events.at(-1).before.push(`!${hairpin.type})!`);
        }
        else if (events.length)
            warn('A hairpin on a single note was dropped');
        hairpin = undefined;
    };
    const closeTuplet = () => {
        if (tuplet?.notes.length) {
            const { size, notes, column } = tuplet;
            if (notes.length > 9)
                warn('A tuplet with more than nine notes was dropped');
            else {
                notes[0].before.unshift(notes.length === size ? `(${size}:` : `(${size}:${TUPLET_NORMAL[size]}:${notes.length}:`);
                if (notes.length !== size) {
                    warn(`Column ${column}: "${size}(" was read as a tuplet, as the old parser did. If it was meant as the note ${size} followed by a slur, the ${size} is missing`);
                }
            }
        }
        tuplet = undefined;
    };
    const closeSlur = () => {
        const events = slurs.pop();
        const notes = events.filter(e => e.isNote);
        if (notes.length < 2)
            return;
        notes[0].before.unshift('(');
        events.at(-1).after.push(')');
    };
    while (i < line.length) {
        const rest = line.slice(i);
        const ch = line[i];
        let m;
        if (/\s/.test(ch)) {
            out.push(' ');
            i++;
        }
        else if ((m = rest.match(/^(?::\|\|:|\|\||\|\]|\|:|:\||\|)/))) {
            // Spaced out, so that a colon can't run into a tuplet's.
            out.push(` ${m[0] === ':||:' ? '::' : m[0]} `);
            i += m[0].length;
            if (barHasEvents)
                hadBar = true;
            barHasEvents = false;
            if (nextBar.length && line.slice(i).trim())
                out.push(` ${nextBar.splice(0).join('')}`);
        }
        else if (ch === '[' && (m = rest.match(VOLTA))) {
            const sign = `[${m[1] ?? m[2]}.`;
            if (barHasEvents)
                nextBar.push(sign);
            else
                out.push(sign);
            i += m[0].length;
        }
        else if (ch === '[' && (m = rest.match(/^\[([^\]]+)\]/)) && navigation(m[1])) {
            const name = navigation(m[1]);
            const atStart = name === 'segno' || name === 'coda';
            if (atStart && barHasEvents)
                nextBar.push(`!${name}!`);
            else if (atStart || barHasEvents || hadBar)
                out.push(`!${name}!`);
            else
                endMarks.push(`!${name}!`);
            i += m[0].length;
        }
        else if ((m = rest.match(/^(<|>|cresc|dim)\(/i))) {
            closeHairpin();
            hairpin = { type: /^(<|cresc)/i.test(m[1]) ? '<' : '>', events: [] };
            brackets.push('hairpin');
            i += m[0].length;
        }
        else if ((m = rest.match(/^([3567])\(/))) {
            if (tuplet)
                warn('Nested tuplets are not supported; check this line');
            closeTuplet();
            tuplet = { size: +m[1], notes: [], column: i + 1 };
            brackets.push('tuplet');
            i += m[0].length;
        }
        else if (ch === '(') {
            slurs.push([]);
            brackets.push('slur');
            i++;
        }
        else if (ch === ')') {
            const closing = brackets.pop();
            if (closing === 'tuplet')
                closeTuplet();
            else if (closing === 'hairpin')
                closeHairpin();
            else if (closing === 'slur')
                closeSlur();
            i++;
        }
        else if (ch === '^' && (m = rest.match(/^\^(\/?)(?:\{([^}]*)\}|([#b=]?[1-7][',]*[_/]*))/))) {
            let notes = '';
            for (const g of (m[2] ?? m[3]).matchAll(new RegExp(`${PITCH}([_/]*)`, 'g'))) {
                const length = Math.min(3, g[4].length || 2);
                notes += pitch(g[1], g[2], g[3]) + (length === 2 ? '' : '/'.repeat(length));
            }
            if (notes)
                grace = { notes: (grace?.notes ?? '') + notes, slashed: Boolean(grace?.slashed || m[1]) };
            i += m[0].length;
        }
        else if (ch === '{' && (m = rest.match(/^\{([^}]*)\}/))) {
            i += m[0].length;
            const probe = newToken('', false);
            readTags(m[1], probe);
            if (probe.silence && !/^[#b=1-7<]/.test(line.slice(i))) {
                if (line[i] !== '0')
                    place(newToken('0', true));
                continue;
            }
            if (instrument === 'shakuhachi' && !probe.jianzi.length && !probe.text.length && lastNote && /^\s*(?:\||$)/.test(line.slice(i))) {
                // {息} on its own at the end of a bar: a breath after the note before it.
                lastNote.tags.push(...probe.tags);
                continue;
            }
            if (probe.jianzi.length && !/^[#b=0-7<]/.test(line.slice(i))) {
                const m = line.slice(i).match(/^([_/]*)(\.*)(~?)/);
                i += m[0].length;
                const token = newToken('x' + length(m[1], m[2]), true);
                if (pendingTags) {
                    probe.tags.unshift(...pendingTags.tags);
                    probe.text.unshift(...pendingTags.text);
                }
                pendingTags = probe;
                finishToken(token, m[3] === '~');
                continue;
            }
            if (symbolic && probe.text.length && !/^[#b=0-7<]/.test(line.slice(i))) {
                lostSymbols++;
                i += line.slice(i).match(/^[_/]*\.*~?(?:\{[^}]*\})*/)[0].length;
                continue;
            }
            pendingTags ??= newToken('', false);
            readTags(m[1], pendingTags);
        }
        else if (ch === '-') {
            i++;
            const waiting = pendingTags; // Markings waiting for a note skip over extensions.
            pendingTags = undefined;
            finishToken(newToken('-', false), false);
            pendingTags = waiting;
        }
        else if ((m = rest.match(CHORD)) && /[1-7]/.test(m[1] ?? m[2])) {
            const pitches = [...new Set([...(m[1] ?? m[2]).matchAll(new RegExp(PITCH, 'g'))].map(p => pitch(p[1], p[2], p[3])))];
            i += m[0].length;
            const body = pitches.length > 1 ? `[${pitches.join('')}]` : pitches[0];
            finishToken(newToken(body + length(m[3], m[4]), true), m[5] === '~');
        }
        else if ((m = rest.match(NOTE))) {
            i += m[0].length;
            const body = m[2] === '0' ? '0' : pitch(m[1], m[2], m[3]);
            finishToken(newToken(body + length(m[4], m[5]), true), m[6] === '~');
        }
        else {
            stray.add(ch);
            i++;
        }
    }
    while (slurs.length)
        closeSlur();
    closeTuplet();
    closeHairpin();
    if (grace && lastNote)
        lastNote.after.push(graceText());
    if (pendingTags && lastNote) {
        lastNote.text.push(...pendingTags.text);
        lastNote.jianzi.push(...pendingTags.jianzi);
        for (const t of pendingTags.tags) {
            const taken = lastNote.tags.some(o => o.name === t.name || (!/ornament|technique/.test(t.category) && o.category === t.category));
            if (!taken)
                lastNote.tags.push(t);
        }
    }
    if (stray.size)
        warn(`Ignored ${[...stray].map(c => `"${c}"`).join(' ')}, as the old parser did`);
    if (lostSymbols)
        warn(`${lostSymbols} fingering symbol(s) written without a jianpu note were lost`, 'error');
    if (!out.some(t => typeof t !== 'string'))
        return '';
    for (const t of out) {
        if (typeof t === 'string' || !t.jianzi.length || (t.isNote && t.body[0] !== '0'))
            continue;
        t.text.push(...t.jianzi.splice(0));
        warn(`${instrument === 'shakuhachi' ? 'Fingerings' : '减字'} on a rest or dash were kept as plain text, because q: lines only line up with notes`);
    }
    // Bars used to end with the line; now an open bar would run on into the next one.
    if (barHasEvents)
        out.push(' |');
    const music = out.map(t => (typeof t === 'string' ? t : write(t))).join('').replace(/ {2,}/g, ' ').trim();
    if (!out.some(t => typeof t !== 'string' && t.jianzi.length))
        return music;
    let begun = false;
    const row = out.flatMap(t => {
        if (typeof t === 'string')
            return begun && /^ (?:\||:)/.test(t) ? ['|'] : [];
        if (!t.isNote || t.body[0] === '0')
            return [];
        begun = true;
        return [t.jianzi.join(',') || '_'];
    });
    if (row.at(-1) === '|')
        row.pop();
    return `${music}\nq: ${row.join(' ')}`;
}
/** The old notation marked every note in 甲, and named a few fingerings differently. */
function shakuhachiToken(raw, blown, warn) {
    const { school } = blown;
    const other = school === 'tozan' ? raw.replace('リ', 'ハ') : raw.replace('ピ', '五ヒ');
    for (const text of [raw, other, raw.replace(/^(?:大甲)?タ$/, '大甲ツ')]) {
        const s = emptyShakuhachi(text);
        if (!readShakuhachiPart(text, s, school))
            continue;
        if (!s.name)
            return { text, name: false };
        const register = s.register ?? 'otsu';
        // These say which register they are in.
        const implied = s.name === 'リ' ? 'otsu' : s.name === 'ピ' || (s.name === 'ヒ' && school === 'kinko') ? 'kan' : undefined;
        const needed = s.register || !implied ? register !== (implied ?? blown.register) : false;
        blown.register = s.register || !implied ? register : implied;
        const sounds = s.name + (s.mark ?? '');
        const changed = school === 'kinko' ? /^(?:[ウルイヒ]|[ツリハ]meri$|ツdaimeri$)/.test(sounds) : /^[ウルイヒ]|^ツdaimeri$/.test(sounds);
        if (changed && !blown.repitched.has(sounds)) {
            blown.repitched.add(sounds);
            warn(`"${raw}" had the wrong pitch in the old app; it now sounds as in published fingering charts`);
        }
        const bare = text.replace(/^(?:大甲|甲|乙|(?:sh[:：])?(?:daikan|kan|otsu)[-_])/, '');
        return { text: (needed ? { otsu: '乙', kan: '甲', daikan: '大甲' }[register] : '') + bare, name: true };
    }
    return undefined;
}
function navigation(raw) {
    const key = raw.trim().toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ');
    const name = OLD_NAVIGATION[key] ?? (key === 'dacoda' ? undefined : lookupNavigation(key) && key);
    return name?.replace(/^(d)([cs])\b/, (_, a, b) => `${a.toUpperCase()}.${b.toUpperCase()}.`)
        .replace(/^da capo/, 'D.C.').replace(/^dal segno/, 'D.S.').replace(/^to coda$/, 'tocoda');
}
function pitch(accidental, degree, marks) {
    const octave = marks.split("'").length - marks.split(',').length;
    return accidental + degree + (octave < 0 ? ',' : "'").repeat(Math.min(2, Math.abs(octave)));
}
const length = (underlines, dots) => '/'.repeat(Math.min(3, underlines.length)) + '.'.repeat(Math.min(2, dots.length));
const ORDER = ['dynamic', 'position', 'string', 'finger', 'ornament', 'technique', 'bowing'];
function write(t) {
    const tags = [...t.tags].sort((a, b) => ORDER.indexOf(a.category) - ORDER.indexOf(b.category));
    // Bow strokes read best as the one-letter form next to the note.
    const bow = tags.find(d => d.name === 'pull' || d.name === 'push');
    const names = tags.filter(d => d !== bow).map(d => d.name);
    const text = t.text.length
        ? `"^${t.text.join(' ').replaceAll('"', '”').replaceAll('%', '％')}"` : '';
    // Brackets come first so that markings stay beside their note.
    return t.before.join('') + text + (names.length ? `!${names.join(',')}!` : '') +
        (bow ? (bow.name === 'pull' ? 'v' : 'u') : '') + t.body + t.after.join('');
}
//# sourceMappingURL=legacy.js.map