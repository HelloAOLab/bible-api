import { bookOrderMap } from '@helloao/tools/generation/book-order.js';
import {
    generateApiForDataset,
    generateFilesForApi,
    type ApiOutput,
} from '@helloao/tools/generation/api.js';
import type {
    DatasetChapterVerseContent,
    DatasetEntityType,
} from '@helloao/tools/generation/common-types.js';
import type { DatasetDatasetBook } from '@helloao/tools/generation/dataset.js';
import type { VerseRef } from '@helloao/tools/utils.js';
import type { PublishableDataset } from '@helloao/tools/publishing/dataset.js';
import { splitMergableFiles } from '@helloao/tools/publishing/merge.js';
import type { CodeHashes } from '@helloao/tools/publishing/versions.js';
import { getEnglishName, getNativeName } from 'all-iso-language-codes';
import { hashDatasetContent, toDataset } from '../imports/content-hash.js';
import { entityPartId, type DatasetIndex } from '../imports/datasets.js';
import {
    COLLECTION_NAMES,
    COLLECTIONS,
    entityFileName,
    expandSummary,
    isCollection,
    type ChapterSummary,
    type Entity,
} from '../imports/parse-dataset.js';
import {
    loadBook,
    loadDatasetIndex,
    loadEntities,
} from '../imports/parsed-files.js';
import {
    Build,
    toFile,
    type BuildOptions,
    type BuiltBook,
    type BuiltIndex,
    type DatasetSource,
} from './build.js';
import { PUBLISH_OPTIONS } from './destination.js';

type Books = PublishableDataset['books'];

/** The collections whose references say what is in a chapter. */
const IN_CHAPTERS = ['people', 'places', 'events'] as const;

/**
 * The files of a dataset. They are made from one book, or one part of the entities, at a time. Of everything else, only the
 * index is there, which has what the other files say about it. A dataset with entities, but without books, gets chapters
 * that list them. Those are made one book at a time too.
 */
export class DatasetBuild extends Build {
    private index: Promise<DatasetIndex> | null = null;

    constructor(
        bucket: R2Bucket,
        protected override readonly source: DatasetSource,
        codeHashes: CodeHashes | null,
        options?: BuildOptions
    ) {
        super(bucket, source, codeHashes, options);
    }

    /** The parts of the entities come first, because the chapters lead to them. */
    override async listBooks(): Promise<string[]> {
        const { parsedBooks } = this.source;
        const { books } = await this.loadIndex();
        const own = new Set(books.map((b) => b.id));
        return [
            ...parsedBooks.map((b) => b.bookId).filter((id) => !own.has(id)),
            ...own,
            ...(await this.listDerivedBooks()),
        ];
    }

    /** The books that only list the entities that are in them. */
    private async listDerivedBooks(): Promise<string[]> {
        const { books, entities } = await this.loadIndex();
        if (books.length > 0) {
            return [];
        }
        const ids = new Set(
            IN_CHAPTERS.flatMap((c) => entities[c] ?? []).flatMap((e) =>
                (e.summary.references as VerseRef[]).map((r) => r.book)
            )
        );
        return [...ids].sort(
            (a, b) => (bookOrderMap.get(a) ?? 0) - (bookOrderMap.get(b) ?? 0)
        );
    }

    protected override async findBook(path: string): Promise<string | null> {
        const [folder = '', file = ''] = path.split('/').slice(-2);
        if (!isCollection(folder)) {
            return await super.findBook(path);
        }
        const { entities } = await this.loadIndex();
        const entity = entities[folder]?.find(
            ({ summary }) => `${entityFileName(summary.id)}.json` === file
        );
        return entity ? entityPartId(folder, entity.part) : null;
    }

    override async buildIndex(): Promise<BuiltIndex> {
        return await this.cached('index.json.gz', async () => {
            const { books } = await this.loadIndex();
            // There is a list of all verses that have categories.
            const loaded = new Map<string, DatasetDatasetBook>();
            for (const { id, chapters } of books) {
                if (chapters.some((c) => c.categories)) {
                    loaded.set(id, await this.loadBook(id));
                }
            }
            const api = await this.generate({ books: loaded });
            const { files, merged } = splitMergableFiles(
                generateFilesForApi(api)
            );
            const others = new Set([
                ...chapterFiles(api).map((f) => f.path),
                ...entityFiles(api).map((f) => f.path),
            ]);
            const own = files.filter((f) => !others.has(f.path));
            // The list of books is the first file that apps read, so it comes last.
            const isLast = (path: string) => path.endsWith('/books.json');
            return {
                files: [
                    ...own.filter((f) => !isLast(f.path)),
                    ...own.filter((f) => isLast(f.path)),
                ].map((f) => toFile(f.path, f.content)),
                merged,
                complete: [],
            };
        });
    }

