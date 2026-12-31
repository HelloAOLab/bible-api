import {
    bookChapterCountMap,
    bookIdMap,
    bookOrderMap,
} from '@helloao/tools/generation/book-order.js';
import {
    DatasetCategorySchema,
    DatasetChapterVerseCategoriesSchema,
    DatasetChapterVerseReferencesSchema,
    DatasetChapterVerseWordsSchema,
    DatasetEventSchema,
    DatasetLexiconEntrySchema,
    DatasetPeopleGroupSchema,
    DatasetPersonSchema,
    DatasetPlaceSchema,
    type DatasetChapterVerseContent,
    type DatasetEntityType,
} from '@helloao/tools/generation/common-types.js';
import type { BookId } from '@helloao/tools/utils.js';
import type { DatasetDatasetBook } from '@helloao/tools/generation/dataset.js';
import {
    hashDatasetEntity,
    prepareDatasetForPublishing,
} from '@helloao/tools/publishing/dataset.js';
import { createHash } from 'node:crypto';
import { findLocation } from './locations.js';
import { MAX_CHAPTERS, summarizeNumbers } from './parse-source.js';
import type { Issues, IssueLists, ReportBook } from './report.js';

// A dataset has chapters, entities (such as people), or both. The files are JSON in the shape that the API has, without
// what the API adds by itself, such as links. Its own files for chapters and entities work too.

/** The schemas come from another copy of zod than the ones of this service. */
export interface Schema {
    safeParse: (input: unknown) =>
        | { success: true; data: unknown }
        | {
              success: false;
              error: { issues: { path: PropertyKey[]; message: string }[] };
          };
}

/** What each collection is called: in the fields of a dataset, in its hash, and in the API's file of one entity. */
export const COLLECTIONS = {
    people: {
        field: 'people',
        type: 'person',
        wrapper: 'person',
        schema: DatasetPersonSchema,
    },
    places: {
        field: 'places',
        type: 'place',
        wrapper: 'place',
        schema: DatasetPlaceSchema,
    },
    events: {
        field: 'events',
        type: 'event',
        wrapper: 'event',
        schema: DatasetEventSchema,
    },
    groups: {
        field: 'peopleGroups',
        type: 'peopleGroup',
        wrapper: 'group',
        schema: DatasetPeopleGroupSchema,
    },
    lexicon: {
        field: 'lexicon',
        type: 'lexicon',
        wrapper: 'entry',
        schema: DatasetLexiconEntrySchema,
    },
    categories: {
        field: 'categories',
        type: 'category',
        wrapper: 'category',
        schema: DatasetCategorySchema,
    },
} as const satisfies Record<
    DatasetEntityType,
    { field: string; type: string; wrapper: string; schema: Schema }
>;
export const COLLECTION_NAMES = Object.keys(COLLECTIONS) as DatasetEntityType[];
export const isCollection = (name: string): name is DatasetEntityType =>
    Object.hasOwn(COLLECTIONS, name);

export interface Entity {
    id: string;
    [field: string]: unknown;
}

/** What other files say about an entity: the lists, the chapters that it appears in, and the totals. */
export interface EntitySummary extends Entity {
    /** Only what `generateApiForDataset()` needs for them. Lists that it only counts are numbers. */
    verses?: unknown;
    members?: unknown;
}

/** The entities are in the API as files, and spaces become underscores. So an ID must not lead anywhere else. */
const ENTITY_ID = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,99}$/u;
export const entityFileName = (id: string) => id.replaceAll(' ', '_');

/** More than any chapter has. The API goes through all verses of a reference, so there has to be a limit. */
const MAX_VERSES = 200;
/** How many problems of one value are shown. One mistake often leads to many of them. */
const MAX_PROBLEMS = 3;

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type JsonObject = Record<string, Json>;
const isObject = (value: unknown): value is JsonObject =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** For messages. */
const show = (value: unknown) =>
    value === undefined ? 'nothing' : JSON.stringify(value);

const NOT_IN_API = 'These fields aren’t part of the API, so they are left out';

/** Checks one value after another, and collects the fields that the API doesn't have. */
export class ValueReader {
    private readonly unknown = new Set<string>();

    constructor(private readonly issues: Issues) {}

