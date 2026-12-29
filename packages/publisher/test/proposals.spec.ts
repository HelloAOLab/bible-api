import { env } from 'cloudflare:workers';
import { eq, sql } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import type { z } from 'zod';
import type {
    AcceptedProposalSchema,
    ProposalDetailsSchema,
    ProposalSchema,
} from '../src/api-schemas.js';
import { proposals } from '../src/db/schema.js';
import { expireProposals } from '../src/maintenance/proposals.js';
import { listUploads } from '../src/storage/uploads.js';
import { callTool, connectMcp, expectTool } from './helpers/mcp.js';
import {
    api,
    createTestGroup,
    createTestResource,
    createTestToken,
    createUser,
    db,
    emails,
    send,
    useFakeServices,
    type TestUser,
} from './helpers/publisher.js';
import {
    createTranslation,
    encode,
    expectOk,
    importFiles,
    metadataFile,
    usfm,
    waitForJob,
    type RevisionDetails,
    type SourceDetails,
} from './helpers/sources.js';

useFakeServices();

type Proposal = z.infer<typeof ProposalSchema>;
type Details = z.infer<typeof ProposalDetailsSchema>;
type Accepted = z.infer<typeof AcceptedProposalSchema>;

const MESSAGE = { message: 'Read by me, and free for everybody' };
const GEN1 = 'audio/ann/GEN/1.mp3';
const TIMINGS = 'audio/ann/GEN/1.audioTimings.json';

/** A translation that everybody can see, with one version. */
async function createPublic(files = {}) {
    const { groupId, owner, editor } = await createTestGroup();
    const resource = await createTestResource(groupId, editor, {
        status: 'published',
    });
    const translation = { groupId, owner, editor, ...resource };
    const { revision } = await importFiles(translation, {
        'metadata.json': metadataFile(resource.id),
        'GEN.usfm': usfm('GEN'),
        ...files,
    });
    expect(revision.state).toBe('ready');
    return translation;
}

const start = (user: TestUser, path: string) =>
    expectOk(api<Proposal>(user, 'POST', `${path}/proposals`, MESSAGE));

const put = (user: TestUser, id: string, path: string, bytes: Uint8Array) =>
    api(
        user,
        'PUT',
        `/v1/proposals/${id}/files/${encodeURIComponent(path)}`,
        bytes
    );

const act = <T = Proposal>(
    user: TestUser,
    id: string,
    action: string,
    body?: object
) => api<T>(user, 'POST', `/v1/proposals/${id}/${action}`, body);

const get = (user: TestUser, id: string) =>
    api<Details>(user, 'GET', `/v1/proposals/${id}`);

const recording = () => encode(`ID3 ${crypto.randomUUID()}`);

/** A proposal with a recording and its timings, which the group can decide on. */
async function propose(user: TestUser, path: string) {
    const { id } = await start(user, path);
    const bytes = recording();
    await expectOk(put(user, id, GEN1, bytes));
    await expectOk(
        put(user, id, TIMINGS, encode(JSON.stringify({ verses: [0.5, 2] })))
    );
    return { bytes, ...(await expectOk(act(user, id, 'submit'))) };
}

const list = async (user: TestUser, query = '') =>
    (
        await expectOk(
            api<{ proposals: Proposal[] }>(user, 'GET', `/v1/proposals${query}`)
        )
    ).proposals.map((p) => p.id);

