import path from 'node:path';
import { existsSync } from 'node:fs';
import { open, readdir, stat } from 'node:fs/promises';
import { bookOrderMap } from '@helloao/tools/generation/book-order.js';
import { EBibleSource } from './prisma-gen/client.js';
import {
    FetchBibleCatalogEntry,
    isFetchBibleTranslationDir,
} from './fetch-bible.js';
import { getBooksFromText, OpenBibleScanResult } from './open-bible.js';

/**
 * The part of the Bible that a book belongs to.
 */
export type BookGroup = 'OT' | 'NT' | 'DC';

/**
 * The number of books in a complete Old and New Testament.
 */
const COMPLETE_GROUP_SIZE: Record<BookGroup, number | undefined> = {
    OT: 39,
    NT: 27,
    // There is no fixed set of deuterocanonical books
    DC: undefined,
};

const GROUPS: BookGroup[] = ['OT', 'NT', 'DC'];

/**
 * Gets the part of the Bible that the given book (a USFM book ID) belongs to.
 * Returns undefined for IDs that aren't books (e.g. FRT).
 */
export function getBookGroup(book: string): BookGroup | undefined {
    const order = bookOrderMap.get(book.toUpperCase());
    if (order === undefined) return undefined;
    return order <= 39 ? 'OT' : order <= 66 ? 'NT' : 'DC';
}

/**
 * The books of one copy of a translation.
 * The number of books in each part of the Bible is always known, but the books themselves may not be
 * (eBible's catalog only lists how many books each translation has).
 */
export interface CopyBooks {
    OT: number;
    NT: number;
    DC: number;

    /**
     * The (uppercase USFM) IDs of the books, if they are known.
     */
    books?: string[];
}

/**
 * Creates the CopyBooks for a list of books.
 */
export function copyBooksFromList(books: string[]): CopyBooks {
    const result: CopyBooks = {
        OT: 0,
        NT: 0,
        DC: 0,
        books: [],
    };
    for (const book of books) {
        const id = book.toUpperCase();
        const group = getBookGroup(id);
        if (!group || result.books!.includes(id)) continue;
        result[group]++;
        result.books!.push(id);
    }
    result.books!.sort(
        (a, b) => (bookOrderMap.get(a) ?? 999) - (bookOrderMap.get(b) ?? 999)
    );
    return result;
}

/**
 * Gets the total number of books in a copy.
 */
export function totalBooks(copy: CopyBooks): number {
    return copy.OT + copy.NT + copy.DC;
}

/**
 * Books that a copy of a translation is (or may be) missing compared to another copy.
 */
export interface BookGap {
    /**
     * The part of the Bible that the missing books are in.
     */
    group: BookGroup;

    /**
     * The books that are missing, when the books of both copies are known.
     */
    books?: string[];

    /**
     * The number of books that are certainly missing.
     * 0 means that books may be missing, but that it can't be told without the book lists of both copies.
     */
    atLeast: number;
}

/**
 * Finds the books that one copy of a translation has but the chosen copy doesn't.
 *
 * When the books of both copies are known, the missing books are listed.
 * Otherwise, the number of books in each part of the Bible is compared: if the other copy has more books in a part than the chosen copy,
 * at least that many books are missing. If it has fewer, books may still be missing (it may have different books),
 * unless the chosen copy has the complete Old or New Testament.
 * @param chosen The books of the copy that is used.
 * @param other The books of the other copy.
 */
export function findBookGaps(chosen: CopyBooks, other: CopyBooks): BookGap[] {
    const gaps: BookGap[] = [];
    if (chosen.books && other.books) {
        const has = new Set(chosen.books);
        for (const group of GROUPS) {
            const missing = other.books.filter(
                (b) => getBookGroup(b) === group && !has.has(b)
            );
            if (missing.length > 0) {
                gaps.push({ group, books: missing, atLeast: missing.length });
            }
        }
        return gaps;
    }

    for (const group of GROUPS) {
        const otherCount = other[group];
        const chosenCount = chosen[group];
        if (otherCount <= 0) continue;
        const complete = COMPLETE_GROUP_SIZE[group];
        if (complete !== undefined && chosenCount >= complete) continue;
        gaps.push({
            group,
            atLeast: Math.max(0, otherCount - chosenCount),
        });
    }
    return gaps;
}

