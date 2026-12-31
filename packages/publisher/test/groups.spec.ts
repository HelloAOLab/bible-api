import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { groupInvites, groupMembers } from '../src/db/schema.js';
import type { GroupId } from '../src/ids.js';
import {
    addMember,
    api,
    createTestGroup,
    createTestResource,
    createUser,
    db,
    emails,
    fakes,
    newTranslationId,
    signUp,
    useFakeServices,
    type TestUser,
} from './helpers/publisher.js';

useFakeServices();

describe('groups', () => {
    it('are created by admins, who become the first owner', async () => {
        const admin = await createUser({ admin: true });
        const slug = crypto.randomUUID();
        const input = { slug, name: 'Bible Society X' };
        const created = await api<{ id: string }>(
            admin,
            'POST',
            '/v1/groups',
            input
        );
        expect(created).toMatchObject({
            status: 201,
            body: { slug, requiresApproval: true, archivedAt: null },
        });
        const members = await api(
            admin,
            'GET',
            `/v1/groups/${created.body.id}/members`
        );
        expect(members.body).toMatchObject({
            members: [
                { userId: admin.userId, email: admin.email, role: 'owner' },
            ],
        });

        expect(await api(admin, 'POST', '/v1/groups', input)).toMatchObject({
            status: 409,
            code: 'slug_taken',
        });
        expect(
            await api(await createUser(), 'POST', '/v1/groups', input)
        ).toMatchObject({ status: 403, code: 'forbidden' });
    });

    it('are only visible to members and admins', async () => {
        const { groupId, owner, editor } = await createTestGroup();
        const admin = await createUser({ admin: true });
        const path = `/v1/groups/${groupId}`;
        for (const user of [owner, editor, admin]) {
            expect((await api(user, 'GET', path)).status).toBe(200);
        }
        const stranger = await createUser();
        expect(await api(stranger, 'GET', path)).toMatchObject({
            status: 403,
            code: 'forbidden',
        });
        expect((await api(stranger, 'GET', '/v1/groups')).body).toEqual({
            groups: [],
        });
        const missing = `/v1/groups/${crypto.randomUUID()}`;
        expect((await api(admin, 'GET', missing)).status).toBe(404);
    });

    it('let owners change the settings, but not the approval rule', async () => {
        const { groupId, owner, editor } = await createTestGroup();
        const other = await createTestGroup();
        const patch = (user: TestUser, body: object) =>
            api(user, 'PATCH', `/v1/groups/${groupId}`, body);
        expect(await patch(owner, { name: 'New name' })).toMatchObject({
            status: 200,
            body: { name: 'New name', slug: groupId },
        });
        const forbidden = { status: 403, code: 'forbidden' };
        expect(await patch(editor, { name: 'x' })).toMatchObject(forbidden);
        expect(await patch(owner, { requiresApproval: false })).toMatchObject(
            forbidden
        );
        expect(await patch(owner, { archived: true })).toMatchObject(forbidden);
        expect(await patch(owner, { slug: other.groupId })).toMatchObject({
            status: 409,
            code: 'slug_taken',
        });
        expect(await patch(owner, {})).toMatchObject({
            status: 422,
            code: 'validation_failed',
        });
        expect(await patch(owner, { nmae: 'typo' })).toMatchObject({
            status: 422,
            code: 'validation_failed',
        });
    });

    it("can't be changed while they are archived", async () => {
        const { groupId, owner, editor } = await createTestGroup();
        const admin = await createUser({ admin: true });
        const path = `/v1/groups/${groupId}`;
        const { path: resourcePath } = await createTestResource(groupId, owner);
        await api(admin, 'PATCH', path, { archived: true });

        const responses = await Promise.all([
            api(owner, 'PATCH', path, { name: 'x' }),
            api(owner, 'DELETE', `${path}/members/${editor.userId}`),
            api(owner, 'POST', `${path}/invites`, {
                email: 'a@example.org',
                role: 'editor',
            }),
            api(owner, 'POST', '/v1/resources', {
                kind: 'translation',
                id: newTranslationId(),
                groupId,
                targets: ['free', 'private'],
            }),
            api(owner, 'DELETE', resourcePath),
        ]);
        for (const response of responses) {
            expect(response).toMatchObject({
                status: 409,
                code: 'group_archived',
            });
        }
        expect((await api(owner, 'GET', path)).status).toBe(200);
        expect(
            await api(admin, 'PATCH', path, { archived: false })
        ).toMatchObject({ status: 200, body: { archivedAt: null } });
    });
});

