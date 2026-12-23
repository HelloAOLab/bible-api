import { and, eq } from 'drizzle-orm';
import type { Transaction } from '../db/client.js';
import {
    approvals,
    publications,
    resources,
    revisions,
    type ResourceKind,
} from '../db/schema.js';
import { PublisherError } from '../errors.js';
import type { GroupId, ResourceId, RevisionId } from '../ids.js';
import { authorizeFor, can } from '../policy.js';
import { Build, type BuildSource } from '../publishing/build.js';
import type { Destination } from '../publishing/destination.js';
import { wasBuilt } from '../publishing/merged-files.js';
import { getBuildSource } from '../publishing/publish.js';
import { withdrawApprovals, type Approval } from './approvals.js';
import { mutate, resourceTarget, type ServiceContext } from './context.js';
import { lockActiveGroup } from './groups.js';
import {
    assertNoActivePublish,
    insertJob,
    startNewJob,
    type Job,
} from './jobs.js';
import {
    assertNotDeleted,
    lockResource,
    type Resource,
    type ResourceKey,
} from './resources.js';
import { findRevision, type Revision } from './revisions.js';

export function requireDestination(ctx: ServiceContext): Destination {
    const destination = ctx.getDestination();
    if (!destination) {
        throw new PublisherError({ code: 'publishing_unavailable' });
    }
    return destination;
}

/**
 * Makes sure that the merged files can be rebuilt. If something else has filled the bucket, and hasn't told the
 * publisher what is in it, that would remove everything from the lists. Asks S3 only until the first rebuild.
 */
export async function assertDestinationReady(ctx: ServiceContext) {
    const { url, uploader } = requireDestination(ctx);
    if (
        !(await wasBuilt(ctx.db, url)) &&
        (await uploader.exists('/api/available_translations.json'))
    ) {
        throw new PublisherError({ code: 'destination_not_synced' });
    }
}

/** Locks a revision, and makes sure that it can be published. */
export async function lockPublishable(
    ctx: ServiceContext,
    tx: Transaction,
    revisionId: RevisionId
): Promise<{ revision: Revision; source: BuildSource }> {
    const [revision] = await tx
        .select()
        .from(revisions)
        .where(eq(revisions.id, revisionId))
        .for('update');
    const source = revision && getBuildSource(revision, ctx.sources, ctx.db);
    if (!source) {
        throw new PublisherError({ code: 'not_publishable' });
    }
    return { revision, source };
}

/** After a change of the code that makes the files, publishing the same content again does something. */
async function assertChanged(
    ctx: ServiceContext,
    tx: Transaction,
    { kind, id }: ResourceKey,
    source: BuildSource
) {
    const [current] = await tx
        .select()
        .from(publications)
        .where(
            and(
                eq(publications.destination, requireDestination(ctx).url),
                eq(publications.kind, kind),
                eq(publications.resourceId, id)
            )
        );
    const { generatorVersion } = new Build(ctx.staging, source, ctx.codeHashes);
    if (
        current?.revisionId &&
        !current.changingJobId &&
        current.sha256 === source.contentSha256 &&
        current.generatorVersion === generatorVersion
    ) {
        throw new PublisherError({ code: 'unchanged' });
    }
}

/**
 * Publishes a revision. It can also be an earlier one (rollback).
 * The first publish of a resource can need an admin's approval. Then there is an approval request instead of a job.
 */
