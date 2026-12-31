import { env } from 'cloudflare:workers';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import type {
    ApprovalRequestSchema,
    BookDiffSchema,
    PreviewLinkSchema,
} from '../src/api-schemas.js';
import type { JobId } from '../src/ids.js';
import { cleanUpDeleted } from '../src/maintenance/deleted.js';
import { SCHEDULES } from '../src/maintenance/scheduled.js';
import {
    abandonPublish,
    buildBook,
    claimFiles,
    finishBuild,
    planPublish,
    uploadFiles,
} from '../src/publishing/publish.js';
import {
    api,
    bucket,
    client,
    createTestToken,
    createUser,
    newTranslationId,
    send,
    useFakeServices,
} from './helpers/publisher.js';
import {
    createFreeTranslation,
    finishJob,
    folderOf,
    listedIds,
    publish,
    publishContext,
    publishFiles,
    treeOf,
    type ApprovalBody,
    type PublishResult,
    type Translation,
} from './helpers/publishing.js';
import {
    bsbFiles,
    createTranslation,
    encode,
    expectOk,
    importFiles,
    metadataFile,
    newRevision,
    submit,
    usfm,
    waitForJob,
    type Files,
    type JobBody,
} from './helpers/sources.js';

useFakeServices();
afterEach(() => {
    bucket.intercept = () => null;
});

const LIST = '/api/available_translations.json';

/** Three books, with two chapters in the first. */
const booksOf = (id: string): Files => ({
    'metadata.json': metadataFile(id),
    'GEN.usfm': encode(
        `\\id GEN ${id}\n\\h Genesis\n\\c 1\n\\p\n\\v 1 In the beginning\n\\c 2\n\\p\n\\v 1 Thus\n`
    ),
    'EXO.usfm': usfm('EXO', 'Names', id),
    'LEV.usfm': usfm('LEV', 'Called', id),
});

/** Queues a publish without starting its workflow, so that a test can run the steps. */
async function queuePublish(
    { editor, groupId, id }: Translation,
    revisionId: string
) {
    const [job] = await client<{ id: JobId }[]>`
        insert into jobs (type, kind, resource_id, revision_id, publish_to, created_by)
        values ('publish', 'translation', ${id}, ${revisionId}, '{free}', ${editor.userId})
        returning id`;
    if (!job) {
        throw new Error(`No job in ${groupId}`);
    }
    return job.id;
}

