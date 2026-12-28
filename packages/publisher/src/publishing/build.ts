import { createHash } from 'node:crypto';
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
import type { S3UploadFile } from '@helloao/tools/publishing/s3-fetch-uploader.js';
import {
    getGeneratorVersion,
    hashJson,
    type CodeHashes,
} from '@helloao/tools/publishing/versions.js';
import { getEnglishName, getNativeName } from 'all-iso-language-codes';
import type { RevisionId, Sha256 } from '../ids.js';
import { parseReference } from '../imports/audio.js';
import { hashBooks, toTranslation } from '../imports/content-hash.js';
import type { TranslationMetadata } from '../imports/metadata.js';
import { loadBooks } from '../imports/parsed-files.js';
import type { ParsedBook } from '../imports/report.js';
import { putStream } from '../storage/streams.js';
import { deleteObjects } from '../storage/uploads.js';
import { PUBLISH_OPTIONS } from './destination.js';

// A build is all files of the API for one revision, in the staging bucket. It's made one book at a time, because the
// largest translations don't fit in the memory of a Worker. The files of a book are in one object, which is much
// faster than storing thousands of them separately.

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

interface BuiltFile {
    path: string;
    /** In base64, like S3 has it. */
    sha256: string;
    content: string;
}
interface BuiltBook {
    files: BuiltFile[];
    /** The book in each of the files that have the whole translation. */
    complete: string[];
    /** The recordings that were uploaded for it. Missing if there are none. */
    recordings?: Recording[];
}
/** A recording of a chapter, which is only in the source repository. */
export interface Recording {
    path: string;
    /** In hex, like in the source repository. */
    sha256: Sha256;
    size: number;
}
interface BuiltIndex {
    /** The files that are about the whole translation, except for the complete ones. */
    files: BuiltFile[];
    /** What the translation adds to the merged files. */
    merged: Record<string, unknown>;
    /** The complete files, as they are up to the list of books. */
    complete: { path: string; start: string }[];
}

/** What a build has. The files are in the order in which they have to be uploaded. */
export interface BuildManifest {
    files: Record<string, string>;
    merged: Record<string, unknown>;
}

/** What a revision is built from. */
export interface BuildSource {
    readonly revisionId: RevisionId;
    readonly contentSha256: Sha256;
    readonly parsedBooks: readonly ParsedBook[];
    readonly readMetadata: () => Promise<TranslationMetadata>;
    readonly readBlob: (sha256: Sha256) => Promise<R2ObjectBody>;
}

/** Whether recordings were uploaded for it. Then its files are different in each API, because they have its address. */
export const hasRecordings = (books: readonly ParsedBook[]) =>
    books.some((b) => b.recordings);

export interface BuildOptions {
    /** What the links in the files start with, for previews. */
    readonly pathPrefix?: string;
    /**
     * Where the API is, such as `https://bible.helloao.org`. Other links have no address, but people pass the ones of audio
     * to players as they are, and all the other audio that the API links to has one.
     */
    readonly origin?: string;
}

/** Builds are deleted by a lifecycle rule after 30 days. One that is about to be isn't used any more. */
const MAX_AGE_MS = 25 * 24 * 60 * 60 * 1000;

export const buildsPrefix = (revisionId: RevisionId) => `builds/${revisionId}/`;

export const hashHex = (text: string) =>
    createHash('sha256').update(text).digest('hex');
const hashBase64 = (text: string) =>
    createHash('sha256').update(text).digest('base64');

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

export class Build {
    readonly generatorVersion: string;
    private readonly prefix: string;
    private readonly pathPrefix: string;
    private readonly origin: string;

    constructor(
        private readonly bucket: R2Bucket,
        private readonly source: BuildSource,
        codeHashes: CodeHashes | null,
        { pathPrefix = '', origin = '' }: BuildOptions = {}
    ) {
        this.pathPrefix = pathPrefix;
        this.origin = origin.replace(/\/+$/, '');
        const version = getGeneratorVersion(
            { ...PUBLISH_OPTIONS, pathPrefix },
            codeHashes
        );
        this.generatorVersion = hasRecordings(source.parsedBooks)
            ? hashJson([version, this.origin])
            : version;
        this.prefix = `${buildsPrefix(source.revisionId)}${this.generatorVersion}/`;
    }

