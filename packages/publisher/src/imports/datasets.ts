import { bookOrderMap } from '@helloao/tools/generation/book-order.js';
import type { DatasetEntityType } from '@helloao/tools/generation/common-types.js';
import { hashJson } from '@helloao/tools/publishing/versions.js';
import { eq, sql } from 'drizzle-orm';
import { jobs } from '../db/schema.js';
import type { JobId, Sha256 } from '../ids.js';
import { LIMITS } from '../limits.js';
import { hashDatasetContent } from './content-hash.js';
import {
    finish,
    ignoreFile,
    listVersionFiles,
    loadJob,
    METADATA_PATH,
    NOT_UTF8,
    PLACEHOLDER,
    readMetadataFile,
    readText,
    type ImportContext,
} from './import.js';
import {
    DatasetMetadataSchema,
    parseMetadata,
    type DatasetMetadata,
} from './metadata.js';
import {
    COLLECTION_NAMES,
    DatasetBookParser,
    entityFileName,
    isCollection,
    parseEntities,
    type ChapterSummary,
    type DatasetBookResult,
    type EntitiesResult,
    type IndexedEntity,
} from './parse-dataset.js';
import {
    entityPartKey,
    loadEntityIndex,
    loadResult,
    parsedKey,
    saveBook,
    saveDatasetIndex,
    saveEntities,
    saveEntityIndex,
    saveResult,
} from './parsed-files.js';
import {
    Issues,
    MAX_ISSUES,
    MAX_ISSUES_PER_FILE,
    type IssueLists,
    type ParsedBook,
    type ReportBook,
} from './report.js';

// The steps of importing a revision of a dataset. Each book is one step, and so are the files of a collection (such as
// "people") that fit into one.

// These are aliases because Workflows don't accept interfaces as step results.
type StoredFile = { path: string; sha256: Sha256; size: number };
export type DatasetPart =
    | { type: 'book'; bookId: string; files: StoredFile[] }
    | {
          type: 'entities';
          collection: DatasetEntityType;
          files: StoredFile[];
      };
export type DatasetManifest = {
    metadata: DatasetMetadata | null;
    parts: DatasetPart[];
    issues: IssueLists;
};
export type DatasetPartResult =
    | ({ type: 'book' } & DatasetBookResult)
    | ({ type: 'entities' } & EntitiesResult);
export type DatasetOutcome = {
    part: DatasetPart;
    /** Null if it crashed. */
    result: DatasetPartResult | null;
};

/** Everything that a dataset has, except for the contents of its chapters and entities. */
export interface DatasetIndex {
    books: { id: string; sha256: string; chapters: ChapterSummary[] }[];
    /** Sorted by their IDs. The parts are the ones of `entityPartId()`. Collections without entities are missing. */
    entities: Partial<
        Record<DatasetEntityType, Omit<IndexedEntity, 'links'>[]>
    >;
}

/** What a part of the entities is called where books have their IDs. No book has a dash. */
export const entityPartId = (collection: DatasetEntityType, part: number) =>
    `${collection}-${part}`;

const BOOK_FILE = /^([A-Z0-9]{3})(?:\/[^/]+)?\.json$/;
const ENTITIES_FILE = /^([a-z]+)(?:\/[^/]+)?\.json$/;
/** The API makes these from the others. */
const API_LISTS = ['books.json', 'verses.json'];

/** How much is parsed in one step, if there are many small files. */
const MAX_PART_BYTES = 2 * 1024 * 1024;
const MAX_PART_FILES = 200;

