// Bible passages for the content library: reading the ones people type
// ("John 3:16-18; Psalm 23"), finding the ones a title names ("Romans 8 |
// Sunday Sermon", "Gospel of Mark - Chapter 1"), checking they're real, and
// writing them back out. Only static data is used, so this runs anywhere.

import { BOOK_CHAPTER_VERSE_COUNTS } from './verse-counts.js';

/** A passage, by USFM book id. Absent verses mean whole chapters. */
export interface Passage {
    book: string;
    chapter: number;
    endChapter?: number;
    verse?: number;
    endVerse?: number;
}

/**
 * Each book's English name, then other names and abbreviations people use.
 * Numbered books ("1 Samuel") list their names without the number; the
 * number's spellings (1, 1st, I, First) are added for them.
 */
const BOOKS: readonly [id: string, name: string, ...aliases: string[]][] = [
    ['GEN', 'Genesis', 'Gen', 'Gn', 'Ge'],
    ['EXO', 'Exodus', 'Exod', 'Exo', 'Ex'],
    ['LEV', 'Leviticus', 'Lev', 'Lv', 'Le'],
    ['NUM', 'Numbers', 'Num', 'Nm', 'Nu'],
    ['DEU', 'Deuteronomy', 'Deut', 'Deu', 'Dt'],
    ['JOS', 'Joshua', 'Josh', 'Jos'],
    ['JDG', 'Judges', 'Judg', 'Jdg', 'Jg'],
    ['RUT', 'Ruth', 'Rth', 'Ru'],
    ['1SA', '1 Samuel', 'Samuel', 'Sam', 'Sa', 'Sm'],
    ['2SA', '2 Samuel', 'Samuel', 'Sam', 'Sa', 'Sm'],
    ['1KI', '1 Kings', 'Kings', 'Kgs', 'Ki', 'Kin'],
    ['2KI', '2 Kings', 'Kings', 'Kgs', 'Ki', 'Kin'],
    ['1CH', '1 Chronicles', 'Chronicles', 'Chron', 'Chr', 'Ch'],
    ['2CH', '2 Chronicles', 'Chronicles', 'Chron', 'Chr', 'Ch'],
    ['EZR', 'Ezra', 'Ezr'],
    ['NEH', 'Nehemiah', 'Neh', 'Ne'],
    ['EST', 'Esther', 'Esth', 'Est', 'Es'],
    ['JOB', 'Job', 'Jb'],
    ['PSA', 'Psalms', 'Psalm', 'Ps', 'Psa', 'Pss', 'Psm'],
    ['PRO', 'Proverbs', 'Prov', 'Pro', 'Prv', 'Pr'],
    ['ECC', 'Ecclesiastes', 'Eccl', 'Eccles', 'Ecc', 'Qoheleth'],
    [
        'SNG',
        'Song of Solomon',
        'Song of Songs',
        'Song of Sol',
        'Song',
        'Songs',
        'SoS',
        'Canticles',
    ],
    ['ISA', 'Isaiah', 'Isa', 'Is'],
    ['JER', 'Jeremiah', 'Jer', 'Je'],
    ['LAM', 'Lamentations', 'Lam', 'La'],
    ['EZK', 'Ezekiel', 'Ezek', 'Eze', 'Ezk'],
    ['DAN', 'Daniel', 'Dan', 'Da', 'Dn'],
    ['HOS', 'Hosea', 'Hos', 'Ho'],
    ['JOL', 'Joel', 'Jl'],
    ['AMO', 'Amos', 'Amo', 'Am'],
    ['OBA', 'Obadiah', 'Obad', 'Oba', 'Ob'],
    ['JON', 'Jonah', 'Jon', 'Jnh'],
    ['MIC', 'Micah', 'Mic', 'Mc'],
    ['NAM', 'Nahum', 'Nah', 'Na'],
    ['HAB', 'Habakkuk', 'Hab', 'Hb'],
    ['ZEP', 'Zephaniah', 'Zeph', 'Zep', 'Zp'],
    ['HAG', 'Haggai', 'Hag', 'Hg'],
    ['ZEC', 'Zechariah', 'Zech', 'Zec', 'Zc'],
    ['MAL', 'Malachi', 'Mal', 'Ml'],
    ['MAT', 'Matthew', 'Matt', 'Mat', 'Mt'],
    ['MRK', 'Mark', 'Mrk', 'Mk'],
    ['LUK', 'Luke', 'Luk', 'Lk'],
    ['JHN', 'John', 'Jhn', 'Jn', 'Joh'],
    ['ACT', 'Acts', 'Act', 'Ac'],
    ['ROM', 'Romans', 'Rom', 'Ro', 'Rm'],
    ['1CO', '1 Corinthians', 'Corinthians', 'Cor', 'Co'],
    ['2CO', '2 Corinthians', 'Corinthians', 'Cor', 'Co'],
    ['GAL', 'Galatians', 'Gal', 'Ga'],
    ['EPH', 'Ephesians', 'Eph', 'Ephes'],
    ['PHP', 'Philippians', 'Phil', 'Php', 'Pp'],
    ['COL', 'Colossians', 'Col'],
    ['1TH', '1 Thessalonians', 'Thessalonians', 'Thess', 'Thes', 'Th'],
    ['2TH', '2 Thessalonians', 'Thessalonians', 'Thess', 'Thes', 'Th'],
    ['1TI', '1 Timothy', 'Timothy', 'Tim', 'Ti'],
    ['2TI', '2 Timothy', 'Timothy', 'Tim', 'Ti'],
    ['TIT', 'Titus', 'Tit'],
    ['PHM', 'Philemon', 'Philem', 'Phm', 'Phlm'],
    ['HEB', 'Hebrews', 'Heb'],
    ['JAS', 'James', 'Jas', 'Jm'],
    ['1PE', '1 Peter', 'Peter', 'Pet', 'Pe', 'Pt'],
    ['2PE', '2 Peter', 'Peter', 'Pet', 'Pe', 'Pt'],
    ['1JN', '1 John', 'John', 'Jn', 'Jhn', 'Jo'],
    ['2JN', '2 John', 'John', 'Jn', 'Jhn', 'Jo'],
    ['3JN', '3 John', 'John', 'Jn', 'Jhn', 'Jo'],
    ['JUD', 'Jude', 'Jud', 'Jd'],
    ['REV', 'Revelation', 'Revelations', 'Rev', 'Re', 'Rv'],
];

