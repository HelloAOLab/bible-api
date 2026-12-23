// Rewrites USFM that is common, but that BibleMultiConverter, and usfmToUsx(), would lose text or formatting of.

/**
 * Limits how many markers are looked at more than once.
 * Files that are made to do so could otherwise take hours, because every marker can look at all that follow it.
 */
export class ScanBudget {
    constructor(private _remaining: number) {}

    spend(amount: number) {
        this._remaining -= amount;
        if (this._remaining < 0) {
            throw new Error('Too many markers are not closed!');
        }
    }
}

/**
 * Matches a USFM 3 reference (`\\ref TEXT|TARGET\\ref*`), including the nested form (`\\+ref ...\\+ref*`).
 * Group 1 is the "+" of a nested marker, group 2 is the display text, and group 3 is the optional link target
 * (e.g. `PSA 91:11-12` or `loc="PSA 91:11-12"`).
 */
const USFM_REF_REGEX =
    /\\(\+?)ref\s((?:(?!\\\+?ref[\s*])[^|])*?)(?:\|((?:(?!\\\+?ref[\s*])[\s\S])*?))?\\\1ref\*/g;

const IMPLIED_QUOTES = /\[([’”'"\u2009\u200a\u202f ]+)\]/g;
const CHAPTER_END =
    /(?:\s|\\\+?[a-z]+\d*\*|\\(?:p|m|nb|b|q\d*|pi\d*|mi|li\d*|pmo)(?![a-z0-9*]))*(?:\\c\s|$)/y;

/**
 * Removes the bracketed groups of closing quotation marks (e.g. `[’’]` or `[”]`) at the end of chapters, along with the
 * spaces before them. The Berean Standard Bible has them where a speech goes on in the next chapter, to show where the
 * quotation would close. Readers see them as stray brackets.
 *
 * Only whitespace, closing character markers (e.g. `\wj*`) and paragraph markers without text (e.g. `\p`) may come
 * between a group and the next chapter or the end of the file.
 */
export function removeImpliedQuotes(usfm: string): string {
    let result = '';
    let copied = 0;
    for (const match of usfm.matchAll(IMPLIED_QUOTES)) {
        const [group, quotes = ''] = match;
        const end = match.index + group.length;
        CHAPTER_END.lastIndex = end;
        if (!/[’”'"]/.test(quotes) || !CHAPTER_END.test(usfm)) {
            continue;
        }
        let start = match.index;
        while (start > copied && ' \t\u00a0'.includes(usfm.charAt(start - 1))) {
            start -= 1;
        }
        result += usfm.slice(copied, start);
        copied = end;
    }
    return result + usfm.slice(copied);
}

/**
 * Matches a USFM marker.
 * Group 1 is the "+" of a nested marker, group 2 is the marker name (e.g. `wj`, `q1` or `qt-s`)
 * and group 3 is the "*" of a closing marker.
 */
const USFM_MARKER_REGEX = /\\(\+?)([A-Za-z][A-Za-z0-9-]*)(\*?)/g;

/**
 * The character markers that normalizeNestedCharacterMarkers() can nest inside other character markers.
 * See https://ubsicap.github.io/usfm/characters/index.html.
 */
const NESTABLE_CHARACTER_MARKERS = new Set([
    // Special text
    'add',
    'addpn',
    'bk',
    'dc',
    'k',
    'nd',
    'ord',
    'pn',
    'png',
    'qt',
    'sig',
    'sls',
    'tl',
    'wj',
    'qac',
    'qs',
    'ior',
    'iqt',
    'lik',
    'liv',
    'litl',
    'ndx',
    'rb',
    'pro',
    'w',
    'wg',
    'wh',
    'wa',
    'jmp',
    // Character styling
    'em',
    'bd',
    'it',
    'bdit',
    'no',
    'sc',
    'sup',
]);

/**
 * The markers that start (and, with "*", end) a footnote or cross reference.
 */
const NOTE_MARKERS = new Set(['f', 'fe', 'ef', 'x', 'ex']);

/**
 * The character markers that are used inside footnotes and cross references (e.g. `\\ft` or `\\xt`).
 * They are normally not closed: each one lasts until the next one or the end of the note.
 */
const NOTE_CONTENT_MARKERS = new Set([
    'fr',
    'fq',
    'fqa',
    'fk',
    'fl',
    'fw',
    'fp',
    'fv',
    'ft',
    'fdc',
    'fm',
    'xo',
    'xk',
    'xq',
    'xt',
    'xta',
    'xop',
    'xot',
    'xnt',
    'xdc',
]);

/**
 * Markers that neither open nor close character formatting and so don't affect nesting (e.g. `\\fig`, custom `\\z` markers).
 */
function isIgnoredMarker(name: string): boolean {
    return (
        name.includes('-') ||
        name === 'fig' ||
        name.startsWith('z') ||
        name === 'ca' ||
        name === 'va' ||
        name === 'vp' ||
        name === 'rq' ||
        name === 'cat'
    );
}

interface UsfmMarkerToken {
    index: number;
    length: number;
    plus: boolean;
    name: string;
    closing: boolean;
}

type MarkerKind =
    | 'ignored'
    | 'note'
    | 'note-content'
    | 'character'
    | 'boundary';

function getMarkerKind(name: string, inNote: boolean): MarkerKind {
    if (isIgnoredMarker(name)) {
        return 'ignored';
    }
    if (NOTE_MARKERS.has(name)) {
        return 'note';
    }
    if (inNote && NOTE_CONTENT_MARKERS.has(name)) {
        return 'note-content';
    }
    if (NESTABLE_CHARACTER_MARKERS.has(name)) {
        return 'character';
    }
    if (!inNote && name === 'xt') {
        // \xt can link a reference in the main text too.
        return 'character';
    }
    // Paragraph, verse, chapter and other markers. BibleMultiConverter closes all character formatting at them.
    return 'boundary';
}

/**
 * The character formatting that is open in the main text or in one footnote / cross reference.
 */
interface CharacterScope {
    /**
     * The name of the note marker (e.g. `f`) or null for the main text.
     */
    note: string | null;
    /**
     * Whether a note content marker (e.g. `\\ft`) is open. Only used in notes.
     */
    noteContentOpen: boolean;
    /**
     * The open character markers, from the outermost to the innermost.
     */
    open: string[];
}

/**
 * Finds the markers in the given USFM content.
 */
function tokenizeUsfmMarkers(usfm: string): UsfmMarkerToken[] {
    const tokens: UsfmMarkerToken[] = [];
    for (const match of usfm.matchAll(USFM_MARKER_REGEX)) {
        tokens.push({
            index: match.index,
            length: match[0].length,
            plus: match[1] === '+',
            name: match[2]!,
            closing: match[3] === '*',
        });
    }
    return tokens;
}

/**
 * Matches a verse marker and its number (e.g. `\\v 16 ` or `\\v 16-17 `), including one space after the number.
 */
const USFM_VERSE_MARKER_REGEX = /\\v\s+[^\s\\]+ ?/y;

/**
 * A character marker that is open in the main text, for splitCharacterMarkersAtVerses().
 */
interface OpenCharacterMarker {
    name: string;
    plus: boolean;
    /**
     * The index of the opening marker in the USFM content, or null if the marker was reopened after a verse marker.
     */
    openIndex: number | null;
    /**
     * The index in the USFM content where the content of the marker starts.
     */
    contentStart: number;
    /**
     * The edit that reopened the marker after a verse marker, if any.
     */
    reopen: UsfmEdit | null;
}

interface UsfmEdit {
    index: number;
    deleteLength: number;
    insert: string;
}

/**
 * Splits character markers that span verse markers into one character marker per verse.
 *
 * Some texts open a character marker in one verse and close it in a later verse
 * (e.g. `\\wj It comes from Him who sent Me. \\v 17 If anyone desires to do His will…\\wj*` in the Berean Standard Bible),
 * or open it just before a verse marker (e.g. `\\p \\wj \\v 16 “My teaching is not My own,”\\wj*`).
 * BibleMultiConverter closes all character formatting at a verse marker, so the following verses lost it.
 *
 * A character marker in the main text that is open at a verse marker, and closed after it before the next paragraph
 * marker, is closed before the verse marker and reopened after the verse number:
 * `\\wj Me.\\wj* \\v 17 \\wj If anyone…\\wj*`. A marker that only contains whitespace before the verse marker is moved
 * after the verse number instead. Markers that are never closed, and markers in footnotes and cross references,
 * are left unchanged.
 *
 * @param usfm The USFM content.
 * @returns The USFM content with character markers split at verse markers.
 */
export function splitCharacterMarkersAtVerses(
    usfm: string,
    budget?: ScanBudget
): string {
    const tokens = tokenizeUsfmMarkers(usfm);
    const edits: UsfmEdit[] = [];
    let open: OpenCharacterMarker[] = [];
    let noteDepth = 0;

    for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i]!;
        budget?.spend(open.length);
        const kind = getMarkerKind(token.name, noteDepth > 0);
        if (kind === 'ignored') {
            continue;
        }
        if (kind === 'note') {
            noteDepth = Math.max(0, noteDepth + (token.closing ? -1 : 1));
            continue;
        }
        if (noteDepth > 0) {
            if (kind === 'boundary') {
                // BibleMultiConverter closes unclosed notes at other markers.
                noteDepth = 0;
                open = [];
            }
            continue;
        }
        if (kind === 'character') {
            if (token.closing) {
                const openIndex = open
                    .map((m) => m.name)
                    .lastIndexOf(token.name);
                if (openIndex >= 0) {
                    open.splice(openIndex);
                }
            } else {
                open.push({
                    name: token.name,
                    plus: token.plus,
                    openIndex: token.index,
                    contentStart: skipOneSpace(
                        usfm,
                        token.index + token.length
                    ),
                    reopen: null,
                });
            }
            continue;
        }
        if (kind !== 'boundary' || token.closing) {
            continue;
        }
        if (token.name !== 'v' || open.length === 0) {
            open = [];
            continue;
        }

        USFM_VERSE_MARKER_REGEX.lastIndex = token.index;
        const verse = USFM_VERSE_MARKER_REGEX.exec(usfm);
        if (!verse) {
            open = [];
            continue;
        }
        const verseEnd = token.index + verse[0].length;

        const continuing = open.filter((m) =>
            isClosedBeforeParagraph(tokens, i, m.name, budget)
        );
        if (continuing.length === 0) {
            open = [];
            continue;
        }

        // Close the markers before the verse marker, innermost first.
        const closeIndex = trimEndIndex(usfm, token.index);
        let closers = '';
        for (const m of [...continuing].reverse()) {
            const empty = usfm.slice(m.contentStart, token.index).trim() === '';
            if (empty && m.reopen) {
                // Nothing but the verse marker since it was reopened.
                m.reopen.insert = m.reopen.insert.replace(
                    markerText(m.plus, m.name) + ' ',
                    ''
                );
            } else if (empty && m.openIndex !== null) {
                // The marker was opened just before the verse marker. Move it after the verse number.
                edits.push({
                    index: m.openIndex,
                    deleteLength: m.contentStart - m.openIndex,
                    insert: '',
                });
            } else {
                closers += markerText(m.plus, m.name) + '*';
            }
        }
        if (closers) {
            edits.push({ index: closeIndex, deleteLength: 0, insert: closers });
        }

        // Reopen them after the verse number, outermost first.
        const reopen: UsfmEdit = {
            index: verseEnd,
            deleteLength: 0,
            insert:
                // The verse number has to be followed by whitespace.
                (verse[0].endsWith(' ') ? '' : ' ') +
                continuing
                    .map((m) => markerText(m.plus, m.name) + ' ')
                    .join(''),
        };
        edits.push(reopen);
        open = continuing.map((m) => ({
            name: m.name,
            plus: m.plus,
            openIndex: null,
            contentStart: verseEnd,
            reopen,
        }));
    }

    if (edits.length === 0) {
        return usfm;
    }
    edits.sort((a, b) => a.index - b.index);
    let result = '';
    let last = 0;
    for (const edit of edits) {
        result += usfm.slice(last, edit.index) + edit.insert;
        last = Math.max(last, edit.index + edit.deleteLength);
    }
    return result + usfm.slice(last);
}

function markerText(plus: boolean, name: string): string {
    return `\\${plus ? '+' : ''}${name}`;
}

/**
 * Gets the index after the single space (if any) at the given index.
 */
function skipOneSpace(usfm: string, index: number): number {
    return usfm[index] === ' ' ? index + 1 : index;
}

/**
 * Gets the index where the whitespace that ends at the given index starts.
 */
function trimEndIndex(usfm: string, index: number): number {
    while (index > 0 && /\s/.test(usfm.charAt(index - 1))) {
        index--;
    }
    return index;
}

/**
 * Determines whether a character marker with the given name is closed after the token at the given index,
 * before the next marker other than a verse or character marker (e.g. a paragraph marker). Notes are skipped.
 */
function isClosedBeforeParagraph(
    tokens: UsfmMarkerToken[],
    start: number,
    name: string,
    budget?: ScanBudget
): boolean {
    let noteDepth = 0;
    for (let i = start + 1; i < tokens.length; i++) {
        budget?.spend(1);
        const token = tokens[i]!;
        const kind = getMarkerKind(token.name, noteDepth > 0);
        if (kind === 'ignored') {
            continue;
        }
        if (kind === 'note') {
            noteDepth = Math.max(0, noteDepth + (token.closing ? -1 : 1));
            continue;
        }
        if (noteDepth > 0) {
            continue;
        }
        if (kind === 'boundary') {
            if (token.name === 'v' && !token.closing) {
                continue;
            }
            return false;
        }
        if (kind === 'character' && token.closing && token.name === name) {
            return true;
        }
    }
    return false;
}

/**
 * Normalizes character markers that are nested in another character marker without the `+` prefix,
 * following https://ubsicap.github.io/usfm/characters/nesting.html.
 *
 * In USFM, a character marker without the `+` prefix closes all character markers that are open. Some texts
 * (e.g. the Berean Standard Bible) nevertheless write nested markers without it, which loses the outer formatting
 * after the inner marker. For example, BibleMultiConverter converts
 * `\\wj For God so loved the world that He gave \\add His\\add* one and only Son\\wj*` so that only
 * "For God so loved the world that He gave" are words of Jesus.
 * See https://github.com/HelloAOLab/bible-api/issues/181.
 *
 * A character marker without `+` is treated as nested (and the `+` is added to it and its closing marker) when it is
 * opened inside another character marker and closed before it:
 *
 * - In the main text, the outer marker must be closed explicitly after the inner one, in the same verse and paragraph
 *   (e.g. `\\wj ... \\add His\\add* ...\\wj*`).
 * - In a footnote or cross reference, the inner marker must be closed before the outer character marker is closed,
 *   or, if it is directly inside a note content marker like `\\ft`, before the next note content marker or the end of the
 *   note (e.g. `\\ft Or \\add his\\add* only\\f*`).
 *
 * Other markers are left unchanged, so a marker that really ends the previous formatting
 * (e.g. `\\wj Go.\\wj* \\add He said\\add*`) keeps doing so.
 *
 * @param usfm The USFM content.
 * @returns The USFM content with nested character markers prefixed with `+`.
 */
export function normalizeNestedCharacterMarkers(
    usfm: string,
    budget?: ScanBudget
): string {
    const tokens = tokenizeUsfmMarkers(usfm);

    // The indexes of the tokens that need a "+" prefix.
    const nested = new Set<number>();
    const base: CharacterScope = {
        note: null,
        noteContentOpen: false,
        open: [],
    };
    const scopes: CharacterScope[] = [base];

    for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i]!;
        const scope = scopes[scopes.length - 1]!;
        budget?.spend(scope.open.length);
        const kind = getMarkerKind(token.name, scope.note !== null);

        if (kind === 'ignored') {
            continue;
        } else if (kind === 'note') {
            if (!token.closing) {
                scopes.push({
                    note: token.name,
                    noteContentOpen: false,
                    open: [],
                });
            } else if (scope.note === token.name) {
                scopes.pop();
            }
        } else if (kind === 'note-content') {
            // A note content marker closes all character markers in the note.
            scope.open = [];
            scope.noteContentOpen = !token.closing;
        } else if (kind === 'character') {
            if (token.closing) {
                const openIndex = scope.open.lastIndexOf(token.name);
                if (openIndex >= 0) {
                    // Closing a marker closes the markers nested in it too.
                    scope.open.splice(openIndex);
                }
            } else if (token.plus) {
                scope.open.push(token.name);
            } else {
                const closingIndex = findNestedClosingMarker(
                    tokens,
                    i,
                    scope,
                    budget
                );
                if (closingIndex !== null) {
                    nested.add(i);
                    if (!tokens[closingIndex]!.plus) {
                        nested.add(closingIndex);
                    }
                    scope.open.push(token.name);
                } else {
                    // A character marker without "+" closes all character markers.
                    scope.open = [token.name];
                }
            }
        } else {
            // BibleMultiConverter closes all character formatting (and unclosed notes) at other markers.
            scopes.length = 1;
            base.open = [];
        }
    }

    if (nested.size === 0) {
        return usfm;
    }

    let result = '';
    let last = 0;
    for (const i of [...nested].sort((a, b) => a - b)) {
        const token = tokens[i]!;
        result += usfm.slice(last, token.index + 1) + '+';
        last = token.index + 1;
    }
    return result + usfm.slice(last);
}

