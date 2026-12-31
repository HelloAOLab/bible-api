import { env } from 'cloudflare:workers';
import { introspectWorkflow } from 'cloudflare:test';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import type {
    ResourceSchema,
    ResourceTargetSchema,
    TargetsResultSchema,
} from '../src/api-schemas.js';
import { SCHEDULES } from '../src/maintenance/scheduled.js';
import {
    api,
    bucket,
    client,
    createUser,
    newTranslationId,
    privateBucket,
    send,
    useFakeServices,
    type FakeBucket,
    type TestUser,
} from './helpers/publisher.js';
import {
    cliPublication,
    createFreeTranslation,
    finishJob,
    folderOf,
    publish,
    type PublishResult,
    type Translation,
} from './helpers/publishing.js';
import {
    createTranslation,
    expectOk,
    importFiles,
    metadataFile,
    usfm,
    waitForJob,
    type JobBody,
} from './helpers/sources.js';

useFakeServices();
afterEach(() => {
    bucket.intercept = () => null;
    privateBucket.intercept = () => null;
});

type ResourceBody = z.infer<typeof ResourceSchema>;
type TargetsResult = z.infer<typeof TargetsResultSchema>;
type Target = 'free' | 'private';
const BOTH: Target[] = ['free', 'private'];
const LIST = '/api/available_translations.json';

const booksOf = (id: string, text = 'Text') => ({
    'metadata.json': metadataFile(id),
    'GEN.usfm': usfm('GEN', text, id),
});
const isListed = (b: FakeBucket, id: string) =>
    (
        (b.json(LIST) as { translations: { id: string }[] } | null)
            ?.translations ?? []
    ).some((t) => t.id === id);
/** Which of the APIs list it, and have its files. */
const whereIs = (id: string) =>
    (
        [
            ['free', bucket],
            ['private', privateBucket],
        ] as const
    )
        .filter(([, b]) => {
            const has = b.paths(folderOf(id)).length > 0;
            expect(isListed(b, id)).toBe(has);
            return has;
        })
        .map(([target]) => target);

const setTargets = (user: TestUser, { path }: Translation, targets: Target[]) =>
    api<TargetsResult>(user, 'PUT', `${path}/targets`, { targets });
const get = (user: TestUser, { path }: Translation) =>
    expectOk(api<ResourceBody>(user, 'GET', path));

/** A translation of a trusted group, with one revision that is ready. */
async function create(targets: Target[]) {
    const t = await createFreeTranslation();
    await client`update resources set targets = ${`{${targets.join()}}`}::publish_target[] where id = ${t.id}`;
    const { revision } = await importFiles(t, booksOf(t.id));
    return { t, revision };
}

async function createPublished(targets: Target[]) {
    const created = await create(targets);
    await publish(created.t.editor, created.revision.id);
    expect(whereIs(created.t.id)).toEqual(targets);
    return created;
}

describe('creating', () => {
    const body = (groupId: string, targets: unknown) => ({
        kind: 'translation',
        id: newTranslationId(),
        groupId,
        targets,
    });

    it('needs targets, and only admins can leave out the private one', async () => {
        const { groupId, editor } = await createTranslation();
        const attempt = (user: TestUser, targets: unknown) =>
            api<ResourceBody>(
                user,
                'POST',
                '/v1/resources',
                body(groupId, targets)
            );
        for (const invalid of [undefined, [], ['public']]) {
            expect((await attempt(editor, invalid)).code).toBe(
                'validation_failed'
            );
        }
        expect((await attempt(editor, ['free'])).code).toBe(
            'private_target_required'
        );
        const admin = await createUser({ admin: true });
        expect((await attempt(admin, ['free'])).body.targets).toEqual(['free']);
        expect((await attempt(editor, ['private', 'free'])).body).toMatchObject(
            { targets: BOTH, liveTargets: [] }
        );
    });

    it('is not possible for a target that is not set up', async () => {
        const { groupId, editor } = await createTranslation();
        const name = env.PRIVATE_S3_BUCKET;
        Object.assign(env, { PRIVATE_S3_BUCKET: '' });
        try {
            const attempt = (targets: Target[]) =>
                api(editor, 'POST', '/v1/resources', body(groupId, targets));
            expect((await attempt(BOTH)).code).toBe('publishing_unavailable');
            expect((await attempt(['free'])).status).toBe(201);
        } finally {
            Object.assign(env, { PRIVATE_S3_BUCKET: name });
        }
    });
});

