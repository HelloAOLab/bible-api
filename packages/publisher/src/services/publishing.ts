import { and, eq, inArray } from 'drizzle-orm';
import { indexOf } from '../api-paths.js';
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
import type { BuildSource } from '../publishing/build.js';
import type { Destination } from '../publishing/destination.js';
import { wasBuilt } from '../publishing/merged-files.js';
import { loadLinks, openBuild } from '../publishing/open-build.js';
import { getBuildSource } from '../publishing/publish.js';
import {
    keepApproved,
    needsApproval,
    sortTargets,
    type PublishTarget,
} from '../targets.js';
import { withdrawApprovals, type Approval } from './approvals.js';
import { assertLinksWork, assertNotCredited } from './author-checks.js';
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
    getResource,
    lockResource,
    type Resource,
    type ResourceKey,
} from './resources.js';
import { findRevision, type Revision } from './revisions.js';

export function requireDestination(
    ctx: ServiceContext,
    target: PublishTarget
): Destination {
    const destination = ctx.getDestination(target);
    if (!destination) {
        throw new PublisherError({ code: 'publishing_unavailable', target });
    }
    return destination;
}

/**
 * Makes sure that the merged files can be rebuilt. If something else has filled the bucket, and hasn't told the
 * publisher what is in it, that would remove everything from the lists. Asks S3 only until the first rebuild.
 */
export async function assertDestinationsReady(
    ctx: ServiceContext,
    targets: readonly PublishTarget[]
) {
    for (const target of targets) {
        const { url, uploader } = requireDestination(ctx, target);
        if (
            !(await wasBuilt(ctx.db, url)) &&
            (await uploader.exists('/api/available_translations.json'))
        ) {
            throw new PublisherError({
                code: 'destination_not_synced',
                target,
            });
        }
    }
}

/** Where the resource is, but shouldn't be. */
const removedFrom = (
    { liveTargets }: Resource,
    targets: readonly PublishTarget[]
) => liveTargets.filter((t) => !targets.includes(t));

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
    { kind, id, targets, liveTargets }: Resource,
    source: BuildSource
) {
    const current = await tx
        .select()
        .from(publications)
        .where(
            and(
                inArray(
                    publications.destination,
                    targets.map((t) => requireDestination(ctx, t).url)
                ),
                eq(publications.kind, kind),
                eq(publications.resourceId, id)
            )
        );
    const upToDate: PublishTarget[] = [];
    for (const { target, url, apiUrl } of ctx.targets) {
        const p = current.find((c) => c.destination === url);
        if (
            !p?.revisionId ||
            p.changingJobId ||
            p.sha256 !== source.contentSha256
        ) {
            continue;
        }
        const { generatorVersion, linksSha256 } = openBuild(source, {
            staging: ctx.staging,
            codeHashes: ctx.codeHashes,
            links: await loadLinks(tx, source, url),
            origin: apiUrl,
        });
        if (
            p.generatorVersion === generatorVersion &&
            p.linksSha256 === linksSha256
        ) {
            upToDate.push(target);
        }
    }
    if (
        upToDate.length === targets.length &&
        liveTargets.length === targets.length
    ) {
        throw new PublisherError({ code: 'unchanged' });
    }
}

/** Replaces the open request of the resource. Admins shouldn't approve something that was replaced since. */
async function requestApproval(
    ctx: ServiceContext,
    tx: Transaction,
    key: ResourceKey,
    revisionId: RevisionId,
    targets: PublishTarget[]
): Promise<Approval> {
    await withdrawApprovals(tx, key);
    const [approval] = await tx
        .insert(approvals)
        .values({
            kind: key.kind,
            resourceId: key.id,
            revisionId,
            targets,
            requestedBy: ctx.principal.userId,
        })
        .returning();
    if (!approval) {
        throw new PublisherError({ code: 'internal' });
    }
    return approval;
}

export interface PublishResult {
    job: Job | null;
    approval: Approval | null;
}

/**
 * Publishes a revision to the resource's targets. It can also be an earlier one (rollback).
 * That can need an admin's approval (see `needsApproval()`). Then there is an approval request instead of a job.
 */