/** Checks the metadata, and finds out what has to be parsed. */
export async function validateDataset(
    { db, sources }: ImportContext,
    jobId: JobId
): Promise<DatasetManifest> {
    const { revision, resource } = await loadJob(db, jobId);
    const files = await listVersionFiles(db, revision);
    const issues = new Issues(MAX_ISSUES);
    const metadata = await readMetadataFile(sources, files, issues, (text) =>
        parseMetadata(text, resource.id, DatasetMetadataSchema)
    );

    const books = new Map<string, StoredFile[]>();
    const parts: DatasetPart[] = [];
    for (const { path, sha256, size } of files) {
        const file = { path, sha256, size };
        const bookId = BOOK_FILE.exec(path)?.[1];
        const collection = ENTITIES_FILE.exec(path)?.[1] ?? '';
        if (path === METADATA_PATH) {
            continue;
        }
        if (bookId) {
            books.set(bookId, [...(books.get(bookId) ?? []), file]);
        } else if (isCollection(collection)) {
            addEntities(parts, collection, file);
        } else if (API_LISTS.includes(path)) {
            issues.warn({
                code: 'ignored_file',
                message: 'The API makes this list from the other files',
                path,
            });
        } else {
            ignoreFile(path, issues);
        }
    }
    for (const [bookId, own] of books) {
        if (bookOrderMap.has(bookId)) {
            parts.push({ type: 'book', bookId, files: own });
        } else {
            issues.error({
                code: 'unknown_book',
                message: `"${bookId}" is not a known book ID`,
                path: own[0]?.path,
                book: bookId,
            });
        }
    }
    if (parts.length === 0 && issues.errorCount === 0) {
        issues.error({
            code: 'no_source_files',
            message: `There are no files of books, such as GEN.json, or of ${COLLECTION_NAMES.join(', ')}, such as people.json`,
        });
    }
    if (parts.length > LIMITS.source_file_count) {
        issues.error({
            code: 'too_many_files',
            message: `There are ${parts.length} books and files with entities. The limit "source_file_count" is ${LIMITS.source_file_count}`,
        });
        parts.length = 0;
    }
    await db
        .update(jobs)
        .set({ stepsTotal: parts.length })
        .where(eq(jobs.id, jobId));
    return { metadata, parts, issues: issues.toJSON() };
}

/** Puts small files of a collection together. They are sorted by their paths, so the same ones come after each other. */
function addEntities(
    parts: DatasetPart[],
    collection: DatasetEntityType,
    file: StoredFile
) {
    const last = parts.findLast(
        (p) => p.type === 'entities' && p.collection === collection
    );
    if (
        last &&
        last.files.length < MAX_PART_FILES &&
        last.files.reduce((sum, f) => sum + f.size, file.size) <= MAX_PART_BYTES
    ) {
        last.files.push(file);
    } else {
        parts.push({ type: 'entities', collection, files: [file] });
    }
}

/** Where the parsed form is. It's next to the one of the first file, so that it's deleted along with it. */
function keyOf(
    part: DatasetPart,
    metadata: Pick<DatasetMetadata, 'id' | 'language'>,
    processorVersion: string
) {
    const [first] = part.files;
    if (!first) {
        throw new Error('There are no files');
    }
    const key = parsedKey(first.sha256, 'dataset', metadata, processorVersion);
    // The paths are in the messages.
    const hash = hashJson(part.files.map((f) => [f.path, f.sha256]));
    return part.type === 'book'
        ? `${key}.books/${part.bookId}-${hash}`
        : `${key}.entities/${part.collection}-${hash}`;
}