    override async buildBook(bookId: string): Promise<BuiltBook> {
        return await this.cached(`books/${bookId}.json.gz`, async () => {
            const [collection = ''] = bookId.split('-');
            if (isCollection(collection)) {
                const entities = await loadEntities(
                    this.bucket,
                    this.keyOf(bookId)
                );
                const api = await this.generate({
                    entities: { collection, entities },
                });
                const ids = new Set(entities.map((e) => e.id));
                return {
                    files: entityFiles(api)
                        .filter((f) => ids.has(f.id))
                        .map((f) => toFile(f.path, f.content)),
                    complete: [],
                };
            }
            const { books } = await this.loadIndex();
            const api = await this.generate(
                books.some((b) => b.id === bookId)
                    ? {
                          books: new Map([
                              [bookId, await this.loadBook(bookId)],
                          ]),
                      }
                    : {}
            );
            return {
                files: chapterFiles(api)
                    .filter((f) => f.bookId === bookId)
                    .map((f) => toFile(f.path, f.content)),
                complete: [],
            };
        });
    }

    /** Generates the files. Everything that isn't given is only there as far as the index has it. */
    private async generate({
        books: loaded,
        entities: own,
    }: {
        books?: ReadonlyMap<string, DatasetDatasetBook>;
        entities?: { collection: DatasetEntityType; entities: Entity[] };
    }): Promise<ApiOutput> {
        const { books, entities } = await this.loadIndex();
        const replaced = new Map(own?.entities.map((e) => [e.id, e]));
        const collections = COLLECTION_NAMES.flatMap((name) => {
            const list = entities[name];
            return list
                ? [
                      [
                          COLLECTIONS[name].field,
                          list.map(
                              ({ summary }) =>
                                  (name === own?.collection &&
                                      replaced.get(summary.id)) ||
                                  expandSummary(summary)
                          ),
                      ] as const,
                  ]
                : [];
        });
        const info = toDataset(await this.source.readMetadata());
        const dataset = {
            ...info,
            sha256: this.source.contentSha256,
            books: books.map(
                ({ id, sha256, chapters }) =>
                    loaded?.get(id) ?? {
                        id,
                        order: bookOrderMap.get(id) ?? 0,
                        sha256,
                        chapters: chapters.map(expandChapter),
                    }
            ) as Books,
            ...Object.fromEntries(collections),
        } satisfies PublishableDataset;
        return generateApiForDataset(
            { translations: [], commentaries: [], datasets: [dataset] },
            {
                ...PUBLISH_OPTIONS,
                getEnglishName,
                getNativeName,
                pathPrefix: this.pathPrefix,
            }
        );
    }

    private async loadIndex(): Promise<DatasetIndex> {
        const load = async () => {
            const { contentSha256, parsedIndex, readMetadata } = this.source;
            const index = await loadDatasetIndex(this.bucket, parsedIndex);
            const { books, entities } = index;
            const sha256 = hashDatasetContent(
                await readMetadata(),
                books,
                entities
            );
            if (sha256 !== contentSha256) {
                throw new Error('The index is not the one of the import');
            }
            return index;
        };
        return await (this.index ??= load());
    }

    private keyOf(bookId: string): string {
        const key = this.source.parsedBooks.find(
            (b) => b.bookId === bookId
        )?.key;
        if (!key) {
            throw new Error(`There is no ${bookId}`);
        }
        return key;
    }

    private loadBook(bookId: string) {
        return loadBook<DatasetDatasetBook>(
            this.bucket,
            this.keyOf(bookId),
            bookId
        );
    }
}

/** Makes a chapter with as many verses, references and words, because the totals are in every file. */
function expandChapter({
    number,
    verses,
    references,
    words,
    categories,
}: ChapterSummary): Books[number]['chapters'][number] {
    const counted = [
        ...(references === undefined
            ? []
            : [{ references: new Array(references) }]),
        ...(words === undefined ? [] : [{ words: new Array(words) }]),
        // The dataset says where the list of them is.
        ...(categories === undefined ? [] : [{ categories: [] }]),
    ];
    return {
        chapter: {
            number,
            content: Array.from({ length: verses }, (_, i) => ({
                verse: i + 1,
                ...counted[i],
            })) as unknown as DatasetChapterVerseContent[],
        },
    };
}

const chapterFiles = (api: ApiOutput) =>
    [
        ...(api.datasetBookChapters ?? []),
        ...(api.datasetEntityBookChapters ?? []),
    ].map((content) => ({
        bookId: content.book.id,
        path: content.thisChapterLink,
        content,
    }));

const entityFiles = (api: ApiOutput) => [
    ...(api.datasetPeopleContents ?? []).map((content) => ({
        id: content.person.id,
        path: content.thisPersonApiLink,
        content,
    })),
    ...(api.datasetPlaceContents ?? []).map((content) => ({
        id: content.place.id,
        path: content.thisPlaceApiLink,
        content,
    })),
    ...(api.datasetEventContents ?? []).map((content) => ({
        id: content.event.id,
        path: content.thisEventApiLink,
        content,
    })),
    ...(api.datasetPeopleGroupContents ?? []).map((content) => ({
        id: content.group.id,
        path: content.thisPeopleGroupApiLink,
        content,
    })),
    ...(api.datasetLexiconContents ?? []).map((content) => ({
        id: content.entry.id,
        path: content.thisLexiconEntryApiLink,
        content,
    })),
    ...(api.datasetCategoryContents ?? []).map((content) => ({
        id: content.category.id,
        path: content.thisCategoryApiLink,
        content,
    })),
];
