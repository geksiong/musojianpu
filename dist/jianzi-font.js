/**
 * Turns text in the JianZiPu font into outlines, so that 减字 can be drawn without the font.
 *
 * The font builds each 减字 out of parts with OpenType rules. This covers the kinds of rules that it uses, applied as
 * HarfBuzz does, and is not meant for other fonts.
 */
export class JianziFont {
    data;
    tables = new Map();
    characters;
    substitutions;
    positionings;
    coverages = new Map();
    paths = new Map();
    /** `file` is the content of JianZiPu.ttf. */
    constructor(file) {
        this.data = ArrayBuffer.isView(file) ? new DataView(file.buffer, file.byteOffset, file.byteLength) : new DataView(file);
        if (this.data.byteLength < 12 || this.u32(0) !== 0x00010000)
            throw new Error('Not a TrueType font. Use JianZiPu.ttf from the musojianpu package.');
        for (let i = 0; i < this.u16(4); i++)
            this.tables.set(this.tag(12 + i * 16), this.u32(12 + i * 16 + 8));
        this.characters = this.readCharacters();
        this.substitutions = this.readLookups('GSUB', 'liga');
        this.positionings = this.readLookups('GPOS', 'kern');
    }
    /** SVG path data for a text, in units of 1/1000 of the font size, with y downwards from the baseline. */
    path(text) {
        let path = this.paths.get(text);
        if (path === undefined) {
            let pen = 0;
            path = this.shape(text).map(g => {
                const d = this.outline(g.id, pen + g.x, g.y);
                pen += g.advance;
                return d;
            }).join('');
            this.paths.set(text, path);
        }
        return path;
    }
    /** The glyphs for a text and where they go. */
    shape(text) {
        const glyphs = [...text].map(c => ({ id: this.characters.get(c.codePointAt(0)) ?? 0, advance: 0, x: 0, y: 0 }));
        const apply = (rule) => {
            for (let at = 0; at < glyphs.length;)
                at = rule(glyphs, at) ?? at + 1;
        };
        this.substitutions.forEach(apply);
        const metrics = this.u16(this.table('hhea') + 34);
        for (const g of glyphs)
            g.advance = this.u16(this.table('hmtx') + Math.min(g.id, metrics - 1) * 4);
        this.positionings.forEach(apply);
        // Links always point backwards, so the glyph that is followed is already in place.
        for (const g of glyphs)
            if (g.follows !== undefined)
                g.y += glyphs[g.follows].y;
        return glyphs;
    }
    u16 = (at) => this.data.getUint16(at);
    i16 = (at) => this.data.getInt16(at);
    u32 = (at) => this.data.getUint32(at);
    tag = (at) => String.fromCharCode(...[0, 1, 2, 3].map(i => this.data.getUint8(at + i)));
    list = (at, length) => Array.from({ length }, (_, i) => this.u16(at + i * 2));
    table(name) {
        const at = this.tables.get(name);
        if (at === undefined)
            throw new Error(`The font has no ${name} table. Use JianZiPu.ttf from the musojianpu package.`);
        return at;
    }
    readCharacters() {
        const cmap = this.table('cmap');
        const map = new Map();
        for (let i = 0; i < this.u16(cmap + 2); i++) {
            const at = cmap + this.u32(cmap + 4 + i * 8 + 4);
            if (this.u16(at) !== 4)
                continue;
            const size = this.u16(at + 6);
            for (let s = 0; s < size; s += 2) {
                const end = this.u16(at + 14 + s);
                const start = this.u16(at + 16 + size + s);
                const delta = this.u16(at + 16 + size * 2 + s);
                const rangeAt = at + 16 + size * 3 + s;
                const range = this.u16(rangeAt);
                for (let c = start; c <= end && c < 0xffff; c++) {
                    const id = range ? this.u16(rangeAt + range + (c - start) * 2) : c;
                    if (id || !range)
                        map.set(c, (id + delta) & 0xffff);
                }
            }
            break;
        }
        return map;
    }
    // ---- Rules ----
    /** The rules of a feature, in the order they apply. */
    readLookups(table, feature) {
        const top = this.table(table);
        const features = top + this.u16(top + 6);
        const lookups = top + this.u16(top + 8);
        // Rules can call on others that come later in the list.
        const lookup = (index) => all[index];
        const all = this.list(lookups + 2, this.u16(lookups)).map(offset => {
            const at = lookups + offset;
            const rules = this.list(at + 6, this.u16(at + 4)).map(o => this.readRule(table, this.u16(at), at + o, lookup));
            return (glyphs, i) => {
                for (const rule of rules) {
                    const next = rule(glyphs, i);
                    if (next !== undefined)
                        return next;
                }
                return undefined;
            };
        });
        const used = new Set();
        for (let i = 0; i < this.u16(features); i++) {
            const record = features + 2 + i * 6;
            if (this.tag(record) !== feature)
                continue;
            const at = features + this.u16(record + 4);
            this.list(at + 4, this.u16(at + 2)).forEach(n => used.add(n));
        }
        return [...used].sort((a, b) => a - b).map(lookup);
    }
    readRule(table, type, at, lookup) {
        if (table === 'GPOS' && type === 9)
            return this.readRule(table, this.u16(at + 2), at + this.u32(at + 4), lookup);
        if (type === (table === 'GSUB' ? 6 : 8))
            return this.contextRule(at, lookup);
        if (table === 'GSUB' && type === 1)
            return this.replaceRule(at);
        if (table === 'GSUB' && type === 2)
            return this.splitRule(at);
        if (table === 'GSUB' && type === 4)
            return this.joinRule(at);
        if (table === 'GPOS' && type === 1)
            return this.moveRule(at);
        if (table === 'GPOS' && type === 3)
            return this.attachRule(at);
        throw new Error(`The font uses ${table} rules of type ${type}, which are not supported. Use JianZiPu.ttf from the musojianpu package.`);
    }
    replaceRule(at) {
        const coverage = this.coverage(at + this.u16(at + 2));
        const same = this.u16(at) === 1;
        return (glyphs, i) => {
            const g = glyphs[i];
            const index = coverage.get(g.id);
            if (index === undefined)
                return undefined;
            g.id = same ? (g.id + this.u16(at + 4)) & 0xffff : this.u16(at + 6 + index * 2);
            return i + 1;
        };
    }
    splitRule(at) {
        const coverage = this.coverage(at + this.u16(at + 2));
        return (glyphs, i) => {
            const index = coverage.get(glyphs[i].id);
            if (index === undefined)
                return undefined;
            const sequence = at + this.u16(at + 6 + index * 2);
            const ids = this.list(sequence + 2, this.u16(sequence));
            glyphs.splice(i, 1, ...ids.map(id => ({ id, advance: 0, x: 0, y: 0 })));
            return i + ids.length;
        };
    }
    joinRule(at) {
        const coverage = this.coverage(at + this.u16(at + 2));
        return (glyphs, i) => {
            const index = coverage.get(glyphs[i].id);
            if (index === undefined)
                return undefined;
            const set = at + this.u16(at + 6 + index * 2);
            for (const offset of this.list(set + 2, this.u16(set))) {
                const rest = this.list(set + offset + 4, this.u16(set + offset + 2) - 1);
                if (!rest.every((id, n) => glyphs[i + 1 + n]?.id === id))
                    continue;
                glyphs.splice(i, rest.length + 1, { id: this.u16(set + offset), advance: 0, x: 0, y: 0 });
                return i + 1;
            }
            return undefined;
        };
    }
    moveRule(at) {
        const coverage = this.coverage(at + this.u16(at + 2));
        const format = this.u16(at + 4);
        const fields = [0, 1, 2, 3, 4, 5, 6, 7].filter(bit => format & (1 << bit));
        const single = this.u16(at) === 1;
        return (glyphs, i) => {
            const g = glyphs[i];
            const index = coverage.get(g.id);
            if (index === undefined)
                return undefined;
            const values = single ? at + 6 : at + 8 + index * fields.length * 2;
            fields.forEach((field, n) => {
                const value = this.i16(values + n * 2);
                if (field === 0)
                    g.x += value;
                else if (field === 1)
                    g.y += value;
                else if (field === 2)
                    g.advance += value;
            });
            return i + 1;
        };
    }
    /** Joins the entry point of a glyph to the exit point of the one before it. */
    attachRule(at) {
        const coverage = this.coverage(at + this.u16(at + 2));
        const anchor = (glyph, exit) => {
            const index = coverage.get(glyph);
            const offset = index === undefined ? 0 : this.u16(at + 6 + index * 4 + (exit ? 2 : 0));
            return offset ? { x: this.i16(at + offset + 2), y: this.i16(at + offset + 4) } : undefined;
        };
        return (glyphs, i) => {
            const g = glyphs[i];
            const previous = glyphs[i - 1];
            const entry = anchor(g.id, false);
            const exit = previous && anchor(previous.id, true);
            if (!entry || !exit)
                return undefined;
            previous.advance = exit.x + previous.x;
            const shift = entry.x + g.x;
            g.advance -= shift;
            g.x -= shift;
            g.y = exit.y - entry.y;
            g.follows = i - 1;
            return i + 1;
        };
    }
    /** Applies other rules to a sequence of glyphs, if it stands between certain others. */
    contextRule(at, lookup) {
        const format = this.u16(at);
        /** Reads three lists (before, input, after), and then which rules apply where. */
        const read = (from, inputFirst) => {
            let next = from;
            const take = (missing = 0) => {
                const list = this.list(next + 2, this.u16(next) - missing);
                next += 2 + list.length * 2;
                return list;
            };
            const before = take();
            const input = take(inputFirst ? 0 : 1);
            const after = take();
            const actions = Array.from({ length: this.u16(next) }, (_, n) => ({ at: this.u16(next + 2 + n * 4), lookup: this.u16(next + 4 + n * 4) }));
            return { before, input, after, actions };
        };
        /** `input` leaves out the first glyph, which has been checked. */
        const run = (glyphs, i, c, matches) => {
            const fits = (values, test, place) => values.every((v, n) => glyphs[place(n)] !== undefined && test(glyphs[place(n)].id, v));
            let count = c.input.length + 1;
            if (!fits(c.input, matches[1], n => i + 1 + n) || !fits(c.before, matches[0], n => i - 1 - n) ||
                !fits(c.after, matches[2], n => i + count + n))
                return undefined;
            let end = i + count;
            for (const action of c.actions) {
                if (action.at >= count)
                    continue;
                const length = glyphs.length;
                if (lookup(action.lookup)(glyphs, i + action.at) === undefined)
                    continue;
                const change = glyphs.length - length;
                end = Math.max(i + action.at, end + change);
                count = Math.max(action.at + 1, count + change);
            }
            return end;
        };
        if (format === 3) {
            const { before, input, after, actions } = read(at + 2, true);
            const covered = (glyph, offset) => this.coverage(at + offset).has(glyph);
            const context = { before, input: input.slice(1), after, actions };
            return (glyphs, i) => (covered(glyphs[i].id, input[0]) ? run(glyphs, i, context, [covered, covered, covered]) : undefined);
        }
        const coverage = this.coverage(at + this.u16(at + 2));
        const classes = format === 2 ? [4, 6, 8].map(o => this.classes(at + this.u16(at + o))) : [];
        const equal = (n) => (format === 2 ? (glyph, value) => (classes[n].get(glyph) ?? 0) === value : (glyph, value) => glyph === value);
        const matches = [equal(0), equal(1), equal(2)];
        const setsAt = at + (format === 2 ? 10 : 4);
        const sets = this.list(setsAt + 2, this.u16(setsAt)).map(offset => (offset ? this.list(at + offset + 2, this.u16(at + offset)).map(o => read(at + offset + o, false)) : []));
        return (glyphs, i) => {
            const id = glyphs[i].id;
            const index = coverage.get(id);
            if (index === undefined)
                return undefined;
            for (const context of sets[format === 2 ? classes[1].get(id) ?? 0 : index] ?? []) {
                const next = run(glyphs, i, context, matches);
                if (next !== undefined)
                    return next;
            }
            return undefined;
        };
    }
    /** The glyphs a rule is for, each with its index. */
    coverage(at) {
        let map = this.coverages.get(at);
        if (!map) {
            this.coverages.set(at, map = new Map());
            const count = this.u16(at + 2);
            if (this.u16(at) === 1)
                this.list(at + 4, count).forEach((id, i) => map.set(id, i));
            else
                for (let r = at + 4; r < at + 4 + count * 6; r += 6) {
                    for (let id = this.u16(r); id <= this.u16(r + 2); id++)
                        map.set(id, this.u16(r + 4) + id - this.u16(r));
                }
        }
        return map;
    }
    classes(at) {
        const map = new Map();
        if (this.u16(at) === 1)
            this.list(at + 6, this.u16(at + 4)).forEach((c, i) => map.set(this.u16(at + 2) + i, c));
        else
            for (let r = at + 4; r < at + 4 + this.u16(at + 2) * 6; r += 6) {
                for (let id = this.u16(r); id <= this.u16(r + 2); id++)
                    map.set(id, this.u16(r + 4));
            }
        return map;
    }
    // ---- Outlines ----
    outline(id, dx, dy) {
        const long = this.u16(this.table('head') + 50) === 1;
        const loca = this.table('loca');
        const offset = (n) => (long ? this.u32(loca + n * 4) : this.u16(loca + n * 2) * 2);
        if (offset(id) === offset(id + 1))
            return '';
        const at = this.table('glyf') + offset(id);
        const contours = this.i16(at);
        if (contours < 0)
            throw new Error('The font has composite glyphs, which are not supported. Use JianZiPu.ttf from the musojianpu package.');
        const ends = this.list(at + 10, contours);
        const count = (ends.at(-1) ?? -1) + 1;
        let next = at + 10 + contours * 2;
        next += 2 + this.u16(next);
        const flags = [];
        while (flags.length < count) {
            const flag = this.data.getUint8(next++);
            flags.push(flag);
            if (flag & 8)
                for (let n = this.data.getUint8(next++); n > 0; n--)
                    flags.push(flag);
        }
        const coordinates = (short, same) => {
            let value = 0;
            return flags.map(flag => {
                if (flag & short)
                    value += this.data.getUint8(next++) * (flag & same ? 1 : -1);
                else if (!(flag & same)) {
                    value += this.i16(next);
                    next += 2;
                }
                return value;
            });
        };
        const xs = coordinates(2, 16);
        const ys = coordinates(4, 32);
        let path = '';
        let start = 0;
        for (const end of ends) {
            const points = xs.slice(start, end + 1).map((x, i) => ({ x: x + dx, y: -(ys[start + i] + dy), on: Boolean(flags[start + i] & 1) }));
            start = end + 1;
            if (points.length > 2)
                path += contour(points);
        }
        return path;
    }
}
/** Points between two curves are left out in the font: they are halfway between the control points. */
function contour(points) {
    const middle = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: true });
    const first = points.findIndex(p => p.on);
    const from = first < 0 ? middle(points.at(-1), points[0]) : points[first];
    const rest = first < 0 ? points : [...points.slice(first + 1), ...points.slice(0, first)];
    let pen = from;
    let control;
    let path = `M${pair(from.x, from.y)}`;
    const lineTo = (p) => {
        const x = p.x - pen.x;
        const y = p.y - pen.y;
        if (x || y)
            path += !y ? `h${x}` : !x ? `v${y}` : `l${pair(x, y)}`;
        pen = p;
    };
    const curveTo = (c, p) => {
        const end = pair(p.x - pen.x, p.y - pen.y);
        path += `q${pair(c.x - pen.x, c.y - pen.y)}${end.startsWith('-') ? '' : ' '}${end}`;
        pen = p;
    };
    for (const p of rest) {
        if (p.on) {
            if (control)
                curveTo(control, p);
            else
                lineTo(p);
            control = undefined;
        }
        else {
            if (control)
                curveTo(control, middle(control, p));
            control = p;
        }
    }
    if (control)
        curveTo(control, from);
    return `${path}z`;
}
const pair = (x, y) => `${x}${y < 0 ? '' : ' '}${y}`;
//# sourceMappingURL=jianzi-font.js.map