describe('publishing', () => {
    it('uploads all files, and lists the translation', async () => {
        const t = await createFreeTranslation();
        const revision = await publishFiles(t, booksOf(t.id));

        const folder = folderOf(t.id);
        expect(bucket.paths(folder).sort()).toEqual(
            [
                'EXO/1.json',
                'EXO/1.simple.json',
                'GEN/1.json',
                'GEN/1.simple.json',
                'GEN/2.json',
                'GEN/2.simple.json',
                'LEV/1.json',
                'LEV/1.simple.json',
                'books.json',
                'complete.json',
                'complete.simple.json',
            ].map((p) => folder + p)
        );
        expect(bucket.json(`${folder}books.json`)).toMatchObject({
            translation: { id: t.id, sha256: revision.contentSha256 },
        });
        expect(bucket.json(`${folder}GEN/2.json`)).toMatchObject({
            translation: { id: t.id },
            nextChapterApiLink: `${folder}EXO/1.json`,
            previousChapterApiLink: `${folder}GEN/1.json`,
        });
        expect(bucket.json(`${folder}complete.json`)).toMatchObject({
            books: [{ id: 'GEN' }, { id: 'EXO' }, { id: 'LEV' }],
        });
        expect(listedIds()).toContain(t.id);

        const { body } = await api(t.editor, 'GET', t.path);
        expect(body).toMatchObject({
            status: 'published',
            liveRevisionId: revision.id,
            approvedBy: t.editor.userId,
        });
        expect(
            await api(t.editor, 'GET', `/v1/revisions/${revision.id}`)
        ).toMatchObject({ body: { revision: { state: 'published' } } });
    });

    it('uploads only what changed, and never leads to a missing file', async () => {
        const t = await createFreeTranslation();
        const first = await publishFiles(t, booksOf(t.id));
        const before = treeOf(t.id);
        bucket.log.length = 0;

        // One book changes, one is added, and one is removed.
        const files = booksOf(t.id);
        delete files['LEV.usfm'];
        files['EXO.usfm'] = usfm('EXO', 'Other names', t.id);
        files['NUM.usfm'] = usfm('NUM', 'Wilderness', t.id);
        const second = await publishFiles(t, files);
        const after = treeOf(t.id);

        const folder = folderOf(t.id);
        const uploads = bucket.log.filter(
            (l) => l.method === 'PUT' && l.path.startsWith(folder)
        );
        expect(uploads.map((l) => l.path).sort()).toEqual(
            Object.keys(after).filter((p) => after[p] !== before[p])
        );
        expect(Object.keys(after).some((p) => p.includes('/LEV/'))).toBe(false);

        // The order: chapters, the list of books, the merged files, and then the deletions.
        const position = (path: string) =>
            bucket.log.findIndex((l) => l.path === path);
        const deletions = bucket.log.flatMap((l, i) =>
            l.method === 'DELETE' ? [i] : []
        );
        expect(deletions).toHaveLength(2);
        const books = position(`${folder}books.json`);
        expect(uploads.at(-1)?.path).toBe(`${folder}books.json`);
        expect(position(LIST)).toBeGreaterThan(books);
        expect(Math.min(...deletions)).toBeGreaterThan(position(LIST));

        // Rolling back restores every byte.
        await publish(t.editor, first.id);
        expect(treeOf(t.id)).toEqual(before);
        const states = await client`
            select number, state from revisions where resource_id = ${t.id} order by number`;
        expect([...states]).toEqual([
            { number: 1, state: 'published' },
            { number: 2, state: 'superseded' },
        ]);
        expect(second.unchanged).toBe(false);
    });

    it('uploads only the files of the book that changed', async () => {
        const t = await createFreeTranslation();
        await publishFiles(t, booksOf(t.id));
        bucket.log.length = 0;
        // Other words, in as many verses.
        const files = booksOf(t.id);
        files['EXO.usfm'] = encode(
            new TextDecoder()
                .decode(files['EXO.usfm'])
                .replace('\\v 1 ', '\\v 1 Now ')
        );
        await publishFiles(t, files);
        const folder = folderOf(t.id);
        expect(
            bucket.log
                .filter((l) => l.method === 'PUT' && l.path.startsWith(folder))
                .map((l) => l.path.slice(folder.length))
                .sort()
        ).toEqual([
            'EXO/1.json',
            'EXO/1.simple.json',
            'books.json',
            'complete.json',
            'complete.simple.json',
        ]);
    });

    it('clears the cache of the CDN', async () => {
        const t = await createFreeTranslation();
        await publishFiles(t, booksOf(t.id));
        const all = `${folderOf(t.id)}*`;
        const lists = '/api/available_*';
        expect(bucket.cacheControl.get(LIST)).toBe('public, max-age=300');
        expect(bucket.cacheControl.get(`${folderOf(t.id)}books.json`)).toBe(
            'public, max-age=300'
        );
        expect(
            bucket.cacheControl.get(`${folderOf(t.id)}GEN/1.json`)
        ).toBeNull();

        // Once the lists are there, and again once the files are gone.
        bucket.log.length = 0;
        const job = await expectOk(
            api<JobBody>(t.editor, 'POST', `${t.path}/unpublish`)
        );
        await finishJob(t.editor, job.id);
        const order = bucket.log
            .filter((l, i, log) => l.method !== log[i - 1]?.method)
            .map((l) => `${l.method} ${l.method === 'DELETE' ? '' : l.path}`);
        expect(order).toEqual([
            `PUT ${LIST}`,
            `CLEAR ${lists}`,
            'DELETE ',
            `CLEAR ${all}`,
        ]);
        expect(
            bucket.log.filter((l) => l.method === 'CLEAR').map((l) => l.path)
        ).toEqual([lists, all, all]);
    });

    it('publishes even if the cache can not be cleared', async () => {
        const t = await createFreeTranslation();
        const errors = vi.spyOn(console, 'error').mockReturnValue();
        bucket.cdnFailure = () =>
            new Response('<Code>AccessDenied</Code>', { status: 403 });
        try {
            await publishFiles(t, booksOf(t.id));
        } finally {
            bucket.cdnFailure = null;
        }
        expect(listedIds()).toContain(t.id);
        expect(errors).toHaveBeenCalledWith(
            'Could not clear the cache',
            [`${folderOf(t.id)}*`],
            expect.stringContaining('AccessDenied')
        );
        errors.mockRestore();
    });

    it('publishes a whole Bible', { timeout: 90_000 }, async () => {
        const t = await createFreeTranslation();
        await publishFiles(t, bsbFiles(t.id));
        const paths = bucket.paths(folderOf(t.id));
        const chapters = paths.filter((p) => /\/\d+\.json$/.test(p));
        expect(chapters).toHaveLength(1189);
        expect(paths.filter((p) => p.endsWith('.simple.json'))).toHaveLength(
            1190
        );
        const complete = bucket.json(`${folderOf(t.id)}complete.json`) as {
            books: { chapters: unknown[] }[];
        };
        expect(complete.books.flatMap((b) => b.chapters)).toHaveLength(1189);
    });

    it('refuses what is in the API already', async () => {
        const t = await createFreeTranslation();
        await publishFiles(t, booksOf(t.id));
        const again = await importFiles(t, {
            ...booksOf(t.id),
            // Not something that is published.
            'README.md': encode('Notes'),
        });
        expect(again.revision.unchanged).toBe(true);
        expect(
            await api(
                t.editor,
                'POST',
                `/v1/revisions/${again.revision.id}/publish`
            )
        ).toMatchObject({ status: 409, code: 'unchanged' });
    });

    it('lists all of ten translations that are published at once', async () => {
        const translations = await Promise.all(
            Array.from({ length: 10 }, async () => {
                const t = await createFreeTranslation();
                const { revision } = await importFiles(t, {
                    'metadata.json': metadataFile(t.id),
                    'GEN.usfm': usfm('GEN'),
                });
                return { ...t, revisionId: revision.id };
            })
        );
        await Promise.all(
            translations.map((t) => publish(t.editor, t.revisionId))
        );
        const ids = listedIds();
        expect(ids).toEqual(
            expect.arrayContaining(translations.map((t) => t.id))
        );
        expect(ids).toEqual([...ids].sort());
        expect(new Set(ids).size).toBe(ids.length);
    });

    it('refuses while another job is running', async () => {
        const t = await createFreeTranslation();
        const { revision } = await importFiles(t, booksOf(t.id));
        const jobId = await queuePublish(t, revision.id);
        for (const [method, path] of [
            ['POST', `/v1/revisions/${revision.id}/publish`],
            ['DELETE', t.path],
        ] as const) {
            expect(await api(t.editor, method, path)).toMatchObject({
                status: 409,
                code: 'job_in_progress',
                body: { error: { jobId } },
            });
        }
    });

    it('refuses revisions that have nothing to publish', async () => {
        const t = await createFreeTranslation();
        const open = await newRevision(t.editor, t.path);
        const failed = await importFiles(t, {
            'metadata.json': metadataFile(newTranslationId()),
            'GEN.usfm': usfm('GEN'),
        });
        expect(failed.revision.state).toBe('failed');
        for (const id of [open.id, failed.revision.id]) {
            expect(
                await api(t.editor, 'POST', `/v1/revisions/${id}/publish`)
            ).toMatchObject({ status: 409, code: 'not_publishable' });
        }
    });

    it('refuses what was imported before the ID changed', async () => {
        const t = await createFreeTranslation();
        const { revision } = await importFiles(t, booksOf(t.id));
        const id = `eng_${t.id.slice(4).split('').reverse().join('')}`;
        await expectOk(api(t.editor, 'PATCH', t.path, { id }));
        expect(
            await api(t.editor, 'POST', `/v1/revisions/${revision.id}/publish`)
        ).toMatchObject({ status: 409, code: 'not_publishable' });
    });

    it('needs the publish scope, and membership', async () => {
        const t = await createFreeTranslation();
        const { revision } = await importFiles(t, booksOf(t.id));
        const path = `/v1/revisions/${revision.id}/publish`;
        const { secret } = await createTestToken(t.editor, ['read', 'write']);
        expect((await api(secret, 'POST', path)).status).toBe(403);
        expect((await api(await createUser(), 'POST', path)).status).toBe(403);
    });
});