/** Parses a book, or files with entities, unless that was done before. */
export async function parseDatasetPart(
    { db, staging, sources, processorVersion }: ImportContext,
    jobId: JobId,
    part: DatasetPart,
    metadata: DatasetMetadata | null,
    /** How many parts are done after this one. */
    done: number
): Promise<DatasetPartResult> {
    const { resource } = await loadJob(db, jobId);
    const input = metadata ?? { ...PLACEHOLDER, id: resource.id };
    const key = keyOf(part, input, processorVersion);
    let result = await loadResult<DatasetPartResult>(staging, key);
    if (!result) {
        const issues = new Issues(MAX_ISSUES_PER_FILE);
        const texts = readTexts(sources, part.files, issues);
        if (part.type === 'book') {
            const parser = new DatasetBookParser(part.bookId, issues);
            for await (const { text, path } of texts) {
                parser.add(text, path);
            }
            const { book, result: own } = parser.finish(resource.id);
            if (book) {
                await saveBook(staging, key, book);
            }
            result = { type: 'book', ...own };
        } else {
            const { index, parts } = await parseEntities(
                resource.id,
                part.collection,
                texts,
                issues,
                (n, entities) => saveEntities(staging, key, n, entities)
            );
            await saveEntityIndex(staging, key, index);
            result = {
                type: 'entities',
                count: index.length,
                parts,
                issues: issues.toJSON(),
            };
        }
        await saveResult(staging, key, result);
    }
    await db
        .update(jobs)
        .set({ stepsDone: sql`greatest(${jobs.stepsDone}, ${done}::int)` })
        .where(eq(jobs.id, jobId));
    return result;
}

async function* readTexts(
    sources: ImportContext['sources'],
    files: readonly StoredFile[],
    issues: Issues
) {
    for (const { path, sha256 } of files) {
        const text = await readText(sources, sha256);
        if (text === null) {
            issues.error({ ...NOT_UTF8, path });
        } else {
            yield { text, path };
        }
    }
}

/** Writes the report, and makes the revision ready, or fails it. */
export async function summarizeDataset(
    { db, staging, processorVersion, targets }: ImportContext,
    jobId: JobId,
    { metadata, issues: found }: DatasetManifest,
    outcomes: readonly DatasetOutcome[]
): Promise<void> {
    const { resource } = await loadJob(db, jobId);
    const input = metadata ?? { ...PLACEHOLDER, id: resource.id };
    const issues = new Issues(MAX_ISSUES);
    issues.add(found);
    const books: (ReportBook & {
        key: string;
        summary: ChapterSummary[];
        categories: string[];
    })[] = [];
    const entities = new EntityCollector(issues);
    for (const { part, result } of outcomes) {
        const path = nameOf(part);
        if (!result) {
            issues.error({
                code: 'parse_error',
                message:
                    'It could not be read within the time and memory limits. Split it into smaller files',
                path,
            });
            continue;
        }
        // Most of them say which of the files it is.
        issues.add(result.issues, part.files.length === 1 ? path : undefined);
        const key = keyOf(part, input, processorVersion);
        if (result.type === 'book' && result.book) {
            const { categories } = result;
            books.push({ ...result.book, path, key, categories });
        } else if (result.type === 'entities' && part.type === 'entities') {
            entities.add(
                part.collection,
                key,
                result.parts,
                await loadEntityIndex(staging, key)
            );
        }
    }
    books.sort(
        (a, b) => (bookOrderMap.get(a.id) ?? 0) - (bookOrderMap.get(b.id) ?? 0)
    );
    entities.check(books);
    if (books.length + entities.count === 0 && issues.errorCount === 0) {
        issues.error({
            code: 'no_source_files',
            message: 'None of the files has chapters or entities',
        });
    }

    const report = {
        books: books.map(
            ({ key, summary, categories, ...book }): ReportBook => book
        ),
        ...(entities.count > 0 && { entities: entities.counts() }),
        chapterCount: books.reduce((sum, b) => sum + b.chapters, 0),
        verseCount: books.reduce((sum, b) => sum + b.verses, 0),
        ...issues.toJSON(),
    };
    const version = { sourceFormat: 'dataset', processorVersion } as const;
    const parsedBooks: ParsedBook[] = [
        ...books.map(({ id, key }) => ({ bookId: id, key })),
        ...entities.parts,
    ];
    const [first] = parsedBooks;
    if (issues.errorCount > 0 || !metadata || !first) {
        await finish(db, jobId, { report }, version);
        return;
    }
    const index: DatasetIndex = {
        books: books.map(({ id, sha256, summary }) => ({
            id,
            sha256,
            chapters: summary,
        })),
        entities: entities.sorted(),
    };
    const contentSha256 = hashDatasetContent(
        metadata,
        index.books,
        index.entities
    );
    // The hash of the contents doesn't say which part an entity is in.
    const indexKey = `${first.key.replace(/\.(books|entities)\/.*$/, '')}.dataset/${hashJson([contentSha256, parsedBooks])}`;
    await saveDatasetIndex(staging, indexKey, index);
    await finish(
        db,
        jobId,
        {
            report,
            urls: targets.map((t) => t.url),
            contentSha256,
            parsedBooks,
            parsedProfiles: indexKey,
        },
        version
    );
}

