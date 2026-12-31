import { env } from 'cloudflare:workers';
import { beforeAll, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import type {
    PublicationSchema,
    PublicationSummarySchema,
} from '../src/api-schemas.js';
import { hashContent } from '../src/imports/content-hash.js';
import { TranslationMetadataSchema } from '../src/imports/metadata.js';
import { parseSource } from '../src/imports/parse-source.js';
import { SCHEDULES } from '../src/maintenance/scheduled.js';
import {
    api,
    bucket,
    createTestGroup,
    createTestResource,
    createTestToken,
    createUser,
    newTranslationId,
    useFakeServices,
    type TestUser,
} from './helpers/publisher.js';
import {
    cliPublication,
    createFreeTranslation,
    folderOf,
    listedIds,
    publish,
    publishFiles,
} from './helpers/publishing.js';
import {
    expectOk,
    importFiles,
    metadataFile,
    usfm,
} from './helpers/sources.js';

useFakeServices();

const LIST = '/api/available_translations.json';
const query = `?destination=${encodeURIComponent(bucket.url)}`;
const rebuildPath = `/v1/system/destinations/${encodeURIComponent(bucket.url)}/rebuild`;
const pathOf = (id: string) => `/v1/system/publications/translation/${id}`;

let admin: TestUser;
beforeAll(async () => {
    admin = await createUser({ admin: true });
});

/** Puts files into the bucket that the publisher didn't. */
function upload(paths: string[], text = '{}') {
    for (const path of paths) {
        bucket.files.set(path, { text, hash: '' });
    }
}

async function register(id: string) {
    const publication = cliPublication(id);
    upload(publication.files);
    await expectOk(api(admin, 'PUT', pathOf(id), publication));
}

/** The hash that the CLI has for a translation with one book. */
function hashOf(files: Record<'metadata.json' | 'GEN.usfm', Uint8Array>) {
    const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);
    const metadata = TranslationMetadataSchema.parse(
        JSON.parse(decode(files['metadata.json']))
    );
    const { result } = parseSource(decode(files['GEN.usfm']), 'usfm', metadata);
    return hashContent(metadata, result.books);
}

const filesOf = (id: string) => ({
    'metadata.json': metadataFile(id),
    'GEN.usfm': usfm('GEN'),
});