const NUMBER_SPELLINGS: Record<string, string[]> = {
    '1': ['1', '1st', 'i', 'first'],
    '2': ['2', '2nd', 'ii', 'second'],
    '3': ['3', '3rd', 'iii', 'third'],
};

/** Lowercase letters and digits only: "1 John" and "1-john" both read "1john". */
function squash(text: string): string {
    return text.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
}

const BOOK_NAMES = new Map<string, string>(
    BOOKS.map(([id, name]) => [id, name])
);

/** Every name a book goes by, with the number spelled each way for numbered books. */
function namesOf(entry: (typeof BOOKS)[number]): string[] {
    const [, name, ...aliases] = entry;
    const numbered = /^([1-3]) (.+)$/.exec(name);
    if (!numbered) return [name, ...aliases];
    const words = [numbered[2]!, ...aliases];
    return NUMBER_SPELLINGS[numbered[1]!]!.flatMap((n) =>
        words.map((word) => `${n} ${word}`)
    );
}

/** Squashed name or id -> book id, for reading a typed passage. */
const BOOK_LOOKUP: ReadonlyMap<string, string> = (() => {
    const map = new Map<string, string>();
    for (const entry of BOOKS) {
        map.set(squash(entry[0]), entry[0]);
        for (const name of namesOf(entry)) {
            map.set(squash(name), entry[0]);
        }
    }
    return map;
})();

/** The book's USFM id from a name, abbreviation or id, or null. */
export function findBookId(name: string): string | null {
    return BOOK_LOOKUP.get(squash(name.replace(/^the\s+/i, ''))) ?? null;
}

export function bookName(id: string): string {
    return BOOK_NAMES.get(id) ?? id;
}

export function getBookChapterCount(book: string): number | undefined {
    return BOOK_CHAPTER_VERSE_COUNTS[book]?.length;
}

export function getChapterVerseCount(
    book: string,
    chapter: number
): number | undefined {
    const chapters = BOOK_CHAPTER_VERSE_COUNTS[book];
    if (!chapters || chapter < 1 || chapter > chapters.length) return undefined;
    return chapters[chapter - 1];
}

/** Whether every chapter and verse of the passage exists. */
export function isPassageInBounds(passage: Passage): boolean {
    const { book, chapter, verse, endVerse } = passage;
    const endChapter = passage.endChapter ?? chapter;
    const chapters = getBookChapterCount(book);
    if (chapters === undefined) return false;
    if (chapter < 1 || endChapter < chapter || endChapter > chapters) {
        return false;
    }
    if (verse !== undefined) {
        const max = getChapterVerseCount(book, chapter)!;
        if (verse < 1 || verse > max) return false;
    }
    if (endVerse !== undefined) {
        const max = getChapterVerseCount(book, endChapter)!;
        if (endVerse < 1 || endVerse > max) return false;
        if (endChapter === chapter && verse !== undefined && endVerse < verse) {
            return false;
        }
    }
    return true;
}

