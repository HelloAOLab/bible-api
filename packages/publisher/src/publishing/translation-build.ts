import {
    bookChapterAudioApiLink,
    generateApiForDataset,
    generateFilesForApi,
    type ApiOutput,
} from '@helloao/tools/generation/api.js';
import type {
    TranslationBook,
    TranslationBookChapter,
} from '@helloao/tools/generation/common-types.js';
import { simplifyChapter } from '@helloao/tools/generation/simple.js';
import {
    prepareDatasetForPublishing,
    type PublishableTranslation,
} from '@helloao/tools/publishing/dataset.js';
import { splitMergableFiles } from '@helloao/tools/publishing/merge.js';
import type { CodeHashes } from '@helloao/tools/publishing/versions.js';
import { getEnglishName, getNativeName } from 'all-iso-language-codes';
import { parseReference } from '../imports/audio.js';
import { hashBooks, toTranslation } from '../imports/content-hash.js';
import { loadBooks } from '../imports/parsed-files.js';
import type { ParsedBook } from '../imports/report.js';
import {
    Build,
    buildsPrefix,
    hashHex,
    loadJson,
    saveJson,
    toFile,
    type BuildOptions,
    type BuiltBook,
    type BuiltIndex,
    type Recording,
    type TranslationSource,
} from './build.js';
import { PUBLISH_OPTIONS } from './destination.js';

/** What the files of one book depend on in the other books: the links to the next chapter, its audio and its words, and the totals. */
interface OutlineChapter extends Pick<
    TranslationBookChapter,
    'thisChapterAudioLinks' | 'thisChapterAudioTimings'
> {
    number: number;
    verses: number;
    /** Whether it has a file with the words of its verses, and one for the simple text. */
    hasWords: boolean;
    hasSimpleWords: boolean;
}
interface OutlineBook {
    info: TranslationBook;
    /** The parsed file that it's in. */
    key: string;
    chapters: OutlineChapter[];
}
interface Outline {
    translation: Omit<PublishableTranslation, 'books'>;
    books: OutlineBook[];
}

/** Makes chapters that have only what matters about other books. */
function toOutlineChapters(
    chapters: OutlineBook['chapters']
): TranslationBookChapter[] {
    return chapters.map(
        ({ number, verses, hasWords, hasSimpleWords, ...audio }) => ({
            chapter: {
                number,
                content: Array.from({ length: verses }, (_, i) => ({
                    type: 'verse' as const,
                    number: i + 1,
                    content: ['x'],
                })),
                footnotes: [],
            },
            ...audio,
            ...(hasWords && {
                thisChapterWords: hasSimpleWords
                    ? { 1: [{ contentIndex: 0, start: 0, end: 1 }] }
                    : {},
            }),
        })
    );
}

const hasSimpleWords = ({
    chapter,
    thisChapterWords,
}: TranslationBookChapter) =>
    thisChapterWords !== undefined &&
    Object.keys(simplifyChapter(chapter, thisChapterWords).words).length > 0;

/** The files of a translation. */
export class TranslationBuild extends Build {
    constructor(
        bucket: R2Bucket,
        protected override readonly source: TranslationSource,
        codeHashes: CodeHashes | null,
        options?: BuildOptions
    ) {
        super(bucket, source, codeHashes, options);
    }

    /** Makes the files that aren't about a single book. They are needed for all others, so call it first. */
    override async buildIndex(): Promise<BuiltIndex> {
        return await this.cached('index.json.gz', async () => {
            const { api, files: all } = this.generate(await this.outline());
            const { files, merged } = splitMergableFiles(all);
            const completeFiles = completeOf(api);
            const { translation } = completeFiles[0];
            const paths = [
                translation.completeTranslationApiLink,
                translation.simpleCompleteTranslationApiLink,
            ];
            return {
                files: files
                    .filter((f) => f.path === translation.listOfBooksApiLink)
                    .map((f) => toFile(f.path, f.content)),
                merged,
                complete: completeFiles.map((content, i) => {
                    const json = JSON.stringify({ ...content, books: [] });
                    if (!json.endsWith('"books":[]}')) {
                        throw new Error('The books are not at the end');
                    }
                    return { path: paths[i] ?? '', start: json.slice(0, -2) };
                }),
            };
        });
    }

    /** Makes the files of one book. */
    override async buildBook(bookId: string): Promise<BuiltBook> {
        return await this.cached(`books/${bookId}.json.gz`, async () => {
            const outline = await this.outline();
            const chapters = await this.loadChapters(outline, bookId);
            const { api, files } = this.generate(outline, {
                id: bookId,
                chapters,
            });
            const recordings = this.findRecordings(outline, bookId, chapters);
            const index = outline.books.findIndex((b) => b.info.id === bookId);
            return {
                files: files
                    .filter((f) => belongsTo(f.content, bookId))
                    .map((f) => toFile(f.path, f.content)),
                complete: completeOf(api).map((c) =>
                    JSON.stringify(c.books[index])
                ),
                ...(recordings.length > 0 && { recordings }),
            };
        });
    }

    private recordingPath(
        { translation }: Outline,
        bookId: string,
        chapter: number,
        reader: string
    ) {
        return bookChapterAudioApiLink(
            translation.id,
            bookId,
            chapter,
            reader,
            this.pathPrefix
        );
    }

