import { and, asc, eq, gt, inArray, ne, or } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { auditLog, resources, type Scope } from '../src/db/schema.js';
import type { TokenId } from '../src/ids.js';
import type { AuditAction } from '../src/services/context.js';
import { connectApp } from './helpers/oauth.js';
import {
    api,
    bucket,
    client,
    createTestGroup,
    createTestResource,
    createTestToken,
    createUser,
    db,
    fakes,
    mockUpdates,
    newTranslationId,
    signUp,
    useFakeServices,
    type TestUser,
} from './helpers/publisher.js';
import {
    cliPublication,
    createFreeTranslation,
    publishFiles,
    type PublishResult,
} from './helpers/publishing.js';
import {
    createTranslation,
    expectOk,
    importFiles,
    metadataFile,
    newRevision,
    putFiles,
    usfm,
} from './helpers/sources.js';

useFakeServices();

interface Change {
    user: TestUser;
    path: string;
    body?: unknown;
    action: AuditAction;
    groupId: string | null;
    /** The expected target, which may depend on the response. */
    target: string | ((response: unknown) => string);
    /** For changes that can't be made with a token. */
    sessionOnly?: true;
    /** What a workflow records because of the change. */
    alsoBySystem?: AuditAction;
}

/** How to make each change. Every operation of the API that isn't a GET has to be here. */
const CHANGES: Record<string, () => Promise<Change>> = {
    async createToken() {
        return {
            user: await createUser(),
            path: '/v1/tokens',
            body: { name: 'x', scopes: ['read'] },
            action: 'token.create',
            groupId: null,
            target: (r) => `token/${(r as { token: { id: string } }).token.id}`,
            sessionOnly: true,
        };
    },
    async revokeToken() {
        const user = await createUser();
        const { id } = await createTestToken(user, ['read']);
        return {
            user,
            path: `/v1/tokens/${id}`,
            action: 'token.revoke',
            groupId: null,
            target: `token/${id}`,
            sessionOnly: true,
        };
    },
    async grantAdmin() {
        const { userId } = await createUser();
        return {
            user: await createUser({ admin: true }),
            path: `/v1/admins/${userId}`,
            action: 'admin.grant',
            groupId: null,
            target: `user/${userId}`,
        };
    },
    async revokeAdmin() {
        const { userId } = await createUser({ admin: true });
        return {
            user: await createUser({ admin: true }),
            path: `/v1/admins/${userId}`,
            action: 'admin.revoke',
            groupId: null,
            target: `user/${userId}`,
        };
    },
    async revokeConnection() {
        const user = await createUser();
        await connectApp(user, { 'all-groups': 'yes' });
        const { body } = await api<{ connections: { id: string }[] }>(
            user,
            'GET',
            '/v1/connections'
        );
        const id = body.connections[0]?.id ?? '';
        return {
            user,
            path: `/v1/connections/${id}`,
            action: 'connection.revoke',
            groupId: null,
            target: `connection/${id}`,
            sessionOnly: true,
        };
    },
    async createGroup() {
        return {
            user: await createUser({ admin: true }),
            path: '/v1/groups',
            body: { slug: crypto.randomUUID(), name: 'x' },
            action: 'group.create',
            groupId: 'new',
            target: (r) => `group/${(r as { id: string }).id}`,
        };
    },
    async updateGroup() {
        const { groupId, owner } = await createTestGroup();
        return {
            user: owner,
            path: `/v1/groups/${groupId}`,
            body: { name: 'New' },
            action: 'group.update',
            groupId,
            target: `group/${groupId}`,
        };
    },
    async updateMember() {
        const { groupId, owner, editor } = await createTestGroup();
        return {
            user: owner,
            path: `/v1/groups/${groupId}/members/${editor.userId}`,
            body: { role: 'owner' },
            action: 'member.update_role',
            groupId,
            target: `user/${editor.userId}`,
        };
    },
    async removeMember() {
        const { groupId, owner, editor } = await createTestGroup();
        return {
            user: owner,
            path: `/v1/groups/${groupId}/members/${editor.userId}`,
            action: 'member.remove',
            groupId,
            target: `user/${editor.userId}`,
        };
    },
    async createInvite() {
        const { groupId, owner } = await createTestGroup();
        return {
            user: owner,
            path: `/v1/groups/${groupId}/invites`,
            body: { email: 'a@example.org', role: 'editor' },
            action: 'invite.create',
            groupId,
            target: (r) =>
                `invite/${(r as { invite: { id: string } }).invite.id}`,
        };
    },
    async revokeInvite() {
        const { groupId, owner } = await createTestGroup();
        const { body } = await api<{ invite: { id: string } }>(
            owner,
            'POST',
            `/v1/groups/${groupId}/invites`,
            { email: 'a@example.org', role: 'editor' }
        );
        return {
            user: owner,
            path: `/v1/groups/${groupId}/invites/${body.invite.id}`,
            action: 'invite.revoke',
            groupId,
            target: `invite/${body.invite.id}`,
        };
    },
    async acceptInvite() {
        const { groupId, owner } = await createTestGroup();
        const user = await signUp();
        const { body } = await api<{
            invite: { id: string };
            acceptUrl: string;
        }>(owner, 'POST', `/v1/groups/${groupId}/invites`, {
            email: user.email,
            role: 'editor',
        });
        const secret = body.acceptUrl.split('/').at(-1) ?? '';
        return {
            user,
            path: `/v1/invites/${secret}/accept`,
            action: 'invite.accept',
            groupId,
            target: `invite/${body.invite.id}`,
            sessionOnly: true,
        };
    },
    async createResource() {
        const { groupId, editor } = await createTestGroup();
        const id = newTranslationId();
        return {
            user: editor,
            path: '/v1/resources',
            body: {
                kind: 'translation',
                id,
                groupId,
                targets: ['free', 'private'],
            },
            action: 'resource.create',
            groupId,
            target: `translation/${id}`,
        };
    },
    async updateResource() {
        const { groupId, editor } = await createTestGroup();
        const { path } = await createTestResource(groupId, editor);
        const id = newTranslationId();
        return {
            user: editor,
            path,
            body: { id },
            action: 'resource.update',
            groupId,
            target: `translation/${id}`,
        };
    },
    async deleteResource() {
        const { groupId, editor } = await createTestGroup();
        const { id, path } = await createTestResource(groupId, editor);
        return {
            user: editor,
            path,
            action: 'resource.delete',
            groupId,
            target: `translation/${id}`,
        };
    },
    async moveResource() {
        const [from, to] = await Promise.all([
            createTestGroup(),
            createTestGroup(),
        ]);
        const { id, path } = await createTestResource(from.groupId, from.owner);
        return {
            user: await createUser({ admin: true }),
            path: `${path}/move`,
            body: { groupId: to.groupId },
            action: 'resource.move',
            groupId: from.groupId,
            target: `translation/${id}`,
        };
    },
    async setResourceTargets() {
        const { groupId, editor } = await createTestGroup();
        const { id, path } = await createTestResource(groupId, editor);
        return {
            user: editor,
            path: `${path}/targets`,
            body: { targets: ['private'] },
            action: 'resource.set_targets',
            groupId,
            target: `translation/${id}`,
        };
    },
    async createRevision() {
        const { groupId, editor, id, path } = await createTranslation();
        return {
            user: editor,
            path: `${path}/revisions`,
            body: {},
            action: 'revision.create',
            groupId,
            target: `translation/${id}`,
        };
    },
    async updateRevision() {
        const { change } = await createUpload();
        return { ...change, method: 'PATCH', body: { message: 'x' } };
    },
    async putRevisionFile() {
        const { change } = await createUpload();
        return {
            ...change,
            path: `${change.path}/files/x`,
            body: usfm('GEN'),
        };
    },
    async deleteRevisionFile() {
        const { change, putFile } = await createUpload();
        await putFile();
        return { ...change, path: `${change.path}/files/GEN.usfm` };
    },
    async createUploadUrls() {
        const { change } = await createUpload();
        return {
            ...change,
            path: `${change.path}/upload-urls`,
            body: { files: [{ path: 'x', size: 1 }] },
        };
    },
    async importUrl() {
        const { change } = await createUpload();
        const url = 'https://example.org/GEN.usfm';
        fakes.websites.set(url, () => new Response(usfm('GEN')));
        return {
            ...change,
            path: `${change.path}/import-url`,
            body: { url },
        };
    },
    async submitRevision() {
        const { change, putFile } = await createUpload();
        await putFile();
        return {
            ...change,
            path: `${change.path}/submit`,
            action: 'revision.submit',
            // The import is recorded too, as something that the system did.
            alsoBySystem: 'source.store',
        };
    },
    async createProposal() {
        const t = await createTranslation();
        return {
            user: t.editor,
            path: `${t.path}/proposals`,
            body: { message: 'x' },
            action: 'proposal.create',
            groupId: null,
            target: `translation/${t.id}`,
        };
    },
    async putProposalFile() {
        const { change } = await createProposal();
        return {
            ...change,
            path: `${change.path}/files/${RECORDING}`,
            body: usfm('GEN'),
        };
    },
    async deleteProposalFile() {
        const { change, putFile } = await createProposal();
        await putFile();
        return { ...change, path: `${change.path}/files/${RECORDING}` };
    },
    async createProposalUploadUrls() {
        const { change } = await createProposal();
        return {
            ...change,
            path: `${change.path}/upload-urls`,
            body: { files: [{ path: 'audio/ann/GEN/1.mp3', size: 1 }] },
        };
    },
    async submitProposal() {
        const { change, groupId, putFile } = await createProposal();
        await putFile();
        return {
            ...change,
            path: `${change.path}/submit`,
            action: 'proposal.submit',
            groupId,
        };
    },
    async withdrawProposal() {
        const { change } = await createProposal();
        return {
            ...change,
            path: `${change.path}/withdraw`,
            action: 'proposal.withdraw',
        };
    },
    async acceptProposal() {
        const { change, groupId, submit } = await createProposal();
        await submit();
        return {
            ...change,
            path: `${change.path}/accept`,
            action: 'proposal.accept',
            groupId,
            alsoBySystem: 'source.store',
        };
    },
    async rejectProposal() {
        const { change, groupId, submit } = await createProposal();
        await submit();
        return {
            ...change,
            path: `${change.path}/reject`,
            body: { reason: 'x' },
            action: 'proposal.reject',
            groupId,
        };
    },
    async purgeSource() {
        const translation = await createTranslation();
        await importFiles(translation, { 'GEN.usfm': usfm('GEN') });
        return {
            user: await createUser({ admin: true }),
            path: `${translation.path}/sources/1/purge`,
            body: { reason: 'x' },
            action: 'source.purge',
            groupId: translation.groupId,
            target: `translation/${translation.id}`,
        };
    },
    async createPreviewLink() {
        const t = await createTranslation();
        const { revision } = await importFiles(t, filesOf(t.id));
        return {
            user: t.editor,
            path: `/v1/revisions/${revision.id}/preview-link`,
            action: 'revision.share_preview',
            groupId: t.groupId,
            target: `translation/${t.id}`,
        };
    },
    async publishRevision() {
        const t = await createTranslation();
        const { revision } = await importFiles(t, filesOf(t.id));
        return {
            user: t.editor,
            path: `/v1/revisions/${revision.id}/publish`,
            action: 'approval.request',
            groupId: t.groupId,
            target: `translation/${t.id}`,
        };
    },
    async approve() {
        const { change, approvalId } = await createApproval();
        return {
            ...change,
            path: `/v1/approvals/${approvalId}/approve`,
            action: 'approval.approve',
            alsoBySystem: 'publication.publish',
        };
    },
    async reject() {
        const { change, approvalId } = await createApproval();
        return {
            ...change,
            path: `/v1/approvals/${approvalId}/reject`,
            body: { reason: 'x' },
            action: 'approval.reject',
        };
    },
    async revokeApproval() {
        const { change, approvalId } = await createApproval();
        await client`update approvals set state = 'approved' where id = ${approvalId}`;
        return {
            ...change,
            path: `/v1/approvals/${approvalId}/revoke`,
            body: { reason: 'x' },
            action: 'approval.revoke',
        };
    },
    async unpublishResource() {
        const t = await createFreeTranslation();
        await publishFiles(t, filesOf(t.id));
        return {
            user: t.editor,
            path: `${t.path}/unpublish`,
            action: 'resource.unpublish',
            groupId: t.groupId,
            target: `translation/${t.id}`,
            alsoBySystem: 'publication.unpublish',
        };
    },
    async restoreResource() {
        const { groupId, editor } = await createTestGroup();
        const { id, path } = await createTestResource(groupId, editor, {
            status: 'deleted',
        });
        return {
            user: await createUser({ admin: true }),
            path: `${path}/restore`,
            action: 'resource.restore',
            groupId,
            target: `translation/${id}`,
        };
    },
    async adoptResource() {
        const { change, id, path } = await createCliTranslation();
        const { groupId } = await createTestGroup();
        return {
            ...change,
            path: `${path}/adopt`,
            body: { groupId },
            action: 'resource.adopt',
            groupId,
            target: `translation/${id}`,
        };
    },
    async putCliPublication() {
        const { change, id, publication } = await createCliTranslation();
        return {
            ...change,
            path: `/v1/system/publications/translation/${id}`,
            body: publication,
            action: 'publication.sync',
        };
    },
    async removeCliPublication() {
        const { change, id } = await createCliTranslation();
        return {
            ...change,
            path: `/v1/system/publications/translation/${id}?destination=${encodeURIComponent(bucket.url)}`,
            action: 'publication.remove',
        };
    },
    async connectResourceUpstream() {
        const { change, source } = await createConnected();
        return {
            ...change,
            body: { ...source, mode: 'off' },
            action: 'upstream.connect',
        };
    },
    async disconnectResourceUpstream() {
        const { change } = await createConnected();
        return { ...change, action: 'upstream.disconnect' };
    },
    async checkResourceUpstream() {
        await mockUpdates();
        const { change } = await createConnected();
        return {
            ...change,
            path: `${change.path}/check`,
            action: 'upstream.check',
        };
    },
    async dismissResourceUpdate() {
        const { change } = await createConnected();
        return {
            ...change,
            path: `${change.path}/dismiss`,
            action: 'upstream.dismiss',
        };
    },
    async connectMatchingUpstreams() {
        const { groupId } = await createTestGroup();
        return {
            user: await createUser({ admin: true }),
            path: '/v1/upstreams/connect',
            body: { groupId, mode: 'review' },
            action: 'upstream.connect_all',
            groupId,
            target: `group/${groupId}`,
        };
    },
    async changeUpstreamModes() {
        const { groupId } = await createTestGroup();
        return {
            user: await createUser({ admin: true }),
            path: '/v1/upstreams/mode',
            body: { groupId, mode: 'publish' },
            action: 'upstream.change_modes',
            groupId,
            target: `group/${groupId}`,
        };
    },
    async refreshUpstreams() {
        await mockUpdates();
        return {
            user: await createUser({ admin: true }),
            path: '/v1/upstreams/refresh',
            action: 'upstream.refresh',
            groupId: null,
            target: 'upstream/all',
        };
    },
    async configureUpstreamProvider() {
        const { groupId } = await createTestGroup();
        return {
            user: await createUser({ admin: true }),
            path: '/v1/upstreams/providers/bsb',
            body: { newGroupId: groupId },
            action: 'upstream.configure',
            groupId,
            target: 'upstream/bsb',
        };
    },
    async rebuildDestination() {
        return {
            user: await createUser({ admin: true }),
            path: `/v1/system/destinations/${encodeURIComponent(bucket.url)}/rebuild`,
            action: 'destination.rebuild',
            groupId: null,
            target: `destination/${bucket.url}`,
        };
    },
};

