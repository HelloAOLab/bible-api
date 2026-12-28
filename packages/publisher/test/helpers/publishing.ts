import { env } from 'cloudflare:workers';
import type { z } from 'zod';
import type {
    ApprovalSchema,
    JobSchema,
    PublishResultSchema,
} from '../../src/api-schemas.js';
import {
    getDestination,
    listTargets,
} from '../../src/publishing/destination.js';
import type { PublishContext } from '../../src/publishing/publish.js';
import type { PublishTarget } from '../../src/targets.js';
import {
    api,
    bucket,
    client,
    privateBucket,
    type TestUser,
} from './publisher.js';
import {
    createTranslation,
    expectOk,
    importContext,
    importFiles,
    waitForJob,
    type Files,
    type JobBody,
} from './sources.js';

export type ApprovalBody = z.infer<typeof ApprovalSchema>;
export type PublishResult = z.infer<typeof PublishResultSchema>;
export type Translation = Awaited<ReturnType<typeof createTranslation>>;

/** A translation of a group that doesn't need approvals. */
export async function createFreeTranslation(): Promise<Translation> {
    const translation = await createTranslation();
    await client`update groups set requires_approval = false
        where id = ${translation.groupId}`;
    return translation;
}

export async function finishJob(
    user: TestUser,
    jobId: string | undefined
): Promise<JobBody> {
    if (!jobId) {
        throw new Error('There is no job');
    }
    await waitForJob(jobId);
    const job = await expectOk(
        api<z.infer<typeof JobSchema>>(user, 'GET', `/v1/jobs/${jobId}`)
    );
    if (job.state !== 'succeeded') {
        throw new Error(`The job failed: ${job.error ?? ''}`);
    }
    return job;
}

/** Publishes a revision, and waits until it's done. */
export async function publish(user: TestUser, revisionId: string) {
    const { job } = await expectOk(
        api<PublishResult>(user, 'POST', `/v1/revisions/${revisionId}/publish`)
    );
    return await finishJob(user, job?.id);
}

/** Imports the files as a new version, and publishes it. */
export async function publishFiles(translation: Translation, files: Files) {
    const { revision } = await importFiles(translation, files);
    await publish(translation.editor, revision.id);
    return revision;
}

export const folderOf = (id: string) => `/api/${id}/`;

/** The hashes of the resource's own files in the bucket. */
export function treeOf(id: string): Record<string, string | undefined> {
    return Object.fromEntries(
        bucket
            .paths(folderOf(id))
            .sort()
            .map((path) => [path, bucket.files.get(path)?.hash])
    );
}

const LIST = '/api/available_translations.json';

/** The IDs in available_translations.json. */
export function listedIds(): string[] {
    const list = bucket.json(LIST) as { translations: { id: string }[] } | null;
    return (list?.translations ?? []).map((t) => t.id);
}

/** What the steps of the workflow get. */
export function publishContext(target: PublishTarget = 'free'): PublishContext {
    const { db, staging, sources } = importContext();
    return {
        db,
        staging,
        sources,
        codeHashes: null,
        target,
        url: (target === 'free' ? bucket : privateBucket).url,
        apiUrl: listTargets(env).find((t) => t.target === target)?.apiUrl ?? '',
        getDestination: (signal) => {
            const destination = getDestination(env, target, signal);
            if (!destination) {
                throw new Error('There is no destination');
            }
            return destination;
        },
    };
}

/** What the CLI sends for a translation. */
export function cliPublication(id: string, values: object = {}) {
    const folder = folderOf(id);
    return {
        destination: bucket.url,
        sha256: 'a'.repeat(64),
        generatorVersion: 'b'.repeat(64),
        files: [`${folder}books.json`, `${folder}GEN/1.json`],
        merged: { [LIST]: { translations: [{ id, name: 'By the CLI' }] } },
        ...values,
    };
}
