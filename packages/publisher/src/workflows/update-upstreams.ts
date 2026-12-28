import {
    WorkflowEntrypoint,
    type WorkflowEvent,
    type WorkflowStep,
    type WorkflowStepConfig,
} from 'cloudflare:workers';
import { z } from 'zod';
import { authenticateUpdates } from '../auth/authenticate.js';
import { connect } from '../db/client.js';
import { resourceKind } from '../db/schema.js';
import { PublisherError } from '../errors.js';
import { ResourceIdSchema } from '../ids.js';
import { createSystemService } from '../services/create.js';
import type { ResourceKey } from '../services/resources.js';
import { SourceRepository } from '../storage/source-repository.js';
import { mapConcurrently } from '../storage/streams.js';
import { UPSTREAM_PROVIDERS } from '../upstreams/types.js';
import {
    createDrafts,
    isTemporary,
    listDue,
    pullUpstream,
    recordCatalogError,
    recordFailure,
    refreshCatalog,
    type UpdateContext,
} from '../upstreams/update.js';

export const UpdateParamsSchema = z.object({
    /** Without it, every provider is checked, and everything that has changed is updated. */
    resource: z
        .object({ kind: z.enum(resourceKind.enumValues), id: ResourceIdSchema })
        .optional(),
});
export type UpdateParams = z.infer<typeof UpdateParamsSchema>;

/** Websites can be down for a moment. After that, it's tried again the next night. */
const DOWNLOAD = {
    retries: { limit: 3, delay: '30 seconds', backoff: 'exponential' },
    timeout: '15 minutes',
} as const satisfies WorkflowStepConfig;

/** What is done in one night, so that a big change at a website doesn't block everything else. The rest is next. */
const MAX_UPDATES = 500;
const MAX_DRAFTS = 50;

/** Looks for updates of translations. Its last part is in `settleUpstreams()`, which runs once they are imported. */
export class UpdateUpstreams extends WorkflowEntrypoint<Env, UpdateParams> {
    override async run(
        event: Readonly<WorkflowEvent<UpdateParams>>,
        step: WorkflowStep
    ): Promise<void> {
        const { resource } = UpdateParamsSchema.parse(event.payload);
        const { env } = this;
        if (resource) {
            await this.pull(step, 'pull', resource);
            return;
        }
        // One that is down for a while doesn't delay the others.
        await Promise.all(
            UPSTREAM_PROVIDERS.map((provider) =>
                step
                    .do(`catalog:${provider}`, DOWNLOAD, () =>
                        withUpdateContext(env, ({ db }) =>
                            refreshCatalog(db, provider)
                        )
                    )
                    .catch(async (error: unknown) => {
                        console.error('Could not load a list', provider, error);
                        await step.do(`catalog-failed:${provider}`, () =>
                            withUpdateContext(env, ({ db }) =>
                                recordCatalogError(
                                    db,
                                    provider,
                                    messageOf(error)
                                )
                            )
                        );
                    })
            )
        );
        await step
            .do('drafts', () =>
                withUpdateContext(env, (context) =>
                    createDrafts(context, MAX_DRAFTS)
                )
            )
            .catch((error: unknown) => {
                console.error('Could not create the drafts', error);
            });
        const due = await step.do('list-due', () =>
            withUpdateContext(env, ({ db }) => listDue(db, MAX_UPDATES))
        );
        // Each one has all files of a translation in memory.
        await mapConcurrently([...due.entries()], 2, async ([i, key]) => {
            await this.pull(step, `pull:${i}`, key);
        });
    }

    private async pull(step: WorkflowStep, name: string, key: ResourceKey) {
        const { env } = this;
        const fail = (error: string) =>
            withUpdateContext(env, ({ db }) => recordFailure(db, key, error));
        await step
            .do(name, DOWNLOAD, async () => {
                try {
                    await withUpdateContext(env, (context) =>
                        pullUpstream(context, key)
                    );
                } catch (error) {
                    if (
                        !(error instanceof PublisherError) ||
                        isTemporary(error)
                    ) {
                        throw error;
                    }
                    await fail(error.message);
                }
            })
            .catch(async (error: unknown) => {
                console.error('Could not update', key, error);
                await step.do(`${name}:failed`, () => fail(messageOf(error)));
            });
    }
}

const messageOf = (error: unknown) =>
    // Errors of steps lose their class. The messages of others can have details that are only meant for the logs.
    error instanceof Error && error.message.includes('could not be downloaded')
        ? error.message.slice(error.message.indexOf('The URL'))
        : 'Something went wrong. It will be tried again tomorrow.';

/** Gives the updates what they need. The connection is closed afterwards. */
export async function withUpdateContext<T>(
    env: Env,
    run: (context: UpdateContext) => Promise<T>
): Promise<T> {
    const db = connect(env.HYPERDRIVE.connectionString);
    const sources = new SourceRepository(
        db,
        env.SOURCES_BUCKET,
        env.STAGING_BUCKET
    );
    try {
        return await run({
            db,
            actFor: async (userId) =>
                createSystemService(env, {
                    db,
                    principal: await authenticateUpdates(db, userId),
                    sources,
                }),
        });
    } finally {
        await db.$client.end({ timeout: 5 });
    }
}
