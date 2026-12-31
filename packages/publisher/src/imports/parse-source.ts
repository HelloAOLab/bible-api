import { bookChapterCountMap } from '@helloao/tools/generation/book-order.js';
import {
    generateDataset,
    type DatasetTranslationBook,
} from '@helloao/tools/generation/dataset.js';
import { getLogger, setLogger } from '@helloao/tools/log.js';
import { prepareDatasetForPublishing } from '@helloao/tools/publishing/dataset.js';
import { usfmToUsx } from '@helloao/tools/parser/usfm-to-usx.js';
import { KNOWN_SKIPPED_VERSES } from '@helloao/tools/utils.js';
import { DOMParser, Element, Node } from './linkedom.js';
import { checkXml } from './check-xml.js';
import { findLocation } from './locations.js';
import type { TranslationMetadata } from './metadata.js';
import { Issues, MAX_ISSUES_PER_FILE, type FileResult } from './report.js';

// The USX parser uses these globals. Workers don't have them.
Object.assign(globalThis, { Element, Node });

/** The kinds of files that translations are parsed from. "json" is Codex. */
export type SourceFileType = 'usfm' | 'usx' | 'json';

/** Books that aren't scripture, such as front matter and glossaries. They are common in USFM, and the API has none of them. */
const PERIPHERAL_BOOKS = new Set(
    'FRT INT BAK OTH CNC GLO TDX NDX XXA XXB XXC XXD XXE XXF XXG'.split(' ')
);

/** Parses one source file the way that the CLI does, and checks what came out. Never throws because of the contents. */
export function parseSource(
    content: string,
    fileType: SourceFileType,
    metadata: TranslationMetadata
): { books: DatasetTranslationBook[]; result: FileResult } {
    const issues = new Issues(MAX_ISSUES_PER_FILE);
    let books: DatasetTranslationBook[] = [];
    if (fileType === 'usfm') {
        // generateDataset() would do the same, but the limits for USX have to be checked in between.
        const usx = convertUsfm(content, issues);
        if (usx !== null && checkXml(usx, issues, true)) {
            books = parse(usx, fileType, metadata, issues);
        }
    } else if (fileType === 'json' || checkXml(content, issues)) {
        books = parse(content, fileType, metadata, issues);
    }
    return {
        books,
        result: {
            books: books.map((book) => checkBook(book, fileType, issues)),
            issues: issues.toJSON(),
        },
    };
}

/** Converts USFM to USX. Returns null, and adds an issue, if that isn't possible. */
function convertUsfm(content: string, issues: Issues): string | null {
    try {
        const usx = usfmToUsx(content);
        if (usx === null) {
            issues.error(MISSING_BOOK_ID);
        }
        return usx;
    } catch (error) {
        issues.error({ code: 'parse_error', ...findLocation(error, content) });
        return null;
    }
}

const MISSING_BOOK_ID = {
    code: 'missing_book_id',
    message: 'The file does not say which book it is',
} as const;

/** Hashing millions of chapters takes longer than parsing them. The longest real book has 151. */
export const MAX_CHAPTERS = 1000;

/** Runs the parser, and turns what it logs into issues. It has no other way of saying what went wrong. */
function parse(
    content: string,
    fileType: SourceFileType,
    metadata: TranslationMetadata,
    issues: Issues
): DatasetTranslationBook[] {
    const name = 'file';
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
        const { translations, parseMessages } = generateDataset(
            [
                {
                    name,
                    content,
                    fileType: fileType === 'json' ? 'json' : 'usx',
                    metadata: toInput(metadata),
                },
            ],
            new DOMParser()
        );
        // They are about missing verses. checkBook() reports those for the other formats.
        if (fileType === 'usx') {
            parseMessages?.[name]?.forEach(({ message }) => {
                issues.warn({
                    code: 'parse_warning',
                    ...findLocation(message),
                });
            });
        }
        const endless = translations
            .flatMap((t) => t.books)
            .find((b) => b.chapters.length > MAX_CHAPTERS);
        if (endless) {
            throw new Error(
                `The book has ${endless.chapters.length} chapters. It can have at most ${MAX_CHAPTERS}`
            );
        }
        // Hashes the books too, and puts them in the form that they are published in.
        const prepared = prepareDatasetForPublishing({
            translations,
            commentaries: [],
        });
        return prepared.translations.flatMap(
            (t) => t.books as DatasetTranslationBook[]
        );
    } catch (error) {
        issues.error({ code: 'parse_error', ...findLocation(error, content) });
        return [];
    } finally {
        setLogger(logger);
    }
}