describe('unpublishing and deleting', () => {
    it('removes everything about the translation', async () => {
        const t = await createFreeTranslation();
        const revision = await publishFiles(t, booksOf(t.id));
        const job = await expectOk(
            api<JobBody>(t.editor, 'POST', `${t.path}/unpublish`)
        );
        await finishJob(t.editor, job.id);
        expect(bucket.paths(folderOf(t.id))).toEqual([]);
        for (const [path, { text }] of bucket.files) {
            expect({ path, found: text.includes(t.id) }).toEqual({
                path,
                found: false,
            });
        }
        expect(
            await api(t.editor, 'POST', `${t.path}/unpublish`)
        ).toMatchObject({ status: 409, code: 'not_published' });
        await publish(t.editor, revision.id);
        expect(listedIds()).toContain(t.id);
    });

    it('unpublishes before deleting, and an admin can undo it', async () => {
        const t = await createFreeTranslation();
        const revision = await publishFiles(t, booksOf(t.id));
        const admin = await createUser({ admin: true });

        const deleted = await api<JobBody>(t.editor, 'DELETE', t.path);
        expect(deleted.status).toBe(202);
        await waitForJob(deleted.body.id);
        expect(bucket.paths(folderOf(t.id))).toEqual([]);
        expect(listedIds()).not.toContain(t.id);
        expect((await api(admin, 'GET', t.path)).body).toMatchObject({
            status: 'deleted',
        });

        const restore = `${t.path}/restore`;
        expect((await api(t.editor, 'POST', restore)).status).toBeGreaterThan(
            400
        );
        expect(await api(admin, 'POST', restore)).toMatchObject({
            status: 200,
            body: { status: 'unpublished', deletedAt: null },
        });
        expect((await api(admin, 'POST', restore)).code).toBe('not_deleted');
        await publish(t.editor, revision.id);
        expect(listedIds()).toContain(t.id);
    });

    it('deletes the parsed files after 30 days, but not the sources', async () => {
        const t = await createFreeTranslation();
        const { revision } = await importFiles(t, booksOf(t.id));
        await expectOk(
            api(
                t.editor,
                'GET',
                `/preview/${revision.id}${folderOf(t.id)}books.json`
            )
        );
        await expectOk(api(t.editor, 'DELETE', t.path));
        const { db } = publishContext();
        const countParsed = async () => {
            const { objects } = await env.STAGING_BUCKET.list();
            return objects.filter(
                (o) => o.key.includes(t.id) || o.key.includes(revision.id)
            ).length;
        };
        const before = await countParsed();
        await cleanUpDeleted(db, env.STAGING_BUCKET);
        expect(await countParsed()).toBe(before);
        await client`update resources set deleted_at = now() - interval '31 days'
            where id = ${t.id}`;
        await cleanUpDeleted(db, env.STAGING_BUCKET);
        expect(before).toBeGreaterThan(0);
        expect(await countParsed()).toBe(0);

        const admin = await createUser({ admin: true });
        await expectOk(api(admin, 'POST', `${t.path}/restore`));
        expect(
            await api(t.editor, 'POST', `/v1/revisions/${revision.id}/publish`)
        ).toMatchObject({ code: 'not_publishable' });
        const next = await newRevision(t.editor, t.path, { fromVersion: 1 });
        const job = await submit(t.editor, next.id);
        await finishJob(t.editor, job.id);
        await publish(t.editor, next.id);
        expect(listedIds()).toContain(t.id);
    });

    it("can't purge the version that is in the API", async () => {
        const t = await createFreeTranslation();
        const first = await publishFiles(t, booksOf(t.id));
        const admin = await createUser({ admin: true });
        const purge = () =>
            api(admin, 'POST', `${t.path}/sources/1/purge`, { reason: 'x' });
        expect(await purge()).toMatchObject({ code: 'still_published' });
        await publishFiles(t, {
            ...booksOf(t.id),
            'GEN.usfm': usfm('GEN', 'New', t.id),
        });
        expect((await purge()).status).toBe(200);
        const { objects } = await env.STAGING_BUCKET.list({
            prefix: `builds/${first.id}/`,
        });
        expect(objects).toEqual([]);
        expect(
            await api(t.editor, 'POST', `/v1/revisions/${first.id}/publish`)
        ).toMatchObject({ code: 'not_publishable' });
    });
});

