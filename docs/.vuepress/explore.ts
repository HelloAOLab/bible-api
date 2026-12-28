/**
 * The logic of the translation explorer (components/ExplorePage.vue): finding
 * a translation, and turning a chapter from the API into lines of text.
 */

/** The fields the explorer uses from available_translations.json. */
export interface Translation {
    id: string;
    name: string;
    englishName: string;
    website: string;
    licenseUrl: string;
    language: string;
    /** Missing for the few languages the API has no name for. */
    languageName?: string;
    languageEnglishName?: string;
    textDirection: 'ltr' | 'rtl';
    numberOfBooks: number;
}

/** The fields the explorer uses from a translation's books.json. */
export interface Book {
    id: string;
    name: string;
    commonName: string;
    firstChapterNumber: number;
    lastChapterNumber: number;
}

export interface LanguageGroup {
    language: string;
    name: string;
    /** The language's name for itself, when it differs from `name`. */
    nativeName?: string;
    translations: Translation[];
}

/** The language's English name, or the best the API has. */
export const languageOf = (t: Translation) =>
    t.languageEnglishName || t.languageName || t.language;

/** Lets "espanol" find "Español". */
const fold = (text: string) =>
    text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/**
 * The translations that contain every word of the query in their name,
 * language or ID, grouped by language. Languages that start with the query
 * come first, the rest are in alphabetical order.
 */
export function searchTranslations(
    translations: Translation[],
    query: string
): LanguageGroup[] {
    const search = fold(query).trim();
    const words = search.split(/\s+/);
    const groups = new Map<string, LanguageGroup>();
    for (const t of translations) {
        const text = fold(
            [
                t.id,
                t.name,
                t.englishName,
                t.language,
                t.languageName,
                t.languageEnglishName,
            ].join(' ')
        );
        if (!words.every((word) => text.includes(word))) continue;
        const name = languageOf(t);
        const group = groups.get(t.language) ?? {
            language: t.language,
            name,
            nativeName: t.languageName === name ? undefined : t.languageName,
            translations: [],
        };
        group.translations.push(t);
        groups.set(t.language, group);
    }

    const { compare } = new Intl.Collator('en');
    const starts = (group: LanguageGroup) =>
        [group.name, group.nativeName ?? ''].some((name) =>
            fold(name).startsWith(search)
        );
    for (const group of groups.values()) {
        group.translations.sort((a, b) =>
            compare(a.englishName, b.englishName)
        );
    }
    return [...groups.values()].sort(
        (a, b) =>
            Number(starts(b)) - Number(starts(a)) || compare(a.name, b.name)
    );
}

/**
 * The chapter to open in a translation: the one that is open if the
 * translation has it, else the start of that book, else John 3, else the start
 * of the first book.
 */
export function pickChapter(
    books: Book[],
    current: { book: string; chapter: number }
): { book: string; chapter: number } | undefined {
    const john = { book: 'JHN', chapter: 3 };
    for (const { book: id, chapter } of [current, john]) {
        const book = books.find((b) => b.id === id);
        if (!book) continue;
        const inBook =
            chapter >= book.firstChapterNumber &&
            chapter <= book.lastChapterNumber;
        return {
            book: id,
            chapter: inBook ? chapter : book.firstChapterNumber,
        };
    }
    return (
        books[0] && { book: books[0].id, chapter: books[0].firstChapterNumber }
    );
}

type VersePart =
    | string
    | { text: string; poem?: number; descriptive?: boolean }
    | { heading: string }
    | { lineBreak: true; paragraph?: string }
    | { noteId: number };

/** An item of a chapter's `content`, as described in the API reference. */
export type ChapterItem =
    | { type: 'heading'; content: string[] }
    | { type: 'line_break'; paragraph?: string }
    | { type: 'hebrew_subtitle'; content: VersePart[] }
    | { type: 'verse'; number: number; content: VersePart[] };

export interface Footnote {
    noteId: number;
    text: string;
    reference?: { chapter: number; verse: number };
}

export type LinePart = { text: string } | { verse: number } | { note: number };

export interface Line {
    /** The level of a line of poetry, or 0 for prose. */
    indent: number;
    /** Whether the line is a note about the text, like "A Psalm of David." */
    descriptive: boolean;
    parts: LinePart[];
}

export type Block =
    { type: 'heading'; text: string } | { type: 'paragraph'; lines: Line[] };

const UNSPACED =
    /[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Thai}\p{scx=Lao}\p{scx=Khmer}\p{scx=Myanmar}\p{scx=Tibetan}]/u;