describe('members', () => {
    const member = (groupId: GroupId, user: TestUser) =>
        `/v1/groups/${groupId}/members/${user.userId}`;

    it('are managed by owners only', async () => {
        const { groupId, owner, editor } = await createTestGroup();
        const forbidden = { status: 403, code: 'forbidden' };
        expect(
            await api(editor, 'DELETE', member(groupId, owner))
        ).toMatchObject(forbidden);
        expect(
            await api(editor, 'PATCH', member(groupId, editor), {
                role: 'owner',
            })
        ).toMatchObject(forbidden);

        const promoted = await api(owner, 'PATCH', member(groupId, editor), {
            role: 'owner',
        });
        expect(promoted.status).toBe(204);
        expect(
            (await api(editor, 'DELETE', member(groupId, owner))).status
        ).toBe(204);
        expect(
            (await api(editor, 'DELETE', member(groupId, owner))).status
        ).toBe(404);
    });

    it('can leave', async () => {
        const { groupId, editor } = await createTestGroup();
        const path = member(groupId, editor);
        expect((await api(editor, 'DELETE', path)).status).toBe(204);
        expect((await api(editor, 'DELETE', path)).status).toBe(403);
    });

    it('always include an owner', async () => {
        const { groupId, owner } = await createTestGroup();
        const expected = { status: 409, code: 'last_owner' };
        const path = member(groupId, owner);
        expect(await api(owner, 'DELETE', path)).toMatchObject(expected);
        expect(
            await api(owner, 'PATCH', path, { role: 'editor' })
        ).toMatchObject(expected);
        const admin = await createUser({ admin: true });
        expect(await api(admin, 'DELETE', path)).toMatchObject(expected);
    });

    it('always include an owner, even when the last two leave at once', async () => {
        for (let i = 0; i < 5; i++) {
            const { groupId, owner } = await createTestGroup();
            const second = await createUser();
            await addMember(groupId, second, 'owner');
            const responses = await Promise.all(
                [owner, second].map((user) =>
                    api(user, 'DELETE', member(groupId, user))
                )
            );
            expect(responses.map((r) => r.status).sort()).toEqual([204, 409]);
        }
    });
});