/**
 * The passage numbers after a book's name mean: "3" chapter 3, "3:16"
 * one verse, "3:16-18" verses, "3-4" chapters, "1:13-2:4" a range across
 * chapters. In a book with one chapter, a lone number is a verse ("Jude 3").
 */
function toPassage(
    book: string,
    chapterText: string,
    verseText: string | undefined,
    rangeText: string | undefined,
    rangeVerseText: string | undefined
): Passage | null {
    let chapter = Number(chapterText);
    let verse = verseText !== undefined ? Number(verseText) : undefined;
    let endChapter: number | undefined;
    let endVerse: number | undefined;
    const range = rangeText !== undefined ? Number(rangeText) : undefined;
    const rangeVerse =
        rangeVerseText !== undefined ? Number(rangeVerseText) : undefined;
    if (
        getBookChapterCount(book) === 1 &&
        verse === undefined &&
        rangeVerse === undefined &&
        (chapter > 1 || range !== undefined)
    ) {
        verse = chapter;
        chapter = 1;
        endVerse = range;
    } else if (range !== undefined && rangeVerse !== undefined) {
        endChapter = range;
        endVerse = rangeVerse;
    } else if (range !== undefined) {
        if (verse !== undefined) endVerse = range;
        else endChapter = range;
    }
    const passage: Passage = {
        book,
        chapter,
        ...(endChapter !== undefined && endChapter !== chapter
            ? { endChapter }
            : {}),
        ...(verse !== undefined ? { verse } : {}),
        ...(endVerse !== undefined && endVerse !== verse ? { endVerse } : {}),
    };
    return isPassageInBounds(passage) ? passage : null;
}

const PASSAGE_NUMBERS =
    '(\\d{1,3})(?:\\s*[:.]\\s*(\\d{1,3}))?(?:\\s*[-–—]\\s*(\\d{1,3})(?:\\s*[:.]\\s*(\\d{1,3}))?)?';
const TYPED_PASSAGE = new RegExp(`^(.*?[\\p{L}.])\\s*${PASSAGE_NUMBERS}$`, 'u');

/**
 * Reads one typed passage: "John 3:16", "1 Cor 13", "Acts 1:13-2:4",
 * "JHN 3:16-18", or a whole book ("Ruth"). Null when it isn't a real one.
 */
export function parsePassage(text: string): Passage | null {
    const trimmed = text.trim().replace(/\s+/g, ' ');
    const match = TYPED_PASSAGE.exec(trimmed);
    if (match) {
        const book = findBookId(match[1]!.replace(/\.$/, ''));
        if (book) {
            return toPassage(book, match[2]!, match[3], match[4], match[5]);
        }
    }
    const wholeBook = findBookId(trimmed);
    if (wholeBook) {
        const chapters = getBookChapterCount(wholeBook)!;
        return chapters > 1
            ? { book: wholeBook, chapter: 1, endChapter: chapters }
            : { book: wholeBook, chapter: 1 };
    }
    return null;
}

/** Reads passages separated by `;` or new lines, handing back what isn't one. */
export function parsePassages(texts: string | readonly string[]): {
    passages: Passage[];
    unrecognized: string[];
} {
    const passages: Passage[] = [];
    const unrecognized: string[] = [];
    for (const text of typeof texts === 'string' ? [texts] : texts) {
        for (const part of text.split(/[;\n]/)) {
            const typed = part.trim();
            if (!typed) continue;
            const passage = parsePassage(typed);
            if (passage) passages.push(passage);
            else unrecognized.push(typed);
        }
    }
    return { passages, unrecognized };
}

/** A passage as people write it: "John 3:16-18", "1 John 2", "Acts 1:13-2:4". */
export function formatPassage(passage: Passage): string {
    const { book, chapter, endChapter, verse, endVerse } = passage;
    // One psalm is "Psalm 23"; several are "Psalms 120-134".
    const name =
        book === 'PSA' && (endChapter === undefined || endChapter === chapter)
            ? 'Psalm'
            : bookName(book);
    let text = `${name} ${chapter}`;
    if (verse !== undefined) text += `:${verse}`;
    if (endChapter !== undefined && endChapter !== chapter) {
        text += `-${endChapter}`;
        if (endVerse !== undefined) text += `:${endVerse}`;
    } else if (endVerse !== undefined && endVerse !== verse) {
        text += `-${endVerse}`;
    }
    return text;
}

