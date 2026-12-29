import { bookOrderMap } from '@helloao/tools/generation/book-order.js';
import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import type { AuthorIndex } from '../author-index.js';
import type { Database } from '../db/client.js';
import {
    jobs,
    proposals,
    resources,
    revisionFiles,
    revisions,
    sourceVersionFiles,
    sourceVersions,
    type SourceFormat,
    type ResourceKind,
} from '../db/schema.js';
import { RevisionIdSchema, type JobId, type Sha256 } from '../ids.js';
import { LIMITS } from '../limits.js';
import type { TargetInfo } from '../publishing/destination.js';
import { matchPublications } from '../publishing/publish.js';
import { recordAudit, resourceTarget } from '../services/context.js';
import { isActive } from '../services/jobs.js';
import {
    BlobBusyError,
    type SourceRepository,
    type StoredFile,
} from '../storage/source-repository.js';
import { mapConcurrently, readAll } from '../storage/streams.js';
import { deleteUploads } from '../storage/uploads.js';
import { buildsPrefix } from '../publishing/build.js';
import {
    addAudio,
    hashEntries,
    indexAudio,
    summarizeReaders,
    sumReaders,
    type AudioIndex,
} from './audio.js';
import { isAudioPath, sizeLimitOf } from './audio-paths.js';
import { hashContent } from './content-hash.js';
import {
    parseMetadata,
    TranslationMetadataSchema,
    type TranslationMetadata,
} from './metadata.js';
import { parseSource, type SourceFileType } from './parse-source.js';
import {
    loadBooks,
    loadResult,
    parsedKey,
    saveBooks,
    saveParsed,
    withAudioKey,
} from './parsed-files.js';
import {
    Issues,
    MAX_ISSUES,
    type FileResult,
    type IssueLists,
    type ParsedBook,
    type Report,
    type ReportBook,
    type ReportReader,
} from './report.js';
import { toStorable } from './storable.js';

// The steps of importing a revision. The workflow runs each one until it works, so all of them can be repeated.

export interface ImportContext {
    readonly db: Database;
    readonly staging: R2Bucket;
    readonly sources: SourceRepository;
    /** Changes whenever the code does that parses files. */
    readonly processorVersion: string;
    /** The APIs, and the URLs of their buckets. */
    readonly targets: readonly Pick<TargetInfo, 'target' | 'url'>[];
}

export async function loadJob(db: Database, jobId: JobId) {
    const [row] = await db
        .select({ job: jobs, revision: revisions, resource: resources })
        .from(jobs)
        .innerJoin(revisions, eq(revisions.id, jobs.revisionId))
        .innerJoin(
            resources,
            and(
                eq(resources.kind, jobs.kind),
                eq(resources.id, jobs.resourceId)
            )
        )
        .where(eq(jobs.id, jobId));
    if (!row) {
        throw new Error(`There is no job ${jobId}`);
    }
    return row;
}

/** How much of the uploads is stored in one step, so that it's over long before the step's time is. */
const STORE_COUNT = 100;
const STORE_BYTES = 1024 ** 3;

/**
 * Stores some of the uploaded files permanently. Returns whether there are more. Audio can be gigabytes, so if something
 * goes wrong, only the last ones are stored again.
 */
export async function storeUploads(
    { db, staging, sources }: ImportContext,
    jobId: JobId
): Promise<boolean> {
    const { revision } = await loadJob(db, jobId);
    const waiting = await db
        .select()
        .from(revisionFiles)
        .where(
            and(
                eq(revisionFiles.revisionId, revision.id),
                isNotNull(revisionFiles.uploadKey)
            )
        )
        .orderBy(asc(revisionFiles.path))
        .limit(STORE_COUNT + 1);
    let bytes = 0;
    const files = waiting.slice(0, STORE_COUNT).filter((file, i) => {
        bytes += file.size;
        return i === 0 || bytes <= STORE_BYTES;
    });
    // Only 2 at once, because the small ones are read into memory.
    await mapConcurrently(files, 2, async ({ path, uploadKey }) => {
        const key = uploadKey ?? '';
        const { sha256, size } = await storeUpload(staging, sources, key, path);
        await db.transaction(async (tx) => {
            await sources.claimBlob(tx, sha256);
            await tx
                .update(revisionFiles)
                .set({ sha256, size, uploadKey: null })
                .where(
                    and(
                        eq(revisionFiles.revisionId, revision.id),
                        eq(revisionFiles.uploadKey, key)
                    )
                );
        });
    });
    return files.length < waiting.length;
}

