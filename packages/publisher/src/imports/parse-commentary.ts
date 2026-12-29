import { bookChapterCountMap } from '@helloao/tools/generation/book-order.js';
import {
    generateDataset,
    type DatasetCommentary,
    type DatasetCommentaryBook,
    type DatasetCommentaryProfile,
} from '@helloao/tools/generation/dataset.js';
import { getLogger, setLogger } from '@helloao/tools/log.js';
import { prepareDatasetForPublishing } from '@helloao/tools/publishing/dataset.js';
import { createHash } from 'node:crypto';
import { checkXml } from './check-xml.js';
import { toCommentary } from './content-hash.js';
import { DOMParser } from './linkedom.js';
import { findLocation } from './locations.js';
import type { CommentaryMetadata } from './metadata.js';
import { MAX_CHAPTERS, summarizeNumbers } from './parse-source.js';
import { Issues, MAX_ISSUES_PER_FILE, type FileResult } from './report.js';

// Each file of a commentary is parsed on its own, like the ones of translations. But a book can be in several files:
// Tyndale has the introductions, the notes and the profiles in one file each. So they are put together afterwards.

export type CommentaryFileType =
    'commentary/csv' | 'commentary/tyndale-xml' | 'commentary/sword';

export interface ParsedCommentary {
    books: DatasetCommentaryBook[];
    profiles: DatasetCommentaryProfile[];
}

const hashHex = (text: string) =>
    createHash('sha256').update(text).digest('hex');

/** Profiles are files of the API, so their IDs must not lead anywhere else. */
const PROFILE_ID = /^[\p{L}\p{N}][\p{L}\p{N}_-]*$/u;

/** Parses one file the way that the CLI does, and checks what came out. Never throws because of the contents. */
export function parseCommentaryFile(
    content: string,
    fileType: CommentaryFileType,
    metadata: CommentaryMetadata
): ParsedCommentary & { result: FileResult } {
    const issues = new Issues(MAX_ISSUES_PER_FILE);
    const parsed =
        fileType === 'commentary/tyndale-xml' && !checkXml(content, issues)
            ? { books: [], profiles: [] }
            : parse(content, fileType, metadata, issues);
    for (const { id } of parsed.profiles) {
        if (!PROFILE_ID.test(id)) {
            issues.error({
                code: 'profile_invalid',
                message: `"${id}" can’t be the ID of a profile, because it becomes a part of its address. Use only letters, digits, dashes and underscores for its name`,
            });
        }
    }
    return {
        ...parsed,
        result: {
            books: parsed.books.map((book) => checkBook(book, issues)),
            ...(parsed.profiles.length > 0 && {
                profiles: parsed.profiles.length,
            }),
            issues: issues.toJSON(),
        },
    };
}

/** Runs the parser, and turns what it logs into issues. */
function parse(
    content: string,
    fileType: CommentaryFileType,
    metadata: CommentaryMetadata,
    issues: Issues
): ParsedCommentary {
    const logger = getLogger();
    // Parsing is synchronous, so nothing else can log in the meantime.
    setLogger({
        log: () => undefined,
        warn: (message, ...args) => {
            addWarning(message, args, issues);
        },
        error: (message, error) => {
            issues.error({
                code: 'parse_error',
                ...findLocation(error ?? message, content),
            });
        },
    });
    try {
        const { license, licenseNotice, licenseNotes, ...fields } = metadata;
        const [commentary] = generateDataset(
            [{ name: 'file', content, fileType, metadata: fields }],
            new DOMParser()
        ).commentaries;
        if (!commentary) {
            return { books: [], profiles: [] };
        }
        // A book that is there twice is in the list twice, but it's the same object.
        return prepare(metadata, {
            books: [...new Set(commentary.books)],
            profiles: commentary.profiles,
        });
    } catch (error) {
        issues.error({ code: 'parse_error', ...findLocation(error, content) });
        return { books: [], profiles: [] };
    } finally {
        setLogger(logger);
    }
}

/** Hashes the books, and puts everything in the form and the order that it's published in. */
export function prepare(
    metadata: CommentaryMetadata,
    { books, profiles }: ParsedCommentary
): ParsedCommentary {
    const [prepared] = prepareDatasetForPublishing(
        {
            translations: [],
            commentaries: [{ ...toCommentary(metadata), books, profiles }],
        },
        hashHex
    ).commentaries;
    return prepared as DatasetCommentary;
}

function addWarning(message: string, args: unknown[], issues: Issues) {
    // The messages are from generation/dataset.ts and the parsers. A test makes sure that each one is recognized.
    if (message.includes('Book already exists')) {
        const book = String(args[1]);
        issues.error({ ...DUPLICATE_INTRODUCTION, book });
    } else if (message.includes('Profile already exists')) {
        issues.error(duplicateProfile(String(args[1])));
    } else if (!message.startsWith('[generate]')) {
        const details = args.filter((a) => typeof a === 'string');
        issues.warn({
            code: 'parse_warning',
            message: [message, ...details].join(' '),
        });
    }
    // The others are about languages without a list of book names. The IDs are the names then.
}

const DUPLICATE_INTRODUCTION = {
    code: 'duplicate_introduction',
    message: 'The book has more than one introduction',
} as const;
const duplicateProfile = (id: string) =>
    ({
        code: 'duplicate_profile',
        message: `The profile "${id}" is there more than once`,
    }) as const;

