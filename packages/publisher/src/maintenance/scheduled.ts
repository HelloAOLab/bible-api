import { connect } from '../db/client.js';
import { SourceRepository } from '../storage/source-repository.js';
import { exportSources } from './export.js';
import {
    rebuildMergedFiles,
    deleteStaleFiles,
    wasBuilt,
} from '../publishing/merged-files.js';
import { getDestination, listTargets } from '../publishing/destination.js';
import { abandonPublish, type PublishContext } from '../publishing/publish.js';
import { refreshAuthors } from '../publishing/refresh.js';
import {
    withBuildContext,
    withPublishContext,
} from '../workflows/publish-revision.js';
import { startUpdate } from '../upstreams/start.js';
import { settleUpstreams } from '../upstreams/update.js';
import { withUpdateContext } from '../workflows/update-upstreams.js';
import { cleanUpDeleted } from './deleted.js';
import { getWorkflows, reconcileJobs, startJob } from './jobs.js';
import { expireProposals } from './proposals.js';

/** What the cron triggers in wrangler.jsonc run. A test makes sure that both have the same schedules. */
export const SCHEDULES: Record<string, (env: Env) => Promise<void>> = {
    '*/5 * * * *': async (env) => {
        const { db, sources } = open(env);
        await reconcileJobs(db, getWorkflows(env), (jobId) =>
            withBuildContext(env, (context) =>
                abandonPublish(
                    context,
                    (target, run) => withPublishContext(env, target, run),
                    jobId
                )
            )
        );
        // Finishes what a crashed garbage collection left behind.
        await sources.deleteMarked();
        await withUpdateContext(env, settleUpstreams);
        await refreshAuthors(db, listTargets(env), (job) =>
            startJob(getWorkflows(env), job)
        );
    },
    '37 4 * * *': async (env) => {
        await startUpdate(env, {});
    },
    // Repairs the merged files if something else has overwritten them, and finishes what crashed jobs left behind.
    '23 * * * *': async (env) => {
        const errors: unknown[] = [];
        for (const { target } of listTargets(env)) {
            if (getDestination(env, target)) {
                // A problem with one of them shouldn't keep the others from being repaired.
                await withPublishContext(env, target, repair).catch(
                    (error: unknown) => errors.push(error)
                );
            }
        }
        if (errors.length > 0) {
            throw new AggregateError(errors, 'Could not repair every target');
        }
    },
    '47 2 * * *': async (env) => {
        const { db } = open(env);
        console.log(
            'Exported the sources',
            await exportSources(db, env.SOURCES_BUCKET)
        );
    },
    '17 3 * * *': async (env) => {
        const { db, sources } = open(env);
        console.log('Deleted unused blobs', await sources.collectGarbage());
        await cleanUpDeleted(db, env.STAGING_BUCKET);
        await expireProposals(db, env.STAGING_BUCKET);
    },
};

async function repair({ db, url, target, getDestination }: PublishContext) {
    if (!(await wasBuilt(db, url))) {
        return;
    }
    const repaired = await rebuildMergedFiles(db, getDestination, url, {
        waitMs: 60_000,
    });
    if (repaired.length > 0) {
        console.warn('Repaired the merged files', target, repaired);
    }
    await deleteStaleFiles(db, getDestination());
}

function open(env: Env) {
    const db = connect(env.HYPERDRIVE.connectionString);
    return {
        db,
        sources: new SourceRepository(
            db,
            env.SOURCES_BUCKET,
            env.STAGING_BUCKET
        ),
    };
}

export async function runSchedule(cron: string, env: Env): Promise<void> {
    const task = SCHEDULES[cron];
    if (!task) {
        throw new Error(`Nothing is scheduled for ${cron}`);
    }
    await task(env);
}