async function storeUpload(
    staging: R2Bucket,
    sources: SourceRepository,
    key: string,
    path: string
) {
    const limit = sizeLimitOf(path);
    const open = async () => {
        const object = await staging.get(key);
        if (!object || object.size > LIMITS[limit]) {
            throw new Error(`The upload ${key} is missing or too large`);
        }
        return object;
    };
    if (limit === 'audio_file_size') {
        const { size } = (await staging.head(key)) ?? { size: 0 };
        return { size, sha256: await sources.storeObject(open) };
    }
    const bytes = await readAll(
        (await open()).body as ReadableStream<Uint8Array>
    );
    return { size: bytes.byteLength, sha256: await sources.storeBlob(bytes) };
}

/**
 * Stores the revision's files as a version with the same number. If it crashes before the transaction, there may be blobs
 * that nothing uses, but never a version without its blobs.
 */
export async function commitSources(
    context: ImportContext,
    jobId: JobId
): Promise<ResourceKind> {
    const { db, staging, sources } = context;
    const { revision } = await loadJob(db, jobId);
    if (!(await hasVersion(db, revision.id))) {
        while (await storeUploads(context, jobId));
        const files = await db
            .select()
            .from(revisionFiles)
            .where(eq(revisionFiles.revisionId, revision.id))
            .orderBy(asc(revisionFiles.path));
        const stored = files.flatMap(({ path, size, sha256 }): StoredFile[] =>
            sha256 ? [{ path, size, sha256 }] : []
        );
        await recordSources(db, sources, jobId, stored);
    }
    await deleteUploads(staging, revision.id);
    const [proposal] = await db
        .select({ id: proposals.id })
        .from(proposals)
        .where(eq(proposals.revisionId, revision.id));
    if (proposal) {
        await deleteUploads(staging, proposal.id);
    }
    return revision.kind;
}

async function hasVersion(
    db: Pick<Database, 'select'>,
    revisionId: string
): Promise<boolean> {
    const rows = await db
        .select({ number: sourceVersions.number })
        .from(sourceVersions)
        .where(sql`${sourceVersions.revisionId} = ${revisionId}`);
    return rows.length > 0;
}

async function recordSources(
    db: Database,
    sources: SourceRepository,
    jobId: JobId,
    files: readonly StoredFile[]
) {
    const { job, revision, resource } = await loadJob(db, jobId);
    await db.transaction(async (tx) => {
        // In the same order as everything else that locks both.
        await tx
            .select({ id: resources.id })
            .from(resources)
            .where(
                and(
                    eq(resources.kind, resource.kind),
                    eq(resources.id, resource.id)
                )
            )
            .for('key share');
        await tx
            .select({ id: revisions.id })
            .from(revisions)
            .where(eq(revisions.id, revision.id))
            .for('update');
        if (await hasVersion(tx, revision.id)) {
            // Another attempt was still running, and finished first.
            return;
        }
        const missing = await sources.recordVersion(
            tx,
            {
                kind: resource.kind,
                resourceId: resource.id,
                number: revision.number,
                revisionId: revision.id,
                createdBy: revision.createdBy,
                fromVersion: revision.fromVersion,
                message: revision.message,
            },
            files
        );
        for (const sha256 of missing) {
            // The garbage collector was faster. The next attempt stores it again.
            throw new BlobBusyError(sha256);
        }
        await tx
            .delete(revisionFiles)
            .where(eq(revisionFiles.revisionId, revision.id));
        await tx
            .update(revisions)
            .set({ state: 'processing' })
            .where(eq(revisions.id, revision.id));
        await tx
            .update(jobs)
            .set({ state: 'running' })
            .where(eq(jobs.id, jobId));
        await recordAudit(
            tx,
            {
                userId: job.createdBy,
                via: 'system',
                tokenId: null,
                clientName: null,
            },
            {
                action: 'source.store',
                target: resourceTarget(resource.kind, resource.id),
                groupId: resource.groupId,
                details: { number: revision.number, files: files.length },
            }
        );
    });
}