const filesOf = (id: string) => ({
    'metadata.json': metadataFile(id),
    'GEN.usfm': usfm('GEN'),
});

/** A translation that is kept up to date. */
async function createConnected() {
    const { groupId, editor } = await createTestGroup();
    const { id, path } = await createTestResource(groupId, editor);
    const source = { provider: 'ebible', sourceId: `audit-${id}` };
    await client`insert into resource_upstreams (kind, resource_id, provider, source_id, mode, user_id)
        values ('translation', ${id}, 'ebible', ${source.sourceId}, 'review', ${editor.userId})`;
    return {
        source,
        change: {
            user: editor,
            path: `${path}/upstream`,
            groupId,
            target: `translation/${id}`,
        },
    };
}

async function createApproval() {
    const t = await createTranslation();
    const { revision } = await importFiles(t, filesOf(t.id));
    const { approval } = await expectOk(
        api<PublishResult>(
            t.editor,
            'POST',
            `/v1/revisions/${revision.id}/publish`
        )
    );
    return {
        approvalId: approval?.id ?? '',
        change: {
            user: await createUser({ admin: true }),
            groupId: t.groupId,
            target: `translation/${t.id}`,
        },
    };
}

/** A translation that the CLI has published. */
async function createCliTranslation() {
    const id = newTranslationId();
    const publication = cliPublication(id);
    await expectOk(
        api(
            await createUser({ admin: true }),
            'PUT',
            `/v1/system/publications/translation/${id}`,
            publication
        )
    );
    const [row] = await db
        .select({ groupId: resources.groupId })
        .from(resources)
        .where(eq(resources.id, id as never));
    return {
        id,
        path: `/v1/resources/translation/${id}`,
        publication,
        change: {
            user: await createUser({ admin: true }),
            groupId: row?.groupId ?? '',
            target: `translation/${id}`,
        },
    };
}