export function passageKey(passage: Passage): string {
    return [
        passage.book,
        passage.chapter,
        passage.endChapter ?? '',
        passage.verse ?? '',
        passage.endVerse ?? '',
    ].join('|');
}

// --- Finding passages in text ---

function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Names too much like ordinary words to trust in running text ("Is 5",
 * "Song 3"); they're still read when someone types a passage.
 */
function isRiskyInText(name: string): boolean {
    if (
        /^\S+ \S/.test(name) &&
        /^(?:[1-3]|[1-3](?:st|nd|rd)|i{1,3}|first|second|third) /i.test(name)
    ) {
        return false;
    }
    return name.length <= 2 || RISKY_NAMES.has(name.toLowerCase());
}

const RISKY_NAMES = new Set(['song', 'songs', 'act', 'jon', 'pro', 'sos']);

const TEXT_NAMES: ReadonlyMap<string, string> = (() => {
    const map = new Map<string, string>();
    for (const entry of BOOKS) {
        for (const name of namesOf(entry)) {
            if (!isRiskyInText(name)) map.set(squash(name), entry[0]);
        }
    }
    return map;
})();

const TEXT_PASSAGE = (() => {
    const names = [
        ...new Set(
            BOOKS.flatMap((entry) =>
                namesOf(entry).filter((n) => !isRiskyInText(n))
            )
        ),
    ]
        .sort((a, b) => b.length - a.length)
        .map((name) => name.split(' ').map(escapeRegExp).join('[\\s-]*'));
    return new RegExp(
        `(?<![\\p{L}\\p{N}])(${names.join('|')})\\.?\\s*${PASSAGE_NUMBERS}(?![\\p{L}\\p{N}]|[:.]\\d)`,
        'giu'
    );
})();

/**
 * Every distinct passage `text` names outright ("Romans 8:28", "1 Cor
 * 13"), in the order they first appear.
 */
export function findPassagesInText(text: string): Passage[] {
    const found = new Map<string, Passage>();
    for (const match of text.matchAll(TEXT_PASSAGE)) {
        const name = match[1]!;
        const book = TEXT_NAMES.get(squash(name));
        // Abbreviations only count capitalized: "Gen 1", not "gen 1".
        if (
            !book ||
            (!FULL_BOOK_NAMES.has(squash(name)) && !/^[\p{Lu}\d]/u.test(name))
        ) {
            continue;
        }
        const passage = toPassage(
            book,
            match[2]!,
            match[3],
            match[4],
            match[5]
        );
        if (passage && !found.has(passageKey(passage))) {
            found.set(passageKey(passage), passage);
        }
    }
    return [...found.values()];
}

// --- Chapters written out in words ---
// Ported from Seed Bible's app (customContent/chapterPhrases.ts): how video
// series name their episodes, "Gospel of Mark - Chapter 1", "Acts, Chapters
// 3 & 4", "Chapter 5:1-20".

/**
 * Books by their full names only: abbreviations are ordinary words too
 * often to be trusted when there's no chapter number right after them.
 */
const FULL_BOOK_NAMES: ReadonlyMap<string, string> = (() => {
    const map = new Map<string, string>();
    for (const entry of BOOKS) {
        const [id, name] = entry;
        const numbered = /^([1-3]) (.+)$/.exec(name);
        const words = numbered ? [numbered[2]!] : [name];
        if (id === 'PSA') words.push('Psalm');
        if (id === 'SNG') words.push('Song of Songs');
        if (id === 'REV') words.push('Revelations');
        for (const word of words) {
            if (numbered) {
                for (const n of NUMBER_SPELLINGS[numbered[1]!]!) {
                    map.set(squash(`${n} ${word}`), id);
                }
            } else {
                map.set(squash(word), id);
            }
        }
    }
    return map;
})();

const MAX_NAME_WORDS = 3;
const NAME_GAP = /^(?:\s+|-)$/;

interface BookMention {
    book: string;
    start: number;
    end: number;
}

function findBookMentions(text: string): BookMention[] {
    const words = [...text.matchAll(/[\p{L}\p{N}]+/gu)];
    const mentions: BookMention[] = [];
    for (let i = 0; i < words.length; i++) {
        for (
            let count = Math.min(MAX_NAME_WORDS, words.length - i);
            count > 0;
            count--
        ) {
            const span = words.slice(i, i + count);
            // A name's words are only split by spaces, or the hyphen in
            // "1-john": "Episode 1 - John" is John, not 1 John.
            const joined = span.every(
                (word, k) =>
                    k === 0 ||
                    NAME_GAP.test(
                        text.slice(
                            span[k - 1]!.index! + span[k - 1]![0].length,
                            word.index
                        )
                    )
            );
            const book =
                joined &&
                FULL_BOOK_NAMES.get(squash(span.map((w) => w[0]).join('')));
            if (book) {
                const last = span[span.length - 1]!;
                mentions.push({
                    book,
                    start: span[0]!.index!,
                    end: last.index! + last[0].length,
                });
                i += count - 1;
                break;
            }
        }
    }
    return mentions;
}

