const CJK = '\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}';
const OPENING = '《〈「『（“‘(';
const CLOSING = '，。、！？；：》〉」』）”’…,.!?;:)';
const TOKEN = new RegExp(`[*_|]|[${OPENING}]*[${CJK}][ゃゅょゎャュョヮー]*[${CLOSING}]*|(?:(?![${CJK}*_|\\s-]).)+-?|-`, 'gu');
const ONLY_CLOSING = new RegExp(`^[${CLOSING}]+$`, 'u');
/** One syllable per CJK character; other scripts split on spaces and hyphens. `~` joins words. */
export function tokenizeLyrics(text) {
    const tokens = [];
    for (const [raw] of text.matchAll(TOKEN)) {
        const last = tokens.at(-1);
        if (raw === '|')
            tokens.push({ kind: 'bar' });
        else if (raw === '*' || raw === '_')
            tokens.push({ kind: 'skip' });
        else if (raw === '-') {
            if (last?.kind === 'syllable')
                last.hyphen = true;
        }
        else if (ONLY_CLOSING.test(raw) && last?.kind === 'syllable')
            last.text += raw;
        else {
            const hyphen = raw.endsWith('-');
            const body = (hyphen ? raw.slice(0, -1) : raw).replaceAll('~', ' ');
            tokens.push(hyphen ? { kind: 'syllable', text: body, hyphen } : { kind: 'syllable', text: body });
        }
    }
    return tokens;
}
//# sourceMappingURL=lyrics.js.map