/** An open revision, and what its changes have in common. */
async function createUpload() {
    const { groupId, editor, id, path } = await createTranslation();
    const revision = await newRevision(editor, path);
    return {
        change: {
            user: editor,
            path: `/v1/revisions/${revision.id}`,
            action: 'revision.update',
            groupId,
            target: `translation/${id}`,
        } satisfies Change,
        putFile: () =>
            putFiles(editor, revision.id, { 'GEN.usfm': usfm('GEN') }),
    };
}

const RECORDING = encodeURIComponent('audio/ann/GEN/1.mp3');

/** A proposal without files. The group can't see it, so it isn't in the group's log either. */
async function createProposal() {
    const t = await createTranslation();
    await importFiles(t, filesOf(t.id));
    const { id } = await expectOk(
        api<{ id: string }>(t.editor, 'POST', `${t.path}/proposals`, {
            message: 'x',
        })
    );
    const path = `/v1/proposals/${id}`;
    const putFile = () =>
        expectOk(
            api(t.editor, 'PUT', `${path}/files/${RECORDING}`, usfm('GEN'))
        );
    return {
        groupId: t.groupId,
        change: {
            user: t.editor,
            path,
            action: 'proposal.update',
            groupId: null,
            target: `translation/${t.id}`,
        } satisfies Change,
        putFile,
        submit: async () => {
            await putFile();
            await expectOk(api(t.editor, 'POST', `${path}/submit`));
        },
    };
}

