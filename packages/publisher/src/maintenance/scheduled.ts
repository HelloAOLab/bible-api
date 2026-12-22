import { connect } from '../db/client.js';
import { SourceRepository } from '../storage/source-repository.js';
import { exportSources } from './export.js';
import { reconcileJobs } from './jobs.js';

/** What the cron triggers in wrangler.jsonc run. A test makes sure that both have the same schedules. */
export const SCHEDULES: Record<string, (env: Env) => Promise<void>> = {
    '*/5 * * * *': async (env) => {
        const { db, sources } = open(env);
        await reconcileJobs(db, env.IMPORT_WORKFLOW);
        // Finishes what a crashed garbage collection left behind.
        await sources.deleteMarked();
    },
    '47 2 * * *': async (env) => {
        const { db } = open(env);
        console.log(
            'Exported the sources',
            await exportSources(db, env.SOURCES_BUCKET)
        );
    },
    '17 3 * * *': async (env) => {
        const { sources } = open(env);
        console.log('Deleted unused blobs', await sources.collectGarbage());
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
