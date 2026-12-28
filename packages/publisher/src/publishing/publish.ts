import type { CodeHashes } from '@helloao/tools/publishing/versions.js';
import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm';
import { folderOf } from '../api-paths.js';
import type { Database, Transaction } from '../db/client.js';
import {
    jobs,
    pendingDeletes,
    publications,
    resources,
    revisions,
    sourceVersionFiles,
    type ResourceKind,
} from '../db/schema.js';
import type {
    GroupId,
    JobId,
    ResourceId,
    RevisionId,
    Sha256,
    UserId,
} from '../ids.js';
import { parseMetadata } from '../imports/metadata.js';
import {
    recordAudit,
    resourceTarget,
    type AuditAction,
} from '../services/context.js';
import { isActive } from '../services/jobs.js';
import type { SourceRepository } from '../storage/source-repository.js';
import { mapConcurrently } from '../storage/streams.js';
import { Build, type BuildSource } from './build.js';
import type { Destination } from './destination.js';
import {
    deleteStaleFiles,
    ensureDestination,
    rebuildMergedFiles,
    requestRebuild,
} from './merged-files.js';

// The steps of publishing a revision, and of unpublishing or deleting a resource. The workflow runs each one until it
// works, so all of them can be repeated. The order matters: first the resource's own files, then the merged files, and
// only then are files deleted. So nobody who follows a link gets to a file that isn't there.

export interface PublishContext {
    readonly db: Database;
    readonly staging: R2Bucket;
    readonly sources: SourceRepository;
    readonly codeHashes: CodeHashes | null;
    readonly url: string;
    readonly getDestination: (signal?: AbortSignal) => Destination;
}

type Revision = typeof revisions.$inferSelect;
type Publication = typeof publications.$inferSelect;

/** What a revision needs so that it can be published. The ones that failed, or that had another ID, don't have it. */
export function getBuildSource(
    revision: Revision,
    sources: SourceRepository,
    db: Database
): BuildSource | null {
    const { id, kind, resourceId, number, contentSha256, parsedBooks } =
        revision;
    if (!contentSha256 || !parsedBooks || kind !== 'translation') {
        return null;
    }
    return {
        revisionId: id,
        contentSha256,
        parsedBooks,
        readMetadata: async () => {
            const [file] = await db
                .select({ sha256: sourceVersionFiles.sha256 })
                .from(sourceVersionFiles)
                .where(
                    and(
                        eq(sourceVersionFiles.kind, kind),
                        eq(sourceVersionFiles.resourceId, resourceId),
                        eq(sourceVersionFiles.number, number),
                        eq(sourceVersionFiles.path, 'metadata.json')
                    )
                );
            const blob = file && (await sources.readBlob(file.sha256));
            const { metadata, issues } = parseMetadata(
                (await blob?.text()) ?? '',
                resourceId
            );
            // It was checked by the import. This makes sure that nothing is ever written to another resource's files.
            if (!metadata || issues.errorCount > 0) {
                throw new Error(`The metadata of revision ${id} is not valid`);
            }
            return metadata;
        },
    };
}