// These are aliases because Workflows don't accept interfaces as step results.
export type SourceFile = {
    path: string;
    sha256: Sha256;
    fileType: SourceFileType;
};
export type Manifest = {
    metadata: TranslationMetadata | null;
    sourceFormat: SourceFormat | null;
    sources: SourceFile[];
    hasAudio: boolean;
    issues: IssueLists;
};

export const METADATA_PATH = 'metadata.json';

/** Reads the metadata.json, and adds what is wrong with it. */
export async function readMetadataFile<T>(
    sources: SourceRepository,
    files: readonly { path: string; sha256: Sha256 }[],
    issues: Issues,
    parse: (text: string) => { metadata: T | null; issues: Issues }
): Promise<T | null> {
    const path = METADATA_PATH;
    const file = files.find((f) => f.path === path);
    if (!file) {
        issues.error({
            code: 'metadata_missing',
            message: 'There is no metadata.json',
            path,
        });
        return null;
    }
    const text = await readText(sources, file.sha256);
    if (text === null) {
        issues.error({ ...NOT_UTF8, path });
        return null;
    }
    const parsed = parse(text);
    issues.add(parsed.issues, path);
    return parsed.metadata;
}

export function ignoreFile(path: string, issues: Issues) {
    issues.warn({
        code: 'ignored_file',
        message: 'The file is stored, but not used',
        path,
    });
}

/** The same extensions as the CLI. */
const FILE_TYPES: Record<string, SourceFileType> = {
    usfm: 'usfm',
    usx: 'usx',
    json: 'json',
    codex: 'json',
};
const FORMATS = {
    usfm: 'usfm',
    usx: 'usx',
    json: 'codex',
} as const satisfies Record<SourceFileType, SourceFormat>;

/** Checks the metadata, and finds out which files have to be parsed. */
export async function validateManifest(
    { db, sources }: ImportContext,
    jobId: JobId
): Promise<Manifest> {
    const { revision, resource } = await loadJob(db, jobId);
    const all = await listVersionFiles(db, revision);
    const files = all.filter((f) => !isAudioPath(f.path));

    const issues = new Issues(MAX_ISSUES);
    const metadata = await readMetadataFile(sources, files, issues, (text) =>
        parseMetadata(text, resource.id, TranslationMetadataSchema)
    );
    const found: SourceFile[] = [];
    for (const { path, sha256 } of files) {
        const extension = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';
        const fileType = FILE_TYPES[extension];
        if (path === METADATA_PATH) {
            continue;
        }
        if (fileType && !path.endsWith(`/${METADATA_PATH}`)) {
            found.push({ path, sha256, fileType });
        } else {
            ignoreFile(path, issues);
        }
    }
    if (found.length === 0) {
        issues.error({
            code: 'no_source_files',
            message: 'There are no .usfm, .usx, .codex or .json files',
        });
    }
    if (found.length > LIMITS.source_file_count) {
        issues.error({
            code: 'too_many_files',
            message: `There are ${found.length} source files. The limit "source_file_count" is ${LIMITS.source_file_count}`,
        });
        found.length = 0;
    }

    const formats = [...new Set(found.map((f) => FORMATS[f.fileType]))];
    await db
        .update(jobs)
        .set({ stepsTotal: found.length })
        .where(eq(jobs.id, jobId));
    return {
        metadata,
        sourceFormat: formats.length > 1 ? 'mixed' : (formats[0] ?? null),
        sources: found,
        hasAudio: files.length < all.length,
        issues: issues.toJSON(),
    };
}

export const listVersionFiles = async (
    db: Database,
    { kind, resourceId, number }: typeof revisions.$inferSelect
) =>
    await db
        .select()
        .from(sourceVersionFiles)
        .where(
            and(
                eq(sourceVersionFiles.kind, kind),
                eq(sourceVersionFiles.resourceId, resourceId),
                eq(sourceVersionFiles.number, number)
            )
        )
        .orderBy(asc(sourceVersionFiles.path));

