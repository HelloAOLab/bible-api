import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { Transaction } from '../db/client.js';
import {
    approvals,
    resources,
    type ApprovalState,
    type ResourceKind,
} from '../db/schema.js';
import { PublisherError } from '../errors.js';
import type { ApprovalId, ResourceId } from '../ids.js';
import { authorize, authorizeFor, readableGroups } from '../policy.js';
import { mutate, resourceTarget, type ServiceContext } from './context.js';
import { lockActiveGroup } from './groups.js';
import { insertJob, startNewJob, type Job } from './jobs.js';
import {
    approveResource,
    assertDestinationReady,
    lockPublishable,
} from './publishing.js';
import { assertNotDeleted, lockResource } from './resources.js';

export type Approval = typeof approvals.$inferSelect;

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
): Promise<Approval[]> {
    authorize(ctx.principal, 'self.read');
    const readable = readableGroups(ctx.principal);
    const rows = await ctx.db
        .select({ approval: approvals })
        .from(approvals)
        .innerJoin(
            resources,
            and(
                eq(resources.kind, approvals.kind),
                eq(resources.id, approvals.resourceId)
            )
        )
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
    return rows.map((r) => r.approval);
}

async function lockApproval(
    ctx: ServiceContext,
    tx: Transaction,
    approvalId: ApprovalId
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
    if (approval?.state !== 'pending') {
        throw new PublisherError({ code: 'approval_decided' });
    }
    return { key, resource, approval };
}

async function decide(
    ctx: ServiceContext,
    tx: Transaction,
    approvalId: ApprovalId,
    values: { state: 'approved' | 'rejected'; reason?: string }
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

/** Approves a request, and publishes its revision. The resource never needs approval again. */
export async function approve(
    ctx: ServiceContext,
    approvalId: ApprovalId
): Promise<{ approval: Approval; job: Job }> {
    authorize(ctx.principal, 'self.read');
    await assertDestinationReady(ctx);
    const result = await mutate(ctx, async (tx) => {
        const { key, resource, approval } = await lockApproval(
            ctx,
            tx,
            approvalId
        );
        assertNotDeleted(resource);
        await lockActiveGroup(tx, resource.groupId, 'share');
        const { revision } = await lockPublishable(
            ctx,
            tx,
            approval.revisionId
        );
        const job = await insertJob(tx, key, {
            type: 'publish',
            revisionId: approval.revisionId,
            createdBy: approval.requestedBy,
        });
        await approveResource(tx, key, ctx);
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
