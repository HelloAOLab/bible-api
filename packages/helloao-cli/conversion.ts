import {
    mkdir,
    mkdtemp,
    readdir,
    readFile,
    rm,
    writeFile,
} from 'node:fs/promises';
import { existsSync } from 'fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFile as execFileCallback } from 'child_process';
import { promisify } from 'util';
import { confirm, input } from '@inquirer/prompts';
import { log } from '@helloao/tools';

const execFile = promisify(execFileCallback);

/**
 * Finds BibleMultiConverter.jar automatically in common locations.
 * @param providedPath The path to BibleMultiConverter.jar. If given, it is used instead of searching,
 * and an error is thrown when it doesn't exist (so that a typo isn't silently replaced by another copy).
 */
export async function findBibleMultiConverterJar(
    providedPath?: string
): Promise<string | null> {
    const logger = log.getLogger();
    //Use provided path
    if (providedPath) {
        if (!existsSync(providedPath)) {
            throw new Error(
                `BibleMultiConverter.jar was not found at the given path: ${path.resolve(providedPath)}`
            );
        }
        return providedPath;
    }

    // Check common locations for standalone JAR file
    const commonPaths = [
        './BibleMultiConverter.jar',
        './tools/BibleMultiConverter.jar',
        '../BibleMultiConverter.jar',
        '../../BibleMultiConverter.jar',
        'BibleMultiConverter.jar',
    ];

    // Check common locations for JAR file inside BibleMultiConverter folder
    const folderPaths = [
        './BibleMultiConverter/BibleMultiConverter.jar',
        './tools/BibleMultiConverter/BibleMultiConverter.jar',
        '../BibleMultiConverter/BibleMultiConverter.jar',
        '../../BibleMultiConverter/BibleMultiConverter.jar',
    ];

    // Combine all paths to check
    const allPaths = [...commonPaths, ...folderPaths];

    for (const jarPath of allPaths) {
        if (existsSync(jarPath)) {
            logger.log(`Found BibleMultiConverter.jar at: ${jarPath}`);
            return jarPath;
        }
    }

    return null;
}

/**
 * Prompts user for BibleMultiConverter.jar location
 */
export async function promptForBibleMultiConverter(): Promise<string | null> {
    const logger = log.getLogger();
    logger.log('BibleMultiConverter.jar not found in common locations.');

    const hasConverter = await confirm({
        message: 'Do you have BibleMultiConverter.jar available?',
    });

    if (!hasConverter) {
        logger.log(
            'Please download BibleMultiConverter.jar from: https://github.com/schierlm/BibleMultiConverter/releases'
        );
        return null;
    }

    const jarPath = await input({
        message: 'Enter the full path to BibleMultiConverter.jar:',
        validate: (input: string) => {
            if (!existsSync(input)) {
                return 'File not found. Please enter a valid path.';
            }
            if (!input.endsWith('.jar')) {
                return 'Please provide a .jar file.';
            }
            return true;
        },
    });

    return jarPath;
}

/**
 * The version of the USFM preprocessing that convertUsfmToUsx3() does.
 * Increase this when preprocessUsfm() changes so that fetchers that skip unchanged sources
 * (e.g. fetchBsbTranslation()) convert them again.
 */
export const USFM_PREPROCESSING_VERSION = 3;

/**
 * Determines whether a source that was converted to USX3 with the given preprocessing version needs to be converted again,
 * because it was converted before the current USFM preprocessing (or wasn't converted at all).
 * @param version The preprocessing version that the source was converted with. Null or undefined if it wasn't converted.
 */
export function isUsfmPreprocessingOutdated(
    version: number | null | undefined
): boolean {
    return version !== USFM_PREPROCESSING_VERSION;
}

/**
 * Matches a USFM 3 reference (`\\ref TEXT|TARGET\\ref*`), including the nested form (`\\+ref ...\\+ref*`).
 * Group 1 is the "+" of a nested marker, group 2 is the display text, and group 3 is the optional link target
 * (e.g. `PSA 91:11-12` or `loc="PSA 91:11-12"`).
 */
const USFM_REF_REGEX =
    /\\(\+?)ref\s((?:(?!\\\+?ref\*)[^|])*?)(?:\|((?:(?!\\\+?ref\*)[\s\S])*?))?\\\1ref\*/g;

/**
 * Matches a bracketed group of closing quotation marks (e.g. `[’’]` or `[”]`) at the end of a chapter.
 *
 * The group may only be followed by whitespace, closing character markers (e.g. `\\wj*`) and paragraph markers
 * without text (e.g. `\\p` or `\\b`) before the next chapter (`\\c`) or the end of the file.
 * Whitespace before the group is matched too, so that it is removed along with it.
 */
