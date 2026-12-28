import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { apiTokens, profiles } from '../src/db/schema.js';
import {
    addMember,
    api,
    createTestGroup,
    createTestResource,
    createTestToken,
    createUser,
    db,
    fakes,
    newTranslationId,
    signJwt,
    signUp,
    useFakeServices,
    type TestUser,
} from './helpers/publisher.js';

useFakeServices();

// Runs first, before the keys are cached.
it('says that sign-in is unavailable when the keys cannot be loaded', async () => {
    const user = await createUser();
    fakes.jwksWorks = false;
    const response = await api(user, 'GET', '/v1/me');
    fakes.jwksWorks = true;
    expect(response).toMatchObject({ status: 503, code: 'auth_unavailable' });
});

describe('Supabase access tokens', () => {
    it('creates a profile on the first request', async () => {
        const user = await signUp();
        const jwt = await signJwt(user.userId, {
            claims: {
                user_metadata: { full_name: 'Test Person', is_admin: true },
                is_admin: true,
            },
        });
        // At the same time, the way that a dashboard would.
        const responses = await Promise.all([
            api(jwt, 'GET', '/v1/me'),
            api(jwt, 'GET', '/v1/me'),
        ]);
        for (const { status, body } of responses) {
            expect(status).toBe(200);
            expect(body).toEqual({
                userId: user.userId,
                displayName: 'Test Person',
                email: user.email,
                isAdmin: false,
                via: 'web',
                scopes: ['read', 'write', 'publish', 'members', 'admin'],
                tokenGroupIds: null,
                groups: [],
            });
        }
    });

    const now = Math.floor(Date.now() / 1000);
    it.each([
        ['has expired', { expiresAt: now - 1 }, 'token_expired'],
        ['has an unknown signature', { key: 'unknown' }, 'token_invalid'],
        ['has another audience', { audience: 'anon' }, 'token_invalid'],
        [
            'is from another project',
            { issuer: 'https://other.supabase.test/auth/v1' },
            'token_invalid',
        ],
        [
            'has another role',
            { claims: { role: 'service_role' } },
            'token_invalid',
        ],
        [
            'is from an anonymous sign-in',
            { claims: { is_anonymous: true } },
            'token_invalid',
        ],
    ] as const)('refuses a token that %s', async (_, options, code) => {
        const user = await signUp();
        const jwt = await signJwt(user.userId, options);
        expect(await api(jwt, 'GET', '/v1/me')).toMatchObject({
            status: 401,
            code,
        });
        // Nothing else was done.
        expect(
            await db
                .select()
                .from(profiles)
                .where(eq(profiles.userId, user.userId))
        ).toEqual([]);
    });

    it('refuses requests without a usable credential', async () => {
        expect(await api(null, 'GET', '/v1/me')).toMatchObject({
            status: 401,
            code: 'unauthenticated',
        });
        expect(await api('nonsense', 'GET', '/v1/me')).toMatchObject({
            status: 401,
            code: 'token_invalid',
        });
        const unsigned = `${btoa('{"alg":"none"}')}.${btoa('{}')}.`;
        expect(await api(unsigned, 'GET', '/v1/me')).toMatchObject({
            status: 401,
            code: 'token_invalid',
        });
    });
});