async function loadJob(db: Database | Transaction, jobId: JobId) {
    const [row] = await db
        .select({ job: jobs, resource: resources })
        .from(jobs)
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

async function loadBuild(
    { db, staging, sources, codeHashes }: PublishContext,
    jobId: JobId
) {
    const { job } = await loadJob(db, jobId);
    const [revision] = job.revisionId
        ? await db
              .select()
              .from(revisions)
              .where(eq(revisions.id, job.revisionId))
        : [];
    const source = revision && getBuildSource(revision, sources, db);
    if (!source) {
        throw new Error(`The job ${jobId} has no revision to publish`);
    }
    return { build: new Build(staging, source, codeHashes), source };
}

async function setProgress(
    db: Database,
    jobId: JobId,
    done: number,
    total?: number
) {
    await db
        .update(jobs)
        .set({
            state: 'running',
            stepsDone: sql`greatest(${jobs.stepsDone}, ${done}::int)`,
            ...(total !== undefined && { stepsTotal: total }),
        })
        .where(and(eq(jobs.id, jobId), isActive));
}

export type PublishPlan = {
    bookIds: string[];
    /** Whether the files have been made before. */
    built: boolean;
};

export async function planPublish(
    ctx: PublishContext,
    jobId: JobId
): Promise<PublishPlan> {
    const { build } = await loadBuild(ctx, jobId);
    const built = (await build.manifest()) !== null;
    if (!built) {
        await build.buildIndex();
    }
    // Each book is built, then uploaded.
    await setProgress(ctx.db, jobId, 0, build.bookIds.length * 2);
    return { bookIds: build.bookIds, built };
}

export async function buildBook(
    ctx: PublishContext,
    jobId: JobId,
    bookId: string,
    /** How many steps are done after this one. */
    done: number
): Promise<void> {
    const { build } = await loadBuild(ctx, jobId);
    await build.buildBook(bookId);
    await setProgress(ctx.db, jobId, done);
}

export async function finishBuild(
    ctx: PublishContext,
    jobId: JobId
): Promise<void> {
    const { build } = await loadBuild(ctx, jobId);
    await build.buildComplete();
    await build.finish();
}

const publicationOf = (
    url: string,
    { kind, id }: { kind: ResourceKind; id: ResourceId }
) =>
    and(
        eq(publications.destination, url),
        eq(publications.kind, kind),
        eq(publications.resourceId, id)
    );

async function loadManifest(build: Build) {
    const manifest = await build.manifest();
    if (!manifest) {
        throw new Error('The build is not complete');
    }
    return manifest;
}

/**
 * Prepares for overwriting the resource's files. From now on, until the job is done, it isn't certain what is in them.
 * If the job fails, the next one doesn't trust the hashes, and compares every file with the one in the bucket.
 */
export async function claimFiles(
    ctx: PublishContext,
    jobId: JobId
): Promise<void> {
    const { db, url } = ctx;
    const { build } = await loadBuild(ctx, jobId);
    const { files } = await loadManifest(build);
    const { resource } = await loadJob(db, jobId);
    await db.transaction(async (tx) => {
        // Waits for files that are being deleted right now.
        const pending = await tx
            .select({ path: pendingDeletes.path })
            .from(pendingDeletes)
            .where(
                and(
                    eq(pendingDeletes.destination, url),
                    eq(pendingDeletes.kind, resource.kind),
                    eq(pendingDeletes.resourceId, resource.id)
                )
            )
            .orderBy(pendingDeletes.path)
            .for('update');
        const wanted = pending.map((p) => p.path).filter((p) => p in files);
        await inBatches(wanted, async (paths) => {
            await tx
                .delete(pendingDeletes)
                .where(
                    and(
                        eq(pendingDeletes.destination, url),
                        inArray(pendingDeletes.path, paths)
                    )
                );
        });
        const [current] = await tx
            .select()
            .from(publications)
            .where(publicationOf(url, resource))
            .for('update');
        if (current && current.changingJobId !== jobId) {
            await tx
                .update(publications)
                .set({
                    changingJobId: jobId,
                    ...(current.changingJobId && {
                        files: forgetHashes(current),
                    }),
                })
                .where(publicationOf(url, resource));
        }
    });
}

function forgetHashes({ files }: Publication): Publication['files'] {
    return Object.fromEntries(Object.keys(files).map((path) => [path, null]));
}

async function inBatches<T>(
    items: readonly T[],
    task: (batch: T[]) => Promise<void>
) {
    for (let i = 0; i < items.length; i += 5000) {
        await task(items.slice(i, i + 5000));
    }
}

/** Uploads the files of one book, or the ones about the whole translation, if they changed. */
export async function uploadFiles(
    ctx: PublishContext,
    jobId: JobId,
    bookId: string | null,
    done: number
): Promise<number> {
    const { db, url } = ctx;
    const { build } = await loadBuild(ctx, jobId);
    const { resource } = await loadJob(db, jobId);
    const [current] = await db
        .select({ files: publications.files })
        .from(publications)
        .where(publicationOf(url, resource));
    const { uploader } = ctx.getDestination();
    const files =
        bookId === null
            ? await build.indexFiles()
            : await build.bookFiles(bookId);
    const changed = files.filter(
        (f) => current?.files[f.path] !== f.sha256?.()
    );
    let uploaded = 0;
    await mapConcurrently(
        changed,
        // Workers have at most 6 open connections. The files about the whole translation have to stay in order.
        bookId === null ? 1 : 5,
        async (file) => {
            if (await uploader.upload(file, true)) {
                uploaded += 1;
            }
        }
    );
    await setProgress(db, jobId, done);
    return uploaded;
}

/** Records files that the bucket has, but that no publication does. */
async function queueDeletes(
    tx: Transaction,
    url: string,
    resource: { kind: ResourceKind; id: ResourceId },
    paths: readonly string[],
    request: number
) {
    await inBatches(paths, async (batch) => {
        await tx
            .insert(pendingDeletes)
            .values(
                batch.map((path) => ({
                    destination: url,
                    path,
                    kind: resource.kind,
                    resourceId: resource.id,
                    request,
                }))
            )
            .onConflictDoUpdate({
                target: [pendingDeletes.destination, pendingDeletes.path],
                set: { request },
            });
    });
}

async function lockForRecord(tx: Transaction, jobId: JobId) {
    const { resource: key } = await loadJob(tx, jobId);
    await tx
        .select({ id: resources.id })
        .from(resources)
        .where(and(eq(resources.kind, key.kind), eq(resources.id, key.id)))
        .for('update');
    return await loadJob(tx, jobId);
}

async function setLiveRevision(
    tx: Transaction,
    { kind, id }: { kind: ResourceKind; id: ResourceId },
    revisionId: RevisionId | null
) {
    await tx
        .update(revisions)
        .set({ state: 'superseded' })
        .where(
            and(
                eq(revisions.kind, kind),
                eq(revisions.resourceId, id),
                eq(revisions.state, 'published'),
                revisionId ? ne(revisions.id, revisionId) : undefined
            )
        );
    if (revisionId) {
        await tx
            .update(revisions)
            .set({ state: 'published' })
            .where(eq(revisions.id, revisionId));
    }
}

/**
 * When a group has adopted something that the CLI has published, nobody knows which revision is in the API. If a new one
 * has the content that is there already, it's that one. Nothing has to be uploaded.
 * Call it with the resource locked.
 */
export async function matchPublication(
    tx: Transaction,
    url: string,
    resource: { kind: ResourceKind; id: ResourceId; groupId: GroupId },
    {
        revisionId,
        contentSha256,
        createdBy,
    }: { revisionId: RevisionId; contentSha256: Sha256; createdBy: UserId }
): Promise<void> {
    const [matched] = await tx
        .update(publications)
        .set({ revisionId })
        .where(
            and(
                publicationOf(url, resource),
                isNull(publications.revisionId),
                isNull(publications.changingJobId),
                eq(publications.sha256, contentSha256)
            )
        )
        .returning({ id: publications.resourceId });
    if (!matched) {
        return;
    }
    await setLiveRevision(tx, resource, revisionId);
    await tx
        .update(resources)
        .set({ liveRevisionId: revisionId, updatedAt: new Date() })
        .where(isResource(resource));
    await recordAudit(
        tx,
        { userId: createdBy, via: 'system', tokenId: null, clientName: null },
        {
            action: 'publication.match',
            target: resourceTarget(resource.kind, resource.id),
            groupId: resource.groupId,
            details: { revisionId },
        }
    );
}

/** Records what was uploaded, and which files are left over. Returns the change that the merged files need. */
export async function recordPublish(
    ctx: PublishContext,
    jobId: JobId
): Promise<number | null> {
    const { db, url } = ctx;
    const { build, source } = await loadBuild(ctx, jobId);
    const { files, merged } = await loadManifest(build);
    await ensureDestination(db, url);
    return await db.transaction(async (tx) => {
        const { job, resource } = await lockForRecord(tx, jobId);
        if (!isJobActive(job)) {
            return null;
        }
        const [previous] = await tx
            .select()
            .from(publications)
            .where(publicationOf(url, resource))
            .for('update');
        const values = {
            revisionId: source.revisionId,
            sha256: source.contentSha256,
            generatorVersion: build.generatorVersion,
            files,
            merged,
            changingJobId: null,
            publishedAt: new Date(),
        };
        await tx
            .insert(publications)
            .values({
                destination: url,
                kind: resource.kind,
                resourceId: resource.id,
                ...values,
            })
            .onConflictDoUpdate({
                target: [
                    publications.destination,
                    publications.kind,
                    publications.resourceId,
                ],
                set: values,
            });
        await setLiveRevision(tx, resource, source.revisionId);
        await tx
            .update(resources)
            .set({
                status: 'published',
                liveRevisionId: source.revisionId,
                approvedAt: resource.approvedAt ?? new Date(),
                approvedBy: resource.approvedBy ?? job.createdBy,
                updatedAt: new Date(),
            })
            .where(isResource(resource));
        const stale = Object.keys(previous?.files ?? {}).filter(
            (path) => !(path in files)
        );
        await audit(tx, jobId, 'publication.publish', {
            revisionId: source.revisionId,
            files: Object.keys(files).length,
            staleFiles: stale.length,
        });
        const request = await requestRebuild(tx, url);
        await queueDeletes(tx, url, resource, stale, request);
        return request;
    });
}

const isResource = ({ kind, id }: { kind: ResourceKind; id: ResourceId }) =>
    and(eq(resources.kind, kind), eq(resources.id, id));

const isJobActive = ({ state }: typeof jobs.$inferSelect) =>
    state === 'queued' || state === 'running';

async function audit(
    tx: Transaction,
    jobId: JobId,
    action: AuditAction,
    details: Record<string, unknown>
) {
    const { job, resource } = await loadJob(tx, jobId);
    await recordAudit(
        tx,
        {
            userId: job.createdBy,
            via: 'system',
            tokenId: null,
            clientName: null,
        },
        {
            action,
            target: resourceTarget(resource.kind, resource.id),
            groupId: resource.groupId,
            details: { jobId, ...details },
        }
    );
}

/** Takes the resource out of the API. Its files are deleted once the merged files don't list it any more. */
export async function recordUnpublish(
    { db, url }: PublishContext,
    jobId: JobId
): Promise<number | null> {
    return await db.transaction(async (tx) => {
        const { job, resource } = await lockForRecord(tx, jobId);
        if (!isJobActive(job)) {
            return null;
        }
        const [previous] = await tx
            .delete(publications)
            .where(publicationOf(url, resource))
            .returning();
        await setLiveRevision(tx, resource, null);
        await tx
            .update(resources)
            .set({
                liveRevisionId: null,
                updatedAt: new Date(),
                ...(job.type === 'delete'
                    ? { status: 'deleted', deletedAt: new Date() }
                    : { status: 'unpublished' }),
            })
            .where(isResource(resource));
        const files = Object.keys(previous?.files ?? {});
        await audit(tx, jobId, 'publication.unpublish', {
            staleFiles: files.length,
        });
        const request = await requestRebuild(tx, url);
        await queueDeletes(tx, url, resource, files, request);
        return request;
    });
}

/** Waits until the merged files are up to date with the change. */
export async function rebuild(
    { db, url, getDestination }: PublishContext,
    request: number
): Promise<void> {
    await rebuildMergedFiles(db, getDestination, url, {
        request,
        waitMs: 5 * 60_000,
    });
}

/** Clears the cache, deletes the files that are left over, and ends the job. */
export async function finishJob(
    { db, getDestination }: PublishContext,
    jobId: JobId
): Promise<void> {
    const { resource } = await loadJob(db, jobId);
    const destination = getDestination();
    // Before files are deleted, so that an old list of books in the cache doesn't lead to one of them.
    await destination.cdn?.clear([`${folderOf(resource.kind, resource.id)}*`]);
    await deleteStaleFiles(db, destination);
    await db
        .update(jobs)
        .set({
            state: 'succeeded',
            stepsDone: sql`coalesce(${jobs.stepsTotal}, 0)`,
            finishedAt: new Date(),
        })
        .where(and(eq(jobs.id, jobId), isActive));
}

/** Ends a job that crashed. */
export async function abandonPublish(
    ctx: PublishContext,
    jobId: JobId
): Promise<void> {
    const { db, url } = ctx;
    const { job } = await loadJob(db, jobId);
    const manifest =
        job.type === 'publish'
            ? await (await loadBuild(ctx, jobId)).build.manifest()
            : null;
    await ensureDestination(db, url);
    await db.transaction(async (tx) => {
        const { job, resource } = await lockForRecord(tx, jobId);
        if (!isJobActive(job)) {
            return;
        }
        const [current] = await tx
            .select()
            .from(publications)
            .where(publicationOf(url, resource));
        const recorded =
            job.type === 'publish'
                ? current !== undefined &&
                  current.revisionId === job.revisionId &&
                  current.changingJobId === null &&
                  current.publishedAt >= job.createdAt
                : current === undefined;
        await tx
            .update(jobs)
            .set({
                state: 'failed',
                error: recorded
                    ? 'It is done, except for the lists of everything that is available. They will be updated within an hour.'
                    : 'Something went wrong. Try again.',
                finishedAt: new Date(),
            })
            .where(eq(jobs.id, jobId));
        if (!recorded && manifest) {
            // Some of these may have been uploaded, and nothing else would ever delete them.
            const extra = Object.keys(manifest.files).filter(
                (path) => !(path in (current?.files ?? {}))
            );
            // Nothing links to them, so they don't have to wait for a rebuild.
            await queueDeletes(tx, url, resource, extra, 0);
        }
    });
}
