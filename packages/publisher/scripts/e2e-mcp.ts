/**
 * Publishes a small translation on staging the way an agent does, through /mcp. Checks the result and the audit log, and
 * deletes the translation again.
 *
 * Settings (environment variables):
 *   PUBLISHER_URL    the publisher on staging
 *   PUBLISHER_TOKEN  a personal access token with the read, write and publish scopes. If the group needs approvals, it
 *                    has to be an admin's, with the admin scope too
 *   GROUP            the slug of the group to publish in
 */
import { setTimeout } from 'node:timers/promises';
import {
    connect,
    newId,
    readSettings,
    removeTranslation,
    ToolError,
} from './mcp-client.js';

const POLL_MS = 2000;
const MAX_WAIT_MS = 5 * 60_000;

const usfm = (id: string, name: string) => `\\id ${id}
\\h ${name}
\\mt1 ${name}
\\c 1
\\p
\\v 1 The first verse of ${name}.
\\v 2 The second verse of ${name}.
`;

const { url, token, group } = await readSettings();
const { call, tools, close } = await connect(url, token);

async function step<T>(name: string, run: () => Promise<T>): Promise<T> {
    const start = performance.now();
    const result = await run();
    const seconds = (performance.now() - start) / 1000;
    console.log(`PASS  ${name} (${seconds.toFixed(1)} s)`);
    return result;
}

function check(condition: boolean, message: string) {
    if (!condition) {
        throw new Error(message);
    }
}

async function waitFor(jobId: string) {
    const end = Date.now() + MAX_WAIT_MS;
    while (Date.now() < end) {
        const job = await call<{ state: string }>('get_job', { jobId });
        if (job.state === 'succeeded') {
            return;
        }
        check(job.state !== 'failed', `The job failed: ${JSON.stringify(job)}`);
        await setTimeout(POLL_MS);
    }
    throw new Error(`Job ${jobId} took too long`);
}

const id = newId();
let created = false;
try {
    await step('all tools have an output schema', () => {
        check(tools.length > 0, 'There are no tools');
        check(
            tools.every((t) => t.outputSchema && t.annotations),
            'A tool has no schema or annotations'
        );
        return Promise.resolve();
    });
    const groupId = await step(`find the group ${group}`, async () => {
        const { groups } = await call<{
            groups: { id: string; slug: string }[];
        }>('list_groups');
        const found = groups.find((g) => g.slug === group);
        if (!found) {
            throw new Error(`There is no group "${group}" for this token`);
        }
        return found.id;
    });
    await step(`create ${id}`, () =>
        call('create_resource', {
            kind: 'translation',
            id,
            groupId,
            targets: ['free', 'private'],
        })
    );
    created = true;

    const revisionId = await step('upload the files', async () => {
        const revision = await call<{ id: string }>('create_revision', {
            id,
            message: 'Test of the publisher',
        });
        const files = {
            'metadata.json': JSON.stringify({
                id,
                name: 'Test of the publisher',
                englishName: 'Test of the publisher',
                shortName: 'TEST',
                language: 'eng',
                direction: 'ltr',
                website: 'https://bible.helloao.org',
                licenseUrl: 'https://bible.helloao.org',
            }),
            'GEN.usfm': usfm('GEN', 'Genesis'),
            'JHN.usfm': usfm('JHN', 'John'),
        };
        for (const [path, text] of Object.entries(files)) {
            await call('put_revision_file', {
                revisionId: revision.id,
                path,
                text,
            });
        }
        return revision.id;
    });
    await step('submit and import', async () => {
        const { job } = await call<{ job: { id: string } }>('submit_revision', {
            revisionId,
        });
        await waitFor(job.id);
        const { revision } = await call<{ revision: { state: string } }>(
            'get_revision',
            { revisionId }
        );
        check(
            revision.state === 'ready',
            `Not ready: ${JSON.stringify(revision)}`
        );
    });
    await step('preview a chapter', async () => {
        const preview = await call('get_preview', {
            revisionId,
            path: 'GEN/1.json',
        });
        check(
            JSON.stringify(preview).includes('first verse of Genesis'),
            'The preview does not have the text'
        );
    });
    await step('publishing needs a confirmation', async () => {
        try {
            await call('publish_revision', { revisionId });
        } catch (error) {
            if (
                error instanceof ToolError &&
                error.code === 'confirmation_required'
            ) {
                return;
            }
            throw error;
        }
        throw new Error('It was published without one');
    });
    await step('publish', async () => {
        const { job, approval } = await call<{
            job: { id: string } | null;
            approval: { id: string } | null;
        }>('publish_revision', { revisionId, confirm: true });
        if (job) {
            await waitFor(job.id);
        } else if (approval) {
            const approved = await call<{ job: { id: string } }>(
                'approve_publish',
                { approvalId: approval.id }
            );
            await waitFor(approved.job.id);
        }
        const { status } = await call<{ status: string }>('get_resource', {
            id,
        });
        check(status === 'published', `It is ${status}`);
    });
    await step('every step is in the audit log', async () => {
        const { entries } = await call<{
            entries: {
                action: string;
                via: string;
                clientName: string | null;
            }[];
        }>('list_audit_log', {
            groupId,
            target: `translation/${id}`,
            limit: 200,
        });
        const mine = entries.filter((e) => e.via === 'mcp' && e.clientName);
        for (const action of [
            'resource.create',
            'revision.create',
            'revision.update',
            'revision.submit',
            'resource.publish',
        ]) {
            check(
                mine.some((e) => e.action === action),
                `There is no entry for ${action}`
            );
        }
    });
} catch (error) {
    console.log(`FAIL  ${(error as Error).message}`);
    process.exitCode = 1;
} finally {
    if (created) {
        await step(`delete ${id}`, () => removeTranslation(call, id)).catch(
            (error: unknown) => {
                console.log(`FAIL  Delete it by hand: ${String(error)}`);
                process.exitCode = 1;
            }
        );
    }
    await close();
}
