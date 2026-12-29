import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Transaction } from '../db/client.js';
import {
    approvals,
    resources,
    revisions,
    type ApprovalState,
    type ResourceKind,
} from '../db/schema.js';
import { PublisherError } from '../errors.js';
import type { ApprovalId, ResourceId } from '../ids.js';
import { authorize, authorizeFor, readableGroups } from '../policy.js';
import { assertLinksWork } from './author-checks.js';
import { mutate, resourceTarget, type ServiceContext } from './context.js';
import { lockActiveGroup } from './groups.js';
import {
    assertNoActivePublish,
    insertJob,
    startNewJob,
    type Job,
} from './jobs.js';
import {
    approveTargets,
    assertDestinationsReady,
    insertUnpublishJob,
    lockPublishable,
} from './publishing.js';
import { assertNotDeleted, lockResource, type Resource } from './resources.js';

export type Approval = typeof approvals.$inferSelect;

/** With what people need to know about its revision. */
export type ApprovalRequest = Approval &
    Pick<typeof revisions.$inferSelect, 'number' | 'message'>;

/** Ends the open request of a resource, if it has one. Call it with the resource locked. */
export async function withdrawApprovals(
    tx: Transaction,
    { kind, id }: { kind: ResourceKind; id: ResourceId }
) {
    await tx
        .update(approvals)
        .set({ state: 'withdrawn', decidedAt: new Date() })
        .where(
            and(
                eq(approvals.kind, kind),
                eq(approvals.resourceId, id),
                eq(approvals.state, 'pending')
            )
        );
}

/** Lists the requests of the groups that the principal can read. The oldest open ones come first. */
export async function listApprovals(
    ctx: ServiceContext,
    { state, limit }: { state: ApprovalState; limit: number }
): Promise<ApprovalRequest[]> {
    authorize(ctx.principal, 'self.read');
    const readable = readableGroups(ctx.principal);
    const rows = await ctx.db
        .select({
            approval: approvals,
            number: revisions.number,
            message: revisions.message,
        })
        .from(approvals)
        .innerJoin(
            resources,
            and(
                eq(resources.kind, approvals.kind),
                eq(resources.id, approvals.resourceId)
            )
        )
        .innerJoin(revisions, eq(revisions.id, approvals.revisionId))
        .where(
            and(
                eq(approvals.state, state),
                readable === 'all'
                    ? undefined
                    : inArray(resources.groupId, readable)
            )
        )
        .orderBy(
            state === 'pending'
                ? asc(approvals.requestedAt)
                : desc(approvals.decidedAt)
        )
        .limit(limit);
    return rows.map(({ approval, ...revision }) => ({
        ...approval,
        ...revision,
    }));
}

/** Gets an approval that the principal can revoke, to show what that would do. */
export async function getRevocable(
    ctx: ServiceContext,
    approvalId: ApprovalId
): Promise<{ approval: Approval; resource: Resource }> {
    const [row] = await ctx.db
        .select({ approval: approvals, resource: resources })
        .from(approvals)
        .innerJoin(
            resources,
            and(
                eq(resources.kind, approvals.kind),
                eq(resources.id, approvals.resourceId)
            )
        )
        .where(eq(approvals.id, approvalId));
    if (!row) {
        throw new PublisherError({ code: 'not_found', what: 'request' });
    }
    authorizeFor(ctx.principal, 'resource.approve', row.resource);
    if (row.approval.state !== 'approved') {
        throw new PublisherError({ code: 'not_approved' });
    }
    return row;
}

async function lockApproval(
    ctx: ServiceContext,
    tx: Transaction,
    approvalId: ApprovalId,
    state: 'pending' | 'approved' = 'pending'
) {
    const find = tx
        .select()
        .from(approvals)
        .where(eq(approvals.id, approvalId));
    const [found] = await find;
    if (!found) {
        throw new PublisherError({ code: 'not_found', what: 'request' });
    }
    const key = { kind: found.kind, id: found.resourceId };
    const resource = await lockResource(tx, key);
    authorizeFor(ctx.principal, 'resource.approve', resource);
    // Everything that changes a request has the resource locked, so this can't change any more.
    const [approval] = await tx
        .select()
        .from(approvals)
        .where(eq(approvals.id, approvalId));
    if (approval?.state !== state) {
        throw new PublisherError({
            code: state === 'pending' ? 'approval_decided' : 'not_approved',
        });
    }
    return { key, resource, approval };
}

