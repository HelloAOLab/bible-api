import { createHash } from 'node:crypto';
import type { S3UploadFile } from '@helloao/tools/publishing/s3-fetch-uploader.js';
import {
    getGeneratorVersion,
    hashJson,
    type CodeHashes,
} from '@helloao/tools/publishing/versions.js';
import type { AuthorIndex } from '../author-index.js';
import type { ResourceId, RevisionId, Sha256 } from '../ids.js';
import type {
    CommentaryMetadata,
    DatasetMetadata,
    TranslationMetadata,
} from '../imports/metadata.js';
import type { ParsedBook } from '../imports/report.js';
import type { AuthorMetadata } from '../imports/texts.js';
import { putStream } from '../storage/streams.js';
import { deleteObjects } from '../storage/uploads.js';
import { PUBLISH_OPTIONS } from './destination.js';

// A build is all files of the API for one revision, in the staging bucket. It's made one book at a time, because the
// largest translations don't fit in the memory of a Worker. The files of a book are in one object, which is much
// faster than storing thousands of them separately.

export interface BuiltFile {
    path: string;
    /** In base64, like S3 has it. */
    sha256: string;
    content: string;
}
export interface BuiltBook {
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
export interface BuiltIndex {
    /** The files that are about the whole translation, except for the complete ones. */
    files: BuiltFile[];
    /** What the translation adds to the merged files. */
    merged: Record<string, unknown>;
    /** The complete files, as they are up to the list of books, and what comes after it if that's more than its end. */
    complete: { path: string; start: string; end?: string }[];
}

/** What a build has. The files are in the order in which they have to be uploaded. */
export interface BuildManifest {
    files: Record<string, string>;
    merged: Record<string, unknown>;
}

interface BuildSourceBase {
    readonly revisionId: RevisionId;
    readonly contentSha256: Sha256;
    readonly parsedBooks: readonly ParsedBook[];
    readonly readBlob: (sha256: Sha256) => Promise<R2ObjectBody>;
}
export interface TranslationSource extends BuildSourceBase {
    readonly kind: 'translation';
    readonly readMetadata: () => Promise<TranslationMetadata>;
}
export interface CommentarySource extends BuildSourceBase {
    readonly kind: 'commentary';
    /** Where its profiles are in the staging bucket. Null if it has none. */
    readonly parsedProfiles: string | null;
    readonly readMetadata: () => Promise<CommentaryMetadata>;
}
export interface DatasetSource extends BuildSourceBase {
    readonly kind: 'dataset';
    /** Where the index of everything that it has is in the staging bucket. */
    readonly parsedIndex: string;
    readonly readMetadata: () => Promise<DatasetMetadata>;
}
/** For authors, a book is a text. */
export interface AuthorSource extends BuildSourceBase {
    readonly kind: 'author';
    readonly id: ResourceId;
    readonly index: AuthorIndex;
    readonly readMetadata: () => Promise<AuthorMetadata>;
}

/** What a revision is built from. */
export type BuildSource =
    TranslationSource | CommentarySource | DatasetSource | AuthorSource;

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

/** The files of a revision. What kind of resource it's for decides how they are made. */
export abstract class Build {
    readonly generatorVersion: string;
    /** The hash of what the files say because of other resources. Null if that's nothing. */
    readonly linksSha256: string | null = null;
    protected readonly prefix: string;
    protected readonly pathPrefix: string;
    protected readonly origin: string;

    constructor(
        protected readonly bucket: R2Bucket,
        protected readonly source: BuildSourceBase,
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
        return await this.load<BuildManifest>(this.nameOf('manifest.json.gz'));
    }

    /** The books, or whatever else the files are made from one after another. */
    // eslint-disable-next-line @typescript-eslint/require-await -- Others have to load them.
    async listBooks(): Promise<string[]> {
        return this.source.parsedBooks.map((b) => b.bookId);
    }

    /** Finds out which book a file belongs to, if there is one. */
    protected async findBook(path: string): Promise<string | null> {
        const bookId = path.split('/').at(-2) ?? '';
        return (await this.listBooks()).includes(bookId) ? bookId : null;
    }

    /** Makes the files that aren't about a single book. They are needed for all others, so call it first. */
    abstract buildIndex(): Promise<BuiltIndex>;

    /** Makes the files of one book. */
    abstract buildBook(bookId: string): Promise<BuiltBook>;

    /** The name of what belongs to all books, which can be different when other resources change. */
    protected nameOf(name: string): string {
        return this.linksSha256 ? `${this.linksSha256}/${name}` : name;
    }

    /** Makes the files with the whole translation, without ever having them in memory. */
    async buildComplete(): Promise<void> {
        const { complete } = await this.buildIndex();
        for (const [i, { path, start, end }] of complete.entries()) {
            const hash = createHash('sha256');
            const encoder = new TextEncoder();
            const parts = this.completeParts(i, start, end);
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

    private async *completeParts(i: number, start: string, end = ']}') {
        yield start;
        for (const [n, id] of (await this.listBooks()).entries()) {
            const { complete } = await this.buildBook(id);
            yield `${n > 0 ? ',' : ''}${complete[i] ?? ''}`;
        }
        yield end;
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
        for (const id of await this.listBooks()) {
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
        await this.save(this.nameOf('manifest.json.gz'), {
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
        const bookId = await this.findBook(path);
        if (bookId === null) {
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
        const bookId = await this.findBook(path);
        if (bookId === null) {
            return null;
        }
        const { files } = await this.buildBook(bookId);
        return files.find((f) => f.path === path)?.content ?? null;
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

    protected async load<T>(name: string): Promise<T | null> {
        return await loadJson<T>(this.bucket, this.prefix + name);
    }

    protected async save(name: string, value: unknown) {
        await saveJson(this.bucket, this.prefix + name, value);
    }

    protected async cached<T>(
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

export function toFile(path: string, content: unknown): BuiltFile {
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

export async function loadJson<T>(
    bucket: R2Bucket,
    key: string
): Promise<T | null> {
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

export async function saveJson(bucket: R2Bucket, key: string, value: unknown) {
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