    /** Gets the manifest, if the build is complete. */
    async manifest(): Promise<BuildManifest | null> {
        return await this.load<BuildManifest>('manifest.json.gz');
    }

    get bookIds(): string[] {
        return this.source.parsedBooks.map((b) => b.bookId);
    }

    /** Makes the files that aren't about a single book. They are needed for all others, so call it first. */
    async buildIndex(): Promise<BuiltIndex> {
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
    async buildBook(bookId: string): Promise<BuiltBook> {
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

    /** Makes the files with the whole translation, without ever having them in memory. */
    async buildComplete(): Promise<void> {
        const { complete } = await this.buildIndex();
        for (const [i, { path, start }] of complete.entries()) {
            const hash = createHash('sha256');
            const encoder = new TextEncoder();
            const parts = this.completeParts(i, start);
            const key = this.fileKey(path);
            const size = await putStream(
                this.bucket,
                key,
                new ReadableStream<Uint8Array>({
                    async pull(controller) {
                        const { done, value } = await parts.next();
                        if (done) {
                            controller.close();
                            return;
                        }
                        const bytes = encoder.encode(value);
                        hash.update(bytes);
                        controller.enqueue(bytes);
                    },
                })
            );
            // Last, because its existence means that the file is there.
            await this.save(infoName(path), {
                key,
                size,
                sha256: hash.digest('base64'),
            } satisfies CompleteInfo);
        }
    }

    private async *completeParts(i: number, start: string) {
        yield start;
        for (const [n, id] of this.bookIds.entries()) {
            const { complete } = await this.buildBook(id);
            yield `${n > 0 ? ',' : ''}${complete[i] ?? ''}`;
        }
        yield ']}';
    }

    /** Writes the manifest, which completes the build. */
    async finish(): Promise<void> {
        const index = await this.buildIndex();
        const files: Record<string, string> = {};
        const add = (built: readonly BuiltFile[]) => {
            for (const { path, sha256 } of built) {
                if (path in files) {
                    throw new Error(`${path} is there twice`);
                }
                files[path] = sha256;
            }
        };
        for (const id of this.bookIds) {
            const { files: own, recordings = [] } = await this.buildBook(id);
            for (const { path, sha256 } of recordings) {
                files[path] = toBase64(sha256);
            }
            add(own);
        }
        for (const { path } of index.complete) {
            files[path] = (await this.completeInfo(path)).sha256;
        }
        // The list of books comes last, so that it never leads to a chapter that isn't there yet.
        add(index.files);
        await this.save('manifest.json.gz', {
            files,
            merged: index.merged,
        } satisfies BuildManifest);
    }

    /** Gets the files of one book, to upload them. The recordings have to be there before the files that link to them. */
    async bookFiles(
        bookId: string
    ): Promise<{ recordings: S3UploadFile[]; files: S3UploadFile[] }> {
        const { files, recordings = [] } = await this.buildBook(bookId);
        return {
            recordings: recordings.map(({ path, sha256, size }) => ({
                path,
                contentType: 'audio/mpeg',
                sha256: () => toBase64(sha256),
                open: async () =>
                    withLength(await this.source.readBlob(sha256), size),
            })),
            files: files.map(toUpload),
        };
    }

    /** Finds the recording that is at a path. */
    async findRecording(path: string): Promise<Recording | null> {
        const bookId = path.split('/').at(-2) ?? '';
        if (!this.bookIds.includes(bookId)) {
            return null;
        }
        const { recordings = [] } = await this.buildBook(bookId);
        return recordings.find((r) => r.path === path) ?? null;
    }

    /** Gets the files about the whole translation, to upload them after the ones of the books. */
    async indexFiles(): Promise<S3UploadFile[]> {
        const index = await this.buildIndex();
        const complete = await Promise.all(
            index.complete.map(async ({ path }): Promise<S3UploadFile> => {
                const { key, size, sha256 } = await this.completeInfo(path);
                return {
                    path,
                    sha256: () => sha256,
                    open: async () => {
                        const object = await this.bucket.get(key);
                        if (!object) {
                            throw new Error(`There is no ${key}`);
                        }
                        return withLength(object, size);
                    },
                };
            })
        );
        return [...complete, ...index.files.map(toUpload)];
    }

    /** Gets one file, and makes what it needs. Returns null if the build doesn't have it. */
    async readFile(
        path: string
    ): Promise<string | ReadableStream<Uint8Array> | null> {
        const index = await this.buildIndex();
        if (Object.hasOwn(index.merged, path)) {
            return JSON.stringify(index.merged[path]);
        }
        const complete = index.complete.find((c) => c.path === path);
        if (complete) {
            if (!(await this.load<CompleteInfo>(infoName(path)))) {
                await this.buildComplete();
            }
            const { key } = await this.completeInfo(path);
            return (await this.bucket.get(key))?.body ?? null;
        }
        const own = index.files.find((f) => f.path === path);
        if (own) {
            return own.content;
        }
        const bookId = path.split('/').at(-2) ?? '';
        if (!this.bookIds.includes(bookId)) {
            return null;
        }
        const { files } = await this.buildBook(bookId);
        return files.find((f) => f.path === path)?.content ?? null;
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

    private fileKey(path: string) {
        return `${this.prefix}files${path}`;
    }

    private async completeInfo(path: string): Promise<CompleteInfo> {
        const info = await this.load<CompleteInfo>(infoName(path));
        if (!info) {
            throw new Error(`${path} has not been built`);
        }
        return info;
    }

    private async load<T>(name: string): Promise<T | null> {
        return await loadJson<T>(this.bucket, this.prefix + name);
    }

    private async save(name: string, value: unknown) {
        await saveJson(this.bucket, this.prefix + name, value);
    }

    private async cached<T>(
        name: string,
        create: () => Promise<T>
    ): Promise<T> {
        const existing = await this.load<T>(name);
        if (existing) {
            return existing;
        }
        const value = await create();
        await this.save(name, value);
        return value;
    }
}

interface CompleteInfo {
    key: string;
    size: number;
    sha256: string;
}

const infoName = (path: string) => `${path.split('/').at(-1)}.info.gz`;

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

function toFile(path: string, content: unknown): BuiltFile {
    const json = JSON.stringify(content);
    return { path, content: json, sha256: hashBase64(json) };
}

function toUpload({ path, content, sha256 }: BuiltFile): S3UploadFile {
    return { path, content, sha256: () => sha256 };
}

const toBase64 = (hex: string) =>
    btoa(
        String.fromCharCode(
            ...(hex.match(/../g) ?? []).map((byte) => parseInt(byte, 16))
        )
    );

/** S3 has to know the length of what is sent. */
function withLength(
    object: R2ObjectBody,
    size: number
): ReadableStream<Uint8Array> {
    const { readable, writable } = new FixedLengthStream(size);
    // If it fails, reading does too.
    object.body.pipeTo(writable).catch(() => undefined);
    return readable;
}

async function loadJson<T>(bucket: R2Bucket, key: string): Promise<T | null> {
    const object = await bucket.get(key);
    if (!object) {
        return null;
    }
    if (Date.now() - object.uploaded.getTime() > MAX_AGE_MS) {
        await object.body.cancel();
        return null;
    }
    return await new Response(
        object.body.pipeThrough(new DecompressionStream('gzip'))
    ).json<T>();
}

async function saveJson(bucket: R2Bucket, key: string, value: unknown) {
    const compressed = new Response(JSON.stringify(value)).body?.pipeThrough(
        new CompressionStream('gzip')
    );
    await bucket.put(key, await new Response(compressed).arrayBuffer());
}

/** Deletes everything that was built from a revision. */
export async function deleteBuilds(bucket: R2Bucket, revisionId: RevisionId) {
    for (;;) {
        const { objects } = await bucket.list({
            prefix: buildsPrefix(revisionId),
        });
        if (objects.length === 0) {
            return;
        }
        await deleteObjects(
            bucket,
            objects.map((o) => o.key)
        );
    }
}