describe('approvals', () => {
    async function requestApproval() {
        const t = await createTranslation();
        const { revision } = await importFiles(t, booksOf(t.id), {
            message: 'Our first book',
        });
        const { approval, job } = await expectOk(
            api<PublishResult>(
                t.editor,
                'POST',
                `/v1/revisions/${revision.id}/publish`
            )
        );
        expect(job).toBeNull();
        if (!approval) {
            throw new Error('There is no request');
        }
        return {
            t,
            revision,
            approval,
            admin: await createUser({ admin: true }),
        };
    }

    it('publishes as soon as an admin approves, and only then', async () => {
        const { t, revision, approval, admin } = await requestApproval();
        expect(bucket.log.some((l) => l.path.includes(t.id))).toBe(false);
        const list = await expectOk(
            api<{ approvals: z.infer<typeof ApprovalRequestSchema>[] }>(
                admin,
                'GET',
                '/v1/approvals?limit=200'
            )
        );
        expect(list.approvals.find((a) => a.id === approval.id)).toEqual({
            ...approval,
            number: 1,
            message: 'Our first book',
        });
        const path = `/v1/approvals/${approval.id}/approve`;
        expect((await api(t.owner, 'POST', path)).status).toBe(403);
        expect((await api(await createUser(), 'POST', path)).status).toBe(403);

        const { job } = await expectOk(
            api<{ job: JobBody }>(admin, 'POST', path)
        );
        await finishJob(t.editor, job.id);
        expect(listedIds()).toContain(t.id);
        expect((await api(t.editor, 'GET', t.path)).body).toMatchObject({
            approvedBy: admin.userId,
            liveRevisionId: revision.id,
        });
        expect((await api(admin, 'POST', path)).code).toBe('approval_decided');

        // The next version needs none.
        await publishFiles(t, {
            ...booksOf(t.id),
            'GEN.usfm': usfm('GEN', 'New', t.id),
        });
    });

    it('can be rejected with a reason, and requested again', async () => {
        const { t, revision, approval, admin } = await requestApproval();
        expect(
            await api(admin, 'POST', `/v1/approvals/${approval.id}/reject`, {
                reason: 'The licence is unclear',
            })
        ).toMatchObject({
            status: 200,
            body: { state: 'rejected', reason: 'The licence is unclear' },
        });
        const again = await expectOk(
            api<PublishResult>(
                t.editor,
                'POST',
                `/v1/revisions/${revision.id}/publish`
            )
        );
        expect(again.approval?.id).not.toBe(approval.id);
        const rejected = await expectOk(
            api<{ approvals: ApprovalBody[] }>(
                t.editor,
                'GET',
                '/v1/approvals?state=rejected'
            )
        );
        expect(rejected.approvals.map((a) => a.id)).toEqual([approval.id]);
    });

    it('ends when another revision is requested, or the translation is deleted', async () => {
        const { t, approval, admin } = await requestApproval();
        const { revision } = await importFiles(t, {
            ...booksOf(t.id),
            'GEN.usfm': usfm('GEN', 'New', t.id),
        });
        const next = await expectOk(
            api<PublishResult>(
                t.editor,
                'POST',
                `/v1/revisions/${revision.id}/publish`
            )
        );
        await expectOk(api(t.editor, 'DELETE', t.path));
        for (const id of [approval.id, next.approval?.id ?? '']) {
            expect(
                await api(admin, 'POST', `/v1/approvals/${id}/approve`)
            ).toMatchObject({ status: 409, code: 'approval_decided' });
        }
    });

    it('can be revoked, which takes the translation out of the API', async () => {
        const { t, revision, approval, admin } = await requestApproval();
        const path = `/v1/approvals/${approval.id}`;
        const reason = 'The licence has changed';
        expect(
            await api(admin, 'POST', `${path}/revoke`, { reason })
        ).toMatchObject({ status: 409, code: 'not_approved' });
        const { job } = await expectOk(
            api<{ job: JobBody }>(admin, 'POST', `${path}/approve`)
        );
        // It would be approved again once the job is done.
        expect(
            await api(admin, 'POST', `${path}/revoke`, { reason })
        ).toMatchObject({ status: 409, code: 'job_in_progress' });
        await finishJob(t.editor, job.id);

        expect(
            (await api(t.owner, 'POST', `${path}/revoke`, { reason })).status
        ).toBe(403);
        const revoked = await expectOk(
            api<{ approval: ApprovalBody; job: JobBody | null }>(
                admin,
                'POST',
                `${path}/revoke`,
                { reason }
            )
        );
        expect(revoked.approval).toMatchObject({ state: 'revoked', reason });
        await finishJob(t.editor, revoked.job?.id ?? '');
        expect(listedIds()).not.toContain(t.id);
        expect((await api(t.editor, 'GET', t.path)).body).toMatchObject({
            status: 'unpublished',
            approvedAt: null,
            approvedBy: null,
        });
        expect(
            await api(admin, 'POST', `${path}/revoke`, { reason })
        ).toMatchObject({ status: 409, code: 'not_approved' });

        // It needs a new approval.
        const again = await expectOk(
            api<PublishResult>(
                t.editor,
                'POST',
                `/v1/revisions/${revision.id}/publish`
            )
        );
        expect(again).toMatchObject({
            job: null,
            approval: { state: 'pending' },
        });

        // People may link to its ID, so it stays locked even if it's deleted and restored.
        await expectOk(api(t.editor, 'DELETE', t.path));
        await expectOk(api(admin, 'POST', `${t.path}/restore`));
        expect(
            await api(t.editor, 'PATCH', t.path, { id: newTranslationId() })
        ).toMatchObject({ code: 'id_locked' });
    });

    it('is not needed when an admin publishes', async () => {
        const t = await createTranslation();
        const { revision } = await importFiles(t, booksOf(t.id));
        const admin = await createUser({ admin: true });
        await publish(admin, revision.id);
        expect((await api(admin, 'GET', t.path)).body).toMatchObject({
            approvedBy: admin.userId,
        });
    });
});

