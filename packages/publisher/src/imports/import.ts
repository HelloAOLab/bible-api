import { bookOrderMap } from '@helloao/tools/generation/book-order.js';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import {
    jobs,
    resources,
    revisionFiles,
    revisions,
    sourceVersionFiles,
    sourceVersions,
    type SourceFormat,
} from '../db/schema.js';
import type { JobId, Sha256 } from '../ids.js';
import { LIMITS } from '../limits.js';
import { matchPublications } from '../publishing/publish.js';
import { recordAudit, resourceTarget } from '../services/context.js';
import { isActive } from '../services/jobs.js';
import {
    BlobBusyError,
    type SourceRepository,
    type StoredFile,
} from '../storage/source-repository.js';
import { mapConcurrently, readAll } from '../storage/streams.js';
import { deleteObjects, listUploads } from '../storage/uploads.js';
import { hashContent } from './content-hash.js';
import { parseMetadata, type TranslationMetadata } from './metadata.js';
import { parseSource, type SourceFileType } from './parse-source.js';
import { loadResult, parsedKey, saveParsed } from './parsed-files.js';
import {
    Issues,
    MAX_ISSUES,
    type FileResult,
    type IssueLists,
    type ParsedBook,
    type Report,
    type ReportBook,
} from './report.js';

// The steps of importing a revision. The workflow runs each one until it works, so all of them can be repeated.

export interface ImportContext {
    readonly db: Database;
    readonly staging: R2Bucket;
    readonly sources: SourceRepository;
    /** Changes whenever the code does that parses files. */
    readonly processorVersion: string;
    /** The buckets that the APIs are served from. */
    readonly urls: readonly string[];
}

async function loadJob(db: Database, jobId: JobId) {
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

/**
 * Stores the revision's files permanently, as a version with the same number.
 * If it crashes before the transaction, there may be blobs that nothing uses, but never a version without its blobs.
 */
export async function commitSources(
    { db, staging, sources }: ImportContext,
    jobId: JobId
): Promise<void> {
    const { revision } = await loadJob(db, jobId);
    if (!(await hasVersion(db, revision.id))) {
        const files = await db
            .select()
            .from(revisionFiles)
            .where(eq(revisionFiles.revisionId, revision.id))
            .orderBy(asc(revisionFiles.path));
        // Only 2 at once, because each one is read into memory.
        const stored = await mapConcurrently(
            files,
            2,
            async ({ path, size, sha256, uploadKey }): Promise<StoredFile> => {
                if (sha256) {
                    return { path, size, sha256 };
                }
                const bytes = await readUpload(staging, uploadKey ?? '');
                return {
                    path,
                    size: bytes.byteLength,
                    sha256: await sources.storeBlob(bytes),
                };
            }
        );
        await recordSources(db, sources, jobId, stored);
    }
    await deleteObjects(staging, [
        ...(await listUploads(staging, revision.id)).keys(),
    ]);
}

async function readUpload(staging: R2Bucket, key: string) {
    const object = await staging.get(key);
    if (!object || object.size > LIMITS.file_size) {
        throw new Error(`The upload ${key} is missing or too large`);
    }
    return await readAll(object.body as ReadableStream<Uint8Array>);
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
    issues: IssueLists;
};

const METADATA_PATH = 'metadata.json';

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
    const files = await db
        .select()
        .from(sourceVersionFiles)
        .where(
            and(
                eq(sourceVersionFiles.kind, revision.kind),
                eq(sourceVersionFiles.resourceId, revision.resourceId),
                eq(sourceVersionFiles.number, revision.number)
            )
        )
        .orderBy(asc(sourceVersionFiles.path));

    const issues = new Issues(MAX_ISSUES);
    let metadata: TranslationMetadata | null = null;
    const found: SourceFile[] = [];
    for (const { path, sha256 } of files) {
        const extension = /\.([^./]+)$/.exec(path)?.[1]?.toLowerCase() ?? '';
        const fileType = FILE_TYPES[extension];
        if (path === METADATA_PATH) {
            const text = await readText(sources, sha256);
            if (text === null) {
                issues.error({ ...NOT_UTF8, path });
            } else {
                const parsed = parseMetadata(text, resource.id);
                metadata = parsed.metadata;
                issues.add(parsed.issues, path);
            }
        } else if (fileType && !path.endsWith(`/${METADATA_PATH}`)) {
            found.push({ path, sha256, fileType });
        } else {
            issues.warn({
                code: 'ignored_file',
                message: 'The file is stored, but not used',
                path,
            });
        }
    }
    if (!files.some((f) => f.path === METADATA_PATH)) {
        issues.error({
            code: 'metadata_missing',
            message: 'There is no metadata.json',
            path: METADATA_PATH,
        });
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
        issues: issues.toJSON(),
    };
}

const NOT_UTF8 = {
    code: 'not_utf8',
    message: 'The file is not UTF-8 text',
} as const;

/** Reads a file as text, or returns null if it isn't UTF-8. Like the CLI, it keeps a byte order mark. */
async function readText(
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
const PLACEHOLDER = {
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
    let result = await loadResult(staging, key);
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

/** Writes the report, and makes the revision ready, or fails it. */
export async function summarize(
    { db, processorVersion, urls }: ImportContext,
    jobId: JobId,
    manifest: Manifest,
    files: readonly FileOutcome[]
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
    books.sort(
        (a, b) => (bookOrderMap.get(a.id) ?? 0) - (bookOrderMap.get(b.id) ?? 0)
    );

    const report: Report = {
        books: books.map(({ bookId, key, ...book }) => book),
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
                  urls,
                  contentSha256: hashContent(metadata, books),
                  parsedBooks: books.map(({ bookId, key }) => ({
                      bookId,
                      key,
                  })),
              }
            : { report },
        { sourceFormat: manifest.sourceFormat, processorVersion }
    );
}

/** Ends the import. Without a content hash, it failed. */
async function finish(
    db: Database,
    jobId: JobId,
    outcome:
        | {
              report: Report;
              urls: readonly string[];
              contentSha256: Sha256;
              parsedBooks: ParsedBook[];
          }
        | {
              report: Report;
              urls?: undefined;
              contentSha256?: undefined;
              parsedBooks?: undefined;
          },
    version: Partial<
        Pick<
            typeof sourceVersions.$inferInsert,
            'sourceFormat' | 'processorVersion'
        >
    > = {}
) {
    const { revision, resource } = await loadJob(db, jobId);
    const { report, contentSha256 = null, parsedBooks = null } = outcome;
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