async function decide(
    ctx: ServiceContext,
    tx: Transaction,
    approvalId: ApprovalId,
    values: { state: 'approved' | 'rejected' | 'revoked'; reason?: string }
) {
    const [decided] = await tx
        .update(approvals)
        .set({
            ...values,
            decidedBy: ctx.principal.userId,
            decidedAt: new Date(),
        })
        .where(eq(approvals.id, approvalId))
        .returning();
    if (!decided) {
        throw new PublisherError({ code: 'internal' });
    }
    return decided;
}

/** Approves a request, and publishes its revision. The resource needs no other approval, unless this one is revoked. */
export async function approve(
    ctx: ServiceContext,
    approvalId: ApprovalId
): Promise<{ approval: Approval; job: Job }> {
    authorize(ctx.principal, 'self.read');
    const [found] = await ctx.db
        .select({ targets: approvals.targets })
        .from(approvals)
        .where(eq(approvals.id, approvalId));
    // A missing request, or someone who isn't an admin, gets an error below.
    if (found && ctx.principal.isAdmin) {
        await assertDestinationsReady(ctx, found.targets);
    }
    const result = await mutate(ctx, async (tx) => {
        const { key, resource, approval } = await lockApproval(
            ctx,
            tx,
            approvalId
        );
        assertNotDeleted(resource);
        await lockActiveGroup(tx, resource.groupId, 'share');
        const { revision, source } = await lockPublishable(
            ctx,
            tx,
            approval.revisionId
        );
        await assertLinksWork(ctx, tx, resource, source, approval.targets);
        const job = await insertJob(tx, key, {
            type: 'publish',
            revisionId: approval.revisionId,
            publishTo: approval.targets,
            removeFrom: resource.liveTargets.filter(
                (t) => !approval.targets.includes(t)
            ),
            createdBy: approval.requestedBy,
        });
        await approveTargets(tx, key, approval.targets, ctx);
        return {
            result: {
                approval: await decide(ctx, tx, approvalId, {
                    state: 'approved',
                }),
                job,
            },
            audit: {
                action: 'approval.approve',
                target: resourceTarget(key.kind, key.id),
                groupId: resource.groupId,
                details: {
                    approvalId,
                    number: revision.number,
                    targets: approval.targets,
                    jobId: job.id,
                },
            },
        };
    });
    await startNewJob(ctx, result.job);
    return result;
}

/** Rejects a request. The group can change something and ask again. */
export async function reject(
    ctx: ServiceContext,
    approvalId: ApprovalId,
    reason: string
): Promise<Approval> {
    return await mutate(ctx, async (tx) => {
        const { key, resource } = await lockApproval(ctx, tx, approvalId);
        return {
            result: await decide(ctx, tx, approvalId, {
                state: 'rejected',
                reason,
            }),
            audit: {
                action: 'approval.reject',
                target: resourceTarget(key.kind, key.id),
                groupId: resource.groupId,
                details: { approvalId, reason },
            },
        };
    });
}

/**
 * Takes back an approval. The resource is taken out of the API, and needs a new approval before it can be published
 * again. Its ID stays locked if it was published, because people may link to it.
 */
export async function revoke(
    ctx: ServiceContext,
    approvalId: ApprovalId,
    reason: string
): Promise<{ approval: Approval; job: Job | null }> {
    const result = await mutate(ctx, async (tx) => {
        const { key, resource } = await lockApproval(
            ctx,
            tx,
            approvalId,
            'approved'
        );
        // A publish that is running right now would approve it again.
        await assertNoActivePublish(tx, key);
        const job =
            resource.status === 'published'
                ? await insertUnpublishJob(ctx, tx, resource, 'unpublish')
                : null;
        await tx
            .update(resources)
            .set({
                approvedAt: null,
                approvedBy: null,
                approvedTargets: [],
                updatedAt: new Date(),
            })
            .where(and(eq(resources.kind, key.kind), eq(resources.id, key.id)));
        return {
            result: {
                approval: await decide(ctx, tx, approvalId, {
                    state: 'revoked',
                    reason,
                }),
                job,
            },
            audit: {
                action: 'approval.revoke',
                target: resourceTarget(key.kind, key.id),
                groupId: resource.groupId,
                details: {
                    approvalId,
                    reason,
                    ...(job && { jobId: job.id }),
                },
            },
        };
    });
    if (result.job) {
        await startNewJob(ctx, result.job);
    }
    return result;
}
