import { env } from 'cloudflare:workers';
import { introspectWorkflow } from 'cloudflare:test';
import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import type {
    ConnectedResourceSchema,
    ProviderSchema,
    UpstreamDetailsSchema,
    UpstreamSchema,
    UpstreamTranslationSchema,
} from '../src/api-schemas.js';
import { jobs, resourceUpstreams, revisions } from '../src/db/schema.js';
import {
    createDrafts,
    listDue,
    pullUpstream,
    refreshCatalog,
    settleUpstreams,
} from '../src/upstreams/update.js';
import type { UpstreamProvider } from '../src/upstreams/types.js';
import { withUpdateContext } from '../src/workflows/update-upstreams.js';
import {
    api,
    bucket,
    client,
    createUser,
    db,
    fakes,
    newTranslationId,
    useFakeServices,
    type TestUser,
} from './helpers/publisher.js';
import {
    createFreeTranslation,
    folderOf,
    publish,
    publishFiles,
    type Translation,
} from './helpers/publishing.js';
import {
    createTranslation,
    encode,
    expectOk,
    importFiles,
    metadataFile,
    metadataFor,
    usfm,
    waitForJob,
    zip,
    type Files,
    type RevisionDetails,
} from './helpers/sources.js';

useFakeServices();

type Upstream = z.infer<typeof UpstreamSchema>;
type Details = z.infer<typeof UpstreamDetailsSchema>;
const EBIBLE = 'https://ebible.org/Scriptures';

/** A translation at eBible. Its ID in the API is the one of the resource. */
interface AtEBible {
    sourceId: string;
    id: string;
    files: Files;
    page?: string;
    title?: string;
    redistributable?: string;
}
const ebible = new Map<string, AtEBible>();

/** Makes eBible have this now. */
async function putAtEBible(translation: AtEBible) {
    const { sourceId, files, page = '<p>No license</p>' } = translation;
    ebible.set(sourceId, translation);
    const archive = await zip({ ...files, 'copr.htm': encode('<p>') });
    fakes.websites.set(
        `${EBIBLE}/${sourceId}_usfm.zip`,
        () => new Response(archive)
    );
    fakes.websites.set(
        `${EBIBLE}/details.php?id=${sourceId}`,
        () => new Response(page)
    );
}

const listAtEBible = () =>
    [
        'languageCode,translationId,title,shortTitle,Redistributable,Copyright,FCBHID,textDirection,UpdateDate',
        ...[...ebible.values()].map((t) => {
            const [language, code] = t.id.split('_');
            // The date changes with everything else.
            const version = Object.values(t.files)
                .map((bytes) => bytes.byteLength)
                .join('-');
            return `${language},${t.sourceId},${t.title ?? 'Test'},Test,${t.redistributable ?? 'True'},,XXX${code},ltr,${version}${t.page?.length ?? 0}${revision}`;
        }),
    ].join('\n');
let revision = 0;

beforeEach(async () => {
    // Every test has its own lists. Other spec files use the same tables at the same time.
    await client`delete from resource_upstreams where source_id not like 'audit-%'`;
    await client`delete from upstream_translations where source_id not like 'audit-%'`;
    await client`delete from upstream_providers where provider <> 'bsb'`;
    ebible.clear();
    fakes.websites.clear();
    revision += 1;
    fakes.websites.set(
        `${EBIBLE}/translations.csv`,
        () => new Response(listAtEBible())
    );
});

const refresh = (provider: UpstreamProvider = 'ebible') =>
    withUpdateContext(env, ({ db }) => refreshCatalog(db, provider));
const settle = () => withUpdateContext(env, (c) => settleUpstreams(c));
const keyOf = ({ id }: { id: string }) =>
    ({ kind: 'translation', id: id as never }) as const;

const getUpstream = async (user: TestUser, { path }: { path: string }) =>
    (await expectOk(api<Details>(user, 'GET', `${path}/upstream`))).upstream;