/**
 * The copies of a translation that is available from both eBible and fetch.bible, and the one that is used.
 */
export interface SourceChoice {
    /**
     * The ID that the translation has in the API. This is eBible's translation ID, whichever copy is used,
     * so that the translation keeps its ID when the other copy is chosen.
     */
    translationId: string;

    /**
     * The copy from eBible.
     */
    ebible: CopyBooks & { id: string };

    /**
     * The copy from fetch.bible.
     */
    fetchBible: CopyBooks & { id: string; translationId: string };

    /**
     * The source that the translation is downloaded from: the copy with the most books (eBible when they have the same number).
     */
    chosen: 'ebible' | 'fetch-bible';

    /**
     * The books that the chosen copy is (or may be) missing compared to the other copy.
     * Filled in by updateSourceChoiceGaps().
     */
    gaps: BookGap[];
}

/**
 * Gets the books of an eBible translation from its eBible catalog entry.
 */
export function getEBibleCopyBooks(
    source: Pick<
        EBibleSource,
        'oldTestamentBooks' | 'newTestamentBooks' | 'apocryphaBooks'
    >
): CopyBooks {
    const count = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);
    return {
        OT: count(source.oldTestamentBooks),
        NT: count(source.newTestamentBooks),
        DC: count(source.apocryphaBooks),
    };
}

/**
 * Finds the translations that are available from both eBible and fetch.bible, and chooses the copy with the most books for each.
 * A fetch.bible translation is the same as an eBible translation when fetch.bible records its eBible ID,
 * or when they have the same translation ID (the same rule that is used to skip fetch.bible translations that eBible provides).
 * @param ebibleSources The eBible translations that can be downloaded.
 * @param catalog The fetch.bible translations.
 */
export function chooseSources(
    ebibleSources: EBibleSource[],
    catalog: FetchBibleCatalogEntry[]
): SourceChoice[] {
    const byEBibleId = new Map<string, EBibleSource>();
    const byTranslationId = new Map<string, EBibleSource>();
    for (const source of ebibleSources) {
        byEBibleId.set(source.id.toLowerCase(), source);
        byTranslationId.set(source.translationId.toLowerCase(), source);
    }

    const choices: SourceChoice[] = [];
    const seen = new Set<string>();
    for (const entry of catalog) {
        const ebible =
            (entry.source.ebibleId &&
                byEBibleId.get(entry.source.ebibleId.toLowerCase())) ||
            byTranslationId.get(entry.source.translationId.toLowerCase());
        if (!ebible) continue;
        // Only one fetch.bible copy can replace an eBible translation
        const key = ebible.id.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);

        const ebibleBooks = getEBibleCopyBooks(ebible);
        const fetchBooks = copyBooksFromList(entry.books);
        choices.push({
            translationId: ebible.translationId,
            ebible: { id: ebible.id, ...ebibleBooks },
            fetchBible: {
                id: entry.source.id,
                translationId: entry.source.translationId,
                ...fetchBooks,
            },
            chosen:
                totalBooks(fetchBooks) > totalBooks(ebibleBooks)
                    ? 'fetch-bible'
                    : 'ebible',
            gaps: [],
        });
    }
    return choices;
}

/**
 * Fills in the gaps of the given choice: the books that the chosen copy is (or may be) missing compared to the other copy.
 */
export function updateSourceChoiceGaps(choice: SourceChoice): SourceChoice {
    const [chosen, other] =
        choice.chosen === 'ebible'
            ? [choice.ebible, choice.fetchBible]
            : [choice.fetchBible, choice.ebible];
    choice.gaps = findBookGaps(chosen, other);
    return choice;
}

/**
 * Reads the books of a translation directory from its USFM and USX files.
 * Only the start of each file is read, since that is where the book ID is.
 * @param dir The translation directory.
 * @returns The (uppercase USFM) IDs of the books, or undefined if the directory has no USFM or USX files.
 */
