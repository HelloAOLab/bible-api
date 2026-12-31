import type { ParseMessage } from '../parser/types.js';
import type {
    Commentary,
    CommentaryBook,
    CommentaryBookChapter,
    CommentaryProfile,
    Dataset,
    DatasetBook,
    DatasetBookChapter,
    DatasetCategory,
    DatasetEvent,
    DatasetLexiconEntry,
    DatasetPeopleGroup,
    DatasetPerson,
    DatasetPlace,
    Translation,
    TranslationBook,
    TranslationBookChapter,
} from '../generation/common-types.js';
import { sha256Hex } from './hash.js';

// These types match the ones in generation/dataset.ts, and are interchangeable with them.
// They are declared here so that this module can be compiled without the parsers. They aren't moved out of dataset.ts
// because editing that file changes its code hash (see tools/build.ts), which makes the CLI re-import every source.

export interface PublishableTranslationBook extends TranslationBook {
    chapters: TranslationBookChapter[];
}

export interface PublishableTranslation extends Translation {
    books: PublishableTranslationBook[];
}

export interface PublishableCommentaryBook extends CommentaryBook {
    chapters: CommentaryBookChapter[];
}

export interface PublishableCommentary extends Commentary {
    books: PublishableCommentaryBook[];
    profiles: (CommentaryProfile & { content: string[] })[];
}

export interface PublishableDatasetBook extends DatasetBook {
    chapters: DatasetBookChapter[];
}

export interface PublishableDataset extends Dataset {
    books: PublishableDatasetBook[];
    people?: DatasetPerson[];
    places?: DatasetPlace[];
    events?: DatasetEvent[];
    peopleGroups?: DatasetPeopleGroup[];
    lexicon?: DatasetLexiconEntry[];
    categories?: DatasetCategory[];
}

/**
 * The items to publish. Interchangeable with `DatasetOutput` from generation/dataset.ts.
 */
export interface PublishableOutput {
    translations: PublishableTranslation[];
    commentaries: PublishableCommentary[];
    datasets?: PublishableDataset[];
    parseMessages?: { [key: string]: ParseMessage[] };
}

/**
 * Gets the lowercase hex SHA-256 hash of the given UTF-8 text.
 * Programs that run on Node.js can provide a native implementation, which is faster than the default one.
 */
export type HashText = (text: string) => string;

/**
 * The order that is stored for books that don't have one.
 */
const DEFAULT_BOOK_ORDER = 9999;

/**
 * Hashes the given values. Each value is hashed as a line of JSON, so that missing values are the same as null
 * and so that adjacent values can't run together.
 */
function hashValues(hashText: HashText, values: readonly unknown[]): string {
    return hashText(
        values.map((value) => `${JSON.stringify(value ?? null)}\n`).join('')
    );
}

/**
 * Hashes everything that is published for a translation's chapter.
 * The audio lists contain [reader, value] pairs that are sorted by reader.
 */
export function hashTranslationChapter(
    translationId: string,
    bookId: string,
    chapter: {
        readonly number: number;
        readonly json: string;
        readonly audioUrls: readonly (readonly [string, string])[];
        readonly audioTimings: readonly (readonly [string, string])[];
        readonly wordsJson: string | null;
    },
    hashText: HashText = sha256Hex
): string {
    return hashValues(hashText, [
        translationId,
        bookId,
        chapter.number,
        chapter.json,
        chapter.audioUrls,
        chapter.audioTimings,
        chapter.wordsJson === null ? [] : [chapter.wordsJson],
    ]);
}

/**
 * Hashes a translation's book, including the hashes of its chapters.
 */
export function hashTranslationBook(
    translationId: string,
    book: {
        readonly id: string;
        readonly order: number;
        readonly name: string;
        readonly commonName: string;
        readonly shortName?: string | null | undefined;
        readonly title?: string | null | undefined;
        readonly isApocryphal?: boolean | number | null | undefined;
    },
    chapterHashes: readonly string[],
    hashText: HashText = sha256Hex
): string {
    return hashValues(hashText, [
        translationId,
        book.id,
        book.order,
        book.name,
        book.commonName,
        book.shortName,
        book.title,
        chapterHashes.length,
        !!book.isApocryphal,
        chapterHashes,
    ]);
}