describe('when something goes wrong', () => {
    async function runUntilUpload(t: Translation, revisionId: string) {
        const jobId = await queuePublish(t, revisionId);
        const context = publishContext();
        const { bookIds } = await planPublish(context, jobId);
        for (const [i, id] of bookIds.entries()) {
            await buildBook(context, jobId, id, i);
        }
        await finishBuild(context, jobId);
        await claimFiles(context, jobId);
        await uploadFiles(context, jobId, bookIds[0] ?? '', 1);
        return { context, jobId };
    }

    it('deletes what a failed first publish left behind', async () => {
        const t = await createFreeTranslation();
        const { revision } = await importFiles(t, booksOf(t.id));
        const { context, jobId } = await runUntilUpload(t, revision.id);
        expect(bucket.paths(folderOf(t.id)).length).toBeGreaterThan(0);
        await abandonPublish(
            context,
            (target, run) => run(publishContext(target)),
            jobId
        );
        await SCHEDULES['23 * * * *']?.(env);
        expect(bucket.paths(folderOf(t.id))).toEqual([]);
        await publish(t.editor, revision.id);
        expect(Object.keys(treeOf(t.id))).toHaveLength(11);
    });

    it('compares every file again after a failed update', async () => {
        const t = await createFreeTranslation();
        const first = await publishFiles(t, booksOf(t.id));
        const before = treeOf(t.id);
        const { revision } = await importFiles(t, {
            ...booksOf(t.id),
            'GEN.usfm': usfm('GEN', 'New', t.id),
        });
        const { context, jobId } = await runUntilUpload(t, revision.id);
        await abandonPublish(
            context,
            (target, run) => run(publishContext(target)),
            jobId
        );
        expect(treeOf(t.id)).not.toEqual(before);
        // The API has the new Genesis in the old version. Publishing the old version repairs it.
        await publish(t.editor, first.id);
        expect(treeOf(t.id)).toEqual(before);
    });

    it('repairs merged files that something else has overwritten', async () => {
        const t = await createFreeTranslation();
        await publishFiles(t, booksOf(t.id));
        const before = bucket.files.get(LIST);
        bucket.files.set(LIST, { text: '{"translations":[]}', hash: '' });
        await SCHEDULES['23 * * * *']?.(env);
        expect(bucket.files.get(LIST)).toEqual(before);
    });
});