/** Connects without starting the workflow, because the tests run its steps themselves. */
async function connect(
    { editor, path, id }: Translation,
    sourceId: string,
    mode: 'review' | 'publish' | 'off'
) {
    await using workflow = await introspectWorkflow(env.UPDATE_WORKFLOW);
    await workflow.modifyAll(async (m) => {
        await m.disableSleeps();
        await m.mockStepResult({ name: 'pull' }, null);
    });
    const { status, body, code } = await api<Upstream>(
        editor,
        'PUT',
        `${path}/upstream`,
        { provider: 'ebible', sourceId, mode }
    );
    if (status !== 200) {
        throw new Error(`${id}: ${code ?? status}`);
    }
    return body;
}

/** What happens in a night, and in the minutes after it. */
async function night(t: Translation) {
    await refresh();
    const due = await withUpdateContext(env, ({ db }) => listDue(db, 100));
    const isDue = due.some((k) => k.id === t.id);
    if (isDue) {
        await withUpdateContext(env, (c) => pullUpstream(c, keyOf(t)));
    }
    await finishUpdate(t);
    return isDue;
}

async function finishUpdate(t: Translation) {
    for (;;) {
        const active = await db
            .select({ id: jobs.id })
            .from(jobs)
            .where(eq(jobs.resourceId, keyOf(t).id));
        await Promise.all(active.map((j) => waitForJob(j.id)));
        await settle();
        const [row] = await db
            .select({ state: resourceUpstreams.state })
            .from(resourceUpstreams)
            .where(eq(resourceUpstreams.resourceId, keyOf(t).id));
        if (row?.state !== 'importing' && row?.state !== 'publishing') {
            return;
        }
    }
}

const liveVerse = (id: string, book = 'GEN') =>
    JSON.stringify(bucket.json(`${folderOf(id)}${book}/1.json`));
const versionsOf = async (t: Translation) =>
    await db
        .select()
        .from(revisions)
        .where(eq(revisions.resourceId, keyOf(t).id))
        .orderBy(revisions.number);

/** A published translation that is connected with eBible, and has what eBible has. */
async function createConnected(mode: 'review' | 'publish') {
    const t = await createFreeTranslation();
    const files = {
        'GEN.usfm': usfm('GEN', 'In the beginning', t.id),
        'EXO.usfm': usfm('EXO', 'These are the names', t.id),
    };
    const sourceId = `src${crypto.randomUUID().slice(0, 8)}`;
    // The CLI's sources have been converted, so the files are others with the same text.
    await publishFiles(t, {
        'metadata.json': metadataFile(t.id),
        'old/GEN.usfm': files['GEN.usfm'],
        'old/EXO.usfm': files['EXO.usfm'],
    });
    await putAtEBible({ sourceId, id: t.id, files });
    await refresh();
    await connect(t, sourceId, mode);
    await night(t);
    const upstream = await getUpstream(t.editor, t);
    expect(upstream).toMatchObject({ state: 'idle', error: null });
    return { t, sourceId, files };
}