export async function readTranslationBooks(
    dir: string
): Promise<string[] | undefined> {
    if (!existsSync(dir)) return undefined;
    const files = (await readdir(dir)).filter((f) =>
        /\.(usfm|sfm|usx)$/i.test(f)
    );
    if (files.length === 0) return undefined;

    const books = new Set<string>();
    const buffer = Buffer.alloc(4096);
    for (const file of files) {
        const handle = await open(path.join(dir, file), 'r');
        try {
            const { bytesRead } = await handle.read(
                buffer,
                0,
                buffer.length,
                0
            );
            for (const id of getBooksFromText(
                buffer.subarray(0, bytesRead).toString('utf-8')
            )) {
                books.add(id);
            }
        } finally {
            await handle.close();
        }
    }
    return copyBooksFromList([...books]).books;
}

/**
 * A translation ID that is in more than one of the directories that translations are imported from.
 * import-translations and sync can only use one of them (sync reports an error for the others).
 */
export interface DuplicateTranslation {
    translationId: string;
    dirs: string[];
}

/**
 * Finds the translation IDs that are in more than one of the given directories.
 * @param dirs The directories that translations are imported from.
 */
export async function findDuplicateTranslations(
    dirs: string[]
): Promise<DuplicateTranslation[]> {
    const found = new Map<string, string[]>();
    for (const dir of dirs) {
        if (!existsSync(dir)) continue;
        for (const name of await readdir(dir)) {
            const translationDir = path.join(dir, name);
            if (!(await stat(translationDir)).isDirectory()) continue;
            const key = name.toLowerCase();
            found.set(key, [...(found.get(key) ?? []), dir]);
        }
    }
    return [...found.entries()]
        .filter(([, d]) => d.length > 1)
        .map(([translationId, d]) => ({ translationId, dirs: d }))
        .sort((a, b) => a.translationId.localeCompare(b.translationId));
}

/**
 * Determines whether the given directory holds a copy of a translation from eBible
 * (as opposed to fetch.bible, which marks its copies).
 */
export function isEBibleCopy(dir: string): boolean {
    return existsSync(dir) && !isFetchBibleTranslationDir(dir);
}

function formatCopy(copy: CopyBooks): string {
    const parts = GROUPS.filter((g) => copy[g] > 0).map(
        (g) => `${copy[g]} ${g}`
    );
    return `${totalBooks(copy)}${parts.length > 0 ? ` (${parts.join(', ')})` : ''}`;
}

/**
 * Describes the given gaps. e.g. "NT: REV" or "NT: at least 3 books" or "OT: may be missing books".
 */
export function formatGaps(gaps: BookGap[]): string {
    return gaps
        .map((gap) => {
            if (gap.books) return `${gap.group}: ${gap.books.join(', ')}`;
            if (gap.atLeast > 0)
                return `${gap.group}: at least ${gap.atLeast} book${gap.atLeast === 1 ? '' : 's'}`;
            return `${gap.group}: may be missing books`;
        })
        .join('; ');
}

/**
 * Whether the gaps show that books are certainly missing (as opposed to possibly missing).
 */
export function hasCertainGap(gaps: BookGap[]): boolean {
    return gaps.some((gap) => gap.atLeast > 0);
}

/**
 * Creates the Markdown report of the source choices made by source-all-translations.
 * @param choices The translations that are available from both eBible and fetch.bible.
 * @param duplicates The translation IDs that are in more than one source directory.
 * @param openBible The result of the open.bible scan, if open.bible was scanned.
 */