describe('comparing versions', () => {
    const files = (id: string, genesis: string, name = 'Test'): Files => ({
        'metadata.json': metadataFile(id, { name }),
        'GEN.usfm': encode(`\\id GEN\n\\h Genesis\n${genesis}`),
        'EXO.usfm': usfm('EXO', 'Names', id),
    });
    const FIRST = `\\c 1
\\s The Creation
\\p
\\v 1 In the beginning\\f + \\ft Or at first\\f* God created
\\v 2 The earth was empty\\f + \\ft Or void\\f* and dark
\\v 3 Let there be light
\\v 4 It was good
\\c 2
\\p
\\v 1 Thus
\\c 3
\\p
\\v 1 Now
`;
    const SECOND = `\\c 1
\\s The Beginning
\\p
\\v 1 In the beginning God\\f + \\ft Hebrew Elohim\\f* created
\\v 2 The earth was empty\\f + \\ft Or formless\\f* and dark
\\q1
\\v 3 Let there be light
\\p
\\v 5 The first day\\f + \\ft New\\f*
\\c 2
\\p
\\v 1 Thus
\\c 4
\\p
\\v 1 Adam
`;

    it('finds everything that is different from the version before it', async () => {
        const t = await createFreeTranslation();
        const first = await publishFiles(t, files(t.id, FIRST));
        const { revision: second } = await importFiles(
            t,
            files(t.id, SECOND, 'New name')
        );
        // One with errors can't be compared, so the next one is compared with the one before it.
        await importFiles(t, { 'metadata.json': metadataFile(t.id) });
        const { revision: last } = await importFiles(
            t,
            files(t.id, SECOND, 'New name')
        );
        const get = async <T>(id: string, path = '', query = '') =>
            await expectOk(
                api<T>(
                    t.editor,
                    'GET',
                    `/v1/revisions/${id}/diff${path}${query}`
                )
            );
        const previous = '?against=previous';
        expect(await get(second.id, '', previous)).toMatchObject({
            comparedWith: 'previous_revision',
            base: { revisionId: first.id, number: 1 },
            metadata: [{ field: 'name', before: 'Test', after: 'New name' }],
            books: [
                {
                    id: 'GEN',
                    name: 'Genesis',
                    change: 'changed',
                    chapters: { added: 1, changed: 1, removed: 1 },
                    // Verse 3 is poetry now. Only a footnote of verse 2 has changed, which isn't the verse itself.
                    verses: { added: 2, changed: 1, removed: 2 },
                },
            ],
        });
        const { fields, chapters } = await get<z.infer<typeof BookDiffSchema>>(
            second.id,
            '/GEN',
            previous
        );
        expect(fields).toEqual([]);
        expect(chapters.map((c) => [c.number, c.change])).toEqual([
            [1, 'changed'],
            [3, 'removed'],
            [4, 'added'],
        ]);
        expect(
            chapters[0]?.differences.map((d) => [
                d.type,
                d.verse,
                d.change,
                d.before,
                d.after,
            ])
        ).toEqual([
            ['heading', 1, 'changed', 'The Creation', 'The Beginning'],
            ['footnote', 1, 'changed', 'Or at first', 'Hebrew Elohim'],
            ['footnote', 2, 'changed', 'Or void', 'Or formless'],
            [
                'formatting',
                3,
                'changed',
                'Let there be light',
                'Let there be light',
            ],
            ['verse', 4, 'removed', 'It was good', null],
            ['verse', 5, 'added', null, 'The first day'],
            ['footnote', 5, 'added', null, 'New'],
        ]);

        expect(await get(second.id, '/EXO', previous)).toMatchObject({
            change: null,
            chapters: [],
        });
        expect(await get(last.id, '', previous)).toMatchObject({
            base: { revisionId: second.id, number: 2 },
            metadata: [],
            books: [],
        });
        expect(await get(last.id)).toMatchObject({
            comparedWith: 'live_revision',
            base: { revisionId: first.id },
        });
        expect(await get(first.id, '/GEN', previous)).toMatchObject({
            comparedWith: 'nothing',
            base: null,
            change: 'added',
            chapters: [],
        });

        const path = `/v1/revisions/${second.id}/diff`;
        expect((await api(t.editor, 'GET', `${path}/REV`)).status).toBe(404);
        const outsider = await createUser();
        expect((await api(outsider, 'GET', `${path}/GEN`)).status).toBe(403);
    });
});