describe('updating', () => {
    it('only downloads the original files if the text is the same', async () => {
        const { t } = await createConnected('publish');
        const [first, second, ...rest] = await versionsOf(t);
        expect(rest).toEqual([]);
        expect(first?.state).toBe('published');
        expect(second).toMatchObject({ unchanged: true, fromVersion: 1 });
        expect(second?.message).toBe('Update from eBible.org');
        // Then there is nothing to do.
        expect(await night(t)).toBe(false);
    });

    it('publishes small changes, and says who did it', async () => {
        const { t, sourceId, files } = await createConnected('publish');
        await putAtEBible({
            sourceId,
            id: t.id,
            files: {
                ...files,
                'GEN.usfm': usfm('GEN', 'Corrected text', t.id),
            },
        });
        expect(await night(t)).toBe(true);
        expect(await getUpstream(t.editor, t)).toMatchObject({
            state: 'idle',
            pendingRevisionId: null,
        });
        expect(liveVerse(t.id)).toContain('Corrected text');
        expect(liveVerse(t.id, 'EXO')).toContain('These are the names');
        const [entry] = await client`select via, client_name, actor_user_id
            from audit_log where target = ${`translation/${t.id}`} and action = 'resource.publish'
            order by id desc limit 1`;
        expect(entry).toEqual({
            via: 'system',
            client_name: 'Automatic updates',
            actor_user_id: t.editor.userId,
        });
    });

    it('waits for someone in review mode, and notices when it is published', async () => {
        const { t, sourceId, files } = await createConnected('review');
        await putAtEBible({
            sourceId,
            id: t.id,
            files: {
                ...files,
                'GEN.usfm': usfm('GEN', 'Corrected text', t.id),
            },
        });
        await night(t);
        const upstream = await getUpstream(t.editor, t);
        expect(upstream).toMatchObject({ state: 'waiting', reasons: [] });
        expect(liveVerse(t.id)).toContain('In the beginning');

        // Nothing happens again until the source changes.
        expect(await night(t)).toBe(false);
        await publish(t.editor, upstream?.pendingRevisionId ?? '');
        await settle();
        expect(await getUpstream(t.editor, t)).toMatchObject({
            state: 'idle',
            pendingRevisionId: null,
        });
        expect(liveVerse(t.id)).toContain('Corrected text');
    });

    it('publishes what has been waiting once that is allowed', async () => {
        const { t, sourceId, files } = await createConnected('review');
        await putAtEBible({
            sourceId,
            id: t.id,
            files: {
                ...files,
                'GEN.usfm': usfm('GEN', 'Corrected text', t.id),
            },
        });
        await night(t);
        await connect(t, sourceId, 'publish');
        await finishUpdate(t);
        expect(liveVerse(t.id)).toContain('Corrected text');
    });

    it('keeps what was changed here, and asks', async () => {
        const { t, sourceId, files } = await createConnected('publish');
        const mine = usfm('EXO', 'Changed here', t.id);
        const { revision } = await importFiles(
            t,
            { 'EXO.usfm': mine },
            { fromVersion: 2 }
        );
        await publish(t.editor, revision.id);
        await putAtEBible({
            sourceId,
            id: t.id,
            files: {
                ...files,
                'GEN.usfm': usfm('GEN', 'Corrected text', t.id),
            },
        });
        await night(t);
        const upstream = await getUpstream(t.editor, t);
        expect(upstream).toMatchObject({
            state: 'waiting',
            reasons: ['edited'],
        });
        await publish(t.editor, upstream?.pendingRevisionId ?? '');
        expect(liveVerse(t.id)).toContain('Corrected text');
        expect(liveVerse(t.id, 'EXO')).toContain('Changed here');

        // It still counts as a change the next time.
        await settle();
        await putAtEBible({
            sourceId,
            id: t.id,
            files: { ...files, 'EXO.usfm': usfm('EXO', 'Both', t.id) },
        });
        await night(t);
        expect((await getUpstream(t.editor, t))?.reasons).toContain('conflict');
        expect(liveVerse(t.id, 'EXO')).toContain('Changed here');
    });

    it('keeps the audio, and does not ask because of it', async () => {
        const { t, sourceId, files } = await createConnected('publish');
        const { revision } = await importFiles(
            t,
            { 'audio/ann/EXO/1.mp3': encode(`ID3${t.id}`) },
            { fromVersion: 2 }
        );
        await publish(t.editor, revision.id);
        await putAtEBible({
            sourceId,
            id: t.id,
            files: {
                ...files,
                'GEN.usfm': usfm('GEN', 'Corrected text', t.id),
            },
        });
        await night(t);
        expect(await getUpstream(t.editor, t)).toMatchObject({
            state: 'idle',
            pendingRevisionId: null,
        });
        expect(liveVerse(t.id)).toContain('Corrected text');
        expect(bucket.paths(`/api/${t.id}/EXO/`)).toContain(
            `/api/${t.id}/EXO/1.ann.mp3`
        );
    });

    it('does not bring back what was rolled back', async () => {
        const { t, sourceId, files } = await createConnected('publish');
        const [first] = await versionsOf(t);
        const next = { ...files, 'GEN.usfm': usfm('GEN', 'A mistake', t.id) };
        await putAtEBible({ sourceId, id: t.id, files: next });
        await night(t);
        expect(liveVerse(t.id)).toContain('A mistake');
        await publish(t.editor, first?.id ?? '');
        await putAtEBible({
            sourceId,
            id: t.id,
            files: { ...next, 'LEV.usfm': usfm('LEV', 'New', t.id) },
        });
        await night(t);
        // The files of the first version have other paths, so they can't be combined. A person has to decide.
        const upstream = await getUpstream(t.editor, t);
        expect(upstream?.state).toBe('waiting');
        expect(upstream?.reasons).toContain('conflict');
        expect(liveVerse(t.id)).toContain('In the beginning');
    });

    it('makes the update again if something else was published meanwhile', async () => {
        const { t, sourceId, files } = await createConnected('review');
        await putAtEBible({
            sourceId,
            id: t.id,
            files: {
                ...files,
                'GEN.usfm': usfm('GEN', 'Corrected text', t.id),
            },
        });
        await night(t);
        const { revision } = await importFiles(
            t,
            { 'EXO.usfm': usfm('EXO', 'Changed here', t.id) },
            { fromVersion: 2 }
        );
        await publish(t.editor, revision.id);
        await settle();
        expect((await getUpstream(t.editor, t))?.pendingRevisionId).toBeNull();
        expect(await night(t)).toBe(true);
        const upstream = await getUpstream(t.editor, t);
        await publish(t.editor, upstream?.pendingRevisionId ?? '');
        expect(liveVerse(t.id)).toContain('Corrected text');
        expect(liveVerse(t.id, 'EXO')).toContain('Changed here');
    });

    it('holds back missing books and new licenses', async () => {
        const { t, sourceId, files } = await createConnected('publish');
        await putAtEBible({
            sourceId,
            id: t.id,
            files: { 'GEN.usfm': files['GEN.usfm'] },
            page: '<a href="https://creativecommons.org/licenses/by-nc/4.0/">',
        });
        await night(t);
        expect(await getUpstream(t.editor, t)).toMatchObject({
            state: 'waiting',
            reasons: ['license', 'removed'],
        });
        expect(liveVerse(t.id, 'EXO')).toContain('These are the names');
    });

    it('says what is wrong with an update, and tries again after the next change', async () => {
        const { t, sourceId, files } = await createConnected('publish');
        const broken = { ...files, 'GEN.usfm': encode('no book') };
        await putAtEBible({ sourceId, id: t.id, files: broken });
        await night(t);
        const failed = await getUpstream(t.editor, t);
        expect(failed?.state).toBe('failed');
        expect(failed?.error).toContain('The update has errors');
        expect(await night(t)).toBe(false);

        await putAtEBible({
            sourceId,
            id: t.id,
            files: { ...files, 'GEN.usfm': usfm('GEN', 'Repaired', t.id) },
        });
        await night(t);
        expect(await getUpstream(t.editor, t)).toMatchObject({
            state: 'idle',
            error: null,
        });
        expect(liveVerse(t.id)).toContain('Repaired');
    });

    it('stops once the person who connected it is not in the group any more', async () => {
        const { t, sourceId, files } = await createConnected('publish');
        await client`delete from group_members where user_id = ${t.editor.userId}`;
        await putAtEBible({
            sourceId,
            id: t.id,
            files: { ...files, 'GEN.usfm': usfm('GEN', 'Corrected', t.id) },
        });
        await refresh();
        await expect(
            withUpdateContext(env, (c) => pullUpstream(c, keyOf(t)))
        ).rejects.toThrow("don't have permission");
        expect(liveVerse(t.id)).toContain('In the beginning');
    });

    it('never approves anything by itself', async () => {
        const { t, sourceId, files } = await createConnected('review');
        const admin = await createUser({ admin: true });
        await client`update groups set requires_approval = true where id = ${t.groupId}`;
        await client`update resources set approved_targets = '{}' where id = ${t.id}`;
        await putAtEBible({
            sourceId,
            id: t.id,
            files: { ...files, 'GEN.usfm': usfm('GEN', 'Corrected', t.id) },
        });
        await connect({ ...t, editor: admin }, sourceId, 'publish');
        await night(t);
        expect(await getUpstream(admin, t)).toMatchObject({
            state: 'waiting',
            reasons: ['approval'],
        });
        expect(liveVerse(t.id)).toContain('In the beginning');
    });

    it('goes on after a crash without a second revision', async () => {
        const { t, sourceId, files } = await createConnected('review');
        await putAtEBible({
            sourceId,
            id: t.id,
            files: { ...files, 'GEN.usfm': usfm('GEN', 'Corrected', t.id) },
        });
        await refresh();
        // The user is importing something themselves right now.
        const { revision } = await importFiles(t, {
            'metadata.json': metadataFile(t.id),
            ...files,
        });
        const [job] = await db
            .select()
            .from(jobs)
            .where(eq(jobs.revisionId, revision.id as never));
        await client`update jobs set state = 'running' where id = ${job?.id ?? ''}`;
        const pull = () =>
            withUpdateContext(env, (c) => pullUpstream(c, keyOf(t)));
        await expect(pull()).rejects.toThrow();
        await client`update jobs set state = 'succeeded' where id = ${job?.id ?? ''}`;
        const before = (await versionsOf(t)).length;
        await pull();
        expect((await versionsOf(t)).length).toBe(before);
        await finishUpdate(t);
        expect((await getUpstream(t.editor, t))?.state).toBe('waiting');
    });
});

