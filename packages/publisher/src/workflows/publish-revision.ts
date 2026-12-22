import {
    WorkflowEntrypoint,
    type WorkflowEvent,
    type WorkflowStep,
    type WorkflowStepConfig,
} from 'cloudflare:workers';
import { z } from 'zod';
import { connect } from '../db/client.js';
import { jobType } from '../db/schema.js';
import { JobIdSchema } from '../ids.js';
import { CODE_HASHES } from '../processor-version.js';
import {
    abandonPublish,
    buildBook,
    claimFiles,
    finishBuild,
    finishJob,
    planPublish,
    rebuild,
    recordPublish,
    recordUnpublish,
    uploadFiles,
    type PublishContext,
} from '../publishing/publish.js';
import { destinationUrl, getDestination } from '../publishing/destination.js';
import { SourceRepository } from '../storage/source-repository.js';
import { mapConcurrently } from '../storage/streams.js';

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

type RunStep = <T extends Rpc.Serializable<T>>(
    name: string,
    task: (context: PublishContext) => Promise<T>
) => Promise<T>;

/** Publishes a revision, or unpublishes a resource. The instance ID is the job's ID. */
export class PublishRevision extends WorkflowEntrypoint<Env, PublishParams> {
    override async run(
        event: Readonly<WorkflowEvent<PublishParams>>,
        step: WorkflowStep
    ): Promise<void> {
        const { jobId, type } = PublishParamsSchema.parse(event.payload);
        const run: RunStep = (name, task) =>
            step.do(name, RELIABLE, () => withPublishContext(this.env, task));
        try {
            if (type === 'publish') {
                await upload(jobId, run);
            }
            const request = await run('record', (context) =>
                type === 'publish'
                    ? recordPublish(context, jobId)
                    : recordUnpublish(context, jobId)
            );
            if (request !== null) {
                await run('rebuild-merged', (context) =>
                    rebuild(context, request)
                );
            }
            await run('delete-stale', (context) => finishJob(context, jobId));
        } catch (error) {
            console.error('The job crashed', type, jobId, error);
            await run('abandon', (context) => abandonPublish(context, jobId));
        }
    }
}

/** Makes all files of the revision, and uploads the ones that changed. */
async function upload(jobId: PublishParams['jobId'], step: RunStep) {
    const { bookIds, built } = await step('plan', (context) =>
        planPublish(context, jobId)
    );
    let done = 0;
    if (!built) {
        await mapConcurrently(bookIds, BOOKS_AT_ONCE, async (id) => {
            await step(`build-book:${id}`, (context) =>
                buildBook(context, jobId, id, done + 1)
            );
            done += 1;
        });
        await step('finish-build', (context) => finishBuild(context, jobId));
    }
    done = bookIds.length;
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
/** Runs something with its own database connection, which is closed afterwards. */
export async function withPublishContext<T>(
    env: Env,
    run: (context: PublishContext) => Promise<T>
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
            url: destinationUrl(env),
            getDestination: (signal) => {
                const destination = getDestination(env, signal);
                if (!destination) {
                    throw new Error('The destination is not set up');
                }
                return destination;
            },
        });
    } finally {
        await db.$client.end({ timeout: 5 });
    }
}