export async function publishRevision(
    ctx: ServiceContext,
    revisionId: RevisionId
): Promise<PublishResult> {
    const { principal } = ctx;
    const { resource: found } = await findRevision(ctx.db, revisionId);
    // Before the check of the bucket, because it says something about it.
    authorizeFor(principal, 'resource.publish', found);
    await assertDestinationsReady(ctx, found.targets);
    const result = await mutate<PublishResult>(ctx, async (tx) => {
        const resource = await lockResource(tx, found);
        authorizeFor(principal, 'resource.publish', resource);
        assertNotDeleted(resource);
        const group = await lockActiveGroup(tx, resource.groupId, 'share');
        const { revision, source } = await lockPublishable(ctx, tx, revisionId);
        await assertChanged(ctx, tx, resource, source);

        const { targets } = resource;
        await assertLinksWork(ctx, tx, resource, source, targets);
        await assertNotCredited(
            ctx,
            tx,
            resource,
            removedFrom(resource, targets)
        );
        const audit = {
            target: resourceTarget(resource.kind, resource.id),
            groupId: resource.groupId,
        };
        const isAsking = needsApproval(resource, targets, group);
        if (isAsking && !can(principal, 'resource.approve', resource).allowed) {
            const approval = await requestApproval(
                ctx,
                tx,
                resource,
                revisionId,
                targets
            );
            return {
                result: { job: null, approval },
                audit: {
                    ...audit,
                    action: 'approval.request',
                    details: {
                        number: revision.number,
                        targets,
                        approvalId: approval.id,
                    },
                },
            };
        }

        const job = await insertJob(tx, resource, {
            type: 'publish',
            revisionId,
            publishTo: targets,
            removeFrom: removedFrom(resource, targets),
            createdBy: principal.userId,
        });
        await withdrawApprovals(tx, resource);
        await approveTargets(tx, resource, targets, isAsking ? ctx : null);
        return {
            result: { job, approval: null },
            audit: {
                ...audit,
                action: 'resource.publish',
                details: { number: revision.number, targets, jobId: job.id },
            },
        };
    });
    if (result.job) {
        await startNewJob(ctx, result.job);
    }
    return result;
}

/** Remembers where the resource can be published from now on. */
export async function approveTargets(
    tx: Transaction,
    { kind, id }: ResourceKey,
    targets: PublishTarget[],
    /** The admin who approved it. Null if nobody had to. */
    approver: ServiceContext | null
) {
    await tx
        .update(resources)
        .set({
            targets,
            approvedTargets: targets,
            updatedAt: new Date(),
            ...(approver && {
                approvedAt: new Date(),
                approvedBy: approver.principal.userId,
            }),
        })
        .where(and(eq(resources.kind, kind), eq(resources.id, id)));
}

/** Makes sure that the resource can have these targets, and puts them in order. */
export function checkTargets(
    ctx: ServiceContext,
    groupId: GroupId,
    input: readonly PublishTarget[]
): PublishTarget[] {
    const targets = sortTargets(input);
    const available = ctx.targets.map((t) => t.target);
    const missing = targets.find((t) => !available.includes(t));
    if (missing) {
        throw new PublisherError({
            code: 'publishing_unavailable',
            target: missing,
        });
    }
    if (
        targets.includes('free') &&
        !targets.includes('private') &&
        available.includes('private') &&
        !can(ctx.principal, 'resource.approve', { groupId }).allowed
    ) {
        throw new PublisherError({ code: 'private_target_required' });
    }
    return targets;
}

/**
 * Changes which APIs a resource should be in. If it's published, a job adds the live revision to the new ones, and takes
 * it out of the others. Adding the free API can need an admin's approval, and nothing changes until then.
 */
