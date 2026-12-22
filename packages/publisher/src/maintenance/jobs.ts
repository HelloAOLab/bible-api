import { and, lt, sql } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import { jobs } from '../db/schema.js';
import type { JobId } from '../ids.js';
import { abandonImport } from '../imports/import.js';
import { isActive } from '../services/jobs.js';
import type { ImportParams } from '../workflows/import-revision.js';

export async function startImport(
    workflow: Workflow<ImportParams>,
    jobId: JobId
): Promise<void> {
    await workflow.create({ id: jobId, params: { jobId } });
}

/**
 * Starts the workflows of jobs that have none, and ends the jobs of workflows that crashed.
 * Without this, a job that got lost would block its resource forever.
 */
export async function reconcileJobs(
    db: Database,
    workflow: Workflow<ImportParams>
): Promise<void> {
    const active = await db
        .select({ id: jobs.id })
        .from(jobs)
        // Newer ones may be just about to start.
        .where(
            and(isActive, lt(jobs.createdAt, sql`now() - interval '2 minutes'`))
        )
        .orderBy(jobs.createdAt)
        .limit(100);
    for (const { id } of active) {
        try {
            const status = await getStatus(workflow, id);
            if (status === null) {
                await startImport(workflow, id);
            } else if (['errored', 'terminated', 'complete'].includes(status)) {
                await abandonImport(db, id);
            }
        } catch (error) {
            // Go on with the others. The next run tries this one again.
            console.error('Could not check a job', id, error);
        }
    }
}

async function getStatus(
    workflow: Workflow<ImportParams>,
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
