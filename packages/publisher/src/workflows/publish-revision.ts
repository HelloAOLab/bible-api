import {
    WorkflowEntrypoint,
    type WorkflowEvent,
    type WorkflowStep,
    type WorkflowStepConfig,
} from 'cloudflare:workers';
import { z } from 'zod';
import { connect } from '../db/client.js';
import { jobType } from '../db/schema.js';
import { JobIdSchema, type JobId } from '../ids.js';
import { getWorkflows, startJob } from '../maintenance/jobs.js';
import { CODE_HASHES } from '../processor-version.js';
import {
    abandonTarget,
    buildBook,
    claimFiles,
    cleanUp,
    finishBuild,
    finishJob,
    getJobTargets,
    planPublish,
    rebuild,
    recordPublish,
    recordUnpublish,
    uploadFiles,
    type BuildContext,
    type Failure,
    type PublishContext,
} from '../publishing/publish.js';
import { getDestination, listTargets } from '../publishing/destination.js';
import { refreshAuthors, waitForRefreshes } from '../publishing/refresh.js';
import { SourceRepository } from '../storage/source-repository.js';
import { mapConcurrently } from '../storage/streams.js';
import type { PublishTarget } from '../targets.js';

export const PublishParamsSchema = z.object({
    jobId: JobIdSchema,
    type: z.enum(jobType.enumValues).exclude(['import']),
});
export type PublishParams = z.infer<typeof PublishParamsSchema>;

/** Steps only fail when a service does. They are retried for about 5 minutes. */
const RELIABLE = {
    retries: { limit: 6, delay: '5 seconds', backoff: 'exponential' },
    timeout: '10 minutes',
} as const satisfies WorkflowStepConfig;

/** Each book takes up memory. */
const BOOKS_AT_ONCE = 2;

/** Runs a step with its own database connection. */
type RunStep = <T extends Rpc.Serializable<T>>(
    name: string,
    task: (context: BuildContext) => Promise<T>
) => Promise<T>;
/** The same, for a step that belongs to one target. */
type RunTargetStep = <T extends Rpc.Serializable<T>>(
    name: string,
    task: (context: PublishContext) => Promise<T>
) => Promise<T>;

/** Publishes a revision, or unpublishes a resource. The instance ID is the job's ID. */
export class PublishRevision extends WorkflowEntrypoint<Env, PublishParams> {
    override async run(
        event: Readonly<WorkflowEvent<PublishParams>>,
        step: WorkflowStep
    ): Promise<void> {
        const { jobId } = PublishParamsSchema.parse(event.payload);
        const { env } = this;
        const run: RunStep = (name, task) =>
            step.do(name, RELIABLE, () => withBuildContext(env, task));
        const forTarget =
            (target: PublishTarget): RunTargetStep =>
            (name, task) =>
                step.do(`${target}:${name}`, RELIABLE, () =>
                    withPublishContext(env, target, task)
                );

        const { publishTo, removeFrom, separateBuilds, isAuthor } = await run(
            'targets',
            (context) => getJobTargets(context, jobId)
        );
        const failures: Failure[] = [];
        const attempt = async (
            target: PublishTarget,
            work: (step: RunTargetStep) => Promise<void>
        ) => {
            const targetStep = forTarget(target);
            try {
                await work(targetStep);
            } catch (error) {
                console.error('The job failed', target, jobId, error);
                failures.push(
                    await targetStep('abandon', (context) =>
                        abandonTarget(context, jobId)
                    )
                );
            }
        };

        /** The files of other authors can have links to what has changed. */
        const refresh = async (step: RunStep) =>
            isAuthor
                ? await step('refresh-authors', ({ db }) =>
                      refreshAuthors(db, listTargets(env), (job) =>
                          startJob(getWorkflows(env), job)
                      )
                  ).catch((error: unknown) => {
                      // The cron job does it later.
                      console.error('Could not refresh authors', jobId, error);
                      return [];
                  })
                : [];

        // Usually the files are the same for every target.
        const shared =
            publishTo.length > 0 && !separateBuilds
                ? await build(jobId, 0, run)
                : null;
        for (const [index, target] of publishTo.entries()) {
            await attempt(target, async (step) => {
                const round = separateBuilds ? 2 * index : index;
                const bookIds = shared ?? (await build(jobId, round, step));
                if (bookIds instanceof Error) {
                    throw bookIds;
                }
                await upload(jobId, bookIds, round + 1, step);
                await record(jobId, step, recordPublish, refresh);
            });
        }
        for (const target of removeFrom) {
            await attempt(target, (step) =>
                record(jobId, step, recordUnpublish, refresh)
            );
        }
        await run('finish', (context) => finishJob(context, jobId, failures));
        // Others can have changed while this job was running. If it failed, that could go on forever.
        if (failures.length === 0) {
            await refresh(run);
        }
    }
}