export const NOT_UTF8 = {
    code: 'not_utf8',
    message: 'The file is not UTF-8 text',
} as const;

/** Reads a file as text, or returns null if it isn't UTF-8. Like the CLI, it keeps a byte order mark. */
export async function readText(
    sources: SourceRepository,
    sha256: Sha256
): Promise<string | null> {
    const blob = await sources.readBlob(sha256);
    const bytes = await blob.arrayBuffer();
    try {
        return new TextDecoder('utf-8', {
            fatal: true,
            ignoreBOM: true,
        }).decode(bytes);
    } catch {
        return null;
    }
}

/** What books and their hashes depend on besides the file. Used when the metadata is broken, to still check the files. */
export const PLACEHOLDER = {
    name: '-',
    englishName: '-',
    shortName: '-',
    website: '',
    licenseUrl: '',
    language: 'und',
    direction: 'ltr',
} as const;

/** Parses one file, unless that was done before. */
export async function parseFile(
    { db, staging, sources, processorVersion }: ImportContext,
    jobId: JobId,
    { sha256, fileType }: SourceFile,
    metadata: TranslationMetadata | null,
    /** How many files are done after this one. */
    done: number
): Promise<FileResult> {
    const { resource } = await loadJob(db, jobId);
    const input = metadata ?? { ...PLACEHOLDER, id: resource.id };
    const key = parsedKey(sha256, fileType, input, processorVersion);
    let result = await loadResult<FileResult>(staging, key);
    if (!result) {
        const text = await readText(sources, sha256);
        if (text === null) {
            const issues = new Issues(1);
            issues.error(NOT_UTF8);
            return { books: [], issues: issues.toJSON() };
        }
        const parsed = parseSource(text, fileType, input);
        result = parsed.result;
        await saveParsed(staging, key, parsed.books, result);
    }
    await db
        .update(jobs)
        .set({ stepsDone: sql`greatest(${jobs.stepsDone}, ${done}::int)` })
        .where(eq(jobs.id, jobId));
    return result;
}

export interface FileOutcome extends SourceFile {
    result: FileResult;
}

/** With the builds, so that it's deleted along with them. */
const audioIndexKey = (revisionId: string) =>
    `${buildsPrefix(RevisionIdSchema.parse(revisionId))}audio.json`;

/** Gets what `readAudio()` found. */
export async function loadAudioIndex(
    staging: R2Bucket,
    revisionId: string
): Promise<AudioIndex> {
    const object = await staging.get(audioIndexKey(revisionId));
    if (!object) {
        throw new Error(`There is no list of the audio of ${revisionId}`);
    }
    return await object.json<AudioIndex>();
}

/** Says which audio is about books that aren't there. */
export function warnAboutUnusedBooks(
    { bookIds }: AudioBooks,
    books: { has: (bookId: string) => boolean },
    kind: 'translation' | 'commentary',
    issues: Issues
) {
    for (const bookId of bookIds) {
        if (!books.has(bookId)) {
            issues.warn({
                code: 'audio_unused',
                message: `There is audio of the book, but the book isn’t in the ${kind}`,
                book: bookId,
            });
        }
    }
}

export type AudioBooks = { bookIds: string[]; issues: IssueLists };

/** Finds out which books have audio, and checks the files of it. */
export async function readAudio(
    { db, staging, sources }: ImportContext,
    jobId: JobId
): Promise<AudioBooks> {
    const { revision } = await loadJob(db, jobId);
    const files = (await listVersionFiles(db, revision)).filter((f) =>
        isAudioPath(f.path)
    );
    const { index, issues } = await indexAudio(sources, files);
    // All timings are too much for the result of a step.
    await staging.put(audioIndexKey(revision.id), JSON.stringify(index));
    return { bookIds: Object.keys(index), issues };
}

/** A book with its audio, which replaces the one of the file that it's in. */
export type BookAudio = {
    bookId: string;
    sha256: string;
    key: string;
    recordings: number;
    readers: ReportReader[];
    issues: IssueLists;
};