    /** Returns the value with only the fields that the API has, or null if something is wrong with it. */
    read(
        schema: Schema,
        input: Json,
        name: string,
        at: { path?: string; book?: string; chapter?: number }
    ): JsonObject | null {
        const result = schema.safeParse(input);
        const problems = result.success
            ? findBadReferences(result.data)
            : result.error.issues.map(({ path, message }) =>
                  [
                      path.join('.'),
                      // Not the list of all books.
                      path.at(-1) === 'book' ? 'Use a book ID' : message,
                  ]
                      .filter(Boolean)
                      .join(': ')
              );
        for (const problem of problems.slice(0, MAX_PROBLEMS)) {
            this.issues.error({
                code: 'data_invalid',
                message: `${name}: ${problem}`,
                ...at,
            });
        }
        return result.success && problems.length === 0
            ? (this.inOrderOf(input, result.data as Json) as JsonObject)
            : null;
    }

    /** The schemas put the fields in their own order. The hashes depend on it, and the CLI keeps the one of the source. */
    private inOrderOf(input: Json, parsed: Json, path = ''): Json {
        if (Array.isArray(input) && Array.isArray(parsed)) {
            return input.map((item, i) =>
                this.inOrderOf(item, parsed[i] ?? null, path)
            );
        }
        if (!isObject(input) || !isObject(parsed)) {
            return parsed;
        }
        return Object.fromEntries(
            Object.entries(input).flatMap(([key, value]) => {
                const name = path ? `${path}.${key}` : key;
                if (key === 'apiLink') {
                    // The API adds it.
                    return [];
                }
                if (!Object.hasOwn(parsed, key)) {
                    this.unknown.add(name);
                    return [];
                }
                return [
                    [key, this.inOrderOf(value, parsed[key] ?? null, name)],
                ];
            })
        );
    }

    /** Warns about what was left out. */
    finish() {
        if (this.unknown.size > 0) {
            this.issues.warn({
                code: 'unknown_field',
                message: `${NOT_IN_API}: ${[...this.unknown].slice(0, 20).join(', ')}`,
            });
        }
    }
}

const isNumberUpTo = (value: unknown, max: number, min = 1) =>
    Number.isInteger(value) && Number(value) >= min && Number(value) <= max;

/** Finds references to the Bible, at any depth, that can't be right. */
function findBadReferences(value: unknown, path = ''): string[] {
    if (Array.isArray(value)) {
        return value.flatMap((v, i) =>
            findBadReferences(v, path ? `${path}.${i}` : String(i))
        );
    }
    if (!isObject(value)) {
        return [];
    }
    const { book, chapter, verse, endChapter, endVerse } = value;
    if (book === undefined || chapter === undefined) {
        return Object.entries(value).flatMap(([key, v]) =>
            findBadReferences(v, path ? `${path}.${key}` : key)
        );
    }
    const problem = !(typeof book === 'string' && bookOrderMap.has(book))
        ? `${show(book)} is not a known book ID`
        : !isNumberUpTo(chapter, MAX_CHAPTERS) ||
            (endChapter !== undefined &&
                !isNumberUpTo(endChapter, MAX_CHAPTERS, Number(chapter)))
          ? 'The chapter is not possible'
          : !isNumberUpTo(verse, MAX_VERSES, 0) ||
              // It can be lower than the first one. Then it's in the next chapter.
              (endVerse !== undefined && !isNumberUpTo(endVerse, MAX_VERSES, 0))
            ? 'The verse is not possible'
            : null;
    return problem ? [`${path}: ${problem}`] : [];
}

/** Parses JSON. Returns undefined, and says where, if it's damaged. */
export function readJson(
    text: string,
    path: string,
    issues: Issues
): Json | undefined {
    const json = text.replace(/^\uFEFF/, '');
    try {
        return JSON.parse(json) as Json;
    } catch (error) {
        issues.error({
            code: 'parse_error',
            ...findLocation(error, json),
            path,
        });
        return undefined;
    }
}

// ---------------------------------------------------------------------------------------------------------- Chapters

/** What the files of other chapters and the lists say about a chapter. The numbers are only there if it has any. */
export type ChapterSummary = {
    number: number;
    verses: number;
    references?: number;
    words?: number;
    categories?: number;
};

// Aliases, because Workflows don't accept interfaces as step results.
export type DatasetBookResult = {
    /** Null if the files only have what the API makes from the entities. */
    book: (Omit<ReportBook, 'path'> & { summary: ChapterSummary[] }) | null;
    /** The IDs of the categories that the verses are in. */
    categories: string[];
    issues: IssueLists;
};

