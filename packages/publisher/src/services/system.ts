import { and, asc, eq } from 'drizzle-orm';
import type { Transaction } from '../db/client.js';
import {
    groupMembers,
    groups,
    publications,
    resources,
    type ResourceOrigin,
} from '../db/schema.js';
import { PublisherError } from '../errors.js';
import type { GroupId } from '../ids.js';
import { authorize } from '../policy.js';
import {
    DestinationBusyError,
    ensureDestination,
    rebuildMergedFiles,
    requestRebuild,
} from '../publishing/merged-files.js';
import { folderOf } from '../api-paths.js';
import { sortTargets, type PublishTarget } from '../targets.js';
import { mutate, resourceTarget, type ServiceContext } from './context.js';
import { requireDestination } from './publishing.js';
import type { ResourceKey } from './resources.js';

// What the CLI uses, when it syncs to a destination that the publisher publishes to as well. See design decision 7.

const CORE_GROUP = { slug: 'helloao-core', name: 'HelloAO Core' };

/** Finds out which target the CLI means. */
function checkDestination(ctx: ServiceContext, url: string): PublishTarget {
    authorize(ctx.principal, 'system.sync');
    const found = ctx.targets.find((t) => t.url === url);
    if (!found) {
        throw new PublisherError({ code: 'unknown_destination', url });
    }
    requireDestination(ctx, found.target);
    return found.target;
}

/** The files are deleted if a group takes over the resource, so they can't be the ones of something else. */
function checkPaths({ kind, id }: ResourceKey, input: CliPublication) {
    const folder = folderOf(kind, id);
    const invalid = [
        ...input.files.filter(
            (path) => !path.startsWith(folder) || path.includes('/../')
        ),
        ...Object.keys(input.merged).filter(
            (path) => !/^\/api\/available_[a-z_]+\.json$/.test(path)
        ),
    ];
    const [path] = invalid;
    if (path !== undefined || !/^[A-Za-z0-9][\w.-]*$/.test(id)) {
        throw new PublisherError({
            code: 'validation_failed',
            issues: [
                {
                    path: path ?? 'id',
                    message: `It can't be a file of the ${kind} ${id}`,
                },
            ],
        });
    }
}

export interface CliPublication {
    destination: string;
    sha256: string;
    generatorVersion: string;
    files: string[];
    merged: Record<string, unknown>;
}

async function getCoreGroup(
    ctx: ServiceContext,
    tx: Transaction
): Promise<GroupId> {
    const { userId } = ctx.principal;
    const [created] = await tx
        .insert(groups)
        .values({ ...CORE_GROUP, createdBy: userId })
        .onConflictDoNothing()
        .returning({ id: groups.id });
    if (created) {
        await tx.insert(groupMembers).values({
            groupId: created.id,
            userId,
            role: 'owner',
            addedBy: userId,
        });
        return created.id;
    }
    const [existing] = await tx
        .select({ id: groups.id })
        .from(groups)
        .where(eq(groups.slug, CORE_GROUP.slug));
    if (!existing) {
        throw new PublisherError({ code: 'internal' });
    }
    return existing.id;
}

/** Locks a resource of the CLI. Fails if the publisher manages it. */
async function lockCliResource(tx: Transaction, { kind, id }: ResourceKey) {
    const [resource] = await tx
        .select()
        .from(resources)
        .where(and(eq(resources.kind, kind), eq(resources.id, id)))
        .for('update');
    if (resource?.origin === 'publisher') {
        throw new PublisherError({ code: 'publisher_managed' });
    }
    return resource;
}

