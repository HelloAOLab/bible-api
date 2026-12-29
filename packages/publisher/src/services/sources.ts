import { and, asc, desc, eq, inArray, like, ne, notLike } from 'drizzle-orm';
import type { Database, Transaction } from '../db/client.js';
import {
    publications,
    resources,
    revisionFiles,
    revisions,
    sourceVersionFiles,
    sourceVersions,
} from '../db/schema.js';
import { PublisherError } from '../errors.js';
import { createZip } from '../imports/archive.js';
import { authorizeFor } from '../policy.js';
import { deleteBuilds } from '../publishing/build.js';
import { AUDIO_FOLDER, isRecording } from '../imports/audio-paths.js';
import { deleteParsedOf } from '../imports/parsed-files.js';
import { TEXT_METADATA } from '../imports/text-paths.js';
import { mapConcurrently } from '../storage/streams.js';
import type { StoredFile } from '../storage/source-repository.js';
import { isRestricted } from '../targets.js';
import {
    mutate,
    resourceTarget,
    type ReadContext,
    type ServiceContext,
} from './context.js';
import { assertNoActiveJob } from './jobs.js';
import { lockResource, type ResourceKey } from './resources.js';

export type SourceVersion = typeof sourceVersions.$inferSelect;

const byVersion = ({ kind, id }: ResourceKey, number: number) =>
    and(
        eq(sourceVersions.kind, kind),
        eq(sourceVersions.resourceId, id),
        eq(sourceVersions.number, number)
    );

const filesOf = ({ kind, id }: ResourceKey, number: number) =>
    and(
        eq(sourceVersionFiles.kind, kind),
        eq(sourceVersionFiles.resourceId, id),
        eq(sourceVersionFiles.number, number)
    );

/** Finds a version. With a lock, it can't be purged until the transaction is over. */
export async function findVersion(
    db: Database | Transaction,
    key: ResourceKey,
    number: number,
    lock?: 'share' | 'update'
): Promise<SourceVersion> {
    const query = db
        .select()
        .from(sourceVersions)
        .where(byVersion(key, number));
    const [version] = await (lock ? query.for(lock) : query);
    if (!version) {
        throw new PublisherError({ code: 'not_found', what: 'version' });
    }
    return version;
}

export function assertNotPurged(version: SourceVersion) {
    if (version.purgedAt) {
        throw new PublisherError({ code: 'source_purged' });
    }
}

/** Sources can be read by the resource's group, or by anyone if the group has made them public. */
async function authorizeRead({ db, principal }: ReadContext, key: ResourceKey) {
    const [resource] = await db
        .select()
        .from(resources)
        .where(and(eq(resources.kind, key.kind), eq(resources.id, key.id)));
    if (resource?.sourcesVisibility === 'public' && !isRestricted(resource)) {
        return;
    }
    if (!principal) {
        throw new PublisherError({ code: 'unauthenticated' });
    }
    if (!resource) {
        throw new PublisherError({ code: 'not_found', what: 'resource' });
    }
    authorizeFor(principal, 'source.read', resource);
}

/** Lists the source versions of a resource, newest first. */
export async function listSources(
    ctx: ReadContext,
    key: ResourceKey
): Promise<SourceVersion[]> {
    await authorizeRead(ctx, key);
    return await ctx.db
        .select()
        .from(sourceVersions)
        .where(
            and(
                eq(sourceVersions.kind, key.kind),
                eq(sourceVersions.resourceId, key.id)
            )
        )
        .orderBy(desc(sourceVersions.number));
}

async function listFiles(
    db: Database,
    key: ResourceKey,
    number: number
): Promise<StoredFile[]> {
    return await db
        .select({
            path: sourceVersionFiles.path,
            sha256: sourceVersionFiles.sha256,
            size: sourceVersionFiles.size,
        })
        .from(sourceVersionFiles)
        .where(filesOf(key, number))
        .orderBy(asc(sourceVersionFiles.path));
}

/** Gets a version and its files. A purged version has none. */
export async function getSource(
    ctx: ReadContext,
    key: ResourceKey,
    number: number
): Promise<{ version: SourceVersion; files: StoredFile[] }> {
    await authorizeRead(ctx, key);
    const [version, files] = await Promise.all([
        findVersion(ctx.db, key, number),
        listFiles(ctx.db, key, number),
    ]);
    return { version, files };
}

export async function getSourceFile(
    ctx: ReadContext,
    key: ResourceKey,
    number: number,
    path: string
): Promise<{ file: StoredFile; body: ReadableStream }> {
    const { version, files } = await getSource(ctx, key, number);
    assertNotPurged(version);
    const file = files.find((f) => f.path === path);
    if (!file) {
        throw new PublisherError({ code: 'not_found', what: 'file' });
    }
    const { body } = await ctx.sources.readBlob(file.sha256);
    return { file, body };
}