describe('publishing', () => {
    it('gives every target the same files, and clears both caches', async () => {
        const { t } = await createPublished(BOTH);
        const files = (b: FakeBucket) =>
            b.paths(folderOf(t.id)).map((p) => [p, b.files.get(p)]);
        expect(files(privateBucket)).toEqual(files(bucket));
        for (const { log } of [bucket, privateBucket]) {
            expect(log).toContainEqual({
                method: 'CLEAR',
                path: `${folderOf(t.id)}*`,
            });
        }
        expect(await get(t.editor, t)).toMatchObject({
            status: 'published',
            liveTargets: BOTH,
        });
    });

    it('keeps private translations out of the free API', async () => {
        const { t } = await createPublished(['private']);
        expect(await get(t.editor, t)).toMatchObject({
            status: 'published',
            liveTargets: ['private'],
        });
        await SCHEDULES['23 * * * *']?.(env);
        expect(whereIs(t.id)).toEqual(['private']);
    });

    it('finishes the other target if one fails, and trying again does the rest', async () => {
        const { t, revision } = await create(BOTH);
        bucket.intercept = (method, path) =>
            method === 'PUT' && path.startsWith(folderOf(t.id))
                ? new Response(null, { status: 403 })
                : null;
        // Otherwise it takes minutes until it gives up.
        const workflows = await introspectWorkflow(env.PUBLISH_WORKFLOW);
        await workflows.modifyAll((m) => m.disableRetryDelays());
        const { job } = await expectOk(
            api<PublishResult>(
                t.editor,
                'POST',
                `/v1/revisions/${revision.id}/publish`
            )
        );
        await waitForJob(job?.id ?? '');
        await workflows.dispose();
        const failed = await expectOk(
            api<JobBody>(t.editor, 'GET', `/v1/jobs/${job?.id ?? ''}`)
        );
        expect(failed).toMatchObject({
            state: 'failed',
            publishTo: BOTH,
            failedTargets: ['free'],
        });
        expect(failed.error).toContain('Free Use Bible API');
        expect(isListed(bucket, t.id)).toBe(false);
        expect(isListed(privateBucket, t.id)).toBe(true);
        expect(await get(t.editor, t)).toMatchObject({
            liveTargets: ['private'],
        });

        // It was meant for both from the start, so it needs no approval now.
        bucket.intercept = () => null;
        privateBucket.log.length = 0;
        await publish(t.editor, revision.id);
        expect(whereIs(t.id)).toEqual(BOTH);
        expect(
            privateBucket.log.filter(
                (l) => l.method === 'PUT' && l.path.startsWith(folderOf(t.id))
            )
        ).toEqual([]);
        expect(
            await api(t.editor, 'POST', `/v1/revisions/${revision.id}/publish`)
        ).toMatchObject({ code: 'unchanged' });
    });

    it('takes it out of every API', async () => {
        const { t } = await createPublished(BOTH);
        const job = await expectOk(
            api<JobBody>(t.editor, 'POST', `${t.path}/unpublish`)
        );
        await finishJob(t.editor, job.id);
        expect(whereIs(t.id)).toEqual([]);
        expect(await get(t.editor, t)).toMatchObject({
            status: 'unpublished',
            liveTargets: [],
            liveRevisionId: null,
        });
    });
});