/** Adds the audio of one book to what was parsed. */
export async function addBookAudio(
    { db, staging, processorVersion }: ImportContext,
    jobId: JobId,
    bookId: string,
    { sha256, fileType }: SourceFile,
    metadata: TranslationMetadata
): Promise<BookAudio> {
    const { revision } = await loadJob(db, jobId);
    const entries = (await loadAudioIndex(staging, revision.id))[bookId];
    const parsed = parsedKey(sha256, fileType, metadata, processorVersion);
    const book = (await loadBooks(staging, parsed)).find(
        (b) => b.id === bookId
    );
    if (!entries || !book) {
        throw new Error(`There is no audio, or no text, of ${bookId}`);
    }
    const { used, ...result } = addAudio(book, entries, metadata);
    const key = withAudioKey(parsed, bookId, hashEntries(entries));
    await saveBooks(staging, key, [result.book]);
    return {
        bookId,
        key,
        sha256: result.sha256,
        recordings: result.recordings,
        readers: summarizeReaders(used),
        issues: result.issues,
    };
}

/** The books of the files that have audio, with the file that each one is in. */
export function findBooksWithAudio(
    { bookIds }: AudioBooks,
    files: readonly FileOutcome[]
): { bookId: string; file: SourceFile }[] {
    return bookIds.flatMap((bookId) => {
        const file = files.find((f) =>
            f.result.books.some((b) => b.id === bookId)
        );
        return file
            ? [
                  {
                      bookId,
                      file: {
                          path: file.path,
                          sha256: file.sha256,
                          fileType: file.fileType,
                      },
                  },
              ]
            : [];
    });
}

/** Writes the report, and makes the revision ready, or fails it. */
export async function summarize(
    { db, processorVersion, targets }: ImportContext,
    jobId: JobId,
    manifest: Manifest,
    files: readonly FileOutcome[],
    audio: (AudioBooks & { books: readonly BookAudio[] }) | null = null
): Promise<void> {
    const { metadata } = manifest;
    const issues = new Issues(MAX_ISSUES);
    issues.add(manifest.issues);
    const books: (ReportBook & ParsedBook)[] = [];
    for (const { path, sha256, fileType, result } of files) {
        issues.add(result.issues, path);
        for (const book of result.books) {
            const other = books.find((b) => b.id === book.id);
            if (other) {
                issues.error({
                    code: 'duplicate_book',
                    message: `The book is also in ${other.path}`,
                    path,
                    book: book.id,
                });
            }
            books.push({
                ...book,
                path,
                bookId: book.id,
                key: metadata
                    ? parsedKey(sha256, fileType, metadata, processorVersion)
                    : '',
            });
        }
    }
    if (files.length > 0 && books.length === 0 && issues.errorCount === 0) {
        issues.error({
            code: 'no_source_files',
            message: 'None of the files has a book of the Bible',
        });
    }
    if (audio) {
        issues.add(audio.issues);
        warnAboutUnusedBooks(
            audio,
            new Set(books.map((b) => b.id)),
            'translation',
            issues
        );
        for (const {
            bookId,
            sha256,
            key,
            recordings,
            issues: own,
        } of audio.books) {
            issues.add(own);
            const book = books.find((b) => b.id === bookId);
            if (book) {
                Object.assign(book, { sha256, key, recordings });
            }
        }
    }
    books.sort(
        (a, b) => (bookOrderMap.get(a.id) ?? 0) - (bookOrderMap.get(b.id) ?? 0)
    );

    const report: Report = {
        books: books.map(({ bookId, key, recordings, ...book }) => book),
        ...(audio && {
            audio: sumReaders(audio.books.flatMap((b) => b.readers)),
        }),
        chapterCount: books.reduce((sum, b) => sum + b.chapters, 0),
        verseCount: books.reduce((sum, b) => sum + b.verses, 0),
        ...issues.toJSON(),
    };
    await finish(
        db,
        jobId,
        issues.errorCount === 0 && metadata
            ? {
                  report,
                  urls: targets.map((t) => t.url),
                  contentSha256: hashContent(metadata, books),
                  parsedBooks: books.map(({ bookId, key, recordings }) => ({
                      bookId,
                      key,
                      ...(recordings && { recordings }),
                  })),
              }
            : { report },
        { sourceFormat: manifest.sourceFormat, processorVersion }
    );
}