/**
 * Determines whether the character marker at the given token index (which has no "+" prefix) is nested in the open
 * character formatting of the given scope.
 * @returns The index of the token that closes the nested marker, or null if the marker isn't nested.
 */
function findNestedClosingMarker(
    tokens: UsfmMarkerToken[],
    start: number,
    scope: CharacterScope,
    budget?: ScanBudget
): number | null {
    const name = tokens[start]!.name;
    const inNote = scope.note !== null;
    if (scope.open.length === 0 && !(inNote && scope.noteContentOpen)) {
        return null;
    }
    if (scope.open.includes(name)) {
        // e.g. "\add a \add b\add* c\add*". It's unclear which closing marker belongs to which.
        return null;
    }

    let closingIndex: number | null = null;
    // Markers without "+" that were opened after the marker and not closed yet.
    // The marker is only nested if they are nested (closed) too.
    const pending: string[] = [];
    // The depth of the notes inside the scope that are skipped (e.g. a footnote inside \wj).
    let noteDepth = 0;
    for (let i = start + 1; i < tokens.length; i++) {
        budget?.spend(1);
        const token = tokens[i]!;
        const kind = getMarkerKind(token.name, inNote || noteDepth > 0);
        if (kind === 'ignored') {
            continue;
        }
        if (noteDepth > 0) {
            if (kind === 'note') {
                noteDepth += token.closing ? -1 : 1;
            } else if (kind === 'boundary') {
                return null;
            }
            continue;
        }
        if (kind === 'note') {
            if (!token.closing) {
                noteDepth++;
                continue;
            }
            // The end of the note that the marker is in.
            return inNote &&
                token.name === scope.note &&
                closingIndex !== null &&
                pending.length === 0 &&
                scope.open.length === 0
                ? closingIndex
                : null;
        }
        if (kind === 'boundary') {
            return null;
        }
        if (kind === 'note-content') {
            // The end of the note content marker that the marker is in.
            return closingIndex !== null &&
                pending.length === 0 &&
                scope.open.length === 0
                ? closingIndex
                : null;
        }
        // A character marker.
        if (!token.closing) {
            if (!token.plus) {
                pending.push(token.name);
            }
            continue;
        }
        const pendingIndex = pending.lastIndexOf(token.name);
        if (pendingIndex >= 0) {
            pending.splice(pendingIndex);
        } else if (token.name === name) {
            if (closingIndex === null) {
                closingIndex = i;
            }
        } else if (scope.open.includes(token.name)) {
            // The outer marker is closed. The marker is nested if it was closed before
            // and no marker after it ended the outer formatting.
            return pending.length === 0 ? closingIndex : null;
        }
    }
    return null;
}