/** Checks what is wrong in one file. Commentaries don't have to have every chapter and verse. */
function checkBook(
    book: DatasetCommentaryBook,
    issues: Issues
): FileResult['books'][number] {
    const { id } = book;
    const expected = bookChapterCountMap.get(id);
    if (book.order < 0 || expected === undefined) {
        issues.error({
            code: 'unknown_book',
            message: `"${id}" is not a known book ID`,
            book: id,
        });
    }
    if (book.chapters.length > MAX_CHAPTERS) {
        issues.error({
            code: 'parse_error',
            message: `The book has ${book.chapters.length} chapters. It can have at most ${MAX_CHAPTERS}`,
            book: id,
        });
    }
    const chapters = new Set<number>();
    for (const { chapter } of book.chapters) {
        const { number } = chapter;
        if (!Number.isInteger(number) || number < 1) {
            issues.error({
                code: 'parse_error',
                message: `"${number}" is not a chapter number`,
                book: id,
            });
        } else if (chapters.has(number)) {
            issues.error({
                code: 'duplicate_chapter',
                message: 'The chapter is in the file more than once',
                book: id,
                chapter: number,
            });
        }
        chapters.add(number);
        warnAboutRepeated(
            chapter.content.map((v) => v.number),
            'These verses are there more than once',
            { book: id, chapter: number },
            issues
        );
    }
    const extra = [...chapters].filter((n) => n > (expected ?? Infinity));
    if (extra.length > 0) {
        issues.warn({
            code: 'extra_chapters',
            message: `The book has ${expected ?? 0} chapters in the Bible, but there are also notes on: ${summarizeNumbers(extra)}`,
            book: id,
        });
    }
    return describeBook(book);
}

export const describeBook = (
    book: DatasetCommentaryBook
): FileResult['books'][number] => ({
    id: book.id,
    name: book.name,
    chapters: book.chapters.length,
    verses: book.chapters.reduce(
        (sum, { chapter }) =>
            sum + new Set(chapter.content.map((v) => v.number)).size,
        0
    ),
    sha256: book.sha256 ?? '',
});

function warnAboutRepeated(
    numbers: readonly number[],
    message: string,
    at: { book: string; chapter: number },
    issues: Issues
) {
    const seen = new Set<number>();
    const repeated = numbers.filter((n) => seen.has(n) || !seen.add(n));
    if (repeated.length > 0) {
        issues.warn({
            code: 'duplicate_verse',
            message: `${message}: ${summarizeNumbers(repeated)}`,
            ...at,
        });
    }
}

/** Puts a book together that is in several files. */
export function mergeBooks(
    parts: readonly DatasetCommentaryBook[],
    issues: Issues
): DatasetCommentaryBook {
    const [first, ...others] = parts;
    if (!first) {
        throw new Error('There is no book');
    }
    const { chapters, ...info } = first;
    const merged = new Map(chapters.map((c) => [c.chapter.number, c]));
    for (const { chapters: added, ...other } of others) {
        for (const field of ['introduction', 'introductionSummary'] as const) {
            const text = other[field];
            if (info[field] && text && info[field] !== text) {
                issues.error({ ...DUPLICATE_INTRODUCTION, book: info.id });
            }
            if (!info[field] && text) {
                info[field] = text;
            }
        }
        for (const { chapter } of added) {
            const existing = merged.get(chapter.number)?.chapter;
            merged.set(chapter.number, {
                chapter: existing
                    ? mergeChapters(existing, chapter, info.id, issues)
                    : chapter,
            });
        }
    }
    return { ...info, chapters: [...merged.values()] };
}

type Chapter = DatasetCommentaryBook['chapters'][number]['chapter'];

function mergeChapters(
    a: Chapter,
    b: Chapter,
    book: string,
    issues: Issues
): Chapter {
    const at = { book, chapter: a.number };
    if (a.introduction && b.introduction && a.introduction !== b.introduction) {
        issues.error({
            ...DUPLICATE_INTRODUCTION,
            message: 'The chapter has more than one introduction',
            ...at,
        });
    }
    const verses = new Map(a.content.map((v) => [v.number, v]));
    const both = b.content.filter((v) => verses.has(v.number));
    if (both.length > 0) {
        issues.warn({
            code: 'duplicate_verse',
            message: `More than one file has notes on these verses, so they have all of them: ${summarizeNumbers(both.map((v) => v.number))}`,
            ...at,
        });
    }
    for (const verse of b.content) {
        const existing = verses.get(verse.number);
        verses.set(
            verse.number,
            existing
                ? {
                      ...existing,
                      content: [...existing.content, ...verse.content],
                  }
                : verse
        );
    }
    const introduction = a.introduction ?? b.introduction;
    return {
        number: a.number,
        content: [...verses.values()].sort((x, y) => x.number - y.number),
        ...(introduction && { introduction }),
    };
}

/** Puts the profiles of all files together. */
export function mergeProfiles(
    parts: readonly DatasetCommentaryProfile[],
    issues: Issues
): DatasetCommentaryProfile[] {
    const merged = new Map<string, DatasetCommentaryProfile>();
    for (const profile of parts) {
        const existing = merged.get(profile.id);
        if (existing && JSON.stringify(existing) !== JSON.stringify(profile)) {
            issues.error(duplicateProfile(profile.id));
        }
        merged.set(profile.id, existing ?? profile);
    }
    return [...merged.values()];
}