const VERSE_KINDS = {
    references: DatasetChapterVerseReferencesSchema,
    words: DatasetChapterVerseWordsSchema,
    categories: DatasetChapterVerseCategoriesSchema,
} as const;

/** Puts a book together from its files, which have one chapter or many. */
export class DatasetBookParser {
    private readonly chapters = new Map<number, DatasetChapter>();
    private readonly reader: ValueReader;
    private hasDerived = false;

    constructor(
        private readonly bookId: string,
        private readonly issues: Issues
    ) {
        this.reader = new ValueReader(issues);
    }

    add(text: string, path: string) {
        const data = readJson(text, path, this.issues);
        if (data === undefined) {
            return;
        }
        const id = isObject(data) && isObject(data.book) ? data.book.id : null;
        if (typeof id === 'string' && id !== this.bookId) {
            this.issues.error({
                code: 'data_invalid',
                message: `It is about ${id}, but its name says ${this.bookId}`,
                path,
                book: this.bookId,
            });
            return;
        }
        const list = Array.isArray(data)
            ? data
            : isObject(data) && Array.isArray(data.chapters)
              ? data.chapters
              : [data];
        for (const item of list) {
            // In the API's own files, a chapter is inside of an object with the links.
            const chapter =
                isObject(item) && isObject(item.chapter) ? item.chapter : item;
            this.addChapter(chapter, path);
        }
    }

    private addChapter(chapter: Json, path: string) {
        const book = this.bookId;
        const problem = (message: string, number?: number) => {
            this.issues.error({
                code: 'data_invalid',
                message,
                path,
                book,
                ...(number !== undefined && { chapter: number }),
            });
        };
        if (!isObject(chapter)) {
            problem('A chapter has to be an object');
            return;
        }
        const { number, content } = chapter;
        if (!isNumberUpTo(number, MAX_CHAPTERS)) {
            problem(`${show(number)} is not a chapter number`);
            return;
        }
        const n = Number(number);
        if (
            content === undefined &&
            ['people', 'places', 'events'].some((k) =>
                Array.isArray(chapter[k])
            )
        ) {
            this.hasDerived = true;
            return;
        }
        if (!Array.isArray(content)) {
            problem('The chapter has no list "content"', n);
            return;
        }
        if (this.chapters.has(n)) {
            this.issues.error({
                code: 'duplicate_chapter',
                message: 'The chapter is there more than once',
                path,
                book,
                chapter: n,
            });
            return;
        }
        const verses = content.flatMap(
            (verse) => this.readVerse(verse, n) ?? []
        );
        this.chapters.set(n, { chapter: { number: n, content: verses } });
        if (content.length === 0) {
            this.issues.warn({
                code: 'empty_chapter',
                message: 'The chapter has no verses',
                book,
                chapter: n,
            });
        }
        this.checkVerses(verses, n);
    }

    private readVerse(
        verse: Json,
        chapter: number
    ): DatasetChapterVerseContent | null {
        const at = { book: this.bookId, chapter };
        const number = isObject(verse) ? verse.verse : null;
        const name = `Verse ${show(number)}`;
        const kinds = (
            Object.keys(VERSE_KINDS) as (keyof typeof VERSE_KINDS)[]
        ).filter((k) => isObject(verse) && k in verse);
        const [kind] = kinds;
        if (!kind || kinds.length > 1) {
            this.issues.error({
                code: 'data_invalid',
                message: `${name}: It needs one of "references", "words" and "categories"`,
                ...at,
            });
            return null;
        }
        const { endVerse } = verse as JsonObject;
        if (
            !isNumberUpTo(number, MAX_VERSES, 0) ||
            (endVerse !== undefined &&
                !isNumberUpTo(endVerse, MAX_VERSES, Number(number)))
        ) {
            this.issues.error({
                code: 'data_invalid',
                message: `${name}: The verse is not possible`,
                ...at,
            });
            return null;
        }
        return this.reader.read(
            VERSE_KINDS[kind],
            verse,
            name,
            at
        ) as DatasetChapterVerseContent | null;
    }

    private checkVerses(verses: DatasetChapterVerseContent[], chapter: number) {
        const at = { book: this.bookId, chapter };
        const seen = new Set<number>();
        // A verse can start more than one passage.
        const repeated = verses
            .filter((v) => !('categories' in v))
            .map((v) => v.verse)
            .filter((n) => seen.has(n) || !seen.add(n));
        if (repeated.length > 0) {
            this.issues.warn({
                code: 'duplicate_verse',
                message: `These verses are there more than once: ${summarizeNumbers(repeated)}`,
                ...at,
            });
        }
    }