export async function publishRevision(
    ctx: ServiceContext,
    revisionId: RevisionId
): Promise<{ job: Job | null; approval: Approval | null }> {
    const { principal } = ctx;
    const { resource: key } = await findRevision(ctx.db, revisionId);
    // Before the check of the bucket, because it says something about it.
    authorizeFor(principal, 'resource.publish', key);
    await assertDestinationReady(ctx);
    const result = await mutate<{ job: Job | null; approval: Approval | null }>(
        ctx,
        async (tx) => {
            const resource = await lockResource(tx, key);
            authorizeFor(principal, 'resource.publish', resource);
            assertNotDeleted(resource);
            const group = await lockActiveGroup(tx, resource.groupId, 'share');
            const { revision, source } = await lockPublishable(
                ctx,
                tx,
                revisionId
            );
            await assertChanged(ctx, tx, key, source);

            const audit = {
                target: resourceTarget(key.kind, key.id),
                groupId: resource.groupId,
            };
            const needsApproval =
                group.requiresApproval && !resource.approvedAt;
            if (
                needsApproval &&
                !can(principal, 'resource.approve', resource).allowed
            ) {
                // Only the latest request counts. Admins shouldn't approve something that was replaced since.
                await withdrawApprovals(tx, key);
                const [approval] = await tx
                    .insert(approvals)
                    .values({
                        kind: key.kind,
                        resourceId: key.id,
                        revisionId,
                        requestedBy: principal.userId,
                    })
                    .returning();
                if (!approval) {
                    throw new PublisherError({ code: 'internal' });
                }
                return {
                    result: { job: null, approval },
                    audit: {
                        ...audit,
                        action: 'approval.request',
                        details: {
                            number: revision.number,
                            approvalId: approval.id,
                        },
                    },
                };
            }

            const job = await insertJob(tx, key, {
                type: 'publish',
                revisionId,
                createdBy: principal.userId,
            });
            await withdrawApprovals(tx, key);
            if (needsApproval) {
                await approveResource(tx, key, ctx);
            }
            return {
                result: { job, approval: null },
                audit: {
                    ...audit,
                    action: 'resource.publish',
                    details: { number: revision.number, jobId: job.id },
                },
            };
        }
    );
    if (result.job) {
        await startNewJob(ctx, result.job);
    }
    return result;
}

export async function approveResource(
    tx: Transaction,
    { kind, id }: ResourceKey,
    { principal }: ServiceContext
) {
    await tx
        .update(resources)
        .set({ approvedAt: new Date(), approvedBy: principal.userId })
        .where(and(eq(resources.kind, kind), eq(resources.id, id)));
}

/** Takes a resource out of the API. Its revisions stay, so it can be published again. */
export async function unpublishResource(
    ctx: ServiceContext,
    key: ResourceKey
): Promise<Job> {
    const job = await mutate(ctx, async (tx) => {
        const resource = await lockResource(tx, key);
        authorizeFor(ctx.principal, 'resource.publish', resource);
        if (resource.status !== 'published') {
            throw new PublisherError({ code: 'not_published' });
        }
        await lockActiveGroup(tx, resource.groupId, 'share');
        const job = await insertUnpublishJob(ctx, tx, resource, 'unpublish');
        return {
            result: job,
            audit: {
                action: 'resource.unpublish',
                target: resourceTarget(key.kind, key.id),
                groupId: resource.groupId,
                details: { jobId: job.id },
            },
        };
    });
    await startNewJob(ctx, job);
    return job;
}

export async function insertUnpublishJob(
    ctx: ServiceContext,
    tx: Transaction,
    resource: Resource,
    type: 'unpublish' | 'delete'
) {
    requireDestination(ctx);
    return await insertJob(tx, resource, {
        type,
        revisionId: resource.liveRevisionId,
        createdBy: ctx.principal.userId,
    });
}

/**
 * Deletes a resource. Its row stays, so its ID can't be reused for something else, and an admin can restore it.
 * If it's published, a job takes it out of the API first.
 */