/**
 * Hashes a translation, including the hashes of its books.
 * @param licenseJson The JSON of the translation's structured license, if it has one.
 */
export function hashTranslation(
    translation: Omit<
        Translation,
        'license' | 'shortName' | 'textDirection'
    > & {
        readonly shortName?: string | null | undefined;
        readonly textDirection: string;
    },
    licenseJson: string | null,
    bookHashes: readonly string[],
    hashText: HashText = sha256Hex
): string {
    return hashValues(hashText, [
        translation.id,
        translation.name,
        translation.language,
        translation.shortName,
        translation.englishName,
        translation.textDirection,
        translation.website,
        translation.licenseUrl,
        translation.licenseNotes,
        translation.licenseNotice,
        licenseJson,
        bookHashes,
    ]);
}

/**
 * Hashes a commentary's chapter.
 * The audio lists contain [reader, value] pairs that are sorted by reader.
 */
export function hashCommentaryChapter(
    commentaryId: string,
    bookId: string,
    chapter: {
        readonly number: number;
        readonly introduction?: string | null | undefined;
        readonly json: string;
        readonly audioUrls?: readonly (readonly [string, string])[];
        readonly audioTimings?: readonly (readonly [string, string])[];
    },
    hashText: HashText = sha256Hex
): string {
    const { audioUrls = [], audioTimings = [] } = chapter;
    return hashValues(hashText, [
        commentaryId,
        bookId,
        chapter.number,
        chapter.introduction,
        chapter.json,
        // Most commentaries have no audio, and their hashes were made before there could be any.
        ...(audioUrls.length + audioTimings.length > 0
            ? [audioUrls, audioTimings]
            : []),
    ]);
}

/**
 * Hashes a commentary's book, including the hashes of its chapters.
 */
export function hashCommentaryBook(
    commentaryId: string,
    book: {
        readonly id: string;
        readonly order: number;
        readonly name: string;
        readonly commonName: string;
        readonly introduction?: string | null | undefined;
        readonly introductionSummary?: string | null | undefined;
    },
    chapterHashes: readonly string[],
    hashText: HashText = sha256Hex
): string {
    return hashValues(hashText, [
        commentaryId,
        book.id,
        book.order,
        book.name,
        book.commonName,
        chapterHashes.length,
        book.introduction,
        book.introductionSummary,
        chapterHashes,
    ]);
}

/**
 * Hashes a commentary's profile.
 */
export function hashCommentaryProfile(
    commentaryId: string,
    profile: { readonly id: string; readonly json: string },
    hashText: HashText = sha256Hex
): string {
    return hashValues(hashText, [commentaryId, profile.id, profile.json]);
}

/**
 * Hashes a commentary, including the hashes of its books and profiles.
 */
export function hashCommentary(
    commentary: Omit<Commentary, 'textDirection'> & {
        readonly textDirection: string;
    },
    bookHashes: readonly string[],
    profileHashes: readonly string[],
    hashText: HashText = sha256Hex
): string {
    return hashValues(hashText, [
        commentary.id,
        commentary.name,
        commentary.language,
        commentary.englishName,
        commentary.textDirection,
        commentary.website,
        commentary.licenseUrl,
        commentary.licenseNotes,
        commentary.licenseNotice,
        bookHashes,
        profileHashes,
    ]);
}

/**
 * Hashes a dataset's chapter.
 */
export function hashDatasetChapter(
    datasetId: string,
    bookId: string,
    chapter: { readonly number: number; readonly json: string },
    hashText: HashText = sha256Hex
): string {
    return hashValues(hashText, [
        datasetId,
        bookId,
        chapter.number,
        chapter.json,
    ]);
}

/**
 * Hashes a dataset's book, including the hashes of its chapters.
 */