/**
 * Rewrites the USFM markup that BibleMultiConverter doesn't understand so that the converted USX3 contains
 * only the text that readers should see.
 *
 * - `\\ref TEXT|TARGET\\ref*` is replaced by `TEXT`. BibleMultiConverter doesn't know the `\\ref` marker, so it drops
 *   the markers and keeps the text on both sides of the pipe (e.g. "Psalm 91:11–12|PSA 91:11-12"), and it adds a space
 *   where the opening marker was (e.g. "( 1 Enoch 1:9|1:9)"). See https://github.com/HelloAOLab/bible-api/issues/144.
 * - A bracketed group of closing quotation marks at the end of a chapter (e.g. `[’’]`) is removed.
 *   The Berean Standard Bible puts these at the end of a chapter whose speech goes on in the next chapter
 *   (e.g. Exodus 26:37 "…cast five bronze bases for them.[’’]") to show where the quotation would close.
 *   Readers see them as stray brackets at the end of the verse.
 * - Character markers that are nested in another character marker without the `+` prefix
 *   (e.g. `\\wj ... \\add His\\add* ...\\wj*`) get the prefix, so that the outer formatting isn't lost.
 *   See normalizeNestedCharacterMarkers().
 * - Character markers that span verse markers (e.g. `\\wj Me. \\v 17 If anyone…\\wj*`) are split into one per verse,
 *   because BibleMultiConverter closes them at the verse marker. See splitCharacterMarkersAtVerses().
 *
 * @param usfm The USFM content.
 * @param budget Limits the work for files that nobody checked. There is no limit by default.
 * @returns The preprocessed USFM content.
 */
export function preprocessUsfm(usfm: string, budget?: ScanBudget): string {
    return normalizeNestedCharacterMarkers(
        splitCharacterMarkersAtVerses(
            removeImpliedQuotes(
                usfm.replace(
                    USFM_REF_REGEX,
                    (_match, _plus, text: string) => text
                )
            ),
            budget
        ),
        budget
    );
}