describe('personal access tokens', () => {
    it('can be created, used, listed and revoked', async () => {
        const user = await createUser();
        const created = await api<{
            token: { id: string };
            secret: string;
        }>(user, 'POST', '/v1/tokens', { name: 'CI', scopes: ['read'] });
        expect(created.status).toBe(201);
        const { secret, token } = created.body;
        expect(secret).toMatch(/^fubp_[\w-]{43}$/);

        const me = await api(secret, 'GET', '/v1/me');
        expect(me.body).toMatchObject({
            userId: user.userId,
            via: 'api',
            scopes: ['read'],
        });

        const list = await api(user, 'GET', '/v1/tokens');
        expect(list.body).toMatchObject({
            tokens: [{ id: token.id, name: 'CI', prefix: secret.slice(0, 9) }],
        });
        expect(JSON.stringify(list.body)).not.toContain(secret);

        // Only the hash is stored.
        const [row] = await db
            .select()
            .from(apiTokens)
            .where(eq(apiTokens.userId, user.userId));
        expect(JSON.stringify(row)).not.toContain(secret);
        expect(row?.tokenHash).toMatch(/^[0-9a-f]{64}$/);

        const revoke = () => api(user, 'DELETE', `/v1/tokens/${token.id}`);
        expect((await revoke()).status).toBe(204);
        expect(await api(secret, 'GET', '/v1/me')).toMatchObject({
            status: 401,
            code: 'token_revoked',
        });
        expect((await revoke()).status).toBe(404);
        expect((await api(user, 'GET', '/v1/tokens')).body).toEqual({
            tokens: [],
        });
    });

    it('records when it was last used', async () => {
        const token = await createTestToken(await createUser(), ['read']);
        await api(token.secret, 'GET', '/v1/me');
        await expect
            .poll(async () => {
                const [row] = await db
                    .select()
                    .from(apiTokens)
                    .where(eq(apiTokens.id, token.id));
                return row?.lastUsedAt;
            })
            .toBeInstanceOf(Date);
    });

    it('refuses expired and unknown tokens', async () => {
        const user = await createUser();
        const { secret } = await createTestToken(user, ['read'], {
            expiresAt: new Date(Date.now() - 1000),
        });
        expect(await api(secret, 'GET', '/v1/me')).toMatchObject({
            status: 401,
            code: 'token_expired',
        });
        expect(await api('fubp_unknown', 'GET', '/v1/me')).toMatchObject({
            status: 401,
            code: 'token_invalid',
        });
    });

    it('can only do what its scopes allow', async () => {
        const { groupId, owner } = await createTestGroup();
        const { secret } = await createTestToken(owner, ['read']);
        const response = await api(secret, 'POST', '/v1/resources', {
            kind: 'translation',
            id: newTranslationId(),
            groupId,
            targets: ['free', 'private'],
        });
        expect(response).toMatchObject({
            status: 403,
            code: 'insufficient_scope',
            body: { error: { requiredScope: 'write' } },
        });
    });

    it('can only be used for its groups', async () => {
        const { groupId, owner } = await createTestGroup();
        const other = await createTestGroup();
        await addMember(other.groupId, owner, 'owner');
        const { secret } = await createTestToken(owner, ['read', 'write'], {
            groupIds: [groupId],
        });
        const create = (id: string) =>
            api(secret, 'POST', '/v1/resources', {
                kind: 'translation',
                id: newTranslationId(),
                groupId: id,
                targets: ['free', 'private'],
            });
        expect((await create(groupId)).status).toBe(201);
        expect(await create(other.groupId)).toMatchObject({
            status: 403,
            code: 'forbidden',
        });
        const { path } = await createTestResource(other.groupId, other.owner);
        expect(await api(secret, 'GET', path)).toMatchObject({
            status: 403,
            code: 'forbidden',
        });
        expect((await api(secret, 'GET', '/v1/groups')).body).toMatchObject({
            groups: [{ id: groupId }],
        });
    });

    it('does not give a non-admin admin power', async () => {
        const user = await createUser();
        const created = await api<{ secret: string }>(
            user,
            'POST',
            '/v1/tokens',
            { name: 'admin', scopes: ['admin'] }
        );
        expect(created.status).toBe(201);
        expect(
            await api(created.body.secret, 'POST', '/v1/groups', {
                slug: crypto.randomUUID(),
                name: 'Mine',
            })
        ).toMatchObject({ status: 403, code: 'forbidden' });
    });

    it('cannot be used to make more tokens', async () => {
        const { secret } = await createTestToken(await createUser(), [
            'read',
            'write',
            'publish',
            'members',
            'admin',
        ]);
        expect(
            await api(secret, 'POST', '/v1/tokens', {
                name: 'x',
                scopes: ['read'],
            })
        ).toMatchObject({ status: 403, code: 'session_required' });
    });

    it('cannot be limited to groups of others, or expire in the past', async () => {
        const user = await createUser();
        const { groupId } = await createTestGroup();
        const create = (extra: object) =>
            api(user, 'POST', '/v1/tokens', {
                name: 'x',
                scopes: ['read'],
                ...extra,
            });
        const expected = { status: 422, code: 'validation_failed' };
        expect(await create({ groupIds: [groupId] })).toMatchObject(expected);
        expect(
            await create({ expiresAt: '2020-01-01T00:00:00Z' })
        ).toMatchObject(expected);
    });

    it('cannot be revoked by someone else', async () => {
        const token = await createTestToken(await createUser(), ['read']);
        const other = await createUser({ admin: true });
        expect(
            (await api(other, 'DELETE', `/v1/tokens/${token.id}`)).status
        ).toBe(404);
        expect((await api(token.secret, 'GET', '/v1/me')).status).toBe(200);
    });
});

it('stops a removed member on their next request', async () => {
    const { groupId, owner, editor } = await createTestGroup();
    const { path } = await createTestResource(groupId, owner);
    const { secret } = await createTestToken(editor, ['read']);
    expect((await api(secret, 'GET', path)).status).toBe(200);

    const removed = await api(
        owner,
        'DELETE',
        `/v1/groups/${groupId}/members/${editor.userId}`
    );
    expect(removed.status).toBe(204);

    const expected = { status: 403, code: 'forbidden' };
    expect(await api(secret, 'GET', path)).toMatchObject(expected);
    expect(await api(editor, 'GET', path)).toMatchObject(expected);
});

it('stops a demoted admin on their next request', async () => {
    const [admin, other] = await Promise.all([
        createUser({ admin: true }),
        createUser({ admin: true }),
    ]);
    const list = (user: TestUser) => api(user, 'GET', '/v1/admins');
    expect((await list(other)).status).toBe(200);
    await api(admin, 'DELETE', `/v1/admins/${other.userId}`);
    expect((await list(other)).status).toBe(403);
    expect(
        await api(admin, 'DELETE', `/v1/admins/${admin.userId}`)
    ).toMatchObject({ status: 409, code: 'own_admin' });
});
