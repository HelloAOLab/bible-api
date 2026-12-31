import { and, eq, inArray, ne } from 'drizzle-orm';
import type { Transaction } from '../db/client.js';
import { jobs, resources } from '../db/schema.js';
import { PublisherError } from '../errors.js';
import type { JobId } from '../ids.js';
import { authorizeFor } from '../policy.js';
import type { ServiceContext } from './context.js';
import type { ResourceKey } from './resources.js';

export type Job = typeof jobs.$inferSelect;

export const isActive = inArray(jobs.state, ['queued', 'running']);

export async function getJob(ctx: ServiceContext, jobId: JobId): Promise<Job> {
    const [row] = await ctx.db
        .select({ job: jobs, groupId: resources.groupId })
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
        throw new PublisherError({ code: 'not_found', what: 'job' });
    }
    authorizeFor(ctx.principal, 'resource.read_draft', row);
    return row.job;
}

/** Call it with the resource locked, so that no job can start afterwards. */
export async function assertNoActiveJob(
    tx: Transaction,
    { kind, id }: ResourceKey
): Promise<void> {
    const [job] = await tx
        .select({ id: jobs.id })
        .from(jobs)
        .where(and(eq(jobs.kind, kind), eq(jobs.resourceId, id), isActive));
    if (job) {
        throw new PublisherError({ code: 'job_in_progress', jobId: job.id });
    }
}

/** Call it with the resource locked. An import doesn't matter, because it changes nothing that is public. */
export async function assertNoActivePublish(
    tx: Transaction,
    { kind, id }: ResourceKey
): Promise<void> {
    const [job] = await tx
        .select({ id: jobs.id })
        .from(jobs)
        .where(
            and(
                eq(jobs.kind, kind),
                eq(jobs.resourceId, id),
                ne(jobs.type, 'import'),
                isActive
            )
        );
    if (job) {
        throw new PublisherError({ code: 'job_in_progress', jobId: job.id });
    }
}

/** Adds a job. Call it with the resource locked, then start its workflow with `startNewJob()` after the transaction. */
export async function insertJob(
    tx: Transaction,
    { kind, id }: ResourceKey,
    values: Pick<
        typeof jobs.$inferInsert,
        'type' | 'revisionId' | 'publishTo' | 'removeFrom' | 'createdBy'
    >
): Promise<Job> {
    await assertNoActiveJob(tx, { kind, id });
    const [job] = await tx
        .insert(jobs)
        .values({ ...values, kind, resourceId: id })
        .returning();
    if (!job) {
        throw new PublisherError({ code: 'internal' });
    }
    return job;
}

export async function startNewJob(ctx: ServiceContext, job: Job) {
    await ctx.startJob(job).catch((error: unknown) => {
        // The cron job starts it later (see maintenance/jobs.ts).
        console.error('Could not start the job', job.id, error);
    });
}