describe('previews', () => {
    it('has every file that its links lead to', async () => {
        const t = await createFreeTranslation();
        const { revision } = await importFiles(t, booksOf(t.id));
        const root = `/preview/${revision.id}`;
        const queue = [`${root}${LIST}`];
        const seen = new Set(queue);
        for (const path of queue) {
            const response = await send(t.editor, 'GET', path);
            expect({ path, status: response.status }).toEqual({
                path,
                status: 200,
            });
            expect(response.headers.get('X-Content-Type-Options')).toBe(
                'nosniff'
            );
            const text = await response.text();
            for (const [, link = ''] of text.matchAll(/"(\/[^"]*\.json)"/g)) {
                expect(link.startsWith(`${root}/api/`)).toBe(true);
                if (!seen.has(link)) {
                    seen.add(link);
                    queue.push(link);
                }
            }
        }
        expect(seen.size).toBe(12);
        expect(bucket.log.some((l) => l.path.includes(t.id))).toBe(false);

        const missing = `${root}${folderOf(t.id)}NUM/1.json`;
        expect((await send(t.editor, 'GET', missing)).status).toBe(404);
        const books = `${root}${folderOf(t.id)}books.json`;
        expect((await send(null, 'GET', books)).status).toBe(401);
        expect((await send(await createUser(), 'GET', books)).status).toBe(403);
    });

    it('can be opened by apps on other websites with a link', async () => {
        const t = await createFreeTranslation();
        const { revision } = await importFiles(t, booksOf(t.id));
        const path = `/v1/revisions/${revision.id}/preview-link`;
        expect((await api(await createUser(), 'POST', path)).status).toBe(403);
        const { booksUrl, seedBibleUrl } = await expectOk(
            api<z.infer<typeof PreviewLinkSchema>>(t.editor, 'POST', path)
        );
        const seedBible = new URL(seedBibleUrl ?? '');
        expect(seedBible.origin).toBe('https://seedbible.org');
        expect(Object.fromEntries(seedBible.searchParams)).toEqual({
            translation: booksUrl,
            book: 'GEN',
            chapter: '1',
        });

        // Seed Bible reads the list of translations at the part of the address that is before /api/.
        const [root = ''] = new URL(booksUrl).pathname.split('/api/');
        const queue = [`${root}${LIST}`];
        const seen = new Set(queue);
        for (const path of queue) {
            const response = await send(null, 'GET', path);
            expect({ path, status: response.status }).toEqual({
                path,
                status: 200,
            });
            expect(response.headers.get('Access-Control-Allow-Origin')).toBe(
                '*'
            );
            const text = await response.text();
            expect(text).not.toContain(revision.id);
            for (const [, link = ''] of text.matchAll(/"(\/[^"]*\.json)"/g)) {
                expect(link.startsWith(`${root}/api/`)).toBe(true);
                if (!seen.has(link)) {
                    seen.add(link);
                    queue.push(link);
                }
            }
        }
        expect(seen.size).toBe(12);
        expect(seen).toContain(new URL(booksUrl).pathname);

        const wrong = `/preview/fubv_x${LIST}`;
        expect((await send(null, 'GET', wrong)).status).toBe(404);
        // It stops working once the person who made it is removed from the group.
        await expectOk(
            api(
                t.owner,
                'DELETE',
                `/v1/groups/${t.groupId}/members/${t.editor.userId}`
            )
        );
        expect(
            (await send(null, 'GET', new URL(booksUrl).pathname)).status
        ).toBe(403);
    });
});