describe('sharing a destination with the CLI', () => {
    // These build on each other, like the steps of the rollout.
    const [first, second] = [newTranslationId(), newTranslationId()].sort() as [
        string,
        string,
    ];

    it('refuses to publish before the CLI has said what is there', async () => {
        upload([LIST], '{"translations":[{"id":"old"}]}');
        const t = await createFreeTranslation();
        const { revision } = await importFiles(t, filesOf(t.id));
        const attempt = () =>
            api(t.editor, 'POST', `/v1/revisions/${revision.id}/publish`);
        expect(await attempt()).toMatchObject({
            status: 409,
            code: 'destination_not_synced',
        });

        await register(first);
        // Half of a list is as bad as none.
        await SCHEDULES['23 * * * *']?.(env);
        expect(listedIds()).toEqual(['old']);
        expect((await attempt()).code).toBe('destination_not_synced');

        await register(second);
        expect(await expectOk(api(admin, 'POST', rebuildPath))).toEqual({
            uploaded: [LIST],
        });
        expect(listedIds()).toEqual([first, second]);

        await publish(t.editor, revision.id);
        expect(listedIds()).toEqual([first, second, t.id].sort());
        // Nothing changes the second time.
        expect(await expectOk(api(admin, 'POST', rebuildPath))).toEqual({
            uploaded: [],
        });
    });

    it('says what the publisher has', async () => {
        const t = await createFreeTranslation();
        await publishFiles(t, filesOf(t.id));
        const { publications } = await expectOk(
            api<{ publications: z.infer<typeof PublicationSummarySchema>[] }>(
                admin,
                'GET',
                `/v1/system/publications${query}`
            )
        );
        expect(publications).toContainEqual({
            kind: 'translation',
            id: first,
            origin: 'cli',
            sha256: 'a'.repeat(64),
            generatorVersion: 'b'.repeat(64),
        });
        const one = await expectOk(
            api<z.infer<typeof PublicationSchema>>(
                admin,
                'GET',
                pathOf(t.id) + query
            )
        );
        expect(one.origin).toBe('publisher');
        expect([...one.files].sort()).toEqual(
            bucket.paths(folderOf(t.id)).sort()
        );
        expect(one.merged).toMatchObject({
            [LIST]: { translations: [{ id: t.id }] },
        });

        const owned = await expectOk(
            api<{ resources: { id: string }[] }>(
                admin,
                'GET',
                '/v1/system/owned-ids'
            )
        );
        const ids = owned.resources.map((r) => r.id);
        expect(ids).toContain(t.id);
        expect(ids).not.toContain(first);

        for (const [method, path, body] of [
            ['PUT', pathOf(t.id), cliPublication(t.id)],
            ['DELETE', pathOf(t.id) + query, undefined],
        ] as const) {
            expect(await api(admin, method, path, body)).toMatchObject({
                status: 409,
                code: 'publisher_managed',
            });
        }
    });

    it('lets a group adopt a translation, whose files are then replaced', async () => {
        const { groupId, editor } = await createTestGroup();
        const path = `/v1/resources/translation/${first}`;
        expect(await expectOk(api(admin, 'GET', path))).toMatchObject({
            origin: 'cli',
            status: 'published',
        });
        const adopt = () => api(admin, 'POST', `${path}/adopt`, { groupId });
        expect(await adopt()).toMatchObject({
            status: 200,
            body: { origin: 'publisher', groupId, status: 'published' },
        });
        expect((await adopt()).code).toBe('not_cli_managed');
        expect(listedIds()).toContain(first);

        const { revision } = await importFiles(
            { editor, path },
            {
                'metadata.json': metadataFile(first),
                'EXO.usfm': usfm('EXO'),
            }
        );
        // It needs no approval, although new translations of the group do.
        await publish(editor, revision.id);
        expect(bucket.paths(`${folderOf(first)}GEN/`)).toEqual([]);
        expect(bucket.paths(`${folderOf(first)}EXO/`)).toHaveLength(2);
        expect(bucket.json(LIST)).toMatchObject({
            translations: expect.arrayContaining([
                expect.objectContaining({ id: first, name: 'Test' }),
            ]) as unknown,
        });
    });

    it('finds out which revision the API already has', async () => {
        const id = newTranslationId();
        const files = (text: string) => ({
            'metadata.json': metadataFile(id),
            'GEN.usfm': usfm('GEN', text),
        });
        const { groupId, editor } = await createTestGroup();
        const path = `/v1/resources/translation/${id}`;
        const content = hashOf(files('Text'));
        const publication = cliPublication(id, { sha256: content });
        upload(publication.files, 'by the CLI');
        await expectOk(api(admin, 'PUT', pathOf(id), publication));
        await expectOk(api(admin, 'POST', `${path}/adopt`, { groupId }));

        const other = await importFiles({ editor, path }, files('Other text'));
        expect(other.revision.contentSha256).not.toBe(content);
        expect(other.revision.state).toBe('ready');
        expect(await expectOk(api(editor, 'GET', path))).toMatchObject({
            liveRevisionId: null,
        });

        const { revision } = await importFiles({ editor, path }, files('Text'));
        expect(revision).toMatchObject({
            contentSha256: content,
            state: 'published',
        });
        expect(await expectOk(api(editor, 'GET', path))).toMatchObject({
            status: 'published',
            liveRevisionId: revision.id,
        });
        // Nothing was uploaded.
        for (const file of publication.files) {
            expect(bucket.files.get(file)?.text).toBe('by the CLI');
        }

        // The other one can still replace it.
        await publish(editor, other.revision.id);
        expect(await expectOk(api(editor, 'GET', path))).toMatchObject({
            liveRevisionId: other.revision.id,
        });
    });

    it('lists the authors of texts that the CLI has uploaded', async () => {
        const id = `jane_doe-${newTranslationId().slice(4)}`;
        const list = '/api/available_authors.json';
        const texts = `/api/t/${id}/texts.json`;
        const path = `/v1/system/publications/author/${id}`;
        const publication = {
            ...cliPublication(first),
            files: [texts],
            merged: { [list]: { authors: [{ id }] } },
        };
        // The files of something else can't be claimed.
        expect(
            await api(admin, 'PUT', path, {
                ...publication,
                files: [`/api/${id}/books.json`],
            })
        ).toMatchObject({ status: 422 });
        await expectOk(api(admin, 'PUT', path, publication));
        await expectOk(api(admin, 'POST', rebuildPath));
        expect(JSON.parse(bucket.files.get(list)?.text ?? '')).toEqual({
            authors: [{ id }],
        });
        const { targets } = await expectOk(
            api<{ targets: { booksUrl: string }[] }>(
                admin,
                'GET',
                `/v1/resources/author/${id}/targets`
            )
        );
        expect(targets[0]?.booksUrl).toBe(`https://api.test${texts}`);
    });

    it('takes what the CLI removes out of the lists', async () => {
        await expectOk(api(admin, 'DELETE', pathOf(second) + query));
        await expectOk(api(admin, 'POST', rebuildPath));
        expect(listedIds()).not.toContain(second);
        // The CLI deletes the files itself.
        expect(bucket.paths(folderOf(second))).toHaveLength(2);
        await register(second);
        await expectOk(api(admin, 'POST', rebuildPath));
        expect(listedIds()).toContain(second);
    });
});

describe('what the CLI sends', () => {
    it.each([
        ['files of something else', { files: ['/api/other/books.json'] }],
        ['paths that go up', { files: ['/api/ID/../other/books.json'] }],
        ['other merged files', { merged: { '/api/x/books.json': {} } }],
        ['hashes that are none', { sha256: 'x' }],
    ])('can not have %s', async (_, values) => {
        const id = newTranslationId();
        const body = JSON.stringify(cliPublication(id, values));
        const { status } = await api(
            admin,
            'PUT',
            pathOf(id),
            body.replace('/ID/', `/${id}/`)
        );
        expect(status).toBeGreaterThanOrEqual(400);
        expect(status).toBeLessThan(500);
    });

    it('has to be for the same bucket', async () => {
        const id = newTranslationId();
        expect(
            await api(
                admin,
                'PUT',
                pathOf(id),
                cliPublication(id, { destination: 's3://other' })
            )
        ).toMatchObject({ status: 422, code: 'unknown_destination' });
    });

    it('has to come from an admin', async () => {
        const { groupId, owner } = await createTestGroup();
        await createTestResource(groupId, owner);
        const { secret } = await createTestToken(admin, ['read', 'publish']);
        for (const credential of [owner, secret]) {
            for (const [method, path] of [
                ['GET', '/v1/system/owned-ids'],
                ['GET', `/v1/system/publications${query}`],
                ['POST', rebuildPath],
            ] as const) {
                expect((await api(credential, method, path)).status).toBe(403);
            }
        }
    });
});
