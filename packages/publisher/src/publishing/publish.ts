import type { S3UploadFile } from '@helloao/tools/publishing/s3-fetch-uploader.js';
import type { CodeHashes } from '@helloao/tools/publishing/versions.js';
import { and, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm';
import { folderOf } from '../api-paths.js';
import type { ZodType } from 'zod';
import type { Database, Transaction } from '../db/client.js';
import {
    jobs,
    pendingDeletes,
    publications,
    resources,
    revisions,
    sourceVersionFiles,
} from '../db/schema.js';
import type { GroupId, JobId, RevisionId, Sha256, UserId } from '../ids.js';
import {
    CommentaryMetadataSchema,
    parseMetadata,
    DatasetMetadataSchema,
    TranslationMetadataSchema,
    type Metadata,
} from '../imports/metadata.js';
import { AUTHOR_PATH } from '../imports/text-paths.js';
import { parseAuthor } from '../imports/texts.js';
import {
    recordAudit,
    resourceTarget,
    type AuditAction,
} from '../services/context.js';
import { isActive } from '../services/jobs.js';
import type { SourceRepository } from '../storage/source-repository.js';
import { mapConcurrently } from '../storage/streams.js';
import type { ResourceKey } from '../services/resources.js';
import { sortTargets, TARGET_NAMES, type PublishTarget } from '../targets.js';
import type { AuthorLinks } from './author-links.js';
import {
    buildsPrefix,
    hasRecordings,
    loadJson,
    saveJson,
    type AuthorSource,
    type Build,
    type BuildSource,
} from './build.js';
import type { Destination } from './destination.js';
import {
    deleteStaleFiles,
    ensureDestination,
    rebuildMergedFiles,
    requestRebuild,
} from './merged-files.js';
import { loadLinks, openBuild } from './open-build.js';

// The steps of publishing a revision, and of unpublishing or deleting a resource. The workflow runs each one until it
// works, so all of them can be repeated. The order matters: first the resource's own files, then the merged files, and
// only then are files deleted. So nobody who follows a link gets to a file that isn't there.

// A job can publish to several targets. Each one has its own steps, so if one fails, the others still get done.

export interface BuildContext {
    readonly db: Database;
    readonly staging: R2Bucket;
    readonly sources: SourceRepository;
    readonly codeHashes: CodeHashes | null;
    /** Where the API is that the files are for. Only needed if there are recordings. */
    readonly apiUrl?: string;
    /** Only needed for authors, whose files depend on who else is there. */
    readonly target?: PublishTarget;
    readonly url?: string;
}

/** For the steps that belong to one target. */
export interface PublishContext extends BuildContext {
    readonly target: PublishTarget;
    /** The URL of its bucket. */
    readonly url: string;
    readonly apiUrl: string;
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
    const {
        id,
        kind,
        resourceId,
        number,
        contentSha256,
        parsedBooks,
        parsedProfiles,
        authorIndex,
    } = revision;
    if (!contentSha256 || !parsedBooks) {
        return null;
    }
    const readText = async (path: string) => {
        const [file] = await db
            .select({ sha256: sourceVersionFiles.sha256 })
            .from(sourceVersionFiles)
            .where(
                and(
                    eq(sourceVersionFiles.kind, kind),
                    eq(sourceVersionFiles.resourceId, resourceId),
                    eq(sourceVersionFiles.number, number),
                    eq(sourceVersionFiles.path, path)
                )
            );
        const blob = file && (await sources.readBlob(file.sha256));
        return (await blob?.text()) ?? '';
    };
    // It was checked by the import. This makes sure that nothing is ever written to another resource's files.
    const assertValid = <T>(metadata: T | null, errorCount: number): T => {
        if (!metadata || errorCount > 0) {
            throw new Error(`The metadata of revision ${id} is not valid`);
        }
        return metadata;
    };
    const base = {
        revisionId: id,
        contentSha256,
        parsedBooks,
        readBlob: (sha256: Sha256) => sources.readBlob(sha256),
    };
    const readMetadata = async <T extends Metadata>(
        schema: ZodType<T>
    ): Promise<T> => {
        const text = await readText('metadata.json');
        const { metadata, issues } = parseMetadata(text, resourceId, schema);
        return assertValid(metadata, issues.errorCount);
    };
    if (kind === 'translation') {
        return {
            ...base,
            kind,
            readMetadata: () => readMetadata(TranslationMetadataSchema),
        };
    }
    if (kind === 'commentary') {
        return {
            ...base,
            kind,
            parsedProfiles,
            readMetadata: () => readMetadata(CommentaryMetadataSchema),
        };
    }
    if (kind === 'dataset' && parsedProfiles) {
        return {
            ...base,
            kind,
            parsedIndex: parsedProfiles,
            readMetadata: () => readMetadata(DatasetMetadataSchema),
        };
    }
    if (kind === 'author' && authorIndex) {
        return {
            ...base,
            kind,
            id: resourceId,
            index: authorIndex,
            readMetadata: async () => {
                const { author, issues } = parseAuthor(
                    await readText(AUTHOR_PATH)
                );
                return assertValid(author, issues.errorCount);
            },
        };
    }
    return null;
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

async function loadBuild(ctx: BuildContext, jobId: JobId) {
    const { db, staging, sources, codeHashes, apiUrl = '' } = ctx;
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
    const build = openBuild(source, {
        staging,
        codeHashes,
        links:
            source.kind === 'author'
                ? await getJobLinks(ctx, jobId, source)
                : null,
        origin: apiUrl,
    });
    return { build, source };
}

/** All steps of a job have to make the same files, even if other authors are published in the meantime. */
async function getJobLinks(
    { db, staging, target, url }: BuildContext,
    jobId: JobId,
    source: AuthorSource
): Promise<AuthorLinks | null> {
    if (!target || !url) {
        throw new Error('The files of an author are different for each target');
    }
    const key = `${buildsPrefix(source.revisionId)}links/${jobId}/${target}.json.gz`;
    const existing = await loadJson<AuthorLinks>(staging, key);
    if (existing) {
        return existing;
    }
    const links = await loadLinks(db, source, url);
    await saveJson(staging, key, links);
    return links;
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

export type JobTargets = Pick<
    typeof jobs.$inferSelect,
    'publishTo' | 'removeFrom'
>;

/** What the job does to which targets, and whether the files are different for each one. */
export async function getJobTargets(
    ctx: BuildContext,
    jobId: JobId
): Promise<JobTargets & { separateBuilds: boolean; isAuthor: boolean }> {
    const { job } = await loadJob(ctx.db, jobId);
    const { publishTo, removeFrom } = job;
    return {
        publishTo,
        removeFrom,
        separateBuilds: publishTo.length > 0 && (await isSeparate(ctx.db, job)),
        isAuthor: job.kind === 'author',
    };
}

async function isSeparate(
    db: Database,
    { kind, revisionId }: typeof jobs.$inferSelect
) {
    if (kind === 'author') {
        return true;
    }
    const [revision] = revisionId
        ? await db
              .select({ parsedBooks: revisions.parsedBooks })
              .from(revisions)
              .where(eq(revisions.id, revisionId))
        : [];
    return hasRecordings(revision?.parsedBooks ?? []);
}

export type PublishPlan = {
    bookIds: string[];
    /** Whether the files have been made before. */
    built: boolean;
};

export async function planPublish(
    ctx: BuildContext,
    jobId: JobId
): Promise<PublishPlan> {
    const { job } = await loadJob(ctx.db, jobId);
    const { build } = await loadBuild(ctx, jobId);
    const built = (await build.manifest()) !== null;
    if (!built) {
        await build.buildIndex();
    }
    const bookIds = await build.listBooks();
    // Each book is built, then uploaded to each target.
    const targets = job.publishTo.length;
    const builds = (await isSeparate(ctx.db, job)) ? targets : 1;
    await setProgress(ctx.db, jobId, 0, bookIds.length * (builds + targets));
    return { bookIds, built };
}

export async function buildBook(
    ctx: BuildContext,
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
    ctx: BuildContext,
    jobId: JobId
): Promise<void> {
    const { build } = await loadBuild(ctx, jobId);
    await build.buildComplete();
    await build.finish();
}

const publicationOf = (url: string, { kind, id }: ResourceKey) =>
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
    let uploaded = 0;
    const upload = async (files: S3UploadFile[], atOnce: number) => {
        const changed = files.filter(
            (f) => current?.files[f.path] !== f.sha256?.()
        );
        await mapConcurrently(changed, atOnce, async (file) => {
            if (await uploader.upload(file, true)) {
                uploaded += 1;
            }
        });
    };
    if (bookId === null) {
        // The files about the whole translation have to stay in order.
        await upload(await build.indexFiles(), 1);
    } else {
        const { recordings, files } = await build.bookFiles(bookId);
        // Workers have at most 6 open connections, and each recording needs one to R2 too.
        await upload(recordings, 2);
        await upload(files, 5);
    }
    await setProgress(db, jobId, done);
    return uploaded;
}

/** Records files that the bucket has, but that no publication does. */
async function queueDeletes(
    tx: Transaction,
    url: string,
    resource: ResourceKey,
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

/**
 * Updates the states of the revisions after what is published has changed. Returns the ones that are in an API now.
 */
async function updateRevisions(
    tx: Transaction,
    { kind, id }: ResourceKey
): Promise<RevisionId[]> {
    const rows = await tx
        .select({ revisionId: publications.revisionId })
        .from(publications)
        .where(
            and(eq(publications.kind, kind), eq(publications.resourceId, id))
        );
    const live = rows.flatMap(({ revisionId }) => revisionId ?? []);
    await tx
        .update(revisions)
        .set({ state: 'superseded' })
        .where(
            and(
                eq(revisions.kind, kind),
                eq(revisions.resourceId, id),
                eq(revisions.state, 'published'),
                notInArray(revisions.id, live)
            )
        );
    await tx
        .update(revisions)
        .set({ state: 'published' })
        .where(inArray(revisions.id, live));
    return live;
}

/**
 * When a group has adopted something that the CLI has published, nobody knows which revision is in the APIs. If a new
 * one has the content that is there already, it's that one. Nothing has to be uploaded.
 * Call it with the resource locked.
 */
export async function matchPublications(
    tx: Transaction,
    urls: readonly string[],
    resource: ResourceKey & {
        groupId: GroupId;
        liveRevisionId: RevisionId | null;
    },
    {
        revisionId,
        contentSha256,
        createdBy,
    }: { revisionId: RevisionId; contentSha256: Sha256; createdBy: UserId }
): Promise<void> {
    const matched = await tx
        .update(publications)
        .set({ revisionId })
        .where(
            and(
                inArray(publications.destination, urls),
                eq(publications.kind, resource.kind),
                eq(publications.resourceId, resource.id),
                isNull(publications.revisionId),
                isNull(publications.changingJobId),
                eq(publications.sha256, contentSha256)
            )
        )
        .returning({ destination: publications.destination });
    if (matched.length === 0) {
        return;
    }
    await updateRevisions(tx, resource);
    await tx
        .update(resources)
        .set({
            // Another one can be in another API.
            liveRevisionId: resource.liveRevisionId ?? revisionId,
            updatedAt: new Date(),
        })
        .where(isResource(resource));
    await recordAudit(
        tx,
        { userId: createdBy, via: 'system', tokenId: null, clientName: null },
        {
            action: 'publication.match',
            target: resourceTarget(resource.kind, resource.id),
            groupId: resource.groupId,
            details: {
                revisionId,
                destinations: matched.map((m) => m.destination),
            },
        }
    );
}

/** Records what was uploaded, and which files are left over. Returns the change that the merged files need. */
export async function recordPublish(
    ctx: PublishContext,
    jobId: JobId
): Promise<number | null> {
    const { db, url, target } = ctx;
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
            linksSha256: build.linksSha256,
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
        await updateRevisions(tx, resource);
        // A refresh changes nothing about the resource itself.
        if (job.type !== 'refresh') {
            await tx
                .update(resources)
                .set({
                    status: 'published',
                    liveRevisionId: source.revisionId,
                    liveTargets: sortTargets([...resource.liveTargets, target]),
                    approvedAt: resource.approvedAt ?? new Date(),
                    approvedBy: resource.approvedBy ?? job.createdBy,
                    updatedAt: new Date(),
                })
                .where(isResource(resource));
        }
        const stale = Object.keys(previous?.files ?? {}).filter(
            (path) => !(path in files)
        );
        await audit(tx, jobId, 'publication.publish', {
            target,
            revisionId: source.revisionId,
            files: Object.keys(files).length,
            staleFiles: stale.length,
        });
        const request = await requestRebuild(tx, url);
        await queueDeletes(tx, url, resource, stale, request);
        return request;
    });
}

const isResource = ({ kind, id }: ResourceKey) =>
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

/** Takes the resource out of an API. Its files are deleted once the merged files don't list it any more. */
export async function recordUnpublish(
    { db, url, target }: PublishContext,
    jobId: JobId
): Promise<number | null> {
    await ensureDestination(db, url);
    return await db.transaction(async (tx) => {
        const { job, resource } = await lockForRecord(tx, jobId);
        if (!isJobActive(job)) {
            return null;
        }
        const [previous] = await tx
            .delete(publications)
            .where(publicationOf(url, resource))
            .returning();
        const live = await updateRevisions(tx, resource);
        const liveTargets = resource.liveTargets.filter((t) => t !== target);
        const isGone = liveTargets.length === 0;
        await tx
            .update(resources)
            .set({
                liveTargets,
                liveRevisionId:
                    live.find((id) => id === resource.liveRevisionId) ??
                    live[0] ??
                    null,
                updatedAt: new Date(),
                ...(isGone &&
                    (job.type === 'delete'
                        ? { status: 'deleted', deletedAt: new Date() }
                        : { status: 'unpublished' })),
            })
            .where(isResource(resource));
        const files = Object.keys(previous?.files ?? {});
        await audit(tx, jobId, 'publication.unpublish', {
            target,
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

/** Clears the cache, and deletes the files that are left over. */
export async function cleanUp(
    { db, getDestination }: PublishContext,
    jobId: JobId
): Promise<void> {
    const { resource } = await loadJob(db, jobId);
    const destination = getDestination();
    // Before files are deleted, so that an old list of books in the cache doesn't lead to one of them.
    await destination.cdn?.clear([`${folderOf(resource.kind, resource.id)}*`]);
    await deleteStaleFiles(db, destination);
}

/** How a target ended up after its steps failed. "unlisted" if only the merged files are not up to date yet. */
export type Failure = { target: PublishTarget; state: 'failed' | 'unlisted' };

/** Ends the job. The targets that aren't in `failures` are done. */
export async function finishJob(
    { db }: BuildContext,
    jobId: JobId,
    failures: readonly Failure[] = []
): Promise<void> {
    const { job } = await loadJob(db, jobId);
    await db
        .update(jobs)
        .set({
            finishedAt: new Date(),
            failedTargets: sortTargets(failures.map((f) => f.target)),
            ...(failures.length === 0
                ? {
                      state: 'succeeded',
                      stepsDone: sql`coalesce(${jobs.stepsTotal}, 0)`,
                  }
                : { state: 'failed', error: describeFailures(job, failures) }),
        })
        .where(and(eq(jobs.id, jobId), isActive));
}

function describeFailures(
    { publishTo, removeFrom }: JobTargets,
    failures: readonly Failure[]
): string {
    const failed = failures.filter((f) => f.state === 'failed');
    if (failed.length === 0) {
        return 'It is done, except for the lists of everything that is available. They will be updated within an hour.';
    }
    const all = [...publishTo, ...removeFrom];
    const names = failed.map((f) => `the ${TARGET_NAMES[f.target]}`);
    return failed.length < all.length
        ? `Something went wrong with ${names.join(' and ')}. The rest is done. Try again.`
        : 'Something went wrong. Try again.';
}

/** Finds out how far a job got with a target before it crashed, and cleans up. */
export async function abandonTarget(
    ctx: PublishContext,
    jobId: JobId
): Promise<Failure> {
    const { db, url, target } = ctx;
    const { job } = await loadJob(db, jobId);
    const isPublish = job.publishTo.includes(target);
    const manifest = isPublish
        ? await (await loadBuild(ctx, jobId)).build.manifest()
        : null;
    await ensureDestination(db, url);
    return await db.transaction(async (tx) => {
        const { job, resource } = await lockForRecord(tx, jobId);
        const [current] = await tx
            .select()
            .from(publications)
            .where(publicationOf(url, resource));
        const recorded = isPublish
            ? current !== undefined &&
              current.revisionId === job.revisionId &&
              current.changingJobId === null &&
              current.publishedAt >= job.createdAt
            : current === undefined;
        if (isJobActive(job) && !recorded && manifest) {
            // Some of these may have been uploaded, and nothing else would ever delete them.
            const extra = Object.keys(manifest.files).filter(
                (path) => !(path in (current?.files ?? {}))
            );
            // Nothing links to them, so they don't have to wait for a rebuild.
            await queueDeletes(tx, url, resource, extra, 0);
        }
        return { target, state: recorded ? 'unlisted' : 'failed' };
    });
}

/** Ends a job whose workflow is gone. */
export async function abandonPublish(
    ctx: BuildContext,
    withTarget: WithTarget,
    jobId: JobId
): Promise<void> {
    const { publishTo, removeFrom } = await getJobTargets(ctx, jobId);
    const failures: Failure[] = [];
    for (const target of [...publishTo, ...removeFrom]) {
        failures.push(
            await withTarget(target, (context) => abandonTarget(context, jobId))
        );
    }
    await finishJob(ctx, jobId, failures);
}

export type WithTarget = <T>(
    target: PublishTarget,
    run: (context: PublishContext) => Promise<T>
) => Promise<T>;