describe('changing the targets', () => {
    it('takes a published translation out of the free API right away', async () => {
        const { t, revision } = await createPublished(BOTH);
        const { job } = await expectOk(setTargets(t.editor, t, ['private']));
        expect(job).toMatchObject({
            type: 'retarget',
            publishTo: [],
            removeFrom: ['free'],
        });
        await finishJob(t.editor, job?.id);
        expect(whereIs(t.id)).toEqual(['private']);
        expect(await get(t.editor, t)).toMatchObject({
            status: 'published',
            targets: ['private'],
            liveTargets: ['private'],
            approvedTargets: ['private'],
            liveRevisionId: revision.id,
        });
    });

    it('needs an admin to move something private to the free API, even in a trusted group', async () => {
        const { t, revision } = await createPublished(['private']);
        const { job, approval, resource } = await expectOk(
            setTargets(t.owner, t, BOTH)
        );
        expect(job).toBeNull();
        expect(approval).toMatchObject({
            state: 'pending',
            targets: BOTH,
            revisionId: revision.id,
        });
        expect(resource.targets).toEqual(['private']);
        // Publishing something doesn't get around it.
        const next = await importFiles(t, booksOf(t.id, 'New'));
        await publish(t.editor, next.revision.id);
        expect(whereIs(t.id)).toEqual(['private']);

        const again = await expectOk(setTargets(t.owner, t, BOTH));
        const admin = await createUser({ admin: true });
        const approved = await expectOk(
            api<{ job: JobBody }>(
                admin,
                'POST',
                `/v1/approvals/${again.approval?.id ?? ''}/approve`
            )
        );
        await finishJob(t.editor, approved.job.id);
        expect(whereIs(t.id)).toEqual(BOTH);
        expect(await get(t.editor, t)).toMatchObject({
            targets: BOTH,
            approvedTargets: BOTH,
            liveRevisionId: next.revision.id,
        });
    });

    it('needs an admin after unpublishing it first, too', async () => {
        const { t, revision } = await createPublished(['private']);
        const job = await expectOk(
            api<JobBody>(t.editor, 'POST', `${t.path}/unpublish`)
        );
        await finishJob(t.editor, job.id);
        expect(await expectOk(setTargets(t.editor, t, BOTH))).toMatchObject({
            job: null,
            approval: null,
            resource: { targets: BOTH, approvedTargets: ['private'] },
        });
        const path = `/v1/revisions/${revision.id}/publish`;
        expect(
            await expectOk(api<PublishResult>(t.editor, 'POST', path))
        ).toMatchObject({ job: null, approval: { targets: BOTH } });
        expect(whereIs(t.id)).toEqual([]);
        // An admin needs nobody else.
        const admin = await createUser({ admin: true });
        await publish(admin, revision.id);
        expect(whereIs(t.id)).toEqual(BOTH);
    });

    it('needs an approval again after it was taken out of the free API', async () => {
        const { t } = await createPublished(BOTH);
        const { job } = await expectOk(setTargets(t.editor, t, ['private']));
        await finishJob(t.editor, job?.id);
        const { approval } = await expectOk(setTargets(t.editor, t, BOTH));
        expect(approval?.state).toBe('pending');
    });

    it('lets an admin publish directly, and make exceptions', async () => {
        const { t } = await createPublished(['private']);
        const admin = await createUser({ admin: true });
        expect((await setTargets(t.editor, t, ['free'])).code).toBe(
            'private_target_required'
        );
        const { job } = await expectOk(setTargets(admin, t, ['free']));
        expect(job).toMatchObject({
            publishTo: ['free'],
            removeFrom: ['private'],
        });
        await finishJob(admin, job?.id);
        expect(whereIs(t.id)).toEqual(['free']);
        expect(await get(t.editor, t)).toMatchObject({
            status: 'published',
            approvedBy: admin.userId,
        });
    });

    it('is only possible for the group', async () => {
        const { t } = await create(BOTH);
        const stranger = await createUser();
        expect((await setTargets(stranger, t, ['private'])).status).toBe(403);
        expect((await setTargets(t.editor, t, ['private'])).status).toBe(200);
    });
});