    /** The book the way that it's published, and what the report says about it. */
    finish(datasetId: string): {
        book: DatasetDatasetBook | null;
        result: DatasetBookResult;
    } {
        const { bookId: id, issues } = this;
        this.reader.finish();
        if (this.hasDerived) {
            issues.warn({
                code: 'ignored_file',
                message:
                    'There are chapters that list people, places or events. The API makes them from the entities, so they aren’t used',
                book: id,
            });
        }
        if (this.chapters.size === 0) {
            if (!this.hasDerived && issues.errorCount === 0) {
                issues.error({
                    code: 'empty_book',
                    message: 'The book has no chapters',
                    book: id,
                });
            }
            return {
                book: null,
                result: { book: null, categories: [], issues: issues.toJSON() },
            };
        }
        const extra = [...this.chapters.keys()].filter(
            (n) => n > (bookChapterCountMap.get(id) ?? Infinity)
        );
        if (extra.length > 0) {
            issues.warn({
                code: 'extra_chapters',
                message: `The book has ${bookChapterCountMap.get(id) ?? 0} chapters in the Bible, but there are also: ${summarizeNumbers(extra)}`,
                book: id,
            });
        }
        const [prepared] =
            prepareDatasetForPublishing(
                {
                    translations: [],
                    commentaries: [],
                    datasets: [
                        {
                            ...NO_INFO,
                            id: datasetId,
                            books: [
                                {
                                    id: id as BookId,
                                    order: bookOrderMap.get(id) ?? 0,
                                    chapters: [...this.chapters.values()],
                                },
                            ],
                        },
                    ],
                },
                hashHex
            ).datasets ?? [];
        const book = prepared?.books[0];
        if (!book) {
            throw new Error(`There is no ${id}`);
        }
        const verses = book.chapters.flatMap((c) => c.chapter.content);
        return {
            book,
            result: {
                book: {
                    id,
                    name: bookIdMap.get('eng')?.get(id)?.commonName ?? id,
                    chapters: book.chapters.length,
                    verses: verses.length,
                    sha256: book.sha256 ?? '',
                    summary: book.chapters.map((c) => summarizeChapter(c)),
                },
                categories: [
                    ...new Set(
                        verses.flatMap((v) =>
                            'categories' in v ? v.categories : []
                        )
                    ),
                ],
                issues: issues.toJSON(),
            },
        };
    }
}

type DatasetChapter = DatasetDatasetBook['chapters'][number];

/** Only the hash of a book is needed, which doesn't have them. */
const NO_INFO = {
    name: '',
    englishName: '',
    website: '',
    licenseUrl: '',
    language: 'eng',
    textDirection: 'ltr',
} as const;

const hashHex = (text: string) =>
    createHash('sha256').update(text).digest('hex');

function summarizeChapter({ chapter }: DatasetChapter): ChapterSummary {
    const summary: ChapterSummary = {
        number: chapter.number,
        verses: chapter.content.length,
    };
    for (const verse of chapter.content) {
        if ('references' in verse) {
            summary.references =
                (summary.references ?? 0) + verse.references.length;
        } else if ('words' in verse) {
            summary.words = (summary.words ?? 0) + verse.words.length;
        } else {
            summary.categories = (summary.categories ?? 0) + 1;
        }
    }
    return summary;
}

// ---------------------------------------------------------------------------------------------------------- Entities

/** What is kept about each entity, so that the entities themselves are only loaded for their own files. */
export interface IndexedEntity {
    summary: EntitySummary;
    sha256: string;
    /** Which part of the parsed file it's in. */
    part: number;
    /** The others that it links to, such as "people/aaron_1". */
    links: string[];
}

export type EntitiesResult = {
    count: number;
    parts: number;
    issues: IssueLists;
};

/** Every entity is a file of the API, and every part is a step of publishing. */
export const ENTITIES_PER_PART = 400;

/**
 * Checks the entities of a file, and gives them to `save` in parts. A lexicon can have 20,000 entries, so not all of them
 * should be in memory more than once.
 */