/** Ends the import. Without a content hash, it failed. */
export async function finish(
    db: Database,
    jobId: JobId,
    outcome:
        | {
              report: Report;
              urls: readonly string[];
              contentSha256: Sha256;
              parsedBooks: ParsedBook[];
              /** Only for authors. */
              authorIndex?: AuthorIndex;
              /** Only for commentaries. */
              parsedProfiles?: string | null;
          }
        | {
              report: Report;
              urls?: undefined;
              contentSha256?: undefined;
              parsedBooks?: undefined;
              authorIndex?: undefined;
              parsedProfiles?: undefined;
          },
    version: Partial<
        Pick<
            typeof sourceVersions.$inferInsert,
            'sourceFormat' | 'processorVersion'
        >
    > = {}
) {
    const { revision, resource } = await loadJob(db, jobId);
    const {
        report,
        contentSha256 = null,
        parsedBooks = null,
        authorIndex = null,
        parsedProfiles = null,
        // Its messages and names can come from damaged files.
    } = toStorable(outcome);
    const [live] = resource.liveRevisionId
        ? await db
              .select({ contentSha256: revisions.contentSha256 })
              .from(revisions)
              .where(eq(revisions.id, resource.liveRevisionId))
        : [];
    const finishedAt = new Date();
    await db.transaction(async (tx) => {
        // In the same order as everything else that locks both.
        await tx
            .select({ id: resources.id })
            .from(resources)
            .where(
                and(
                    eq(resources.kind, resource.kind),
                    eq(resources.id, resource.id)
                )
            )
            .for('update');
        const [job] = await tx
            .update(jobs)
            .set({
                state: contentSha256 ? 'succeeded' : 'failed',
                error: contentSha256
                    ? null
                    : `The revision has ${report.errorCount} errors: ${report.errors[0]?.message ?? ''}`,
                // Files that are done at the same time can be counted as one.
                ...(contentSha256 && { stepsDone: sql`${jobs.stepsTotal}` }),
                finishedAt,
            })
            .where(and(eq(jobs.id, jobId), isActive))
            .returning({ id: jobs.id, createdBy: jobs.createdBy });
        if (!job) {
            // An earlier attempt has already done it.
            return;
        }
        await tx
            .update(revisions)
            .set({
                state: contentSha256 ? 'ready' : 'failed',
                contentSha256,
                unchanged:
                    contentSha256 !== null &&
                    contentSha256 === live?.contentSha256,
                report,
                parsedBooks,
                authorIndex,
                parsedProfiles,
                finishedAt,
            })
            .where(eq(revisions.id, revision.id));
        await tx
            .update(sourceVersions)
            .set({
                ...version,
                importState: contentSha256 ? 'ready' : 'failed',
                contentSha256,
            })
            .where(eq(sourceVersions.revisionId, revision.id));
        if (outcome.contentSha256) {
            await matchPublications(tx, outcome.urls, resource, {
                revisionId: revision.id,
                contentSha256: outcome.contentSha256,
                createdBy: job.createdBy,
            });
        }
    });
}

/** Ends an import that crashed. */
export async function abandonImport(db: Database, jobId: JobId): Promise<void> {
    const { job, revision } = await loadJob(db, jobId);
    if (await hasVersion(db, revision.id)) {
        const issues = new Issues(1);
        issues.error({
            code: 'internal',
            message:
                'Something went wrong. Create a revision from this version to try again',
        });
        await finish(db, jobId, {
            report: {
                books: [],
                chapterCount: 0,
                verseCount: 0,
                ...issues.toJSON(),
            },
        });
        return;
    }
    // Nothing was stored, so let them submit it again.
    await db.transaction(async (tx) => {
        await tx
            .update(revisions)
            .set({ state: 'open', submittedAt: null })
            .where(
                and(
                    eq(revisions.id, revision.id),
                    eq(revisions.state, 'queued')
                )
            );
        await tx
            .update(jobs)
            .set({
                state: 'failed',
                error: 'The files could not be stored. Submit the revision again.',
                finishedAt: new Date(),
            })
            .where(and(eq(jobs.id, job.id), isActive));
    });
}