describe('dismissing', () => {
    it('offers the update again with the next change, or when asked', async () => {
        const { t, sourceId, files } = await createConnected('review');
        const next = { ...files, 'GEN.usfm': usfm('GEN', 'Corrected', t.id) };
        await putAtEBible({ sourceId, id: t.id, files: next });
        await night(t);
        const call = (method: string, what = '') =>
            api(t.editor, method, `${t.path}/upstream${what}`);
        expect((await call('POST', '/dismiss')).status).toBe(204);
        expect(await night(t)).toBe(false);
        expect((await getUpstream(t.editor, t))?.pendingRevisionId).toBeNull();

        await using workflow = await introspectWorkflow(env.UPDATE_WORKFLOW);
        expect((await call('POST', '/check')).status).toBe(202);
        const [instance] = await workflow.get();
        await instance?.waitForStatus('complete');
        await finishUpdate(t);
        expect((await getUpstream(t.editor, t))?.state).toBe('waiting');

        expect((await call('DELETE')).status).toBe(204);
        expect(await getUpstream(t.editor, t)).toBeNull();
        expect((await call('DELETE')).code).toBe('not_found');
    });
});

describe('lists', () => {
    it('is not fooled by a broken list, and notices what is gone', async () => {
        const { t, sourceId } = await createConnected('review');
        for (let i = 0; i < 9; i++) {
            await putAtEBible({
                sourceId: `more${i}`,
                id: newTranslationId(),
                files: {},
            });
        }
        await refresh();
        const all = [...ebible];
        ebible.clear();
        await expect(refresh()).rejects.toThrow('the list has only 0');
        all.filter(([id]) => id !== sourceId).forEach(([id, t]) =>
            ebible.set(id, t)
        );
        await refresh();
        expect((await getUpstream(t.editor, t))?.goneAt).not.toBeNull();
        expect(await night(t)).toBe(false);
    });

    it('can be searched, and says what is missing', async () => {
        const { t, sourceId } = await createConnected('review');
        const id = newTranslationId();
        await putAtEBible({ sourceId: 'another', id, files: {} });
        await refresh();
        const search = async (query: string) =>
            await expectOk(
                api<{
                    translations: z.infer<typeof UpstreamTranslationSchema>[];
                    next: string | null;
                }>(t.editor, 'GET', `/v1/upstreams/translations?${query}`)
            );
        expect((await search('')).translations).toHaveLength(2);
        expect((await search('missing=true')).translations).toMatchObject([
            { sourceId: 'another', translationId: id },
        ]);
        expect((await search(`q=${sourceId}`)).translations).toHaveLength(1);
        const { next } = await search('limit=1');
        expect(
            (await search(`limit=1&cursor=${encodeURIComponent(next ?? '')}`))
                .next
        ).toBeNull();

        const list = await expectOk(
            api<{ upstreams: z.infer<typeof ConnectedResourceSchema>[] }>(
                t.editor,
                'GET',
                '/v1/upstreams?state=idle'
            )
        );
        expect(list.upstreams).toMatchObject([{ id: t.id, sourceId }]);
        const stranger = await createUser();
        expect((await api(stranger, 'GET', '/v1/upstreams')).body).toEqual({
            upstreams: [],
            next: null,
        });
        expect((await api(stranger, 'GET', `${t.path}/upstream`)).code).toBe(
            'forbidden'
        );
    });

    it('has the translations of fetch.bible and the BSB', async () => {
        const t = await createFreeTranslation();
        const collection =
            'https://raw.githubusercontent.com/gracious-tech/fetch_collection/main/bibles';
        const id = t.id.replace('_', '_x').slice(0, 12);
        const copyright = {
            attribution: 'Someone',
            attribution_url: 'https://example.org',
            licenses: [{ license: 'cc-by-sa', url: 'https://example.org/l' }],
        };
        const name = {
            local: 'Lokal',
            local_abbrev: 'LO',
            english: 'English',
            english_abbrev: 'EN',
        };
        const item = {
            name,
            year: 2000,
            books_ot: ['gen'],
            books_nt: [],
            direction: 'ltr',
            copyright,
        };
        fakes.websites.set('https://v1.fetch.bible/manifest.json', () =>
            Response.json({
                bibles: { [id]: item, gone_x: item },
                books_ordered: [],
            })
        );
        fakes.websites.set(`${collection}/${id}/meta.json`, () =>
            Response.json({
                name,
                copyright,
                ids: {},
                source: { format: 'usfm' },
            })
        );
        fakes.websites.set(
            `${collection}/gone_x/meta.json`,
            () => new Response(null, { status: 404 })
        );
        fakes.websites.set(
            `${collection}/${id}/usfm/gen.usfm`,
            () => new Response(usfm('GEN', 'From fetch.bible', t.id))
        );
        await refresh('fetch-bible');
        fakes.websites.set(
            'https://bereanbible.com/bsb_usfm.zip',
            () => new Response('zip', { headers: { ETag: '"1"' } })
        );
        await refresh('bsb');
        const rows =
            await client`select source_id, fingerprint from upstream_translations where gone_at is null order by provider`;
        expect(rows).toMatchObject([
            { source_id: 'BSB', fingerprint: '"1"' },
            { source_id: id },
        ]);

        await client`insert into resource_upstreams (kind, resource_id, provider, source_id, mode, user_id)
            values ('translation', ${t.id}, 'fetch-bible', ${id}, 'review', ${t.editor.userId})`;
        await withUpdateContext(env, (c) => pullUpstream(c, keyOf(t)));
        await finishUpdate(t);
        const [version] = await versionsOf(t);
        expect(version).toMatchObject({ state: 'ready', number: 1 });
        const details = await expectOk(
            api<RevisionDetails>(
                t.editor,
                'GET',
                `/v1/revisions/${version?.id ?? ''}`
            )
        );
        expect(details.files.map((f) => f.path)).toEqual([
            'GEN.usfm',
            'metadata.json',
        ]);
    });
});

