import { connect } from '../db/client.js';
import { SourceRepository } from '../storage/source-repository.js';
import { exportSources } from './export.js';
import {
    rebuildMergedFiles,
    deleteStaleFiles,
    wasBuilt,
} from '../publishing/merged-files.js';
import { getDestination } from '../publishing/destination.js';
import { withPublishContext } from '../workflows/publish-revision.js';
import { cleanUpDeleted } from './deleted.js';
import { getWorkflows, reconcileJobs } from './jobs.js';

/** What the cron triggers in wrangler.jsonc run. A test makes sure that both have the same schedules. */
export const SCHEDULES: Record<string, (env: Env) => Promise<void>> = {
    '*/5 * * * *': async (env) => {
        const { db, sources } = open(env);
        await reconcileJobs(db, getWorkflows(env), (run) =>
            withPublishContext(env, run)
        );
        // Finishes what a crashed garbage collection left behind.
        await sources.deleteMarked();
    },
    // Repairs the merged files if something else has overwritten them, and finishes what crashed jobs left behind.
    '23 * * * *': async (env) => {
        if (!getDestination(env)) {
            return;
        }
        await withPublishContext(env, async ({ db, url, getDestination }) => {
            if (!(await wasBuilt(db, url))) {
                return;
            }
            const repaired = await rebuildMergedFiles(db, getDestination, url, {
                waitMs: 60_000,
            });
            if (repaired.length > 0) {
                console.warn('Repaired the merged files', repaired);
            }
            await deleteStaleFiles(db, getDestination());
        });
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
    },
};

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