function nameOf(part: DatasetPart): string {
    const [first] = part.files;
    return part.files.length === 1
        ? (first?.path ?? '')
        : `${part.type === 'book' ? part.bookId : part.collection}/`;
}

/** Puts the entities of all files together. */
class EntityCollector {
    count = 0;
    readonly parts: ParsedBook[] = [];
    private readonly collections = new Map<
        DatasetEntityType,
        Map<string, IndexedEntity>
    >();

    constructor(private readonly issues: Issues) {}

    add(
        collection: DatasetEntityType,
        folder: string,
        parts: number,
        index: readonly IndexedEntity[]
    ) {
        const own =
            this.collections.get(collection) ??
            new Map<string, IndexedEntity>();
        this.collections.set(collection, own);
        const offset = this.parts.filter((p) =>
            p.bookId.startsWith(`${collection}-`)
        ).length;
        for (let part = 0; part < parts; part++) {
            this.parts.push({
                bookId: entityPartId(collection, offset + part),
                key: entityPartKey(folder, part),
            });
        }
        for (const entity of index) {
            // They would be the same file of the API.
            const name = entityFileName(entity.summary.id);
            if (own.has(name)) {
                this.issues.error({
                    code: 'duplicate_entity',
                    message: `"${entity.summary.id}" is in the ${collection} more than once`,
                });
            }
            own.set(name, { ...entity, part: offset + entity.part });
        }
        this.count += index.length;
    }

    /** Finds links to entities that aren't there. */
    check(books: readonly { id: string; categories: readonly string[] }[]) {
        if (this.count > LIMITS.entity_count) {
            this.issues.error({
                code: 'too_many_entities',
                message: `There are ${this.count} entities. The limit "entity_count" is ${LIMITS.entity_count}`,
            });
        }
        const missing = new Map<string, string>();
        const checkLink = (link: string, from: string) => {
            const [collection = '', id = ''] = link.split(/\/(.*)/s);
            if (
                isCollection(collection) &&
                !this.collections.get(collection)?.has(entityFileName(id)) &&
                !missing.has(link)
            ) {
                missing.set(link, from);
            }
        };
        for (const [collection, own] of this.collections) {
            for (const { summary, links } of own.values()) {
                for (const link of links) {
                    checkLink(link, `${collection}/${summary.id}`);
                }
            }
        }
        for (const { id, categories } of books) {
            for (const category of categories) {
                checkLink(`categories/${category}`, id);
            }
        }
        if (missing.size > 0) {
            const shown = [...missing]
                .slice(0, 10)
                .map(([link, from]) => `${link} (from ${from})`);
            this.issues.warn({
                code: 'broken_link',
                message: `${missing.size} linked entities aren’t in the dataset: ${shown.join(', ')}${missing.size > shown.length ? ' and more' : ''}`,
            });
        }
    }

    counts() {
        return COLLECTION_NAMES.flatMap((type) => {
            const count = this.collections.get(type)?.size ?? 0;
            return count > 0 ? [{ type, count }] : [];
        });
    }

    sorted(): DatasetIndex['entities'] {
        return Object.fromEntries(
            this.counts().map(({ type }) => [
                type,
                [...(this.collections.get(type)?.values() ?? [])]
                    .map(({ links, ...entity }) => entity)
                    // The same order as in `prepareDatasetForPublishing()`.
                    .sort((a, b) => (a.summary.id < b.summary.id ? -1 : 1)),
            ])
        );
    }
}
