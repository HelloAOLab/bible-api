import { and, asc, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm';
import { isUniqueViolation, type Transaction } from '../db/client.js';
import {
    resources,
    type ResourceKind,
    type ResourceStatus,
    type SourcesVisibility,
} from '../db/schema.js';
import { PublisherError } from '../errors.js';
import type { GroupId, ResourceId } from '../ids.js';
import { authorize, authorizeFor, readableGroups } from '../policy.js';
import { mutate, resourceTarget, type ServiceContext } from './context.js';
import { lockActiveGroup } from './groups.js';
import { assertNoActiveJob } from './jobs.js';
import { parseResourceId } from './resource-ids.js';
import { supersedeRevisions } from './revisions.js';

export type Resource = typeof resources.$inferSelect;

/** Identifies a resource. IDs are only unique within a kind. */
export interface ResourceKey {
    kind: ResourceKind;
    id: ResourceId;
}

export interface ListResources {
    groupId?: GroupId | undefined;
    kind?: ResourceKind | undefined;
    status?: ResourceStatus | undefined;
    /** Finds resources whose ID contains this text. */
    query?: string | undefined;
    /** The last resource of the previous page. */
    after?: ResourceKey | undefined;
    limit: number;
}

const byKey = ({ kind, id }: ResourceKey) =>
    and(eq(resources.kind, kind), eq(resources.id, id));

/**
 * Lists the published resources of every group, and all resources of the groups that the principal can read.
 * Deleted resources are only listed when asked for.
 */
export async function listResources(
    ctx: ServiceContext,
    input: ListResources
): Promise<{ resources: Resource[]; next: ResourceKey | null }> {
    authorize(ctx.principal, 'resource.read_public');
    const readable = readableGroups(ctx.principal);
    const { after, query } = input;
    const rows = await ctx.db
        .select()
        .from(resources)
        .where(
            and(
                readable === 'all'
                    ? undefined
                    : or(
                          eq(resources.status, 'published'),
                          inArray(resources.groupId, readable)
                      ),
                input.groupId && eq(resources.groupId, input.groupId),
                input.kind && eq(resources.kind, input.kind),
                input.status
                    ? eq(resources.status, input.status)
                    : ne(resources.status, 'deleted'),
                query
                    ? ilike(
                          resources.id,
                          `%${query.replace(/[\\%_]/g, '\\$&')}%`
                      )
                    : undefined,
                after &&
                    sql`(${resources.kind}, ${resources.id}) > (${after.kind}::resource_kind, ${after.id}::text)`
            )
        )
        .orderBy(asc(resources.kind), asc(resources.id))
        .limit(input.limit + 1);
    const page = rows.slice(0, input.limit);
    const last = page.at(-1);
    return {
        resources: page,
        next:
            rows.length > page.length && last
                ? { kind: last.kind, id: last.id }
                : null,
    };
}

export async function getResource(
    ctx: ServiceContext,
    key: ResourceKey
): Promise<Resource> {
    authorize(ctx.principal, 'resource.read_public');
    const [resource] = await ctx.db.select().from(resources).where(byKey(key));
    if (!resource) {
        throw new PublisherError({ code: 'not_found', what: 'resource' });
    }
    if (resource.status !== 'published') {
        authorizeFor(ctx.principal, 'resource.read_draft', resource);
    }
    return resource;
}

export async function createResource(
    ctx: ServiceContext,
    input: { kind: ResourceKind; id: string; groupId: GroupId }
): Promise<Resource> {
    const { kind, groupId } = input;
    authorizeFor(ctx.principal, 'resource.create', { groupId });
    const id = parseResourceId(kind, input.id);
    return await mutate(ctx, async (tx) => {
        await lockActiveGroup(tx, groupId, 'share');
        const [resource] = await tx
            .insert(resources)
            .values({ kind, id, groupId, createdBy: ctx.principal.userId })
            .onConflictDoNothing()
            .returning();
        if (!resource) {
            throw new PublisherError({ code: 'id_taken', id });
        }
        return {
            result: resource,
            audit: {
                action: 'resource.create',
                target: resourceTarget(kind, id),
                groupId,
            },
        };
    });
}

/** Locks a resource that is about to be changed. */
export async function lockResource(
    tx: Transaction,
    key: ResourceKey
): Promise<Resource> {
    const [resource] = await tx
        .select()
        .from(resources)
        .where(byKey(key))
        .for('update');
    if (!resource) {
        throw new PublisherError({ code: 'not_found', what: 'resource' });
    }
    return resource;
}

export function assertNotDeleted(resource: Resource) {
    if (resource.status === 'deleted') {
        throw new PublisherError({ code: 'not_found', what: 'resource' });
    }
}

/** Changes the settings of a resource. The ID can only be changed until it's published, because people link to it afterwards. */
export async function updateResource(
    ctx: ServiceContext,
    key: ResourceKey,
    input: {
        id?: string | undefined;
        sourcesVisibility?: SourcesVisibility | undefined;
    }
): Promise<Resource> {
    try {
        return await mutate(ctx, async (tx) => {
            const resource = await lockResource(tx, key);
            authorizeFor(ctx.principal, 'resource.update', resource);
            assertNotDeleted(resource);
            const id =
                input.id === undefined
                    ? key.id
                    : parseResourceId(key.kind, input.id);
            const visibility =
                input.sourcesVisibility ?? resource.sourcesVisibility;
            if (id !== key.id) {
                if (resource.status !== 'draft' || resource.approvedAt) {
                    throw new PublisherError({ code: 'id_locked' });
                }
                await assertNoActiveJob(tx, key);
                // What was imported so far has the old ID in it.
                await supersedeRevisions(tx, key);
            }
            await lockActiveGroup(tx, resource.groupId, 'share');
            const [updated] = await tx
                .update(resources)
                .set({
                    id,
                    sourcesVisibility: visibility,
                    updatedAt: new Date(),
                })
                .where(byKey(key))
                .returning();
            if (!updated) {
                throw new PublisherError({ code: 'internal' });
            }
            return {
                result: updated,
                audit: {
                    action: 'resource.update',
                    target: resourceTarget(key.kind, id),
                    groupId: resource.groupId,
                    details: {
                        from: {
                            ...(input.id !== undefined && { id: key.id }),
                            ...(input.sourcesVisibility && {
                                sourcesVisibility: resource.sourcesVisibility,
                            }),
                        },
                        to: {
                            ...(input.id !== undefined && { id }),
                            ...(input.sourcesVisibility && {
                                sourcesVisibility: visibility,
                            }),
                        },
                    },
                },
            };
        });
    } catch (error) {
        if (input.id !== undefined && isUniqueViolation(error)) {
            throw new PublisherError({ code: 'id_taken', id: input.id });
        }
        throw error;
    }
}

/** Marks a resource as deleted. Its row stays, so its ID can't be reused for something else. */
export async function deleteResource(
    ctx: ServiceContext,
    key: ResourceKey
): Promise<void> {
    await mutate(ctx, async (tx) => {
        const resource = await lockResource(tx, key);
        authorizeFor(ctx.principal, 'resource.delete', resource);
        assertNotDeleted(resource);
        // Deleting the published files comes with publishing (phase 3). Until then, never leave files behind.
        if (resource.status === 'published') {
            throw new PublisherError({ code: 'still_published' });
        }
        await lockActiveGroup(tx, resource.groupId, 'share');
        await tx
            .update(resources)
            .set({ status: 'deleted', updatedAt: new Date() })
            .where(byKey(key));
        return {
            result: undefined,
            audit: {
                action: 'resource.delete',
                target: resourceTarget(key.kind, key.id),
                groupId: resource.groupId,
                details: { status: resource.status },
            },
        };
    });
}

/** Moves a resource to another group. */
export async function moveResource(
    ctx: ServiceContext,
    key: ResourceKey,
    groupId: GroupId
): Promise<Resource> {
    return await mutate(ctx, async (tx) => {
        const resource = await lockResource(tx, key);
        authorizeFor(ctx.principal, 'resource.move', resource);
        authorizeFor(ctx.principal, 'resource.move', { groupId });
        assertNotDeleted(resource);
        await lockActiveGroup(tx, groupId, 'share');
        const [updated] = await tx
            .update(resources)
            .set({ groupId, updatedAt: new Date() })
            .where(byKey(key))
            .returning();
        if (!updated) {
            throw new PublisherError({ code: 'internal' });
        }
        return {
            result: updated,
            audit: {
                action: 'resource.move',
                target: resourceTarget(key.kind, key.id),
                // In the log of the group that it was taken from.
                groupId: resource.groupId,
                details: { from: resource.groupId, to: groupId },
            },
        };
    });
}