const document = await api<{
    paths: Record<string, Record<string, { operationId: string }>>;
}>(null, 'GET', '/v1/openapi.json');
const operations = Object.values(document.body.paths).flatMap((path) =>
    Object.entries(path)
        .filter(([method]) => method !== 'get')
        .map(([method, { operationId }]) => ({
            method: method.toUpperCase(),
            operationId,
        }))
);

const ALL_SCOPES: Scope[] = ['read', 'write', 'publish', 'members', 'admin'];

async function latestId(): Promise<number> {
    const [row] = await client<{ id: number }[]>`
        select coalesce(max(id), 0)::int as id from audit_log`;
    return row?.id ?? 0;
}

describe('every change writes exactly one audit entry', () => {
    it('covers the whole API', () => {
        expect(operations.length).toBeGreaterThan(0);
        expect(operations.map((o) => o.operationId).sort()).toEqual(
            Object.keys(CHANGES).sort()
        );
    });

    describe.each(operations)('$operationId', ({ method, operationId }) => {
        it.each(['web', 'api'] as const)('via %s', async (via) => {
            const change = await CHANGES[operationId]?.();
            if (!change || (via === 'api' && change.sessionOnly)) {
                return;
            }
            const { user, path, body } = change;
            let tokenId: TokenId | null = null;
            let credential = user.jwt;
            if (via === 'api') {
                const token = await createTestToken(user, ALL_SCOPES);
                tokenId = token.id;
                credential = token.secret;
            }

            const before = await latestId();
            const response = await api(credential, method, path, body);
            expect(response.status).toBeLessThan(300);

            const target =
                typeof change.target === 'string'
                    ? change.target
                    : change.target(response.body);
            // Other tests write entries at the same time, so look for anything by this user or about this target.
            const entries = await db
                .select()
                .from(auditLog)
                .where(
                    and(
                        gt(auditLog.id, before),
                        or(
                            eq(auditLog.actorUserId, user.userId),
                            inArray(auditLog.target, [target])
                        )
                    )
                )
                .orderBy(asc(auditLog.id));
            const [entry, ...others] = entries.filter(
                (e) => e.via !== 'system' || e.action !== change.alsoBySystem
            );
            expect(others).toEqual([]);
            expect(entry).toMatchObject({
                actorUserId: user.userId,
                via,
                tokenId,
                action: change.action,
                target,
                groupId:
                    change.groupId === 'new'
                        ? target.replace('group/', '')
                        : change.groupId,
            });

            // Asking again for something that can't be repeated fails, and isn't recorded.
            const failed = await api(await createUser(), method, path, body);
            if (failed.status >= 400) {
                expect(
                    await db
                        .select()
                        .from(auditLog)
                        .where(
                            and(
                                gt(auditLog.id, entry?.id ?? 0),
                                eq(auditLog.target, target),
                                ne(auditLog.via, 'system')
                            )
                        )
                ).toEqual([]);
            }
        });
    });
});

