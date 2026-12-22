import { and, lt, sql } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import { jobs, type JobType } from '../db/schema.js';
import type { JobId } from '../ids.js';
import { abandonImport } from '../imports/import.js';
import { abandonPublish, type PublishContext } from '../publishing/publish.js';
import { isActive } from '../services/jobs.js';
import type { ImportParams } from '../workflows/import-revision.js';
import type { PublishParams } from '../workflows/publish-revision.js';

export interface Workflows {
    readonly import: Workflow<ImportParams>;
    readonly publish: Workflow<PublishParams>;
}

export const getWorkflows = (env: Env): Workflows => ({
    import: env.IMPORT_WORKFLOW,
    publish: env.PUBLISH_WORKFLOW,
});

interface NewJob {
    id: JobId;
    type: JobType;
}
export type StartJob = (job: NewJob) => Promise<void>;

/** Starts the workflow of a job. If that fails, the cron job below does it later. */
export async function startJob(
    workflows: Workflows,
    { id, type }: NewJob
): Promise<void> {
    if (type === 'import') {
        await workflows.import.create({ id, params: { jobId: id } });
    } else {
        await workflows.publish.create({ id, params: { jobId: id, type } });
    }
}

/**
 * Starts the workflows of jobs that have none, and ends the jobs of workflows that crashed.
 * Without this, a job that got lost would block its resource forever.
 */
export async function reconcileJobs(
    db: Database,
    workflows: Workflows,
    withContext: (
        run: (context: PublishContext) => Promise<void>
    ) => Promise<void>
): Promise<void> {
    const active = await db
        .select({ id: jobs.id, type: jobs.type })
        .from(jobs)
        // Newer ones may be just about to start.
        .where(
            and(isActive, lt(jobs.createdAt, sql`now() - interval '2 minutes'`))
        )
        .orderBy(jobs.createdAt)
        .limit(100);
    for (const job of active) {
        const { id, type } = job;
        try {
            const status = await getStatus(
                type === 'import' ? workflows.import : workflows.publish,
                id
            );
            if (status === null) {
                await startJob(workflows, job);
            } else if (['errored', 'terminated', 'complete'].includes(status)) {
                await (type === 'import'
                    ? abandonImport(db, id)
                    : withContext((context) => abandonPublish(context, id)));
            }
        } catch (error) {
            // Go on with the others. The next run tries this one again.
            console.error('Could not check a job', id, error);
        }
    }
}

async function getStatus(
    workflow: Pick<Workflow, 'get'>,
    id: string
): Promise<InstanceStatus['status'] | null> {
    let instance: WorkflowInstance;
    try {
        instance = await workflow.get(id);
    } catch (error) {
        if (error instanceof Error && /not.?found/i.test(error.message)) {
            return null;
        }
        throw error;
    }
    return (await instance.status()).status;
}