/** Records what the CLI has uploaded for a resource. The merged files change with the next rebuild. */
export async function putCliPublication(
    ctx: ServiceContext,
    key: ResourceKey,
    input: CliPublication
): Promise<void> {
    const { destination } = input;
    const target = checkDestination(ctx, destination);
    checkPaths(key, input);
    await ensureDestination(ctx.db, destination);
    await mutate(ctx, async (tx) => {
        const groupId = await getCoreGroup(ctx, tx);
        // Nothing happens if it's there already. Then the lock below finds it.
        await tx
            .insert(resources)
            .values({
                ...key,
                groupId,
                origin: 'cli',
                status: 'published',
                targets: [target],
                liveTargets: [target],
                createdBy: ctx.principal.userId,
            })
            .onConflictDoNothing();
        const resource = await lockCliResource(tx, key);
        await tx
            .update(resources)
            .set({
                status: 'published',
                // The CLI decides what is where.
                targets: sortTargets([
                    ...(resource?.liveTargets ?? []),
                    target,
                ]),
                liveTargets: sortTargets([
                    ...(resource?.liveTargets ?? []),
                    target,
                ]),
                updatedAt: new Date(),
            })
            .where(and(eq(resources.kind, key.kind), eq(resources.id, key.id)));
        const values = {
            revisionId: null,
            sha256: input.sha256,
            generatorVersion: input.generatorVersion,
            files: Object.fromEntries(input.files.map((path) => [path, null])),
            merged: input.merged,
            publishedAt: new Date(),
        };
        await tx
            .insert(publications)
            .values({
                destination,
                kind: key.kind,
                resourceId: key.id,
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
        await requestRebuild(tx, destination);
        return {
            result: undefined,
            audit: {
                action: 'publication.sync',
                target: resourceTarget(key.kind, key.id),
                groupId: resource?.groupId ?? groupId,
                details: { destination, sha256: input.sha256 },
            },
        };
    });
}

/** Records that the CLI is about to delete the files of a resource. The CLI deletes them itself, after a rebuild. */
export async function removeCliPublication(
    ctx: ServiceContext,
    key: ResourceKey,
    destination: string
): Promise<void> {
    const target = checkDestination(ctx, destination);
    await mutate(ctx, async (tx) => {
        const resource = await lockCliResource(tx, key);
        if (!resource) {
            throw new PublisherError({ code: 'not_found', what: 'resource' });
        }
        const liveTargets = resource.liveTargets.filter((t) => t !== target);
        await tx
            .delete(publications)
            .where(
                and(
                    eq(publications.destination, destination),
                    eq(publications.kind, key.kind),
                    eq(publications.resourceId, key.id)
                )
            );
        await tx
            .update(resources)
            .set({
                ...(liveTargets.length === 0
                    ? { status: 'unpublished' }
                    : { targets: liveTargets }),
                liveTargets,
                updatedAt: new Date(),
            })
            .where(and(eq(resources.kind, key.kind), eq(resources.id, key.id)));
        await requestRebuild(tx, destination);
        return {
            result: undefined,
            audit: {
                action: 'publication.remove',
                target: resourceTarget(key.kind, key.id),
                groupId: resource.groupId,
                details: { destination },
            },
        };
    });
}

export interface PublicationSummary extends ResourceKey {
    origin: ResourceOrigin;
    sha256: string;
    generatorVersion: string;
}

const summaryColumns = {
    kind: publications.kind,
    id: publications.resourceId,
    origin: resources.origin,
    sha256: publications.sha256,
    generatorVersion: publications.generatorVersion,
};

const joinResources = and(
    eq(resources.kind, publications.kind),
    eq(resources.id, publications.resourceId)
);

/** Lists everything that is in the destination. */
export async function listPublications(
    ctx: ServiceContext,
    destination: string
): Promise<PublicationSummary[]> {
    checkDestination(ctx, destination);
    return await ctx.db
        .select(summaryColumns)
        .from(publications)
        .innerJoin(resources, joinResources)
        .where(eq(publications.destination, destination))
        .orderBy(asc(publications.kind), asc(publications.resourceId));
}

/** Gets one publication with its files and what it adds to the merged files. */
export async function getPublication(
    ctx: ServiceContext,
    { kind, id }: ResourceKey,
    destination: string
): Promise<
    PublicationSummary & { files: string[]; merged: Record<string, unknown> }
> {
    checkDestination(ctx, destination);
    const [row] = await ctx.db
        .select({
            ...summaryColumns,
            files: publications.files,
            merged: publications.merged,
        })
        .from(publications)
        .innerJoin(resources, joinResources)
        .where(
            and(
                eq(publications.destination, destination),
                eq(publications.kind, kind),
                eq(publications.resourceId, id)
            )
        );
    if (!row) {
        throw new PublisherError({ code: 'not_found', what: 'publication' });
    }
    return { ...row, files: Object.keys(row.files) };
}

/** Lists the resources that the publisher manages, published or not. The CLI has to leave them alone. */
export async function listOwnedIds(
    ctx: ServiceContext
): Promise<ResourceKey[]> {
    authorize(ctx.principal, 'system.sync');
    return await ctx.db
        .select({ kind: resources.kind, id: resources.id })
        .from(resources)
        .where(eq(resources.origin, 'publisher'))
        .orderBy(asc(resources.kind), asc(resources.id));
}

/** Rebuilds the merged files, and waits until they are up to date. Returns the paths of the ones that changed. */
export async function rebuildDestination(
    ctx: ServiceContext,
    destination: string
): Promise<string[]> {
    const target = checkDestination(ctx, destination);
    await mutate(ctx, async (tx) => {
        await requestRebuild(tx, destination);
        return {
            result: undefined,
            audit: {
                action: 'destination.rebuild',
                target: `destination/${destination}`,
                groupId: null,
            },
        };
    });
    try {
        return await rebuildMergedFiles(
            ctx.db,
            (signal) => {
                const result = ctx.getDestination(target, signal);
                if (!result) {
                    throw new PublisherError({
                        code: 'publishing_unavailable',
                        target,
                    });
                }
                return result;
            },
            destination,
            { waitMs: 60_000 }
        );
    } catch (error) {
        throw error instanceof DestinationBusyError
            ? new PublisherError({ code: 'destination_busy' })
            : error;
    }
}