export function createSourceReport(
    choices: SourceChoice[],
    duplicates: DuplicateTranslation[],
    openBible?: OpenBibleScanResult,
    date: Date = new Date()
): string {
    const sorted = [...choices].sort((a, b) =>
        a.translationId.localeCompare(b.translationId)
    );
    const fromFetchBible = sorted.filter((c) => c.chosen === 'fetch-bible');
    const missing = sorted.filter((c) => hasCertainGap(c.gaps));
    const possiblyMissing = sorted.filter(
        (c) => c.gaps.length > 0 && !hasCertainGap(c.gaps)
    );

    const lines: string[] = [
        '# Translation sources',
        '',
        `Created by source-all-translations on ${date.toISOString()}.`,
        '',
        `- Translations available from both eBible and fetch.bible: ${choices.length}`,
        `- Downloaded from fetch.bible because it has more books: ${fromFetchBible.length}`,
        `- The copy that is used is missing books that the other copy has: ${missing.length}`,
        `- The copy that is used may be missing books that the other copy has: ${possiblyMissing.length}`,
        `- Translation IDs in more than one source directory: ${duplicates.length}`,
        '',
        'The copy with the most books is used (eBible when both have the same number). It keeps the eBible translation ID either way.',
        'eBible only publishes how many books each translation has, so its books are only known when its copy has been downloaded.',
        '',
    ];

    const table = (items: SourceChoice[], withGaps: boolean) => {
        lines.push(
            `| Translation | Used | eBible | eBible books | fetch.bible | fetch.bible books |${withGaps ? ' Missing from the copy that is used |' : ''}`,
            `| --- | --- | --- | --- | --- | --- |${withGaps ? ' --- |' : ''}`
        );
        for (const c of items) {
            lines.push(
                `| ${c.translationId} | ${c.chosen} | ${c.ebible.id} | ${formatCopy(c.ebible)} | ${c.fetchBible.id} | ${formatCopy(c.fetchBible)} |${withGaps ? ` ${formatGaps(c.gaps)} |` : ''}`
            );
        }
        lines.push('');
    };

    lines.push(
        `## Missing books (${missing.length})`,
        '',
        'The copy that is used is missing books that the other copy has. Consider combining the copies, or using an `api` source in the sync config to publish a fixed copy.',
        ''
    );
    if (missing.length > 0) table(missing, true);
    else lines.push('None.', '');

    lines.push(
        `## Possibly missing books (${possiblyMissing.length})`,
        '',
        "The other copy has books in a part of the Bible that the copy that is used doesn't have completely, and the books of one of the copies aren't known, so it can't be told whether they are the same books.",
        ''
    );
    if (possiblyMissing.length > 0) table(possiblyMissing, true);
    else lines.push('None.', '');

    lines.push(
        `## Downloaded from fetch.bible (${fromFetchBible.length})`,
        '',
        "fetch.bible's copy has more books than eBible's.",
        ''
    );
    if (fromFetchBible.length > 0) table(fromFetchBible, false);
    else lines.push('None.', '');

    lines.push(
        `## Translation IDs in more than one source directory (${duplicates.length})`,
        '',
        'sync can only import one copy of each translation ID and reports an error for the others. Remove the copies that should not be used, or exclude them in the sync config.',
        ''
    );
    if (duplicates.length > 0) {
        lines.push('| Translation | Directories |', '| --- | --- |');
        for (const d of duplicates) {
            lines.push(`| ${d.translationId} | ${d.dirs.join(', ')} |`);
        }
        lines.push('');
    } else {
        lines.push('None.', '');
    }

    if (openBible) {
        const expanded = Object.values(openBible.state.entries).filter(
            (t) =>
                !t.removedDate &&
                (t.comparison?.status === 'expanded' ||
                    t.comparison?.status === 'possibly-expanded')
        );
        lines.push(
            `## Fuller copies on open.bible (${expanded.length})`,
            '',
            'open.bible has (or may have) more books than the API has for these translations. See the open.bible report for details. They are not downloaded.',
            ''
        );
        if (expanded.length > 0) {
            lines.push(
                '| Translation | open.bible | open.bible books | API books |',
                '| --- | --- | --- | --- |'
            );
            for (const t of expanded) {
                const c = t.comparison!;
                lines.push(
                    `| ${c.apiTranslationId} | [${t.entry.name}](https://open.bible/bibles/${encodeURIComponent(t.entry.slug)}) | ${c.openBibleBooks ?? ''}${c.estimated ? ' (est.)' : ''} | ${c.apiBooks ?? ''} |`
                );
            }
            lines.push('');
        } else {
            lines.push('None.', '');
        }
    }

    return lines.join('\n');
}