describe('proposing audio', () => {
    it('makes a new version of the translation of another group', async () => {
        const translation = await createPublic();
        const { editor, path, id } = translation;
        const reader = await createUser();
        const { bytes, ...proposal } = await propose(reader, path);
        expect(proposal).toMatchObject({
            state: 'submitted',
            resourceId: id,
            ...MESSAGE,
            summary: { readers: [{ reader: 'ann', chapters: 1, timings: 1 }] },
        });

        const details = await expectOk(get(editor, proposal.id));
        expect(details.files.map((f) => f.path)).toEqual([TIMINGS, GEN1]);
        expect(details.effect).toEqual({ fromVersion: 1, replaces: 0 });
        expect(details.proposal.proposer.email).toBeTruthy();
        const file = await send(
            editor,
            'GET',
            `/v1/proposals/${proposal.id}/files/${encodeURIComponent(GEN1)}`
        );
        expect(new Uint8Array(await file.arrayBuffer())).toEqual(bytes);

        const { job, proposal: accepted } = await expectOk(
            act<Accepted>(editor, proposal.id, 'accept')
        );
        expect(accepted.state).toBe('accepted');
        await waitForJob(job.id);
        const { revision, files } = await expectOk(
            api<RevisionDetails>(
                editor,
                'GET',
                `/v1/revisions/${accepted.revisionId}`
            )
        );
        expect(revision).toMatchObject({
            state: 'ready',
            number: 2,
            fromVersion: 1,
            message: `Proposed audio: ${MESSAGE.message}`,
            report: { audio: [{ reader: 'ann', chapters: 1, timings: 1 }] },
        });
        expect(files.map((f) => f.path).sort()).toEqual([
            'GEN.usfm',
            TIMINGS,
            GEN1,
            'metadata.json',
        ]);
        expect(await listUploads(env.STAGING_BUCKET, proposal.id)).toEqual(
            new Map()
        );
        // The person who made it still can't see the version.
        expect(
            (await api(reader, 'GET', `/v1/revisions/${revision.id}`)).status
        ).toBe(403);
        expect((await act(editor, proposal.id, 'accept')).status).toBe(409);
    });

    it('says how many files it replaces, and starts from the newest good version', async () => {
        const translation = await createPublic({ [GEN1]: recording() });
        const failed = await importFiles(
            translation,
            { 'GEN.usfm': encode('nothing') },
            { fromVersion: 1 }
        );
        expect(failed.revision.state).toBe('failed');
        const proposal = await propose(await createUser(), translation.path);
        expect(
            (await expectOk(get(translation.editor, proposal.id))).effect
        ).toEqual({ fromVersion: 1, replaces: 1 });
        const { job } = await expectOk(
            act<Accepted>(translation.editor, proposal.id, 'accept')
        );
        await waitForJob(job.id);
        const { files } = await expectOk(
            api<SourceDetails>(
                translation.editor,
                'GET',
                `${translation.path}/sources/3`
            )
        );
        expect(files.find((f) => f.path === GEN1)?.size).toBe(
            proposal.bytes.byteLength
        );
    });

    it('tells the group and the person who made it by email', async () => {
        const { owner, editor, path, id } = await createPublic();
        const reader = await createUser();
        const about = () =>
            emails.filter((e) => JSON.stringify(e).includes(id));
        const proposal = await propose(reader, path);
        expect(about()).toHaveLength(2);
        expect(JSON.stringify(about())).toContain(`/proposals/${proposal.id}`);
        // Anyone could write anything in it.
        expect(JSON.stringify(about())).not.toContain(MESSAGE.message);
        const rejected = await expectOk(
            act(owner, proposal.id, 'reject', { reason: 'Too much noise' })
        );
        expect(rejected).toMatchObject({
            state: 'rejected',
            reason: 'Too much noise',
        });
        expect(JSON.stringify(about().at(-1))).toContain('Too much noise');
        const { files, proposal: seen } = await expectOk(
            get(reader, proposal.id)
        );
        expect(files).toEqual([]);
        expect(seen.reason).toBe('Too much noise');
        expect((await listUploads(env.STAGING_BUCKET, proposal.id)).size).toBe(
            0
        );
        expect((await act(editor, proposal.id, 'accept')).body).toMatchObject({
            error: { code: 'proposal_decided' },
        });
    });

    it('shows proposals only to the person who made it, the group and admins', async () => {
        const { editor, path } = await createPublic();
        const [reader, other, admin] = await Promise.all([
            createUser(),
            createUser(),
            createUser({ admin: true }),
        ]);
        const { id } = await start(reader, path);
        // Nobody else can see what isn't finished.
        for (const user of [other, editor, admin]) {
            expect((await get(user, id)).status).toBe(404);
            expect(await list(user)).not.toContain(id);
        }
        await expectOk(put(reader, id, GEN1, recording()));
        await expectOk(act(reader, id, 'submit'));
        for (const user of [reader, editor, admin]) {
            expect((await get(user, id)).status).toBe(200);
        }
        expect((await get(reader, id)).body.effect).toBeNull();
        expect(await list(reader)).toEqual([id]);
        expect(await list(reader, '?role=reviewer')).toEqual([]);
        expect(await list(editor, '?state=submitted')).toEqual([id]);
        expect(await list(editor, '?role=proposer')).toEqual([]);
        expect(await list(editor, '?state=accepted')).toEqual([]);
        expect((await get(other, id)).status).toBe(404);
        expect(
            (
                await send(
                    other,
                    'GET',
                    `/v1/proposals/${id}/files/${encodeURIComponent(GEN1)}`
                )
            ).status
        ).toBe(404);
        expect(await list(other)).toEqual([]);

        // Only the group decides, and only the person who made it can take it back.
        expect((await act(reader, id, 'accept')).status).toBe(403);
        expect((await act(reader, id, 'reject', { reason: 'No' })).status).toBe(
            403
        );
        expect((await act(other, id, 'accept')).status).toBe(404);
        expect((await act(editor, id, 'withdraw')).status).toBe(403);
        expect((await put(reader, id, GEN1, recording())).body).toMatchObject({
            error: { code: 'proposal_not_open' },
        });
        expect((await expectOk(act(reader, id, 'withdraw'))).state).toBe(
            'withdrawn'
        );
        expect((await act(editor, id, 'accept')).status).toBe(409);
    });

    it("isn't possible for what the person can't see, or what can't have audio here", async () => {
        const user = await createUser();
        const draft = await createTranslation();
        const hidden = await api(
            user,
            'POST',
            `${draft.path}/proposals`,
            MESSAGE
        );
        expect(hidden.status).toBe((await api(user, 'GET', draft.path)).status);
        expect(hidden.status).toBeGreaterThanOrEqual(403);
        const { groupId, editor } = await createTestGroup();
        const cases = [
            [{ kind: 'commentary' }, 'unsupported_kind'],
            [{ kind: 'dataset' }, 'unsupported_kind'],
            [{ origin: 'cli' }, 'cli_managed'],
        ] as const;
        for (const [values, code] of cases) {
            const { path } = await createTestResource(groupId, editor, {
                status: 'published',
                ...values,
            });
            expect(
                (await api(user, 'POST', `${path}/proposals`, MESSAGE)).body
            ).toMatchObject({ error: { code } });
        }
    });

    it('only takes audio, and all of it has to be there', async () => {
        const { path } = await createPublic();
        const user = await createUser();
        const { id } = await start(user, path);
        for (const wrong of [
            'metadata.json',
            'GEN.usfm',
            'GEN.mp3',
            'audio/all.json',
            'audio/Ann/GEN/1.mp3',
        ]) {
            expect(
                (await put(user, id, wrong, recording())).body,
                wrong
            ).toMatchObject({ error: { code: 'invalid_path' } });
        }
        expect((await act(user, id, 'submit')).body).toMatchObject({
            error: { code: 'no_files' },
        });
        const urls = await act<{ uploads: { url: string }[] }>(
            user,
            id,
            'upload-urls',
            { files: [{ path: GEN1, size: 20 }] }
        );
        expect(urls.body.uploads[0]?.url).toContain(`uploads/${id}/`);
        expect((await act(user, id, 'submit')).body).toMatchObject({
            error: { code: 'upload_missing' },
        });
        // What replaces a file, or is removed, doesn't stay behind.
        await expectOk(put(user, id, GEN1, recording()));
        await expectOk(put(user, id, GEN1, recording()));
        expect((await listUploads(env.STAGING_BUCKET, id)).size).toBe(1);
        const remove = () =>
            api(
                user,
                'DELETE',
                `/v1/proposals/${id}/files/${encodeURIComponent('audio/ann/')}`
            );
        expect((await remove()).status).toBe(204);
        expect((await remove()).status).toBe(404);
        expect((await listUploads(env.STAGING_BUCKET, id)).size).toBe(0);
        expect(
            (
                await act(user, id, 'upload-urls', {
                    files: Array.from({ length: 60 }, (_, i) => ({
                        path: `audio/ann/PSA/${i + 1}.mp3`,
                        size: 100 * 1024 * 1024,
                    })),
                })
            ).body
        ).toMatchObject({ error: { code: 'limit_exceeded' } });
        expect((await expectOk(get(user, id))).files).toEqual([]);
    });

    it('is limited to a few at a time', async () => {
        const { path } = await createPublic();
        const user = await createUser();
        // They are waited for one after the other, but some come at the same time.
        const results = await Promise.all(
            Array.from({ length: 5 }, () =>
                api<Proposal>(user, 'POST', `${path}/proposals`, MESSAGE)
            )
        );
        const made = results.filter((r) => r.status === 201);
        expect(made).toHaveLength(3);
        expect(results.find((r) => r.status !== 201)?.body).toMatchObject({
            error: { code: 'limit_exceeded' },
        });
        await expectOk(act(user, made[0]?.body.id ?? '', 'withdraw'));
        await start(user, path);
    });

    it('ends after 60 days, when the uploads are deleted', async () => {
        const { path, editor } = await createPublic();
        const user = await createUser();
        const old = await propose(user, path);
        const recent = await propose(user, path);
        const age = (id: string, days: number) =>
            db
                .update(proposals)
                .set({
                    createdAt: sql`now() - make_interval(days => ${days}::int)`,
                })
                .where(eq(proposals.id, id as never));
        await age(old.id, 61);
        await age(recent.id, 59);
        await expireProposals(db, env.STAGING_BUCKET);
        const { proposal, files } = await expectOk(get(editor, old.id));
        expect(proposal.state).toBe('expired');
        expect(files).toEqual([]);
        expect((await listUploads(env.STAGING_BUCKET, old.id)).size).toBe(0);
        expect((await expectOk(get(editor, recent.id))).files).toHaveLength(2);
    });

    it('works with an agent', async () => {
        const { editor, path, id, groupId } = await createPublic();
        const user = await createUser();
        const connect = async (
            who: TestUser,
            values?: Parameters<typeof createTestToken>[2]
        ) =>
            await connectMcp(
                (await createTestToken(who, ['read', 'write'], values)).secret
            );
        const client = await connect(user);
        const proposal = await expectTool<Proposal>(client, 'propose_audio', {
            id,
            ...MESSAGE,
        });
        const key = { proposalId: proposal.id };
        await expectTool(client, 'get_proposal_upload_urls', {
            ...key,
            files: [{ path: TIMINGS, size: 5 }],
        });
        await expectOk(
            put(user, proposal.id, TIMINGS, encode('{"verses":[1,2]}'))
        );
        await expectTool(client, 'submit_proposal', key);

        const reviewer = await connect(editor, { groupIds: [groupId] });
        const { proposals: waiting } = await expectTool<{
            proposals: Proposal[];
        }>(reviewer, 'list_proposals', { state: 'submitted' });
        expect(waiting.map((p) => p.id)).toEqual([proposal.id]);
        const { effect } = await expectTool<Details>(
            reviewer,
            'get_proposal',
            key
        );
        expect(effect?.fromVersion).toBe(1);
        const { job } = await expectTool<Accepted>(
            reviewer,
            'accept_proposal',
            key
        );
        await waitForJob(job.id);

        const second = await propose(user, path);
        await expectTool(reviewer, 'reject_proposal', {
            proposalId: second.id,
            reason: 'Twice',
        });
        expect(
            JSON.stringify(
                await callTool(client, 'withdraw_proposal', {
                    proposalId: second.id,
                })
            )
        ).toContain('proposal_decided');
    });
});