/** Makes all files of the revision. Returns the books, or why it didn't work. */
async function build(
    jobId: PublishParams['jobId'],
    rounds: number,
    step: RunStep
): Promise<string[] | Error> {
    try {
        const { bookIds, built } = await step('plan', (context) =>
            planPublish(context, jobId)
        );
        if (!built) {
            let done = bookIds.length * rounds;
            await mapConcurrently(bookIds, BOOKS_AT_ONCE, async (id) => {
                await step(`build-book:${id}`, (context) =>
                    buildBook(context, jobId, id, done + 1)
                );
                done += 1;
            });
            await step('finish-build', (context) =>
                finishBuild(context, jobId)
            );
        }
        return bookIds;
    } catch (error) {
        return error instanceof Error ? error : new Error(String(error));
    }
}

/** Uploads the files that changed. */
async function upload(
    jobId: PublishParams['jobId'],
    bookIds: string[],
    /** How many times all books are done before this. */
    rounds: number,
    step: RunTargetStep
) {
    let done = bookIds.length * rounds;
    await step('claim-files', (context) => claimFiles(context, jobId));
    await mapConcurrently(bookIds, BOOKS_AT_ONCE, async (id) => {
        await step(`upload-book:${id}`, (context) =>
            uploadFiles(context, jobId, id, done + 1)
        );
        done += 1;
    });
    await step('upload-lists', (context) =>
        uploadFiles(context, jobId, null, done)
    );
}

/** Records the change, and updates everything that depends on it. */
async function record(
    jobId: PublishParams['jobId'],
    step: RunTargetStep,
    change: typeof recordPublish,
    refresh: (step: RunTargetStep) => Promise<JobId[]>
) {
    const request = await step('record', (context) => change(context, jobId));
    if (request !== null) {
        await step('rebuild-merged', (context) => rebuild(context, request));
    }
    const refreshes = await refresh(step);
    if (refreshes.length > 0) {
        await step('wait-for-authors', ({ db }) =>
            waitForRefreshes(db, jobId, refreshes)
        );
    }
    await step('delete-stale', (context) => cleanUp(context, jobId));
}

/** Runs something with its own database connection, which is closed afterwards. */
export async function withBuildContext<T>(
    env: Env,
    run: (context: BuildContext) => Promise<T>
): Promise<T> {
    const db = connect(env.HYPERDRIVE.connectionString);
    try {
        return await run({
            db,
            staging: env.STAGING_BUCKET,
            sources: new SourceRepository(
                db,
                env.SOURCES_BUCKET,
                env.STAGING_BUCKET
            ),
            codeHashes: CODE_HASHES,
        });
    } finally {
        await db.$client.end({ timeout: 5 });
    }
}

export async function withPublishContext<T>(
    env: Env,
    target: PublishTarget,
    run: (context: PublishContext) => Promise<T>
): Promise<T> {
    const info = listTargets(env).find((t) => t.target === target);
    if (!info) {
        throw new Error(`The target ${target} is not set up`);
    }
    return await withBuildContext(
        env,
        async (context) =>
            await run({
                ...context,
                target,
                url: info.url,
                apiUrl: info.apiUrl,
                getDestination: (signal) => {
                    const destination = getDestination(env, target, signal);
                    if (!destination) {
                        throw new Error(`The target ${target} is not set up`);
                    }
                    return destination;
                },
            })
    );
}