describe('new translations', () => {
    it('become drafts of the chosen group', async () => {
        const { groupId } = await createTranslation();
        const admin = await createUser({ admin: true });
        const old = newTranslationId();
        const id = newTranslationId();
        await putAtEBible({ sourceId: 'old', id: old, files: {} });
        const { providers } = await expectOk(
            api<{ providers: z.infer<typeof ProviderSchema>[] }>(
                admin,
                'PUT',
                '/v1/upstreams/providers/ebible',
                { newGroupId: groupId }
            )
        );
        expect(providers).toContainEqual({
            provider: 'ebible',
            newGroupId: groupId,
            translationCount: 0,
            refreshedAt: null,
            error: null,
        });
        // What is in the first list isn't new.
        await refresh();
        const create = () => withUpdateContext(env, (c) => createDrafts(c, 10));
        expect(await create()).toBe(0);

        await putAtEBible({
            sourceId: 'new',
            id,
            files: { 'GEN.usfm': usfm('GEN', 'New', id) },
        });
        await putAtEBible({
            sourceId: 'secret',
            id: newTranslationId(),
            files: {},
            redistributable: 'False',
        });
        await refresh();
        expect(await create()).toBe(1);
        expect(await create()).toBe(0);
        const draft = { id, path: `/v1/resources/translation/${id}` };
        const t = {
            ...draft,
            groupId,
            owner: admin,
            editor: admin,
        } as Translation;
        await night(t);
        expect((await api(admin, 'GET', t.path)).body).toMatchObject({
            status: 'draft',
            groupId,
            targets: ['free', 'private'],
        });
        expect((await versionsOf(t))[0]?.state).toBe('ready');
        expect(await getUpstream(admin, t)).toMatchObject({
            state: 'idle',
            mode: 'review',
            sourceId: 'new',
        });
    });
});

