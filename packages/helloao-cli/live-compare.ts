import { isEqual } from 'es-toolkit/compat';

/**
 * A translation or a commentary as a complete.json file has it. The live file may have been made by another version of the generator,
 * so nothing about it is certain.
 */
export interface CompleteText {
    translation: Record<string, unknown>;
    books: CompleteBook[];
    /**
     * Only commentaries have them.
     */
    profiles?: unknown[];
}

interface CompleteBook {
    id: string;
    chapters: {
        chapter: { number: number };
        thisChapterAudioTimings?: Record<string, number[]>;
    }[];
}

/**
 * What is different between what the API has now, and what it would have.
 */
export interface LiveDifferences {
    /**
     * The fields of the translation or commentary, such as its license. Also "profiles", if those are different.
     */
    fields: string[];

    /**
     * The books that only the API has.
     */
    missingBooks: string[];

    /**
     * The books that the API doesn't have.
     */
    extraBooks: string[];

    /**
     * The fields of the books that both have, such as "GEN.name".
     */
    bookFields: string[];

    /**
     * The chapters that only the API has, such as "GEN 1".
     */
    missingChapters: string[];

    /**
     * The chapters that the API doesn't have.
     */
    extraChapters: string[];

    /**
     * The chapters whose text, introduction, footnotes, formatting or audio is different.
     */
    changedChapters: string[];
}

/**
 * Compares a translation or commentary with the one that is in the API. Returns null if they have the same content.
 * Hashes are left out, because they also change with the code that makes them.
 * @param live The complete.json that the API has.
 * @param next The complete.json that would replace it.
 */
export function compareWithLive(
    live: CompleteText,
    next: CompleteText
): LiveDifferences | null {
    const result: LiveDifferences = {
        fields: changedFields(live.translation, next.translation),
        missingBooks: [],
        extraBooks: [],
        bookFields: [],
        missingChapters: [],
        extraChapters: [],
        changedChapters: [],
    };
    const nextBooks = new Map(next.books.map((b) => [b.id, b]));
    for (const book of live.books) {
        const other = nextBooks.get(book.id);
        if (!other) {
            result.missingBooks.push(book.id);
            continue;
        }
        nextBooks.delete(book.id);
        const { chapters, ...fields } = book;
        const { chapters: nextChapters, ...nextFields } = other;
        result.bookFields.push(
            ...changedFields(fields, nextFields).map((f) => `${book.id}.${f}`)
        );
        const remaining = new Map(
            nextChapters.map((c) => [c.chapter.number, c])
        );
        for (const chapter of chapters) {
            const { number } = chapter.chapter;
            const name = `${book.id} ${number}`;
            const nextChapter = remaining.get(number);
            if (!nextChapter) {
                result.missingChapters.push(name);
            } else if (
                !isEqual(withoutHashes(chapter), withoutHashes(nextChapter))
            ) {
                result.changedChapters.push(name);
            }
            remaining.delete(number);
        }
        for (const number of remaining.keys()) {
            result.extraChapters.push(`${book.id} ${number}`);
        }
    }
    result.extraBooks.push(...nextBooks.keys());
    if (
        !isEqual(
            live.books.map((b) => b.id),
            next.books.map((b) => b.id)
        ) &&
        result.missingBooks.length + result.extraBooks.length === 0
    ) {
        result.fields.push('order of the books');
    }
    if (
        !isEqual(
            withoutHashes(live.profiles ?? []),
            withoutHashes(next.profiles ?? [])
        )
    ) {
        result.fields.push('profiles');
    }
    return Object.values(result).some((list) => list.length > 0)
        ? result
        : null;
}

/**
 * Gets the names of the fields that are different, except for hashes.
 */
export function changedFields(live: object, next: object): string[] {
    const a = withoutHashes(live) as Record<string, unknown>;
    const b = withoutHashes(next) as Record<string, unknown>;
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(
        (key) => !isEqual(a[key], b[key])
    );
}

/**
 * Copies a JSON value the way that it is written to a file, without its hashes.
 */
export function withoutHashes(value: unknown): unknown {
    return JSON.parse(
        JSON.stringify(value, (key, v) => (key === 'sha256' ? undefined : v))
    );
}

/**
 * The files of a dataset that are different from the ones that the API has now.
 */
export interface FileDifferences {
    /**
     * The files that only the API has.
     */
    missingFiles: string[];

    /**
     * The files that the API doesn't have.
     */
    extraFiles: string[];

    changedFiles: string[];
}

/**
 * Describes the differences in one line.
 */
export function describeDifferences(
    d: LiveDifferences | FileDifferences
): string {
    if ('changedFiles' in d) {
        return describeLists([
            ['files only in the API', d.missingFiles],
            ['files that the API does not have', d.extraFiles],
            ['different files', d.changedFiles],
        ]);
    }
    return describeLists([
        ['different fields', d.fields],
        ['books only in the API', d.missingBooks],
        ['books that the API does not have', d.extraBooks],
        ['different fields of books', d.bookFields],
        ['chapters only in the API', d.missingChapters],
        ['chapters that the API does not have', d.extraChapters],
        ['different chapters', d.changedChapters],
    ]);
}

function describeLists(parts: [string, string[]][]): string {
    return parts
        .filter(([, list]) => list.length > 0)
        .map(([name, list]) => {
            const more = list.length > 5 ? ', …' : '';
            return `${list.length} ${name} (${list.slice(0, 5).join(', ')}${more})`;
        })
        .join('; ');
}