    private findRecordings(
        outline: Outline,
        bookId: string,
        chapters: readonly TranslationBookChapter[]
    ): Recording[] {
        return chapters.flatMap(({ chapter, thisChapterAudioLinks }) =>
            Object.entries(thisChapterAudioLinks).flatMap(([reader, link]) => {
                const recording = parseReference(link);
                const path = this.recordingPath(
                    outline,
                    bookId,
                    chapter.number,
                    reader
                );
                return recording ? [{ path, ...recording }] : [];
            })
        );
    }

    /** Replaces the references to recordings with where they will be. */
    private withAudioLinks(
        outline: Outline,
        bookId: string,
        chapters: TranslationBookChapter[]
    ): TranslationBookChapter[] {
        return chapters.map((chapter) => ({
            ...chapter,
            thisChapterAudioLinks: Object.fromEntries(
                Object.entries(chapter.thisChapterAudioLinks).map(
                    ([reader, link]) => [
                        reader,
                        parseReference(link)
                            ? this.origin +
                              this.recordingPath(
                                  outline,
                                  bookId,
                                  chapter.chapter.number,
                                  reader
                              )
                            : link,
                    ]
                )
            ),
        }));
    }

    /** Generates the files, with only the outline of all books except for one. */
    private generate(
        outline: Outline,
        full?: { id: string; chapters: TranslationBookChapter[] }
    ) {
        const { translation, books } = outline;
        const api = generateApiForDataset(
            {
                translations: [
                    {
                        ...translation,
                        books: books.map(({ info, chapters }) => ({
                            ...info,
                            chapters: this.withAudioLinks(
                                outline,
                                info.id,
                                info.id === full?.id
                                    ? full.chapters
                                    : toOutlineChapters(chapters)
                            ),
                        })),
                    },
                ],
                commentaries: [],
            },
            {
                ...PUBLISH_OPTIONS,
                getEnglishName,
                getNativeName,
                pathPrefix: this.pathPrefix,
            }
        );
        return { api, files: generateFilesForApi(api) };
    }

    private async outline(): Promise<Outline> {
        const { contentSha256, parsedBooks, readMetadata, revisionId } =
            this.source;
        // The same for all builds of the revision.
        const key = `${buildsPrefix(revisionId)}outline.json.gz`;
        const existing = await loadJson<Outline>(this.bucket, key);
        if (existing) {
            return existing;
        }
        const translation = toTranslation(await readMetadata());
        const books: (OutlineBook & { sha256: string })[] = [];
        for (const parsed of parsedBooks) {
            const book = await this.prepareBook(translation, parsed);
            const { chapters, ...info } = book;
            books.push({
                info,
                key: parsed.key,
                chapters: chapters.map((c) => ({
                    number: c.chapter.number,
                    verses: c.chapter.content.filter((v) => v.type === 'verse')
                        .length,
                    hasWords: c.thisChapterWords !== undefined,
                    hasSimpleWords: hasSimpleWords(c),
                    thisChapterAudioLinks: c.thisChapterAudioLinks,
                    thisChapterAudioTimings: c.thisChapterAudioTimings,
                })),
                sha256: info.sha256 ?? '',
            });
        }
        const sha256 = hashBooks(
            translation,
            books.map((b) => b.sha256)
        );
        if (sha256 !== contentSha256) {
            throw new Error('The parsed files are not the ones of the import');
        }
        const { books: none, ...rest } = translation;
        const outline: Outline = {
            translation: { ...rest, sha256 },
            books: books.map(({ sha256, ...book }) => book),
        };
        await saveJson(this.bucket, key, outline);
        return outline;
    }

    private async prepareBook(
        translation: PublishableTranslation,
        { bookId, key }: ParsedBook
    ) {
        const book = (await loadBooks(this.bucket, key)).find(
            (b) => b.id === bookId
        );
        const [prepared] = prepareDatasetForPublishing(
            {
                translations: [{ ...translation, books: book ? [book] : [] }],
                commentaries: [],
            },
            hashHex
        ).translations;
        const [result] = prepared?.books ?? [];
        if (!result) {
            throw new Error(`There is no ${bookId} in ${key}`);
        }
        return result;
    }

    private async loadChapters(outline: Outline, bookId: string) {
        const parsed = this.source.parsedBooks.find((b) => b.bookId === bookId);
        if (!parsed) {
            throw new Error(`There is no book ${bookId}`);
        }
        const { chapters } = await this.prepareBook(
            { ...outline.translation, books: [] },
            parsed
        );
        return chapters;
    }
}

type Complete = ApiOutput['translationComplete'][number];

function completeOf(api: ApiOutput) {
    const [complete] = api.translationComplete;
    const [simple] = api.simpleTranslationComplete;
    if (!complete || !simple) {
        throw new Error('There are no complete files');
    }
    return [complete, simple] as const satisfies [
        Complete,
        { books: unknown[] },
    ];
}

/** Whether a generated file is about the book. */
function belongsTo(content: unknown, bookId: string): boolean {
    const { book, bookId: id } = content as {
        book?: { id: string };
        bookId?: string;
    };
    return (book?.id ?? id) === bookId;
}