describe('connecting', () => {
    it('finds the source of everything that is published', async () => {
        const t = await createFreeTranslation();
        const other = await createFreeTranslation();
        await client`update resources set group_id = ${t.groupId} where id = ${other.id}`;
        const website = `${EBIBLE}/details.php?id=one`;
        await publishFiles(t, {
            'metadata.json': encode(
                JSON.stringify(metadataFor(t.id, { website }))
            ),
            'GEN.usfm': usfm('GEN', 'Text', t.id),
        });
        const admin = await createUser({ admin: true });
        await publishFiles(
            { ...other, editor: admin },
            {
                'metadata.json': metadataFile(other.id),
                'GEN.usfm': usfm('GEN', 'Text', other.id),
            }
        );
        await putAtEBible({ sourceId: 'one', id: t.id, files: {} });
        // It has the same ID, but comes from somewhere else.
        await putAtEBible({ sourceId: 'two', id: other.id, files: {} });
        await refresh();
        const body = { groupId: t.groupId, mode: 'review' };
        const run = (user: TestUser) =>
            api(user, 'POST', '/v1/upstreams/connect', body);
        expect((await run(t.owner)).code).toBe('forbidden');
        expect((await run(admin)).body).toEqual({ connected: 1 });
        expect((await run(admin)).body).toEqual({ connected: 0 });
        expect(await getUpstream(admin, t)).toMatchObject({ sourceId: 'one' });
        const { suggestions, upstream } = await expectOk(
            api<Details>(admin, 'GET', `${other.path}/upstream`)
        );
        expect(upstream).toBeNull();
        expect(suggestions).toMatchObject([{ sourceId: 'two' }]);
    });

    it('accepts another website of fetch.bible if the name is the same', async () => {
        const [t, other] = await Promise.all([
            createFreeTranslation(),
            createFreeTranslation(),
        ]);
        const admin = await createUser({ admin: true });
        await client`update resources set group_id = ${t.groupId} where id = ${other.id}`;
        for (const { id, path } of [t, other]) {
            await publishFiles(
                { ...t, id, path, editor: admin },
                {
                    'metadata.json': metadataFile(id),
                    'GEN.usfm': usfm('GEN', 'Text', id),
                }
            );
        }
        const { englishName } = metadataFor(t.id);
        await client`insert into upstream_translations
            (provider, source_id, translation_id, name, language, website, fingerprint, details) values
            ('fetch-bible', 'same', ${t.id}, ${englishName}, 'eng', 'https://new.example', '1', '{}'),
            ('ebible', 'elsewhere', ${t.id}, ${englishName}, 'eng', 'https://new.example', '1', '{}'),
            ('fetch-bible', 'different', ${other.id}, 'Another one', 'eng', 'https://new.example', '1', '{}')`;
        const { body } = await api(admin, 'POST', '/v1/upstreams/connect', {
            groupId: t.groupId,
            mode: 'review',
        });
        expect(body).toEqual({ connected: 1 });
        expect(await getUpstream(admin, t)).toMatchObject({ sourceId: 'same' });
    });

    it('finds a translation of eBible by its page if the IDs are different', async () => {
        const t = await createFreeTranslation();
        const admin = await createUser({ admin: true });
        await publishFiles(
            { ...t, editor: admin },
            {
                'metadata.json': metadataFile(t.id),
                'GEN.usfm': usfm('GEN', 'Text', t.id),
            }
        );
        const { website } = metadataFor(t.id);
        await client`insert into upstream_translations
            (provider, source_id, translation_id, name, language, website, fingerprint, details) values
            ('ibt', 'other', 'eng_other', '', 'eng', ${website}, '1', '{}'),
            ('ebible', 'renamed', 'eng_renamed', '', 'eng', ${website}, '1', '{}')`;
        const { body } = await api(admin, 'POST', '/v1/upstreams/connect', {
            groupId: t.groupId,
            mode: 'review',
        });
        expect(body).toEqual({ connected: 1 });
        expect(await getUpstream(admin, t)).toMatchObject({
            provider: 'ebible',
            sourceId: 'renamed',
        });
    });

    it('changes the mode of a whole group, and publishes what was waiting', async () => {
        const { t, sourceId, files } = await createConnected('review');
        const other = await createConnected('review');
        await connect(other.t, other.sourceId, 'off');
        await putAtEBible({
            sourceId,
            id: t.id,
            files: {
                ...files,
                'GEN.usfm': usfm('GEN', 'Corrected text', t.id),
            },
        });
        await night(t);
        expect(await getUpstream(t.editor, t)).toMatchObject({
            state: 'waiting',
        });

        const admin = await createUser({ admin: true });
        const change = (user: TestUser, body: object) =>
            api(user, 'POST', '/v1/upstreams/mode', {
                groupId: t.groupId,
                mode: 'publish',
                ...body,
            });
        expect((await change(t.owner, {})).code).toBe('forbidden');
        await client`update resources set group_id = ${t.groupId} where id = ${other.t.id}`;
        // The one that is off stays off, unless that is asked for.
        expect((await change(admin, {})).body).toEqual({ changed: 1 });
        expect((await change(admin, {})).body).toEqual({ changed: 0 });
        await finishUpdate(t);
        expect(liveVerse(t.id)).toContain('Corrected text');
        expect((await change(admin, { includeOff: true })).body).toEqual({
            changed: 1,
        });
        expect(await getUpstream(admin, other.t)).toMatchObject({
            mode: 'publish',
            state: 'idle',
        });
    });

    it('checks the source, and what the user can do', async () => {
        const t = await createTranslation();
        const attempt = (user: TestUser, sourceId: string) =>
            api(user, 'PUT', `${t.path}/upstream`, {
                provider: 'ebible',
                sourceId,
                mode: 'off',
            });
        expect((await attempt(t.editor, 'unknown')).code).toBe('not_found');
        await putAtEBible({ sourceId: 'known', id: t.id, files: {} });
        await refresh();
        expect((await attempt(await createUser(), 'known')).code).toBe(
            'forbidden'
        );
        expect((await attempt(t.editor, 'known')).status).toBe(200);
        // Off means off.
        expect(
            await withUpdateContext(env, ({ db }) => listDue(db, 10))
        ).toEqual([]);
    });
});