/** Ends with a bracket or quote that is still open. */
const OPENING = /[\p{Ps}¿¡]$|(^|\s)["'“‘«‹„]$/u;

/**
 * Whether two pieces of a verse need a space between them. The API trims the
 * pieces, so this goes by the characters on either side.
 */
function needsSpace(before: string, after: string): boolean {
    const last = before.slice(-1);
    const first = after.slice(0, 1);
    return !(
        /\s/.test(last + first) ||
        OPENING.test(before) ||
        // closing punctuation, the end of a word, or a closing quote
        /^[\p{Pe}\p{M}.,;:!?…،؛؟۔।’]|^["”»›]+(?![\p{L}\p{N}])/u.test(after) ||
        /\p{Pd}/u.test(last + first) ||
        UNSPACED.test(last) ||
        UNSPACED.test(first)
    );
}

/** The last part of a line that is not a footnote marker. */
const lastPart = (parts: LinePart[]) =>
    parts.flatMap((part) => ('note' in part ? [] : [part])).pop();

/**
 * Turns a chapter's content into headings and paragraphs. A paragraph has one
 * line of prose, or a line for each line of poetry. Footnote markers are
 * numbered by the position of their note in `footnotes`.
 */
export function chapterBlocks(
    content: ChapterItem[],
    footnotes: Footnote[]
): Block[] {
    const blocks: Block[] = [];
    // The paragraph and line being filled; undefined when the next piece of
    // text starts a new one.
    let lines: Line[] | undefined;
    let line: Line | undefined;
    // A verse number waits for the line its text goes on.
    let verse: number | undefined;

    const endParagraph = () => {
        lines = line = undefined;
    };
    const addHeading = (text: string) => {
        endParagraph();
        blocks.push({ type: 'heading', text });
    };
    const lineFor = (indent: number, descriptive: boolean): Line => {
        if (
            !line ||
            line.indent !== indent ||
            line.descriptive !== descriptive ||
            (verse !== undefined && indent > 0)
        ) {
            line = { indent, descriptive, parts: [] };
            if (!lines) {
                lines = [];
                blocks.push({ type: 'paragraph', lines });
            }
            lines.push(line);
        }
        if (verse !== undefined) {
            const previous = lastPart(line.parts);
            if (
                previous &&
                !('text' in previous && OPENING.test(previous.text))
            ) {
                line.parts.push({ text: ' ' });
            }
            line.parts.push({ verse });
            verse = undefined;
        }
        return line;
    };
    const addText = (text: string, indent = 0, descriptive = false) => {
        if (!text) return;
        const { parts } = lineFor(indent, descriptive);
        const previous = lastPart(parts);
        const space =
            previous && 'text' in previous && needsSpace(previous.text, text);
        parts.push({ text: space ? ` ${text}` : text });
    };
    const addPart = (part: VersePart, descriptive = false) => {
        if (typeof part === 'string') {
            addText(part, 0, descriptive);
        } else if ('text' in part) {
            addText(part.text, part.poem, descriptive || part.descriptive);
        } else if ('heading' in part) {
            addHeading(part.heading);
        } else if ('lineBreak' in part) {
            if (part.paragraph) endParagraph();
            line = undefined;
        } else if ('noteId' in part) {
            const index = footnotes.findIndex((n) => n.noteId === part.noteId);
            if (index < 0) return;
            const target =
                verse === undefined && line ? line : lineFor(0, false);
            target.parts.push({ note: index + 1 });
        }
    };

    for (const item of content) {
        if (item.type === 'heading') {
            addHeading(item.content.join(' '));
        } else if (item.type === 'line_break') {
            endParagraph();
        } else if (item.type === 'hebrew_subtitle') {
            endParagraph();
            item.content.forEach((part) => addPart(part, true));
            endParagraph();
        } else if (item.type === 'verse') {
            verse = item.number;
            item.content.forEach((part) => addPart(part));
            // A verse this translation leaves out has a number but no text.
            if (verse !== undefined) lineFor(line?.indent ?? 0, false);
        }
    }

    // Text without a level right after poetry, like "Selah", goes with it.
    for (const block of blocks) {
        if (block.type === 'heading') continue;
        block.lines.forEach((line, i) => {
            const hasVerse = line.parts.some((part) => 'verse' in part);
            if (block.lines[i - 1]?.indent && !line.descriptive && !hasVerse) {
                line.indent ||= 1;
            }
        });
    }
    return blocks;
}
