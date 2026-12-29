import { and, asc, desc, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../db/client.js';
import {
    jobs,
    resources,
    revisionFiles,
    revisions,
    sourceVersionFiles,
    sourceVersions,
} from '../db/schema.js';
import { PublisherError } from '../errors.js';
import { extractZip } from '../imports/archive.js';
import { findExceededLimit, sizeLimitOf } from '../imports/audio-paths.js';
import { fetchPublicUrl, toDownloadError } from '../imports/fetch-url.js';
import { parseFilePath } from '../imports/paths.js';
import type { ProposalId, RevisionId } from '../ids.js';
import { LIMITS, UPLOAD_URL_LIFETIME_S } from '../limits.js';
import { authorizeFor } from '../policy.js';
import {
    limitBytes,
    mapConcurrently,
    putStream,
    readAll,
} from '../storage/streams.js';
import {
    deleteObjects,
    listUploads,
    newUploadKey,
} from '../storage/uploads.js';
import { mutate, resourceTarget, type ServiceContext } from './context.js';
import { lockActiveGroup } from './groups.js';
import { insertJob, startNewJob, type Job } from './jobs.js';
import {
    assertNotDeleted,
    getResource,
    lockResource,
    type Resource,
    type ResourceKey,
} from './resources.js';
import { assertNotPurged, findVersion } from './sources.js';

export type Revision = typeof revisions.$inferSelect;

export interface RevisionFile {
    path: string;
    size: number;
}

const ofResource = ({ kind, id }: ResourceKey) =>
    and(eq(revisions.kind, kind), eq(revisions.resourceId, id));

/** Gets a revision along with its resource. */
export async function findRevision(
    db: Database | Transaction,
    revisionId: RevisionId
): Promise<{ revision: Revision; resource: Resource }> {
    const [row] = await db
        .select({ revision: revisions, resource: resources })
        .from(revisions)
        .innerJoin(
            resources,
            and(
                eq(resources.kind, revisions.kind),
                eq(resources.id, revisions.resourceId)
            )
        )
        .where(eq(revisions.id, revisionId));
    if (!row) {
        throw new PublisherError({ code: 'not_found', what: 'revision' });
    }
    return row;
}

/** Lists the revisions of a resource, newest first. */
export async function listRevisions(
    ctx: ServiceContext,
    key: ResourceKey
): Promise<Revision[]> {
    const resource = await getResource(ctx, key);
    authorizeFor(ctx.principal, 'resource.read_draft', resource);
    return await ctx.db
        .select()
        .from(revisions)
        .where(ofResource(key))
        .orderBy(desc(revisions.number));
}

export async function getRevision(
    ctx: ServiceContext,
    revisionId: RevisionId
): Promise<{ revision: Revision; files: RevisionFile[]; job: Job | null }> {
    const { revision, resource } = await findRevision(ctx.db, revisionId);
    authorizeFor(ctx.principal, 'resource.read_draft', resource);
    const [open, stored, [job]] = await Promise.all([
        ctx.db
            .select({ path: revisionFiles.path, size: revisionFiles.size })
            .from(revisionFiles)
            .where(eq(revisionFiles.revisionId, revisionId))
            .orderBy(asc(revisionFiles.path)),
        // Once it was submitted, its files are the ones of the source version.
        ctx.db
            .select({
                path: sourceVersionFiles.path,
                size: sourceVersionFiles.size,
            })
            .from(sourceVersionFiles)
            .where(
                and(
                    eq(sourceVersionFiles.kind, revision.kind),
                    eq(sourceVersionFiles.resourceId, revision.resourceId),
                    eq(sourceVersionFiles.number, revision.number)
                )
            )
            .orderBy(asc(sourceVersionFiles.path)),
        ctx.db
            .select()
            .from(jobs)
            .where(eq(jobs.revisionId, revisionId))
            .orderBy(desc(jobs.createdAt))
            .limit(1),
    ]);
    return {
        revision,
        files: stored.length > 0 ? stored : open,
        job: job ?? null,
    };
}

/** Creates a revision, which is empty or has the files of an earlier source version. */
export async function createRevision(
    ctx: ServiceContext,
    key: ResourceKey,
    input: { fromVersion?: number | undefined; message?: string | undefined }
): Promise<Revision> {
    return await mutate(ctx, async (tx) => {
        const { revision, resource } = await insertRevision(
            ctx,
            tx,
            key,
            input
        );
        const { number, fromVersion } = revision;
        return {
            result: revision,
            audit: {
                action: 'revision.create',
                target: resourceTarget(key.kind, key.id),
                groupId: resource.groupId,
                details: {
                    number,
                    ...(fromVersion !== null && { fromVersion }),
                },
            },
        };
    });
}

/** Datasets are only published by the CLI. */
export const canUpload = (kind: ResourceKey['kind']) => kind !== 'dataset';

/** Creates a revision as a part of a larger change, and locks its resource. */
export async function insertRevision(
    ctx: ServiceContext,
    tx: Transaction,
    key: ResourceKey,
    input: { fromVersion?: number | undefined; message?: string | undefined }
): Promise<{ revision: Revision; resource: Resource }> {
    // The lock also makes sure that no two revisions get the same number.
    const resource = await lockResource(tx, key);
    authorizeFor(ctx.principal, 'resource.update', resource);
    assertNotDeleted(resource);
    if (!canUpload(key.kind)) {
        throw new PublisherError({
            code: 'unsupported_kind',
            kind: key.kind,
        });
    }
    await lockActiveGroup(tx, resource.groupId, 'share');
    const fromVersion = input.fromVersion ?? null;
    if (fromVersion !== null) {
        assertNotPurged(await findVersion(tx, key, fromVersion, 'share'));
    }

    const [last] = await tx
        .select({
            // After a restore, there are versions without revisions.
            number: sql<number>`greatest(
                (select max(number) from ${revisions} where ${ofResource(key)}),
                (select max(number) from ${sourceVersions}
                    where ${sourceVersions.kind} = ${key.kind} and ${sourceVersions.resourceId} = ${key.id}),
                0)`,
        })
        .from(sql`(select 1) as one`);
    const [revision] = await tx
        .insert(revisions)
        .values({
            kind: key.kind,
            resourceId: key.id,
            number: (last?.number ?? 0) + 1,
            fromVersion,
            message: input.message ?? '',
            createdBy: ctx.principal.userId,
        })
        .returning();
    if (!revision) {
        throw new PublisherError({ code: 'internal' });
    }
    if (fromVersion !== null) {
        await tx.execute(sql`
            insert into revision_files (revision_id, path, sha256, size)
            select ${revision.id}::uuid, path, sha256, size from source_version_files
            where kind = ${key.kind}::resource_kind and resource_id = ${key.id} and number = ${fromVersion}`);
    }
    return { revision, resource };
}

function assertOpen(revision: Revision) {
    if (revision.state !== 'open') {
        throw new PublisherError({ code: 'revision_not_open' });
    }
}

/** Fails early, before anything is uploaded. Changes check it again with a lock. */
async function assertCanUpload(ctx: ServiceContext, revisionId: RevisionId) {
    const { revision, resource } = await findRevision(ctx.db, revisionId);
    authorizeFor(ctx.principal, 'resource.update', resource);
    assertOpen(revision);
}

/** Changes an open revision or its files. */
async function changeRevision(
    ctx: ServiceContext,
    revisionId: RevisionId,
    details: Record<string, unknown>,
    change: (tx: Transaction) => Promise<void>
) {
    await mutate(ctx, async (tx) => {
        await tx
            .select({ id: revisions.id })
            .from(revisions)
            .where(eq(revisions.id, revisionId))
            .for('update');
        const { revision, resource } = await findRevision(tx, revisionId);
        authorizeFor(ctx.principal, 'resource.update', resource);
        assertNotDeleted(resource);
        assertOpen(revision);
        await lockActiveGroup(tx, resource.groupId, 'share');
        await change(tx);
        return {
            result: undefined,
            audit: {
                action: 'revision.update',
                target: resourceTarget(resource.kind, resource.id),
                groupId: resource.groupId,
                details: { number: revision.number, ...details },
            },
        };
    });
}

/** Changes what is said about an open revision. Later, its source version has the same message. */
export async function updateRevision(
    ctx: ServiceContext,
    revisionId: RevisionId,
    { message }: { message: string }
): Promise<Revision> {
    await changeRevision(ctx, revisionId, { message }, async (tx) => {
        await tx
            .update(revisions)
            .set({ message })
            .where(eq(revisions.id, revisionId));
    });
    return (await findRevision(ctx.db, revisionId)).revision;
}

function assertSize(path: string, size: number) {
    const limit = sizeLimitOf(path);
    if (size > LIMITS[limit]) {
        throw new PublisherError({ code: 'limit_exceeded', limit });
    }
}

export interface NewFile extends RevisionFile {
    uploadKey: string;
}

/** Adds uploaded files to an open revision. They replace files with the same path. */
async function addFiles(
    ctx: ServiceContext,
    revisionId: RevisionId,
    files: readonly NewFile[],
    details: Record<string, unknown>,
    removed: readonly string[] = []
) {
    await changeRevision(ctx, revisionId, details, async (tx) => {
        if (removed.length > 0) {
            await tx
                .delete(revisionFiles)
                .where(
                    and(
                        eq(revisionFiles.revisionId, revisionId),
                        inArray(revisionFiles.path, [...removed])
                    )
                );
        }
        if (files.length > 0) {
            await tx
                .insert(revisionFiles)
                .values(files.map((file) => ({ revisionId, ...file })))
                .onConflictDoUpdate({
                    target: [revisionFiles.revisionId, revisionFiles.path],
                    set: {
                        uploadKey: sql`excluded.upload_key`,
                        sha256: null,
                        size: sql`excluded.size`,
                    },
                });
        }
        const all = await tx
            .select({ path: revisionFiles.path, size: revisionFiles.size })
            .from(revisionFiles)
            .where(eq(revisionFiles.revisionId, revisionId));
        const limit = findExceededLimit(all);
        if (limit) {
            throw new PublisherError({ code: 'limit_exceeded', limit });
        }
    });
}

export async function readInlineFile(
    body: ReadableStream<Uint8Array> | null
): Promise<Uint8Array> {
    return body
        ? await readAll(body.pipeThrough(limitBytes('inline_file_size')))
        : new Uint8Array();
}

/** Adds a file that was sent through the API. */
export async function putRevisionFile(
    ctx: ServiceContext,
    revisionId: RevisionId,
    inputPath: string,
    body: ReadableStream<Uint8Array> | null
): Promise<RevisionFile> {
    const path = parseFilePath(inputPath);
    await assertCanUpload(ctx, revisionId);
    const bytes = await readInlineFile(body);
    const file = { path, size: bytes.byteLength };
    const uploadKey = newUploadKey(revisionId);
    await withCleanup(ctx, async (created) => {
        created.push(uploadKey);
        await ctx.staging.put(uploadKey, bytes);
        await addFiles(ctx, revisionId, [{ ...file, uploadKey }], file);
    });
    return file;
}

/** Changes many files at once. Used for automatic updates, which have all of them in memory. */
export async function changeRevisionFiles(
    ctx: ServiceContext,
    revisionId: RevisionId,
    changes: {
        added: ReadonlyMap<string, Uint8Array<ArrayBuffer>>;
        removed: readonly string[];
    }
): Promise<void> {
    await assertCanUpload(ctx, revisionId);
    await withCleanup(ctx, async (created) => {
        const files = await mapConcurrently(
            [...changes.added],
            4,
            async ([input, bytes]): Promise<NewFile> => {
                const path = parseFilePath(input);
                const size = bytes.byteLength;
                assertSize(path, size);
                const uploadKey = newUploadKey(revisionId);
                created.push(uploadKey);
                await ctx.staging.put(uploadKey, bytes);
                return { path, size, uploadKey };
            }
        );
        await addFiles(
            ctx,
            revisionId,
            files,
            { files: files.length, removed: changes.removed.length },
            changes.removed
        );
    });
}

/** Reads a file of a revision that hasn't been submitted yet. Afterwards, its files are the ones of the source version. */
export async function readRevisionFile(
    ctx: ServiceContext,
    revisionId: RevisionId,
    path: string
): Promise<{ file: RevisionFile; body: ReadableStream }> {
    const { revision, resource } = await findRevision(ctx.db, revisionId);
    authorizeFor(ctx.principal, 'resource.read_draft', resource);
    assertOpen(revision);
    const [file] = await ctx.db
        .select()
        .from(revisionFiles)
        .where(
            and(
                eq(revisionFiles.revisionId, revisionId),
                eq(revisionFiles.path, path)
            )
        );
    if (!file) {
        throw new PublisherError({ code: 'not_found', what: 'file' });
    }
    // It comes from an earlier version, or was uploaded.
    const object = file.sha256
        ? await ctx.sources.readBlob(file.sha256)
        : file.uploadKey && (await ctx.staging.get(file.uploadKey));
    if (!object) {
        throw new PublisherError({ code: 'upload_missing', paths: [path] });
    }
    return { file: { path, size: object.size }, body: object.body };
}

export interface UploadUrl {
    path: string;
    url: string;
}

/** Adds files that the client is about to upload to the returned URLs. */
export async function createUploadUrls(
    ctx: ServiceContext,
    revisionId: RevisionId,
    input: readonly RevisionFile[]
): Promise<{ uploads: UploadUrl[]; expiresAt: Date }> {
    const files = toUploads(revisionId, input);
    await assertCanUpload(ctx, revisionId);
    const urls = await signUploads(ctx, files);
    await addFiles(ctx, revisionId, files, { uploads: files.length });
    return urls;
}

/** Decides where files will be uploaded to. */
export function toUploads(
    owner: RevisionId | ProposalId,
    input: readonly RevisionFile[]
): NewFile[] {
    const files = input.map(({ path, size }) => ({
        path: parseFilePath(path),
        size,
        uploadKey: newUploadKey(owner),
    }));
    const paths = files.map((f) => f.path);
    if (new Set(paths).size < paths.length) {
        throw new PublisherError({
            code: 'validation_failed',
            issues: [{ path: 'files', message: 'A path is there twice' }],
        });
    }
    files.forEach(({ path, size }) => {
        assertSize(path, size);
    });
    return files;
}

export async function signUploads(
    { uploadSigner }: ServiceContext,
    files: readonly NewFile[]
): Promise<{ uploads: UploadUrl[]; expiresAt: Date }> {
    if (!uploadSigner) {
        throw new PublisherError({ code: 'uploads_unavailable' });
    }
    const expiresAt = new Date(Date.now() + UPLOAD_URL_LIFETIME_S * 1000);
    const uploads = await Promise.all(
        files.map(async ({ path, size, uploadKey }) => ({
            path,
            url: await uploadSigner.sign(uploadKey, size),
        }))
    );
    return { uploads, expiresAt };
}

/** Removes a file, or everything in a folder if the path ends with a slash. */
export async function deleteRevisionFile(
    ctx: ServiceContext,
    revisionId: RevisionId,
    path: string
): Promise<void> {
    await changeRevision(ctx, revisionId, { deleted: path }, async (tx) => {
        const deleted = await tx
            .delete(revisionFiles)
            .where(
                and(
                    eq(revisionFiles.revisionId, revisionId),
                    path.endsWith('/')
                        ? sql`starts_with(${revisionFiles.path}, ${path})`
                        : eq(revisionFiles.path, path)
                )
            )
            .returning({ path: revisionFiles.path });
        if (deleted.length === 0) {
            throw new PublisherError({ code: 'not_found', what: 'file' });
        }
    });
}

/** Adds the files of a zip, or a single file, from a website. If anything is wrong with it, nothing is added. */
export async function importFromUrl(
    ctx: ServiceContext,
    revisionId: RevisionId,
    input: { url: string; path?: string | undefined }
): Promise<RevisionFile[]> {
    const givenPath = input.path && parseFilePath(input.path);
    await assertCanUpload(ctx, revisionId);
    return await withCleanup(ctx, async (created) => {
        const { staging } = ctx;
        const downloadKey = newUploadKey(revisionId);
        created.push(downloadKey);
        const { url, body } = await fetchPublicUrl(input.url);
        const size = await putStream(
            staging,
            downloadKey,
            body.pipeThrough(limitBytes('download_size'))
        ).catch((error: unknown) => {
            throw toDownloadError(error);
        });

        const files: NewFile[] = [];
        const isArchive = await isZip(staging, downloadKey);
        if (isArchive) {
            const pending = new Set<Promise<unknown>>();
            for await (const { path, bytes } of extractZip(
                staging,
                downloadKey,
                size
            )) {
                const uploadKey = newUploadKey(revisionId);
                created.push(uploadKey);
                files.push({ path, size: bytes.byteLength, uploadKey });
                const upload = staging.put(uploadKey, bytes).finally(() => {
                    pending.delete(upload);
                });
                pending.add(upload);
                if (pending.size >= 4) {
                    await Promise.race(pending);
                }
            }
            await Promise.all(pending);
        } else {
            const name = url.pathname.split('/').at(-1) ?? '';
            const path = givenPath ?? parseFilePath(decodeName(name));
            assertSize(path, size);
            files.push({ path, size, uploadKey: downloadKey });
        }
        if (files.length === 0) {
            throw new PublisherError({ code: 'no_files' });
        }
        await addFiles(ctx, revisionId, files, {
            // Without the query, which may have a key in it.
            url: url.origin + url.pathname,
            files: files.length,
        });
        if (isArchive) {
            await staging.delete(downloadKey);
        }
        return files.map(({ path, size }) => ({ path, size }));
    });
}

function decodeName(name: string): string {
    try {
        return decodeURIComponent(name);
    } catch {
        return name;
    }
}

async function isZip(bucket: R2Bucket, key: string): Promise<boolean> {
    const object = await bucket.get(key, { range: { offset: 0, length: 4 } });
    const start = new Uint8Array((await object?.arrayBuffer()) ?? []);
    // "PK", and the marker of the first file, or of the end in an empty zip.
    return (
        start[0] === 0x50 &&
        start[1] === 0x4b &&
        ((start[2] === 3 && start[3] === 4) ||
            (start[2] === 5 && start[3] === 6))
    );
}

/** Runs something that creates uploads, and deletes them again if it fails. */
export async function withCleanup<T>(
    { staging }: ServiceContext,
    task: (created: string[]) => Promise<T>
): Promise<T> {
    const created: string[] = [];
    try {
        return await task(created);
    } catch (error) {
        await deleteObjects(staging, created).catch((e: unknown) => {
            // The lifecycle rule of the bucket gets them later.
            console.error('Could not delete uploads', e);
        });
        throw error;
    }
}

/** Submits a revision as a part of a larger change. Start the job afterwards. */
export async function queueRevision(
    ctx: ServiceContext,
    tx: Transaction,
    key: ResourceKey,
    revisionId: RevisionId
): Promise<Job> {
    await tx
        .update(revisions)
        .set({ state: 'queued', submittedAt: new Date() })
        .where(eq(revisions.id, revisionId));
    return await insertJob(tx, key, {
        type: 'import',
        revisionId,
        createdBy: ctx.principal.userId,
    });
}

/** Submits a revision. From then on, its files can't change. Returns the job that imports them. */
export async function submitRevision(
    ctx: ServiceContext,
    revisionId: RevisionId
): Promise<Job> {
    await assertCanUpload(ctx, revisionId);
    const uploads = await listUploads(ctx.staging, revisionId);
    const { resource: key } = await findRevision(ctx.db, revisionId);

    const job = await mutate(ctx, async (tx) => {
        const resource = await lockResource(tx, key);
        authorizeFor(ctx.principal, 'resource.update', resource);
        assertNotDeleted(resource);
        const [revision] = await tx
            .select()
            .from(revisions)
            .where(eq(revisions.id, revisionId))
            .for('update');
        if (!revision) {
            throw new PublisherError({ code: 'not_found', what: 'revision' });
        }
        assertOpen(revision);
        await lockActiveGroup(tx, resource.groupId, 'share');

        const files = await tx
            .select()
            .from(revisionFiles)
            .where(eq(revisionFiles.revisionId, revisionId))
            .orderBy(asc(revisionFiles.path));
        if (files.length === 0) {
            throw new PublisherError({ code: 'no_files' });
        }
        const missing = files.filter(
            (f) => f.uploadKey && uploads.get(f.uploadKey) !== f.size
        );
        if (missing.length > 0) {
            throw new PublisherError({
                code: 'upload_missing',
                paths: missing.map((f) => f.path),
            });
        }

        const job = await queueRevision(ctx, tx, key, revisionId);
        return {
            result: job,
            audit: {
                action: 'revision.submit',
                target: resourceTarget(resource.kind, resource.id),
                groupId: resource.groupId,
                details: { number: revision.number, jobId: job.id },
            },
        };
    });
    await startNewJob(ctx, job);
    return job;
}

/** Makes sure that ready revisions, which contain the resource's old ID, can't be published. */
export async function supersedeRevisions(tx: Transaction, key: ResourceKey) {
    await tx
        .update(revisions)
        .set({
            state: 'superseded',
            contentSha256: null,
            parsedBooks: null,
            parsedProfiles: null,
        })
        .where(and(ofResource(key), isNotNull(revisions.parsedBooks)));
}