it('runs all of it in a workflow, and remembers which sources are down', async () => {
    const { t, sourceId, files } = await createConnected('publish');
    const admin = await createUser({ admin: true });
    await putAtEBible({
        sourceId,
        id: t.id,
        files: { ...files, 'GEN.usfm': usfm('GEN', 'By the workflow', t.id) },
    });
    fakes.websites.set(
        'https://v1.fetch.bible/manifest.json',
        () => new Response(null, { status: 500 })
    );
    fakes.websites.set(
        'https://bereanbible.com/bsb_usfm.zip',
        () => new Response('zip', { headers: { ETag: '"1"' } })
    );
    await using workflow = await introspectWorkflow(env.UPDATE_WORKFLOW);
    await workflow.modifyAll(async (m) => {
        await m.disableRetryDelays();
    });
    expect((await api(admin, 'POST', '/v1/upstreams/refresh')).status).toBe(
        202
    );
    const [instance] = await workflow.get();
    await instance?.waitForStatus('complete');
    await finishUpdate(t);
    expect(liveVerse(t.id)).toContain('By the workflow');
    const { providers } = await expectOk(
        api<{ providers: z.infer<typeof ProviderSchema>[] }>(
            admin,
            'GET',
            '/v1/upstreams/providers'
        )
    );
    expect(providers.map((p) => [p.provider, p.error])).toEqual([
        ['bsb', null],
        ['ebible', null],
        [
            'fetch-bible',
            'The URL could not be downloaded: the server responded with 500',
        ],
        // The others can't be reached at all.
        ...['helloao', 'ibt', 'wordproject'].map((provider) => [
            provider,
            'The URL could not be downloaded: the connection failed',
        ]),
    ]);
});