export function hashDatasetBook(
    datasetId: string,
    book: { readonly id: string; readonly order: number },
    chapterHashes: readonly string[],
    hashText: HashText = sha256Hex
): string {
    return hashValues(hashText, [
        datasetId,
        book.id,
        book.order,
        chapterHashes.length,
        chapterHashes,
    ]);
}

/**
 * Hashes one of a dataset's entities (a person, place, event, people group, lexicon entry, or category).
 */
export function hashDatasetEntity(
    datasetId: string,
    entity: {
        readonly type: string;
        readonly id: string;
        readonly json: string;
    },
    hashText: HashText = sha256Hex
): string {
    return hashValues(hashText, [
        datasetId,
        entity.type,
        entity.id,
        entity.json,
    ]);
}

/**
 * Hashes a dataset, including the hashes of its books and entities.
 */
export function hashDataset(
    dataset: Omit<Dataset, 'textDirection'> & {
        readonly textDirection: string;
    },
    bookHashes: readonly string[],
    entityHashes: readonly string[],
    hashText: HashText = sha256Hex
): string {
    return hashValues(hashText, [
        dataset.id,
        dataset.name,
        dataset.language,
        dataset.englishName,
        dataset.textDirection,
        dataset.website,
        dataset.licenseUrl,
        dataset.licenseNotes,
        bookHashes,
        entityHashes,
    ]);
}

/**
 * Prepares the given dataset for `generateApiForDataset()`.
 *
 * Every publisher (the CLI and the publishing service) has to call this first, so that they generate identical files
 * no matter where the dataset came from (parsed sources or a database). It returns a dataset that:
 *
 * - only has the documented fields of each translation, commentary, dataset and book, in a fixed order,
 * - has its books, chapters, readers, profiles and entities in a fixed order, and
 * - has the `sha256` of each translation, commentary, dataset and book, which covers only what is published.
 *   Hashes in the input are ignored.
 *
 * The input isn't changed.
 * @param dataset The dataset to prepare.
 * @param hashText The function to hash with. Must return the same hashes as the default one.
 */
export function prepareDatasetForPublishing<Author = never>(
    dataset: PublishableOutput & { authors?: Author[] },
    hashText: HashText = sha256Hex
): PublishableOutput & { authors?: Author[] } {
    const output: PublishableOutput & { authors?: Author[] } = {
        translations: dataset.translations.map((t) =>
            prepareTranslation(t, hashText)
        ),
        commentaries: dataset.commentaries.map((c) =>
            prepareCommentary(c, hashText)
        ),
    };
    if (dataset.datasets) {
        output.datasets = dataset.datasets.map((d) =>
            prepareDataset(d, hashText)
        );
    }
    if (dataset.authors) {
        // They are the same in a database, and their files have no hashes.
        output.authors = dataset.authors;
    }
    if (dataset.parseMessages) {
        output.parseMessages = dataset.parseMessages;
    }
    return output;
}

function prepareTranslation(
    translation: PublishableTranslation,
    hashText: HashText
): PublishableTranslation {
    const books = sortBooks(translation.books).map((book) =>
        prepareTranslationBook(translation.id, book, hashText)
    );
    const { licenseNotes, licenseNotice, license, shortName } = translation;
    const info: Translation = {
        id: translation.id,
        name: translation.name,
        website: translation.website,
        licenseUrl: translation.licenseUrl,
        ...(licenseNotes ? { licenseNotes } : {}),
        ...(licenseNotice ? { licenseNotice } : {}),
        ...(license ? { license } : {}),
        ...(shortName ? { shortName } : {}),
        englishName: translation.englishName,
        language: translation.language,
        textDirection: translation.textDirection,
    };
    return {
        ...info,
        sha256: hashTranslation(
            info,
            license ? JSON.stringify(license) : null,
            books.map((b) => b.sha256),
            hashText
        ),
        books,
    };
}

