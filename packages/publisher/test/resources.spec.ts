import { describe, expect, it } from 'vitest';
import {
    api,
    createTestGroup,
    createTestResource,
    createTestToken,
    createUser,
    newTranslationId,
    useFakeServices,
    type TestUser,
} from './helpers/publisher.js';

useFakeServices();

describe('creating', () => {
    it.each([
        ['translation', 'eng_ab'],
        ['translation', 'hbo_wlc2024'],
        ['commentary', 'jamieson-fausset-brown'],
        ['dataset', 'open-cross-ref'],
    ])('accepts the %s ID %s', async (kind, id) => {
        const { groupId, editor } = await createTestGroup();
        expect(
            await api(editor, 'POST', '/v1/resources', {
                kind,
                id,
                groupId,
                targets: ['free', 'private'],
            })
        ).toMatchObject({
            status: 201,
            body: {
                kind,
                id,
                groupId,
                status: 'draft',
                origin: 'publisher',
                createdBy: editor.userId,
            },
        });
    });

    it.each([
        ['translation', 'BSB'],
        ['translation', 'eng_KJV'],
        ['translation', 'eng_a'],
        ['translation', 'eng_abcdefghijklm'],
        ['translation', 'en_kjv'],
        ['translation', 'eng-kjv'],
        // A valid shape, but not a language.
        ['translation', 'zzq_kjv'],
        ['translation', 'eng_kjv/../x'],
        ['commentary', '-dash'],
        ['commentary', 'a'],
        ['dataset', 'under_score'],
        ['dataset', ''],
    ])('refuses the %s ID "%s"', async (kind, id) => {
        const { groupId, editor } = await createTestGroup();
        expect(
            await api(editor, 'POST', '/v1/resources', {
                kind,
                id,
                groupId,
                targets: ['free', 'private'],
            })
        ).toMatchObject({ status: 422, code: 'invalid_id' });
    });

    it('refuses an ID that is taken, in any group', async () => {
        const [one, two] = await Promise.all([
            createTestGroup(),
            createTestGroup(),
        ]);
        const { kind, id } = await createTestResource(one.groupId, one.owner);
        expect(
            await api(two.owner, 'POST', '/v1/resources', {
                kind,
                id,
                groupId: two.groupId,
                targets: ['free', 'private'],
            })
        ).toMatchObject({ status: 409, code: 'id_taken' });
    });

    it('refuses to use another group', async () => {
        const [one, two] = await Promise.all([
            createTestGroup(),
            createTestGroup(),
        ]);
        const id = newTranslationId();
        expect(
            await api(one.owner, 'POST', '/v1/resources', {
                kind: 'translation',
                id,
                groupId: two.groupId,
                targets: ['free', 'private'],
            })
        ).toMatchObject({ status: 403, code: 'forbidden' });
        const admin = await createUser({ admin: true });
        expect(
            (await api(admin, 'GET', `/v1/resources/translation/${id}`)).status
        ).toBe(404);
    });

    it('refuses a body that is not JSON', async () => {
        const { editor } = await createTestGroup();
        expect(
            await api(editor, 'POST', '/v1/resources', '{nope')
        ).toMatchObject({ status: 400, code: 'bad_request' });
    });
});

describe('reading', () => {
    it('shows published resources to everyone, and drafts to the group', async () => {
        const { groupId, owner, editor } = await createTestGroup();
        const [draft, published] = await Promise.all([
            createTestResource(groupId, owner),
            createTestResource(groupId, owner, { status: 'published' }),
        ]);
        const [stranger, admin] = await Promise.all([
            createUser(),
            createUser({ admin: true }),
        ]);
        const status = async (user: TestUser, path: string) =>
            (await api(user, 'GET', path)).status;
        const listed = async (user: TestUser) => {
            const { body } = await api<{ resources: { id: string }[] }>(
                user,
                'GET',
                `/v1/resources?group=${groupId}`
            );
            return body.resources.map((r) => r.id).sort();
        };
        for (const user of [editor, admin]) {
            expect(await status(user, draft.path)).toBe(200);
            expect(await listed(user)).toEqual([draft.id, published.id].sort());
        }
        expect(await status(stranger, published.path)).toBe(200);
        expect(await status(stranger, draft.path)).toBe(403);
        expect(await listed(stranger)).toEqual([published.id]);

        // A token without the read scope reads nothing.
        const { secret } = await createTestToken(owner, ['write']);
        expect(await api(secret, 'GET', '/v1/resources')).toMatchObject({
            status: 403,
            code: 'insufficient_scope',
        });
    });

    it('can be filtered and paged through', async () => {
        const { groupId, owner } = await createTestGroup();
        const ids: string[] = [];
        for (let i = 0; i < 5; i++) {
            ids.push((await createTestResource(groupId, owner)).id);
        }
        const commentary = await createTestResource(groupId, owner, {
            kind: 'commentary',
        });

        const seen: string[] = [];
        let cursor = '';
        do {
            const { body } = await api<{
                resources: { id: string }[];
                next: string | null;
            }>(
                owner,
                'GET',
                `/v1/resources?group=${groupId}&limit=2${cursor && `&cursor=${cursor}`}`
            );
            seen.push(...body.resources.map((r) => r.id));
            cursor = body.next ?? '';
        } while (cursor);
        expect(seen).toEqual([...ids.sort(), commentary.id]);

        const search = async (query: string) => {
            const { body } = await api<{ resources: { id: string }[] }>(
                owner,
                'GET',
                `/v1/resources?group=${groupId}&${query}`
            );
            return body.resources.map((r) => r.id);
        };
        expect(await search('kind=commentary')).toEqual([commentary.id]);
        expect(await search('status=published')).toEqual([]);
        expect(await search(`q=${ids[0]?.slice(3) ?? ''}`)).toEqual([ids[0]]);
        expect(await search('q=%25')).toEqual([]);

        for (const query of ['limit=0', 'cursor=x', 'group=x', 'kind=x']) {
            expect(
                await api(owner, 'GET', `/v1/resources?${query}`)
            ).toMatchObject({ status: 422, code: 'validation_failed' });
        }
    });
});