const CHAPTER_END_IMPLIED_QUOTES_REGEX =
    /[ \t\u00a0]*\[[’”'"\u2009\u200a\u202f ]*[’”'"][’”'"\u2009\u200a\u202f ]*\](?=(?:\s|\\\+?[a-z]+\d*\*|\\(?:p|m|nb|b|q\d*|pi\d*|mi|li\d*|pmo)(?![a-z0-9*]))*(?:\\c\s|$))/g;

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
            index: match.index!,
            length: match[0].length,
            plus: match[1] === '+',
            name: match[2],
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
export function splitCharacterMarkersAtVerses(usfm: string): string {
    const tokens = tokenizeUsfmMarkers(usfm);
    const edits: UsfmEdit[] = [];
    let open: OpenCharacterMarker[] = [];
    let noteDepth = 0;

    for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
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
            isClosedBeforeParagraph(tokens, i, m.name)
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
    while (index > 0 && /\s/.test(usfm[index - 1])) {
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
    name: string
): boolean {
    let noteDepth = 0;
    for (let i = start + 1; i < tokens.length; i++) {
        const token = tokens[i];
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
export function normalizeNestedCharacterMarkers(usfm: string): string {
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
        const token = tokens[i];
        const scope = scopes[scopes.length - 1];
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
                const closingIndex = findNestedClosingMarker(tokens, i, scope);
                if (closingIndex !== null) {
                    nested.add(i);
                    if (!tokens[closingIndex].plus) {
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
        const token = tokens[i];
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
    scope: CharacterScope
): number | null {
    const name = tokens[start].name;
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
        const token = tokens[i];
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
 * The extensions of the files that are treated as USFM by preprocessUsfmDirectory().
 */
const USFM_EXTENSIONS = new Set(['.usfm', '.sfm']);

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
 * @returns The preprocessed USFM content.
 */
export function preprocessUsfm(usfm: string): string {
    return normalizeNestedCharacterMarkers(
        splitCharacterMarkersAtVerses(
            usfm
                .replace(USFM_REF_REGEX, (_match, _plus, text: string) => text)
                .replace(CHAPTER_END_IMPLIED_QUOTES_REGEX, '')
        )
    );
}

/**
 * Copies the files in the given directory to the given output directory and runs preprocessUsfm() on every USFM file.
 * Other files are copied unchanged.
 * @param inputDir The directory that contains the USFM files.
 * @param outputDir The directory that the preprocessed files should be written to.
 * @returns The number of USFM files that were changed.
 */
export async function preprocessUsfmDirectory(
    inputDir: string,
    outputDir: string
): Promise<number> {
    await mkdir(outputDir, { recursive: true });
    let changed = 0;
    for (const entry of await readdir(inputDir, { withFileTypes: true })) {
        if (!entry.isFile()) {
            continue;
        }
        const inputPath = path.join(inputDir, entry.name);
        const outputPath = path.join(outputDir, entry.name);
        const content = await readFile(inputPath);
        if (USFM_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
            const text = content.toString('utf-8');
            const processed = preprocessUsfm(text);
            if (processed !== text) {
                changed += 1;
                await writeFile(outputPath, processed, 'utf-8');
                continue;
            }
        }
        await writeFile(outputPath, content);
    }
    return changed;
}

const JAVA_MEMORY_SIZE_REGEX = /^([1-9]\d*)([kmgt])?$/i;

/**
 * Checks that the given value is a memory size that Java's -Xmx option accepts
 * (a number of bytes, optionally followed by k, m, g or t, e.g. "512m" or "2g").
 * @param value The memory size.
 * @returns The memory size, without surrounding whitespace.
 * @throws If the value isn't a valid memory size.
 */
export function parseJavaMemorySize(value: string): string {
    const trimmed = value.trim();
    if (!JAVA_MEMORY_SIZE_REGEX.test(trimmed)) {
        throw new Error(
            `Invalid Java memory size "${value}". Use a number of bytes, optionally followed by k, m, g or t (e.g. 512m or 2g).`
        );
    }
    return trimmed;
}

/**
 * The options for convertUsfmToUsx3().
 */
export interface ConvertUsfmToUsx3Options {
    /**
     * The maximum heap size of the BibleMultiConverter Java process, passed to Java as -Xmx (e.g. "512m" or "2g").
     * Defaults to Java's own default.
     */
    javaMaxMemory?: string;
}

/**
 * Gets the arguments that run BibleMultiConverter to convert the USFM files in the given directory to USX3.
 * @param inputDir The directory that contains the USFM files.
 * @param outputDir The directory that the USX3 files should be written to.
 * @param jarPath The path to BibleMultiConverter.jar.
 * @param options The options.
 */
export function getBibleMultiConverterArgs(
    inputDir: string,
    outputDir: string,
    jarPath: string,
    options: ConvertUsfmToUsx3Options = {}
): string[] {
    return [
        ...(options.javaMaxMemory
            ? [`-Xmx${parseJavaMemorySize(options.javaMaxMemory)}`]
            : []),
        '-jar',
        jarPath,
        'ParatextConverter',
        'USFM',
        inputDir,
        'USX3',
        outputDir,
        '*.usx',
    ];
}

/**
 * Converts USFM directory to USX3 using BibleMultiConverter.
 * The USFM files are first preprocessed with preprocessUsfm() in a temporary directory, so the input directory is not modified.
 */
export async function convertUsfmToUsx3(
    inputDir: string,
    outputDir: string,
    jarPath: string,
    options: ConvertUsfmToUsx3Options = {}
): Promise<boolean> {
    const logger = log.getLogger();
    let preprocessedDir: string | null = null;
    try {
        logger.log(`Converting USFM files from ${inputDir} to USX3 format...`);

        preprocessedDir = await mkdtemp(
            path.join(tmpdir(), 'bible-api-usfm-preprocessed-')
        );
        const changed = await preprocessUsfmDirectory(
            inputDir,
            preprocessedDir
        );
        if (changed > 0) {
            logger.log(`Preprocessed ${changed} USFM files before conversion.`);
        }

        // Handle overwrite logic for output directory
        // if (overwrite && existsSync(outputDir)) {
        //     logger.log(`Overwriting existing USX3 directory: ${outputDir}`);
        //     const { rm } = await import('node:fs/promises');
        //     await rm(outputDir, { recursive: true, force: true });
        // }

        await mkdir(outputDir, { recursive: true });

        // Run BibleMultiConverter
        const args = getBibleMultiConverterArgs(
            preprocessedDir,
            outputDir,
            jarPath,
            options
        );

        logger.log(`Running: java ${args.join(' ')}`);

        const { stdout, stderr } = await execFile('java', args);

        if (stdout) logger.log('Conversion output:', stdout);
        if (stderr) logger.log('Conversion warnings:', stderr);

        // Verify conversion worked
        const files = await readdir(outputDir);
        const usxFiles = files.filter((f) => f.endsWith('.usx'));

        if (usxFiles.length > 0) {
            logger.log(
                `Successfully converted to ${usxFiles.length} USX3 files`
            );
            return true;
        } else {
            logger.log('No USX3 files were created');
            return false;
        }
    } catch (error: any) {
        logger.error('Conversion failed:', error.message);
        return false;
    } finally {
        if (preprocessedDir) {
            await rm(preprocessedDir, { recursive: true, force: true });
        }
    }
}

/**
 * Instructions for manual USFM to USX3 conversion using BibleMultiConverter
 */
export const CONVERSION_INSTRUCTIONS = {
    downloadUrl: 'https://github.com/schierlm/BibleMultiConverter/releases',
    javaRequirement: 'Java 8 or higher required',

    getConversionCommand: (
        inputDir: string,
        outputDir: string,
        filenamePattern: string = '*.usx'
    ) => {
        return `java -jar BibleMultiConverter.jar ParatextConverter USFM "${inputDir}" USX3 "${outputDir}" "${filenamePattern}"`;
    },

    examples: {
        windows:
            'java -jar BibleMultiConverter.jar ParatextConverter USFM "C:\\input\\usfm" USX3 "C:\\output\\usx3" "*.usx"',
        unix: 'java -jar BibleMultiConverter.jar ParatextConverter USFM "/path/to/input/usfm" USX3 "/path/to/output/usx3" "*.usx"',
    },
};

/**
 * Prints conversion instructions for the user
 */
export function printConversionInstructions(): void {
    const logger = log.getLogger();
    logger.log('\n=== MANUAL CONVERSION REQUIRED ===');
    logger.log('Automatic conversion is not available.');
    logger.log('');
    logger.log('To enable automatic conversion, please:');
    logger.log('1. Download BibleMultiConverter.zip from:');
    logger.log(`   ${CONVERSION_INSTRUCTIONS.downloadUrl}`);
    logger.log('');
    logger.log('2. Extract the zip file to one of these locations:');
    logger.log('   • Current directory (./BibleMultiConverter/)');
    logger.log('   • Tools subdirectory (./tools/BibleMultiConverter/)');
    logger.log('   • Parent directory (../BibleMultiConverter/)');
    logger.log(
        '   • Or extract anywhere and provide the JAR path when prompted'
    );
    logger.log('');
    logger.log('3. Ensure Java 8+ is installed');
    logger.log('');
    logger.log('4. Re-run this command with the --convertToUsx3 option');
    logger.log('');
    logger.log('==========================================\n');
}