function prepareTranslationBook(
    translationId: string,
    book: PublishableTranslationBook,
    hashText: HashText
): PublishableTranslationBook & { sha256: string } {
    const chapters = sortChapters(book.chapters).map(
        (chapter): TranslationBookChapter => ({
            ...chapter,
            thisChapterAudioLinks: sortReaders(chapter.thisChapterAudioLinks),
            thisChapterAudioTimings: sortReaders(
                chapter.thisChapterAudioTimings
            ),
        })
    );
    const info: TranslationBook = {
        id: book.id,
        name: book.name,
        commonName: book.commonName,
        ...(book.shortName ? { shortName: book.shortName } : {}),
        title: book.title ?? null,
        order: book.order ?? DEFAULT_BOOK_ORDER,
        ...(book.isApocryphal ? { isApocryphal: true } : {}),
    };
    const chapterHashes = chapters.map((c) =>
        hashTranslationChapter(
            translationId,
            book.id,
            {
                number: c.chapter.number,
                json: JSON.stringify(c.chapter),
                audioUrls: Object.entries(c.thisChapterAudioLinks),
                audioTimings: Object.entries(
                    c.thisChapterAudioTimings ?? {}
                ).map(([reader, verses]) => [reader, JSON.stringify(verses)]),
                wordsJson: c.thisChapterWords
                    ? JSON.stringify(c.thisChapterWords)
                    : null,
            },
            hashText
        )
    );
    return {
        ...info,
        sha256: hashTranslationBook(
            translationId,
            info,
            chapterHashes,
            hashText
        ),
        chapters,
    };
}

function prepareCommentary(
    commentary: PublishableCommentary,
    hashText: HashText
): PublishableCommentary {
    const books = sortBooks(commentary.books).map((book) =>
        prepareCommentaryBook(commentary.id, book, hashText)
    );
    const profiles = sortById(commentary.profiles);
    const info: Commentary = {
        id: commentary.id,
        name: commentary.name,
        website: commentary.website,
        licenseUrl: commentary.licenseUrl,
        licenseNotes: commentary.licenseNotes ?? null,
        ...(commentary.licenseNotice
            ? { licenseNotice: commentary.licenseNotice }
            : {}),
        englishName: commentary.englishName,
        language: commentary.language,
        textDirection: commentary.textDirection,
    };
    return {
        ...info,
        sha256: hashCommentary(
            info,
            books.map((b) => b.sha256),
            profiles.map((p) =>
                hashCommentaryProfile(
                    commentary.id,
                    { id: p.id, json: JSON.stringify(p) },
                    hashText
                )
            ),
            hashText
        ),
        books,
        profiles,
    };
}

function prepareCommentaryBook(
    commentaryId: string,
    book: PublishableCommentaryBook,
    hashText: HashText
): PublishableCommentaryBook & { sha256: string } {
    const chapters = sortChapters(book.chapters).map(
        (chapter): CommentaryBookChapter => {
            const links = sortReaders(chapter.thisChapterAudioLinks);
            const timings = sortReaders(chapter.thisChapterAudioTimings);
            return {
                chapter: chapter.chapter,
                // Left out if there are none, because most commentaries have no audio.
                ...(Object.keys(links).length > 0 && {
                    thisChapterAudioLinks: links,
                }),
                ...(Object.keys(timings).length > 0 && {
                    thisChapterAudioTimings: timings,
                }),
            };
        }
    );
    const info: CommentaryBook = {
        id: book.id,
        name: book.name,
        commonName: book.commonName,
        introduction: book.introduction ?? undefined,
        introductionSummary: book.introductionSummary ?? undefined,
        order: book.order ?? DEFAULT_BOOK_ORDER,
    };
    const chapterHashes = chapters.map((c) =>
        hashCommentaryChapter(
            commentaryId,
            book.id,
            {
                number: c.chapter.number,
                introduction: c.chapter.introduction,
                json: JSON.stringify(c.chapter),
                audioUrls: Object.entries(c.thisChapterAudioLinks ?? {}),
                audioTimings: Object.entries(
                    c.thisChapterAudioTimings ?? {}
                ).map(([reader, verses]) => [reader, JSON.stringify(verses)]),
            },
            hashText
        )
    );
    return {
        ...info,
        sha256: hashCommentaryBook(commentaryId, info, chapterHashes, hashText),
        chapters,
    };
}