export async function setTargets(
    ctx: ServiceContext,
    key: ResourceKey,
    input: readonly PublishTarget[]
): Promise<PublishResult & { resource: Resource }> {
    const { principal } = ctx;
    const found = await getResource(ctx, key);
    authorizeFor(principal, 'resource.publish', found);
    const added = input.filter((t) => !found.liveTargets.includes(t));
    if (found.status === 'published') {
        await assertDestinationsReady(ctx, added);
    }
    const result = await mutate<PublishResult & { resource: Resource }>(
        ctx,
        async (tx) => {
            const resource = await lockResource(tx, key);
            authorizeFor(principal, 'resource.publish', resource);
            assertNotDeleted(resource);
            const group = await lockActiveGroup(tx, resource.groupId, 'share');
            const targets = checkTargets(ctx, resource.groupId, input);
            await assertNoActivePublish(tx, key);
            const audit = {
                target: resourceTarget(key.kind, key.id),
                groupId: resource.groupId,
                details: { from: resource.targets, to: targets },
            };

            let job: Job | null = null;
            let approver: ServiceContext | null = null;
            if (resource.status === 'published') {
                const publishTo = targets.filter(
                    (t) => !resource.liveTargets.includes(t)
                );
                const removeFrom = removedFrom(resource, targets);
                await assertNotCredited(ctx, tx, resource, removeFrom);
                const { liveRevisionId: revisionId } = resource;
                if (publishTo.length > 0) {
                    if (!revisionId) {
                        throw new PublisherError({
                            code: 'live_revision_unknown',
                        });
                    }
                    const { source } = await lockPublishable(
                        ctx,
                        tx,
                        revisionId
                    );
                    await assertLinksWork(ctx, tx, resource, source, publishTo);
                    if (needsApproval(resource, targets, group)) {
                        if (
                            !can(principal, 'resource.approve', resource)
                                .allowed
                        ) {
                            const approval = await requestApproval(
                                ctx,
                                tx,
                                key,
                                revisionId,
                                targets
                            );
                            return {
                                result: { resource, job: null, approval },
                                audit: {
                                    ...audit,
                                    action: 'approval.request',
                                    details: {
                                        targets,
                                        approvalId: approval.id,
                                    },
                                },
                            };
                        }
                        approver = ctx;
                    }
                }
                if (publishTo.length > 0 || removeFrom.length > 0) {
                    job = await insertJob(tx, key, {
                        type: 'retarget',
                        revisionId,
                        publishTo,
                        removeFrom,
                        createdBy: principal.userId,
                    });
                }
            }
            // A request that is still open was for the targets from before.
            await withdrawApprovals(tx, key);
            if (approver) {
                await approveTargets(tx, key, targets, approver);
            } else {
                await tx
                    .update(resources)
                    .set({
                        targets,
                        approvedTargets: keepApproved(resource, targets),
                        updatedAt: new Date(),
                    })
                    .where(
                        and(
                            eq(resources.kind, key.kind),
                            eq(resources.id, key.id)
                        )
                    );
            }
            return {
                result: {
                    resource: await lockResource(tx, key),
                    job,
                    approval: null,
                },
                audit: {
                    ...audit,
                    action: 'resource.set_targets',
                    ...(job && {
                        details: { ...audit.details, jobId: job.id },
                    }),
                },
            };
        }
    );
    if (result.job) {
        await startNewJob(ctx, result.job);
    }
    return result;
}

export interface ResourceTarget {
    target: PublishTarget;
    /** Whether it should be there. */
    isSelected: boolean;
    /** Where people get the first file of the resource. */
    booksUrl: string;
    /** What is there now. */
    publication: {
        /** Null if the CLI has published it. */
        revisionId: RevisionId | null;
        publishedAt: Date;
    } | null;
}

/** Lists the APIs, and what they have of the resource. People outside of its group only see the free one. */
export async function listResourceTargets(
    ctx: ServiceContext,
    key: ResourceKey
): Promise<ResourceTarget[]> {
    const resource = await getResource(ctx, key);
    const isMember = can(
        ctx.principal,
        'resource.read_draft',
        resource
    ).allowed;
    const rows = await ctx.db
        .select({
            destination: publications.destination,
            revisionId: publications.revisionId,
            publishedAt: publications.publishedAt,
        })
        .from(publications)
        .where(
            and(
                eq(publications.kind, key.kind),
                eq(publications.resourceId, key.id)
            )
        );
    return ctx.targets
        .filter(({ target }) => isMember || target === 'free')
        .map(({ target, url, apiUrl }) => {
            const row = rows.find((r) => r.destination === url);
            return {
                target,
                isSelected: resource.targets.includes(target),
                booksUrl: `${apiUrl}${indexOf(key.kind, key.id)}`,
                publication: row
                    ? {
                          revisionId: row.revisionId,
                          publishedAt: row.publishedAt,
                      }
                    : null,
            };
        });
}

/** Takes a resource out of every API. Its revisions stay, so it can be published again. */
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
    for (const target of resource.liveTargets) {
        requireDestination(ctx, target);
    }
    await assertNotCredited(ctx, tx, resource, resource.liveTargets);
    return await insertJob(tx, resource, {
        type,
        revisionId: resource.liveRevisionId,
        removeFrom: resource.liveTargets,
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
                // It's there already.
                approvedTargets: resource.liveTargets,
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