function toInput({ license, licenseNotice, ...metadata }: TranslationMetadata) {
    return {
        ...metadata,
        license: license ?? null,
        licenseNotice: licenseNotice ?? null,
    };
}

function addWarning(message: string, args: unknown[], issues: Issues) {
    // The messages are from generation/dataset.ts. A test makes sure that each one is recognized.
    if (message.includes('does not have a valid book ID')) {
        issues.error(MISSING_BOOK_ID);
    } else if (message.includes('Book does not have an order')) {
        const book = String(args[0]);
        if (PERIPHERAL_BOOKS.has(book)) {
            issues.warn({
                code: 'peripheral_book',
                message: `"${book}" is not scripture, so it is left out`,
                book,
            });
        } else {
            issues.error({
                code: 'unknown_book',
                message: `"${book}" is not a known book ID`,
                book,
            });
        }
    } else if (message.includes('Book does not have a name')) {
        issues.error({
            code: 'missing_book_name',
            message: 'The book does not have a name',
            book: String(args[1]),
        });
    } else if (!message.startsWith('[generate]')) {
        issues.warn({ code: 'parse_warning', ...findLocation(message) });
    }
    // The others are about languages without a list of book names. The names come from the file then.
}

function checkBook(
    book: DatasetTranslationBook,
    fileType: SourceFileType,
    issues: Issues
): FileResult['books'][number] {
    const { id } = book;
    const chapters = new Set<number>();
    let verses = 0;

    for (const { chapter } of book.chapters) {
        const { number } = chapter;
        const at = { book: id, chapter: number };
        if (!Number.isInteger(number) || number < 1) {
            issues.error({
                code: 'parse_error',
                message: `"${number}" is not a chapter number`,
                book: id,
            });
            continue;
        }
        if (chapters.has(number)) {
            issues.error({
                code: 'duplicate_chapter',
                message: `The chapter is in the file more than once`,
                ...at,
            });
        }
        chapters.add(number);

        const numbers = chapter.content.flatMap((c) =>
            c.type === 'verse' ? [c.number] : []
        );
        const unique = new Set(numbers);
        verses += unique.size;
        if (unique.size === 0) {
            issues.warn({
                code: 'empty_chapter',
                message: 'The chapter has no verses',
                ...at,
            });
        }
        if (unique.size < numbers.length) {
            const seen = new Set<number>();
            const repeated = numbers.filter((n) => seen.has(n) || !seen.add(n));
            issues.warn({
                code: 'duplicate_verse',
                message: `These verses are there more than once: ${summarizeNumbers(repeated)}`,
                ...at,
            });
        }
        // The USX parser reports these itself, and knows about verses that were merged.
        if (fileType !== 'usx') {
            const missing = missingNumbers(
                numbers.reduce((a, b) => Math.max(a, b), 0),
                unique
            ).filter((n) => !KNOWN_SKIPPED_VERSES.has(`${id} ${number}:${n}`));
            if (missing.length > 0) {
                issues.warn({
                    code: 'missing_verses',
                    message: `These verses are missing: ${summarizeNumbers(missing)}`,
                    ...at,
                });
            }
        }
    }

    const expected = bookChapterCountMap.get(id) ?? 0;
    const missing = missingNumbers(expected, chapters);
    const extra = [...chapters].filter((n) => n > expected);
    if (chapters.size === 0) {
        issues.error({
            code: 'empty_book',
            message: 'The book has no chapters',
            book: id,
        });
    } else if (missing.length > 0) {
        issues.warn({
            code: 'missing_chapters',
            message: `These chapters are missing: ${summarizeNumbers(missing)}`,
            book: id,
        });
    }
    if (expected > 0 && extra.length > 0) {
        issues.warn({
            code: 'extra_chapters',
            message: `The book usually has ${expected} chapters, but this one also has: ${summarizeNumbers(extra)}`,
            book: id,
        });
    }
    return {
        id,
        name: book.name,
        chapters: chapters.size,
        verses,
        sha256: book.sha256 ?? '',
    };
}

/** The numbers from 1 to `last` that aren't in the set. */
function missingNumbers(last: number, present: ReadonlySet<number>): number[] {
    const missing = [];
    // A typo can make the last number very high.
    for (let n = 1; n <= last && missing.length < 1000; n++) {
        if (!present.has(n)) {
            missing.push(n);
        }
    }
    return missing;
}

export function summarizeNumbers(numbers: readonly number[]): string {
    const shown = numbers.slice(0, 20).join(', ');
    return numbers.length > 20 ? `${shown} and more` : shown;
}