/**
 * "Chapter 3", "Ch. 3", "Chapters 3-4", "Chapters 3 & 4", "Chapter 5:1-20",
 * in a few languages. A range dash must be tight ("3-4"), since a spaced
 * dash usually separates a title's parts ("Chapter 1 - 2 Corinthians").
 */
const CHAPTER_PHRASE =
    /(?<![\p{L}\p{N}])(?:chapters?|chap\.?|ch\.?|cap[ií]tulos?|chapitres?|kapitel)\s*(\d{1,3})(?:[:.](\d{1,3})(?:[-–—](\d{1,3}))?|(?:[-–—]|\s+(?:to|and|&|y|et|und)\s+)(\d{1,3}))?(?![\p{L}\p{N}])/giu;

const BOOK_THEN_PHRASE = /^[\s\p{P}\p{S}]*$/u;
const PHRASE_THEN_BOOK =
    /^[\s\p{P}\p{S}]*(?:of\s+(?:the\s+)?(?:(?:gospel|book|letter|epistle)\s+(?:of|to)\s+(?:the\s+)?)?)?$/iu;
/** "of" and a name right after a phrase: "Chapter 3 of Mere Christianity". */
const PHRASE_OF_WORK = /^\s+of\s+\p{L}/iu;

function adjacentBooks(
    text: string,
    mentions: readonly BookMention[],
    start: number,
    end: number
): { before: string | null; after: string | null } {
    const before = mentions.filter((m) => m.end <= start).at(-1);
    const after = mentions.find((m) => m.start >= end);
    return {
        before:
            before && BOOK_THEN_PHRASE.test(text.slice(before.end, start))
                ? before.book
                : null,
        after:
            after && PHRASE_THEN_BOOK.test(text.slice(end, after.start))
                ? after.book
                : null,
    };
}

/** The one book `text` names in full, or null when it names none or several. */
export function singleBookNamed(text: string): string | null {
    const named = new Set(findBookMentions(text).map((m) => m.book));
    return named.size === 1 ? [...named][0]! : null;
}

/**
 * The passages `text` names as chapter phrases. Each phrase takes the book
 * named right next to it; with none there, `fallbackBook` (say, the one a
 * playlist's title names).
 */
export function findChapterPhrasePassages(
    text: string,
    fallbackBook?: string | null
): Passage[] {
    const mentions = findBookMentions(text);
    const passages: Passage[] = [];
    for (const match of text.matchAll(CHAPTER_PHRASE)) {
        const end = match.index! + match[0].length;
        const adjacent = adjacentBooks(text, mentions, match.index!, end);
        if (!adjacent.after && PHRASE_OF_WORK.test(text.slice(end))) {
            continue;
        }
        const book = adjacent.before ?? adjacent.after ?? fallbackBook;
        if (!book) continue;
        const chapter = Number(match[1]);
        const verse = match[2] ? Number(match[2]) : undefined;
        const endVerse = match[3] ? Number(match[3]) : undefined;
        const endChapter =
            match[4] && Number(match[4]) > chapter
                ? Number(match[4])
                : undefined;
        const passage: Passage = {
            book,
            chapter,
            ...(endChapter !== undefined ? { endChapter } : {}),
            ...(verse !== undefined ? { verse } : {}),
            ...(endVerse !== undefined ? { endVerse } : {}),
        };
        if (
            isPassageInBounds(passage) &&
            !passages.some((p) => passageKey(p) === passageKey(passage))
        ) {
            passages.push(passage);
        }
    }
    return passages;
}

/**
 * The passages a video's title names, the way a playlist's are read:
 * chapter phrases first (taking the playlist's book when the title names
 * none), then ordinary references.
 */
export function findTitlePassages(
    title: string,
    fallbackBook?: string | null
): Passage[] {
    const passages = findChapterPhrasePassages(title, fallbackBook);
    const taken = new Set(passages.map(passageKey));
    for (const passage of findPassagesInText(title)) {
        if (!taken.has(passageKey(passage))) {
            taken.add(passageKey(passage));
            passages.push(passage);
        }
    }
    return passages;
}