describe('reading the audit log', () => {
    it('is limited to the own groups, except for admins', async () => {
        const { groupId, owner, editor } = await createTestGroup();
        const other = await createTestGroup();
        for (const name of ['a', 'b', 'c']) {
            await api(owner, 'PATCH', `/v1/groups/${groupId}`, { name });
        }
        interface Page {
            entries: { id: number; details: unknown }[];
            next: number | null;
        }
        const path = `/v1/audit?group=${groupId}`;
        const first = await api<Page>(editor, 'GET', `${path}&limit=2`);
        expect(first.body.entries.map((e) => e.details)).toEqual([
            { from: { name: 'b' }, to: { name: 'c' } },
            { from: { name: 'a' }, to: { name: 'b' } },
        ]);
        const second = await api<Page>(
            editor,
            'GET',
            `${path}&limit=2&before=${String(first.body.next)}`
        );
        expect(second.body.entries).toHaveLength(1);
        expect(second.body.next).toBeNull();

        const forbidden = { status: 403, code: 'forbidden' };
        expect(await api(other.owner, 'GET', path)).toMatchObject(forbidden);
        expect(await api(owner, 'GET', '/v1/audit')).toMatchObject(forbidden);

        const admin = await createUser({ admin: true });
        const target = `group/${groupId}`;
        const all = await api<Page>(admin, 'GET', `/v1/audit?target=${target}`);
        expect(all.body.entries).toHaveLength(3);
    });
});