export async function deleteResource(
    ctx: ServiceContext,
    key: ResourceKey
): Promise<Job | null> {
    const job = await mutate(ctx, async (tx) => {
        const resource = await lockResource(tx, key);
        authorizeFor(ctx.principal, 'resource.delete', resource);
        assertNotDeleted(resource);
        await lockActiveGroup(tx, resource.groupId, 'share');
        await withdrawApprovals(tx, key);
        const job =
            resource.status === 'published'
                ? await insertUnpublishJob(ctx, tx, resource, 'delete')
                : null;
        if (!job) {
            // A publish that is running right now would bring it back.
            await assertNoActivePublish(tx, key);
            await tx
                .update(resources)
                .set({
                    status: 'deleted',
                    deletedAt: new Date(),
                    updatedAt: new Date(),
                })
                .where(
                    and(eq(resources.kind, key.kind), eq(resources.id, key.id))
                );
        }
        return {
            result: job,
            audit: {
                action: 'resource.delete',
                target: resourceTarget(key.kind, key.id),
                groupId: resource.groupId,
                details: {
                    status: resource.status,
                    ...(job && { jobId: job.id }),
                },
            },
        };
    });
    if (job) {
        await startNewJob(ctx, job);
    }
    return job;
}

/** Brings back a deleted resource. It isn't published again by itself. */
export async function restoreResource(
    ctx: ServiceContext,
    key: ResourceKey
): Promise<Resource> {
    return await changeResource(ctx, key, async (tx, resource) => {
        authorizeFor(ctx.principal, 'resource.restore', resource);
        if (resource.status !== 'deleted') {
            throw new PublisherError({ code: 'not_deleted' });
        }
        await lockActiveGroup(tx, resource.groupId, 'share');
        return {
            values: {
                status:
                    resource.approvedAt || (await wasRevoked(tx, key))
                        ? 'unpublished'
                        : 'draft',
                deletedAt: null,
            },
            audit: { action: 'resource.restore', groupId: resource.groupId },
        };
    });
}

/** Whether it was approved once. Then it may have been published, so its ID has to stay the same. */
async function wasRevoked(tx: Transaction, { kind, id }: ResourceKey) {
    const [revoked] = await tx
        .select({ id: approvals.id })
        .from(approvals)
        .where(
            and(
                eq(approvals.kind, kind),
                eq(approvals.resourceId, id),
                eq(approvals.state, 'revoked')
            )
        )
        .limit(1);
    return revoked !== undefined;
}

/** Lets a group manage a resource that the CLI has published so far. The CLI skips it from then on. */
export async function adoptResource(
    ctx: ServiceContext,
    key: ResourceKey,
    groupId: GroupId
): Promise<Resource> {
    return await changeResource(ctx, key, async (tx, resource) => {
        authorizeFor(ctx.principal, 'resource.adopt', resource);
        authorizeFor(ctx.principal, 'resource.adopt', { groupId });
        if (resource.origin !== 'cli') {
            throw new PublisherError({ code: 'not_cli_managed' });
        }
        await lockActiveGroup(tx, groupId, 'share');
        return {
            values: {
                origin: 'publisher',
                groupId,
                // Everyone can see it already.
                approvedAt: new Date(),
                approvedBy: ctx.principal.userId,
            },
            audit: { action: 'resource.adopt', groupId },
        };
    });
}

async function changeResource(
    ctx: ServiceContext,
    key: { kind: ResourceKind; id: ResourceId },
    change: (
        tx: Transaction,
        resource: Resource
    ) => Promise<{
        values: Partial<typeof resources.$inferInsert>;
        audit: {
            action: 'resource.restore' | 'resource.adopt';
            groupId: GroupId;
        };
    }>
): Promise<Resource> {
    return await mutate(ctx, async (tx) => {
        const resource = await lockResource(tx, key);
        const { values, audit } = await change(tx, resource);
        const [updated] = await tx
            .update(resources)
            .set({ ...values, updatedAt: new Date() })
            .where(and(eq(resources.kind, key.kind), eq(resources.id, key.id)))
            .returning();
        if (!updated) {
            throw new PublisherError({ code: 'internal' });
        }
        return {
            result: updated,
            audit: { ...audit, target: resourceTarget(key.kind, key.id) },
        };
    });
}