describe('what is only in the private API', () => {
    it('is not visible to other groups', async () => {
        const [{ t }, { t: open }] = await Promise.all([
            createPublished(['private']),
            createPublished(BOTH),
        ]);
        const stranger = await createUser();
        for (const path of [
            t.path,
            `${t.path}/targets`,
            `${t.path}/revisions`,
            `${t.path}/sources`,
        ]) {
            expect((await api(stranger, 'GET', path)).status).toBe(403);
        }
        const listed = async (user: TestUser, id: string) =>
            (
                await expectOk(
                    api<{ resources: ResourceBody[] }>(
                        user,
                        'GET',
                        `/v1/resources?q=${id}`
                    )
                )
            ).resources.length;
        expect(await listed(stranger, t.id)).toBe(0);
        expect(await listed(t.editor, t.id)).toBe(1);
        expect(await listed(stranger, open.id)).toBe(1);
    });

    it('has no links or public sources that would give it to others', async () => {
        const { t, revision } = await createPublished(BOTH);
        await expectOk(
            api(t.editor, 'PATCH', t.path, { sourcesVisibility: 'public' })
        );
        expect((await api(null, 'GET', `${t.path}/sources`)).status).toBe(200);
        const linkPath = `/v1/revisions/${revision.id}/preview-link`;
        const link = await expectOk(
            api<{ booksUrl: string }>(t.editor, 'POST', linkPath)
        );
        const { pathname } = new URL(link.booksUrl);
        expect((await send(null, 'GET', pathname)).status).toBe(200);

        const { job } = await expectOk(setTargets(t.editor, t, ['private']));
        // The old ones stop working at once.
        expect((await api(null, 'GET', `${t.path}/sources`)).status).toBe(401);
        expect((await send(null, 'GET', pathname)).status).toBe(409);
        await finishJob(t.editor, job?.id);
        expect((await api(t.editor, 'POST', linkPath)).code).toBe(
            'private_only'
        );
        expect(
            (
                await api(t.editor, 'PATCH', t.path, {
                    sourcesVisibility: 'public',
                })
            ).code
        ).toBe('private_only');
        // The group still has its own preview.
        expect(
            (
                await send(
                    t.editor,
                    'GET',
                    `/preview/${revision.id}${folderOf(t.id)}books.json`
                )
            ).status
        ).toBe(200);
    });

    it('has an address that only the group gets', async () => {
        const { t, revision } = await createPublished(BOTH);
        const list = async (user: TestUser) =>
            (
                await expectOk(
                    api<{ targets: z.infer<typeof ResourceTargetSchema>[] }>(
                        user,
                        'GET',
                        `${t.path}/targets`
                    )
                )
            ).targets;
        expect(await list(t.editor)).toMatchObject([
            {
                target: 'free',
                booksUrl: `https://api.test/api/${t.id}/books.json`,
                publication: { revisionId: revision.id },
            },
            {
                target: 'private',
                booksUrl: `https://private.test/api/${t.id}/books.json`,
                publication: { revisionId: revision.id },
            },
        ]);
        const stranger = await createUser();
        expect((await list(stranger)).map((x) => x.target)).toEqual(['free']);
        const config = await (await send(null, 'GET', '/v1/config')).text();
        expect(JSON.parse(config)).toMatchObject({ targets: BOTH });
        expect(config).not.toContain('private.test');
    });
});

describe('what the CLI has published', () => {
    async function register(admin: TestUser, id: string, hashes: string[]) {
        for (const [i, b] of [bucket, privateBucket].entries()) {
            await expectOk(
                api(
                    admin,
                    'PUT',
                    `/v1/system/publications/translation/${id}`,
                    cliPublication(id, {
                        destination: b.url,
                        sha256: hashes[i],
                    })
                )
            );
        }
    }

    it('is known for each target, and is matched in the ones that have the same content', async () => {
        const { t, revision } = await create(BOTH);
        const [{ content_sha256: hash } = { content_sha256: '' }] =
            await client<
                { content_sha256: string }[]
            >`select content_sha256 from revisions where id = ${revision.id}`;
        const admin = await createUser({ admin: true });
        // The metadata has the ID, so another translation can't have the same hash. This one takes over the ID.
        await client`update resources set id = ${newTranslationId()} where id = ${t.id}`;
        await register(admin, t.id, [hash, 'f'.repeat(64)]);
        expect(await get(admin, t)).toMatchObject({
            origin: 'cli',
            targets: BOTH,
            liveTargets: BOTH,
        });
        await expectOk(
            api(admin, 'POST', `${t.path}/adopt`, { groupId: t.groupId })
        );
        const { revision: same } = await importFiles(t, booksOf(t.id));
        const { targets } = await expectOk(
            api<{ targets: { publication: { revisionId: string | null } }[] }>(
                admin,
                'GET',
                `${t.path}/targets`
            )
        );
        expect(targets.map((x) => x.publication.revisionId)).toEqual([
            same.id,
            null,
        ]);
        // Publishing it makes the private API the same.
        await publish(t.editor, same.id);
        expect(privateBucket.paths(folderOf(t.id)).length).toBeGreaterThan(0);
    });

    it('stays where it is when it is removed from one of them', async () => {
        const admin = await createUser({ admin: true });
        const id = newTranslationId();
        const path = `/v1/system/publications/translation/${id}`;
        await register(admin, id, ['a'.repeat(64), 'a'.repeat(64)]);
        const remove = (b: FakeBucket) =>
            api(
                admin,
                'DELETE',
                `${path}?destination=${encodeURIComponent(b.url)}`
            );
        const read = async () =>
            await expectOk(
                api<ResourceBody>(
                    admin,
                    'GET',
                    `/v1/resources/translation/${id}`
                )
            );
        await expectOk(remove(bucket));
        expect(await read()).toMatchObject({
            status: 'published',
            targets: ['private'],
            liveTargets: ['private'],
        });
        await expectOk(remove(privateBucket));
        expect(await read()).toMatchObject({
            status: 'unpublished',
            liveTargets: [],
        });
    });
});