export async function parseEntities(
    datasetId: string,
    collection: DatasetEntityType,
    files: AsyncIterable<{ text: string; path: string }>,
    issues: Issues,
    save: (part: number, entities: Entity[]) => Promise<void>
): Promise<{ index: IndexedEntity[]; parts: number }> {
    const { type, wrapper, schema } = COLLECTIONS[collection];
    const reader = new ValueReader(issues);
    const index: IndexedEntity[] = [];
    let part: Entity[] = [];
    let parts = 0;
    const flush = async () => {
        if (part.length > 0) {
            await save(parts, part);
            parts += 1;
            part = [];
        }
    };
    for await (const { text, path } of files) {
        const data = readJson(text, path, issues);
        if (data === undefined) {
            continue;
        }
        if (isApiList(data, collection)) {
            issues.warn({
                code: 'ignored_file',
                message: `The API makes this list from the ${collection}, so it isn’t used`,
                path,
            });
            continue;
        }
        for (const item of Array.isArray(data) ? data : [data]) {
            // In the API's own files, an entity is inside of an object with the links.
            const value =
                isObject(item) && isObject(item[wrapper])
                    ? item[wrapper]
                    : item;
            const id = isObject(value) ? value.id : undefined;
            const entity = reader.read(schema, value, `ID ${show(id)}`, {
                path,
            }) as Entity | null;
            if (!entity) {
                continue;
            }
            const problem = findProblem(collection, entity);
            if (problem) {
                issues.error({
                    code: 'data_invalid',
                    message: `${JSON.stringify(entity.id)}: ${problem}`,
                    path,
                });
                continue;
            }
            index.push({
                summary: summarizeEntity(collection, entity),
                sha256: hashDatasetEntity(
                    datasetId,
                    { type, id: entity.id, json: JSON.stringify(entity) },
                    hashHex
                ),
                part: parts,
                links: findLinks(entity),
            });
            part.push(entity);
            if (part.length >= ENTITIES_PER_PART) {
                await flush();
            }
        }
    }
    await flush();
    reader.finish();
    return { index, parts };
}

/** Whether it's a list like `/api/d/{dataset}/people.json`, which doesn't have everything. */
const isApiList = (data: Json, collection: DatasetEntityType) =>
    isObject(data) && isObject(data.dataset) && Array.isArray(data[collection]);

function findProblem(
    collection: DatasetEntityType,
    entity: Entity
): string | null {
    if (!ENTITY_ID.test(entity.id)) {
        return 'An ID is part of an address, so it can only have letters, digits, spaces, dots, dashes and underscores';
    }
    return collection === 'lexicon' && countOf(entity.senses) === 0
        ? 'It has no senses'
        : null;
}

/** Finds the entities that it links to. Everything else with an ID, such as a sense, has no type. */
function findLinks(entity: Entity): string[] {
    const links = Object.values(entity)
        .flat()
        .flatMap((v) =>
            isObject(v) &&
            typeof v.id === 'string' &&
            typeof v.type === 'string' &&
            isCollection(v.type)
                ? [`${v.type}/${v.id}`]
                : []
        );
    return [...new Set(links)];
}

const pick = (entity: Entity, ...fields: string[]): EntitySummary => ({
    id: entity.id,
    ...Object.fromEntries(
        fields.flatMap((f) => (entity[f] === undefined ? [] : [[f, entity[f]]]))
    ),
});

const countOf = (list: unknown) => (Array.isArray(list) ? list.length : 0);

function summarizeEntity(
    collection: DatasetEntityType,
    entity: Entity
): EntitySummary {
    switch (collection) {
        case 'people':
            return pick(
                entity,
                'name',
                'isProperName',
                'gender',
                'birthYear',
                'deathYear',
                'references'
            );
        case 'places':
            return pick(
                entity,
                'name',
                'featureType',
                'latitude',
                'longitude',
                'references'
            );
        case 'events':
            return pick(entity, 'name', 'startDate', 'references');
        case 'groups':
            return {
                ...pick(entity, 'name'),
                members: countOf(entity.members),
            };
        case 'lexicon': {
            const [first] = entity.senses as { lemma: string }[];
            return {
                ...pick(entity, 'language'),
                senses: [{ lemma: first?.lemma }],
            };
        }
        case 'categories':
            return {
                ...pick(entity, 'name', 'description', 'holiday'),
                verses: countOf(entity.verses),
            };
    }
}

/** Turns numbers back into lists of that length, because that's all that anyone looks at. */
export const expandSummary = ({
    verses,
    members,
    ...summary
}: EntitySummary): Entity => ({
    ...summary,
    ...(typeof verses === 'number' && { verses: new Array(verses) }),
    ...(typeof members === 'number' && { members: new Array(members) }),
    ...(summary.references === undefined && { references: [] }),
});