describe('changing', () => {
    it('can change the ID of a draft', async () => {
        const { groupId, editor } = await createTestGroup();
        const { path } = await createTestResource(groupId, editor);
        const taken = await createTestResource(groupId, editor);
        const id = newTranslationId();
        expect(await api(editor, 'PATCH', path, { id: 'x' })).toMatchObject({
            status: 422,
            code: 'invalid_id',
        });
        expect(
            await api(editor, 'PATCH', path, { id: taken.id })
        ).toMatchObject({ status: 409, code: 'id_taken' });
        expect(await api(editor, 'PATCH', path, { id })).toMatchObject({
            status: 200,
            body: { id },
        });
        expect((await api(editor, 'GET', path)).status).toBe(404);
    });

    it.each(['published', 'unpublished'] as const)(
        "can't change the ID of a resource that is %s",
        async (status) => {
            const { groupId, owner } = await createTestGroup();
            const { path } = await createTestResource(groupId, owner, {
                status,
            });
            expect(
                await api(owner, 'PATCH', path, { id: newTranslationId() })
            ).toMatchObject({ status: 409, code: 'id_locked' });
        }
    );

    it('keeps the ID of a deleted resource', async () => {
        const { groupId, editor } = await createTestGroup();
        const { kind, id, path } = await createTestResource(groupId, editor);
        expect((await api(editor, 'DELETE', path)).status).toBe(204);
        expect((await api(editor, 'DELETE', path)).status).toBe(404);
        expect(
            await api(editor, 'POST', '/v1/resources', {
                kind,
                id,
                groupId,
                targets: ['free', 'private'],
            })
        ).toMatchObject({ status: 409, code: 'id_taken' });
        const list = (query: string) =>
            api(editor, 'GET', `/v1/resources?group=${groupId}${query}`);
        expect((await list('')).body).toMatchObject({ resources: [] });
        expect((await list('&status=deleted')).body).toMatchObject({
            resources: [{ id }],
        });
    });

    it('is refused for members of other groups', async () => {
        const { groupId, owner } = await createTestGroup();
        const other = await createTestGroup();
        const { path } = await createTestResource(groupId, owner);
        const forbidden = { status: 403, code: 'forbidden' };
        expect(await api(other.owner, 'DELETE', path)).toMatchObject(forbidden);
        expect(
            await api(other.owner, 'PATCH', path, { id: newTranslationId() })
        ).toMatchObject(forbidden);
    });

    it('is refused for resources that the CLI publishes', async () => {
        const { groupId, owner } = await createTestGroup();
        const { path } = await createTestResource(groupId, owner, {
            origin: 'cli',
        });
        const admin = await createUser({ admin: true });
        expect(await api(admin, 'DELETE', path)).toMatchObject({
            status: 409,
            code: 'cli_managed',
        });
    });

    it('lets only admins move a resource', async () => {
        const [from, to] = await Promise.all([
            createTestGroup(),
            createTestGroup(),
        ]);
        const { path } = await createTestResource(from.groupId, from.owner);
        const move = (user: TestUser) =>
            api(user, 'POST', `${path}/move`, { groupId: to.groupId });
        expect(await move(from.owner)).toMatchObject({
            status: 403,
            code: 'forbidden',
        });
        expect(await move(await createUser({ admin: true }))).toMatchObject({
            status: 200,
            body: { groupId: to.groupId },
        });
        expect((await api(from.owner, 'GET', path)).status).toBe(403);
        expect((await api(to.owner, 'GET', path)).status).toBe(200);
    });
});