describe('invites', () => {
    interface Created {
        invite: { id: string; email: string };
        acceptUrl: string;
        emailSent: boolean;
    }
    const invite = async (
        owner: TestUser,
        groupId: GroupId,
        email: string,
        role = 'editor'
    ) => {
        const { status, body } = await api<Created>(
            owner,
            'POST',
            `/v1/groups/${groupId}/invites`,
            { email, role }
        );
        expect(status).toBe(201);
        const secret = body.acceptUrl.split('/').at(-1) ?? '';
        return { ...body, acceptPath: `/v1/invites/${secret}/accept` };
    };

    it('add the person to the group, once', async () => {
        const { groupId, owner } = await createTestGroup();
        const user = await signUp();
        const { acceptPath, acceptUrl, emailSent } = await invite(
            owner,
            groupId,
            user.email.toUpperCase()
        );
        expect(emailSent).toBe(true);
        const email = emails.find((e) => e.to.includes(user.email));
        expect(email?.to).toEqual([user.email]);
        expect(email?.from).toBe(env.INVITE_FROM);
        expect(email?.text).toContain(acceptUrl);
        expect(email?.authorization).toMatch(
            /^AWS4-HMAC-SHA256 Credential=ses-key-id\/\d{8}\/eu-west-1\/ses\/aws4_request/
        );

        expect(await api(user, 'POST', acceptPath)).toMatchObject({
            status: 200,
            body: { groupId, role: 'editor' },
        });
        expect((await api(user, 'GET', '/v1/me')).body).toMatchObject({
            groups: [{ id: groupId, role: 'editor' }],
        });
        expect(await api(user, 'POST', acceptPath)).toMatchObject({
            status: 409,
            code: 'invite_used',
        });
        const [row] = await db
            .select()
            .from(groupInvites)
            .where(eq(groupInvites.groupId, groupId));
        expect(row).toMatchObject({ acceptedBy: user.userId });
        expect(row?.acceptedAt).toBeInstanceOf(Date);
    });

    it('expire after 7 days', async () => {
        const { groupId, owner } = await createTestGroup();
        const user = await signUp();
        const created = await invite(owner, groupId, user.email);
        const byGroup = eq(groupInvites.groupId, groupId);
        const [row] = await db.select().from(groupInvites).where(byGroup);
        const days =
            ((row?.expiresAt.getTime() ?? 0) - Date.now()) / 86_400_000;
        expect(days).toBeCloseTo(7, 2);

        await db
            .update(groupInvites)
            .set({ expiresAt: new Date(Date.now() - 1000) })
            .where(byGroup);
        expect(await api(user, 'POST', created.acceptPath)).toMatchObject({
            status: 410,
            code: 'invite_expired',
        });
    });

    it('only work for the verified email address that they were sent to', async () => {
        const { groupId, owner } = await createTestGroup();
        const [other, unverified] = await Promise.all([
            signUp(),
            signUp({ verified: false }),
        ]);
        const { acceptPath } = await invite(owner, groupId, unverified.email);
        const expected = { status: 403, code: 'invite_email_mismatch' };
        expect(await api(other, 'POST', acceptPath)).toMatchObject(expected);
        expect(await api(unverified, 'POST', acceptPath)).toMatchObject(
            expected
        );
        expect(
            await db
                .select()
                .from(groupMembers)
                .where(eq(groupMembers.groupId, groupId))
        ).toHaveLength(2);
    });

    it('can be replaced and revoked', async () => {
        const { groupId, owner, editor } = await createTestGroup();
        const user = await signUp();
        const first = await invite(owner, groupId, user.email);
        const second = await invite(owner, groupId, user.email, 'owner');
        const invites = `/v1/groups/${groupId}/invites`;
        expect((await api(owner, 'GET', invites)).body).toMatchObject({
            invites: [{ id: second.invite.id, role: 'owner' }],
        });
        expect((await api(editor, 'GET', invites)).status).toBe(403);

        expect((await api(user, 'POST', first.acceptPath)).status).toBe(404);
        const path = `${invites}/${second.invite.id}`;
        expect((await api(owner, 'DELETE', path)).status).toBe(204);
        expect((await api(owner, 'DELETE', path)).status).toBe(404);
        expect((await api(user, 'POST', second.acceptPath)).status).toBe(404);
    });

    it('do not change the role of someone who is already a member', async () => {
        const { groupId, owner, editor } = await createTestGroup();
        const { acceptPath } = await invite(
            owner,
            groupId,
            editor.email,
            'owner'
        );
        expect(await api(editor, 'POST', acceptPath)).toMatchObject({
            status: 409,
            code: 'already_member',
        });
    });

    it('still exist when the email could not be sent', async () => {
        const { groupId, owner } = await createTestGroup();
        const user = await signUp();
        fakes.emailWorks = false;
        const created = await invite(owner, groupId, user.email);
        fakes.emailWorks = true;
        expect(created.emailSent).toBe(false);
        expect((await api(user, 'POST', created.acceptPath)).status).toBe(200);
    });

    it('can only be sent by owners', async () => {
        const { groupId, editor } = await createTestGroup();
        expect(
            await api(editor, 'POST', `/v1/groups/${groupId}/invites`, {
                email: 'a@example.org',
                role: 'owner',
            })
        ).toMatchObject({ status: 403, code: 'forbidden' });
    });
});