/**
 * Makes a zip of a version while it's being read. Recordings aren't in it, because together they can be many gigabytes.
 * They can be downloaded one at a time.
 */
export async function getSourceZip(
    ctx: ReadContext,
    key: ResourceKey,
    number: number
): Promise<ReturnType<typeof createZip>> {
    const { version, files } = await getSource(ctx, key, number);
    assertNotPurged(version);
    return createZip(
        files
            .filter((f) => !isRecording(f.path))
            .map(({ path, sha256 }) => ({
                path,
                read: async () => {
                    const blob = await ctx.sources.readBlob(sha256);
                    return new Uint8Array(await blob.arrayBuffer());
                },
            })),
        version.createdAt
    );
}

/**
 * A parsed text, or a book of a commentary, can have the contents of several files, so the garbage collector doesn't
 * always find it. This deletes the ones that no other version has.
 */
async function deleteParsedFiles(
    ctx: ServiceContext,
    tx: Transaction,
    key: ResourceKey,
    number: number
) {
    if (key.kind !== 'author' && key.kind !== 'commentary') {
        return;
    }
    const files = await tx
        .select({ sha256: sourceVersionFiles.sha256 })
        .from(sourceVersionFiles)
        .where(
            and(
                filesOf(key, number),
                key.kind === 'author'
                    ? like(sourceVersionFiles.path, `%/${TEXT_METADATA}`)
                    : notLike(sourceVersionFiles.path, `${AUDIO_FOLDER}%`)
            )
        );
    const others = await tx
        .select({
            parsedBooks: revisions.parsedBooks,
            parsedProfiles: revisions.parsedProfiles,
        })
        .from(revisions)
        .where(
            and(
                eq(revisions.kind, key.kind),
                eq(revisions.resourceId, key.id),
                ne(revisions.number, number)
            )
        );
    const used = new Set(
        others.flatMap(({ parsedBooks, parsedProfiles }) => [
            ...(parsedBooks ?? []).map((b) => b.key),
            ...(parsedProfiles ? [parsedProfiles] : []),
        ])
    );
    await mapConcurrently(files, 5, async ({ sha256 }) => {
        await deleteParsedOf(ctx.staging, sha256, key.id, used);
    });
}

/**
 * Removes the files of a version, such as for a takedown. Its row stays, so its number is never used again.
 * The garbage collector deletes the contents that no other version has.
 */
export async function purgeSource(
    ctx: ServiceContext,
    key: ResourceKey,
    number: number,
    reason: string
): Promise<SourceVersion> {
    return await mutate(ctx, async (tx) => {
        const resource = await lockResource(tx, key);
        authorizeFor(ctx.principal, 'source.purge', resource);
        await assertNoActiveJob(tx, key);
        const version = await findVersion(tx, key, number, 'update');
        assertNotPurged(version);
        const [published] = await tx
            .select({ destination: publications.destination })
            .from(publications)
            .where(eq(publications.revisionId, version.revisionId))
            .limit(1);
        if (published || resource.liveRevisionId === version.revisionId) {
            // It would still be in the API.
            throw new PublisherError({ code: 'still_published' });
        }
        // The preview and the published files have the text too. If this fails, nothing is purged.
        await deleteBuilds(ctx.staging, version.revisionId);
        await deleteParsedFiles(ctx, tx, key, number);

        // Revisions that started from it have the same files, until they are submitted.
        const affected = await tx
            .update(revisions)
            .set({
                state: 'purged',
                report: null,
                parsedBooks: null,
                parsedProfiles: null,
            })
            .where(
                and(
                    eq(revisions.kind, key.kind),
                    eq(revisions.resourceId, key.id),
                    eq(revisions.number, number)
                )
            )
            .returning({ id: revisions.id });
        const open = await tx
            .update(revisions)
            .set({ state: 'purged' })
            .where(
                and(
                    eq(revisions.kind, key.kind),
                    eq(revisions.resourceId, key.id),
                    eq(revisions.fromVersion, number),
                    eq(revisions.state, 'open')
                )
            )
            .returning({ id: revisions.id });
        await tx.delete(revisionFiles).where(
            inArray(
                revisionFiles.revisionId,
                [...affected, ...open].map((r) => r.id)
            )
        );

        await tx.delete(sourceVersionFiles).where(filesOf(key, number));
        const [purged] = await tx
            .update(sourceVersions)
            .set({
                purgedAt: new Date(),
                purgedBy: ctx.principal.userId,
                purgeReason: reason,
            })
            .where(byVersion(key, number))
            .returning();
        if (!purged) {
            throw new PublisherError({ code: 'internal' });
        }
        return {
            result: purged,
            audit: {
                action: 'source.purge',
                target: resourceTarget(key.kind, key.id),
                groupId: resource.groupId,
                details: { number, reason, files: version.fileCount },
            },
        };
    });
}