/**
 * The entity collections of a dataset, in order of the type that they are hashed with.
 */
const ENTITY_COLLECTIONS = [
    ['category', 'categories'],
    ['event', 'events'],
    ['lexicon', 'lexicon'],
    ['peopleGroup', 'peopleGroups'],
    ['person', 'people'],
    ['place', 'places'],
] as const;

function prepareDataset(
    dataset: PublishableDataset,
    hashText: HashText
): PublishableDataset {
    const books = sortBooks(dataset.books).map((book) =>
        prepareDatasetBook(dataset.id, book, hashText)
    );

    const entities: Partial<PublishableDataset> = {};
    const entityHashes: string[] = [];
    for (const [type, key] of ENTITY_COLLECTIONS) {
        const sorted = sortById<{ id: string }>(dataset[key] ?? []);
        // Empty collections are left out, since they can't be told apart from missing ones in a database.
        if (sorted.length === 0) {
            continue;
        }
        Object.assign(entities, { [key]: sorted });
        for (const entity of sorted) {
            entityHashes.push(
                hashDatasetEntity(
                    dataset.id,
                    { type, id: entity.id, json: JSON.stringify(entity) },
                    hashText
                )
            );
        }
    }

    const info: Dataset = {
        id: dataset.id,
        name: dataset.name,
        website: dataset.website,
        licenseUrl: dataset.licenseUrl,
        licenseNotes: dataset.licenseNotes ?? null,
        englishName: dataset.englishName,
        language: dataset.language,
        textDirection: dataset.textDirection,
    };
    return {
        ...info,
        sha256: hashDataset(
            info,
            books.map((b) => b.sha256),
            entityHashes,
            hashText
        ),
        books,
        ...entities,
    };
}

function prepareDatasetBook(
    datasetId: string,
    book: PublishableDatasetBook,
    hashText: HashText
): PublishableDatasetBook & { sha256: string } {
    const chapters = sortChapters(book.chapters).map(sortReferences);
    const info: DatasetBook = {
        id: book.id,
        order: book.order ?? DEFAULT_BOOK_ORDER,
    };
    const chapterHashes = chapters.map((c) =>
        hashDatasetChapter(
            datasetId,
            book.id,
            { number: c.chapter.number, json: JSON.stringify(c.chapter) },
            hashText
        )
    );
    return {
        ...info,
        sha256: hashDatasetBook(datasetId, info, chapterHashes, hashText),
        chapters,
    };
}

/**
 * Sorts the cross references of each verse by their score, highest first.
 * The CLI's database stores them unsorted, so the hash that it uses to detect changes to a dataset
 * can be different from the published one.
 */
function sortReferences(chapter: DatasetBookChapter): DatasetBookChapter {
    return {
        ...chapter,
        chapter: {
            ...chapter.chapter,
            content: chapter.chapter.content.map((verse) =>
                'references' in verse
                    ? {
                          ...verse,
                          references: [...verse.references].sort(
                              (a, b) => b.score - a.score
                          ),
                      }
                    : verse
            ),
        },
    };
}

function compareStrings(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

function sortById<T extends { id: string }>(items: readonly T[]): T[] {
    return [...items].sort((a, b) => compareStrings(a.id, b.id));
}

function sortBooks<T extends { id: string; order: number }>(
    books: readonly T[]
): T[] {
    return [...books].sort(
        (a, b) =>
            (a.order ?? DEFAULT_BOOK_ORDER) - (b.order ?? DEFAULT_BOOK_ORDER) ||
            compareStrings(a.id, b.id)
    );
}

function sortChapters<T extends { chapter: { number: number } }>(
    chapters: readonly T[]
): T[] {
    return [...chapters].sort((a, b) => a.chapter.number - b.chapter.number);
}

/**
 * Sorts a map of readers by name, and leaves out the readers that don't have a value.
 */
function sortReaders<T>(readers: Record<string, T> | undefined) {
    return Object.fromEntries(
        Object.entries(readers ?? {})
            .filter(([, value]) => !!value)
            .sort(([a], [b]) => compareStrings(a, b))
    );
}
