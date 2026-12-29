import { env, exports } from 'cloudflare:workers';
import { describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import type {
    AuditEntrySchema,
    JobSchema,
    PublishResultSchema,
    ResourceSchema,
    RevisionDiffSchema,
    RevisionSchema,
} from '../src/api-schemas.js';
import { createApp, OPENAPI_INFO } from '../src/app.js';
import type { Scope } from '../src/db/schema.js';
import { GUIDE_NAMES, guideUri } from '../src/mcp/guides.js';
import { REST_ONLY, TOOLS } from '../src/mcp/tools/index.js';
import { callTool, connectMcp, expectTool } from './helpers/mcp.js';
import {
    api,
    bucket,
    createTestGroup,
    createTestResource,
    createTestToken,
    createUser,
    newTranslationId,
    send,
    useFakeServices,
    type TestUser,
} from './helpers/publisher.js';
import {
    createFreeTranslation,
    listedIds,
    publishFiles,
} from './helpers/publishing.js';
import {
    importFiles,
    metadataFile,
    metadataFor,
    unzip,
    usfm,
    waitForJob,
} from './helpers/sources.js';

useFakeServices();

type Job = z.infer<typeof JobSchema>;
type Revision = z.infer<typeof RevisionSchema>;

const ALL: Scope[] = ['read', 'write', 'publish', 'members', 'admin'];

async function connectAs(
    user: TestUser,
    scopes = ALL,
    values?: Parameters<typeof createTestToken>[2]
) {
    return await connectMcp(
        (await createTestToken(user, scopes, values)).secret
    );
}

const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe('the tools', () => {
    it('cover every operation of the REST API', () => {
        const document = createApp().getOpenAPI31Document(OPENAPI_INFO);
        const operations = Object.entries(document.paths ?? {})
            .filter(([path]) => !path.startsWith('/v1/system/'))
            .flatMap(
                ([, methods]) => Object.values(methods as object) as unknown[]
            )
            .map((o) => (o as { operationId: string }).operationId);
        const covered = new Set([
            ...TOOLS.flatMap((t) => t.operations),
            ...Object.keys(REST_ONLY),
        ]);
        expect(operations.filter((o) => !covered.has(o))).toEqual([]);
        expect([...covered].filter((o) => !operations.includes(o))).toEqual([]);
        expect(
            TOOLS.flatMap((t) => t.operations).filter((o) => o in REST_ONLY)
        ).toEqual([]);
    });

    it('are listed with schemas and annotations', async () => {
        const client = await connectAs(await createUser(), ['read']);
        const { tools } = await client.listTools();
        expect(tools.map((t) => t.name).sort()).toEqual(
            TOOLS.map((t) => t.name).sort()
        );
        for (const tool of tools) {
            expect(tool.outputSchema, tool.name).toMatchObject({
                type: 'object',
            });
            expect(tool.annotations?.readOnlyHint, tool.name).toBeTypeOf(
                'boolean'
            );
        }
        const publish = tools.find((t) => t.name === 'publish_revision');
        expect(publish?.annotations).toMatchObject({
            readOnlyHint: false,
            destructiveHint: true,
        });
        // Agents read all of this at the start of every conversation.
        const shown = tools.map(({ outputSchema, ...tool }) => tool);
        expect(JSON.stringify(shown).length).toBeLessThan(40_000);
        // The descriptions of the REST API are there too, and patterns that only repeat a format aren't.
        const json = JSON.stringify(tools);
        expect(json).toContain('ISO 639-3 language code');
        expect(json).not.toContain('[0-9a-fA-F]{8}');
    });

    it('offer the guides as resources, and as a tool', async () => {
        const client = await connectAs(await createUser(), ['read']);
        const { resources } = await client.listResources();
        expect(resources.map((r) => r.uri).sort()).toEqual(
            GUIDE_NAMES.map(guideUri).sort()
        );
        for (const name of GUIDE_NAMES) {
            const { contents } = await client.readResource({
                uri: guideUri(name),
            });
            const guide = await expectTool<{ text: string }>(
                client,
                'get_guide',
                { name }
            );
            expect(contents[0]).toMatchObject({ text: guide.text });
        }
        const { text } = await expectTool<{ text: string }>(
            client,
            'get_guide',
            { name: 'metadata-schema' }
        );
        expect(JSON.parse(text)).toMatchObject({
            type: 'object',
            required: expect.arrayContaining(['licenseUrl']) as unknown,
        });
    });
});

describe('credentials', () => {
    const post = (authorization?: string) =>
        exports.default.fetch(
            new Request('https://publisher.test/mcp', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    Accept: 'application/json, text/event-stream',
                    ...(authorization && { Authorization: authorization }),
                },
                body: JSON.stringify({
                    jsonrpc: '2.0',
                    id: 1,
                    method: 'tools/call',
                    params: { name: 'whoami', arguments: {} },
                }),
            })
        );

    it('are needed, and the response says where to get them', async () => {
        const response = await post();
        expect(response.status).toBe(401);
        expect(response.headers.get('WWW-Authenticate')).toContain(
            'resource_metadata="https://publisher.test/.well-known/oauth-protected-resource/mcp"'
        );
    });

    it('have to be valid, and not made for the dashboard', async () => {
        const user = await createUser();
        const expired = await createTestToken(user, ['read'], {
            expiresAt: new Date(Date.now() - 1000),
        });
        const revoked = await createTestToken(user, ['read'], {
            revokedAt: new Date(),
        });
        for (const token of [
            'fubp_wrong',
            expired.secret,
            revoked.secret,
            user.jwt,
        ]) {
            const response = await post(`Bearer ${token}`);
            expect(response.status).toBe(401);
            expect(response.headers.get('WWW-Authenticate')).toContain(
                'invalid_token'
            );
        }
    });

    it('work with clients of the older protocol too', async () => {
        const user = await createUser();
        const { secret } = await createTestToken(user, ['read']);
        const response = await post(`Bearer ${secret}`);
        expect(response.status).toBe(200);
        expect(await response.text()).toContain(user.userId);
    });
});

describe('permissions', () => {
    /** The same thing through the REST API and through MCP. */
    interface Case {
        name: string;
        rest: [method: string, path: string, body?: object];
        tool: [name: string, args: object];
    }

    async function fixture() {
        const { groupId, owner, editor } = await createTestGroup();
        const [outsider, admin, resource] = await Promise.all([
            createUser(),
            createUser({ admin: true }),
            createTestResource(groupId, editor),
        ]);
        const { revision } = await importFiles(
            { editor, path: resource.path },
            {
                'metadata.json': metadataFile(resource.id),
                'GEN.usfm': usfm('GEN'),
            }
        );
        const key = { kind: resource.kind, id: resource.id };
        const revisionId = revision.id;
        const other = crypto.randomUUID();
        const cases: Case[] = [
            {
                name: 'get a group',
                rest: ['GET', `/v1/groups/${groupId}`],
                tool: ['get_group', { groupId }],
            },
            {
                name: 'create a group',
                rest: ['POST', '/v1/groups', { slug: groupId, name: 'Taken' }],
                tool: ['create_group', { slug: groupId, name: 'Taken' }],
            },
            {
                name: 'change a group',
                rest: ['PATCH', `/v1/groups/${groupId}`, { name: 'New' }],
                tool: ['update_group', { groupId, name: 'New' }],
            },
            {
                name: 'turn off approvals',
                rest: [
                    'PATCH',
                    `/v1/groups/${groupId}`,
                    { requiresApproval: true },
                ],
                tool: ['update_group', { groupId, requiresApproval: true }],
            },
            {
                name: 'archive a group',
                rest: ['PATCH', `/v1/groups/${groupId}`, { archived: false }],
                tool: ['archive_group', { groupId, archived: false }],
            },
            {
                name: 'invite someone',
                rest: [
                    'POST',
                    `/v1/groups/${groupId}/invites`,
                    { email: owner.email, role: 'editor' },
                ],
                tool: [
                    'invite_group_member',
                    { groupId, email: owner.email, role: 'editor' },
                ],
            },
            {
                name: 'list invites',
                rest: ['GET', `/v1/groups/${groupId}/invites`],
                tool: ['list_group_invites', { groupId }],
            },
            {
                name: 'demote the last owner',
                rest: [
                    'PATCH',
                    `/v1/groups/${groupId}/members/${owner.userId}`,
                    { role: 'editor' },
                ],
                tool: [
                    'set_group_member_role',
                    { groupId, userId: owner.userId, role: 'editor' },
                ],
            },
            {
                name: 'remove the last owner',
                rest: [
                    'DELETE',
                    `/v1/groups/${groupId}/members/${owner.userId}`,
                ],
                tool: [
                    'remove_group_member',
                    { groupId, userId: owner.userId },
                ],
            },
            {
                name: 'read the audit log of a group',
                rest: ['GET', `/v1/audit?group=${groupId}`],
                tool: ['list_audit_log', { groupId }],
            },
            {
                name: 'read the whole audit log',
                rest: ['GET', '/v1/audit?limit=1'],
                tool: ['list_audit_log', { limit: 1 }],
            },
            {
                name: 'get a draft',
                rest: ['GET', resource.path],
                tool: ['get_resource', key],
            },
            {
                name: 'create a resource with an ID that is taken',
                rest: [
                    'POST',
                    '/v1/resources',
                    { ...key, groupId, targets: ['free', 'private'] },
                ],
                tool: [
                    'create_resource',
                    { ...key, groupId, targets: ['free', 'private'] },
                ],
            },
            {
                name: 'create a resource with a bad ID',
                rest: [
                    'POST',
                    '/v1/resources',
                    {
                        kind: 'translation',
                        id: 'Bad ID',
                        groupId,
                        targets: ['free', 'private'],
                    },
                ],
                tool: [
                    'create_resource',
                    {
                        kind: 'translation',
                        id: 'Bad ID',
                        groupId,
                        targets: ['free', 'private'],
                    },
                ],
            },
            {
                name: 'change a resource',
                rest: ['PATCH', resource.path, { sourcesVisibility: 'group' }],
                tool: [
                    'update_resource',
                    { ...key, changes: { sourcesVisibility: 'group' } },
                ],
            },
            {
                name: 'move a resource',
                rest: ['POST', `${resource.path}/move`, { groupId }],
                tool: ['move_resource', { ...key, groupId }],
            },
            {
                name: 'list the targets of a resource',
                rest: ['GET', `${resource.path}/targets`],
                tool: ['list_resource_targets', key],
            },
            {
                name: 'set the targets of a resource',
                rest: [
                    'PUT',
                    `${resource.path}/targets`,
                    { targets: ['private'] },
                ],
                tool: [
                    'set_resource_targets',
                    { ...key, targets: ['private'] },
                ],
            },
            {
                name: 'adopt a resource',
                rest: ['POST', `${resource.path}/adopt`, { groupId }],
                tool: ['adopt_resource', { ...key, groupId }],
            },
            {
                name: 'restore a resource',
                rest: ['POST', `${resource.path}/restore`],
                tool: ['restore_resource', key],
            },
            {
                name: 'list revisions',
                rest: ['GET', `${resource.path}/revisions`],
                tool: ['list_revisions', key],
            },
            {
                name: 'start a revision',
                rest: ['POST', `${resource.path}/revisions`, {}],
                tool: ['create_revision', key],
            },
            {
                name: 'get a revision',
                rest: ['GET', `/v1/revisions/${revisionId}`],
                tool: ['get_revision', { revisionId }],
            },
            {
                name: 'get a revision that does not exist',
                rest: ['GET', `/v1/revisions/${other}`],
                tool: ['get_revision', { revisionId: other }],
            },
            {
                name: 'change the message of a submitted revision',
                rest: [
                    'PATCH',
                    `/v1/revisions/${revisionId}`,
                    { message: 'x' },
                ],
                tool: ['update_revision', { revisionId, message: 'x' }],
            },
            {
                name: 'change a submitted revision',
                rest: ['DELETE', `/v1/revisions/${revisionId}/files/GEN.usfm`],
                tool: [
                    'delete_revision_file',
                    { revisionId, path: 'GEN.usfm' },
                ],
            },
            {
                name: 'submit it again',
                rest: ['POST', `/v1/revisions/${revisionId}/submit`],
                tool: ['submit_revision', { revisionId }],
            },
            {
                name: 'compare a revision',
                rest: ['GET', `/v1/revisions/${revisionId}/diff`],
                tool: ['diff_revision', { revisionId }],
            },
            {
                name: 'read sources',
                rest: ['GET', `${resource.path}/sources`],
                tool: ['list_source_versions', key],
            },
            {
                name: 'purge a version that does not exist',
                rest: [
                    'POST',
                    `${resource.path}/sources/99/purge`,
                    { reason: 'x' },
                ],
                tool: [
                    'purge_source_version',
                    { ...key, number: 99, reason: 'x', confirm: true },
                ],
            },
            {
                name: 'unpublish a draft',
                rest: ['POST', `${resource.path}/unpublish`],
                tool: ['unpublish_resource', { ...key, confirm: true }],
            },
            {
                name: 'compare a book',
                rest: ['GET', `/v1/revisions/${revisionId}/diff/GEN`],
                tool: ['diff_revision_book', { revisionId, bookId: 'GEN' }],
            },
            {
                name: 'approve a request that does not exist',
                rest: ['POST', `/v1/approvals/${other}/approve`],
                tool: ['approve_publish', { approvalId: other }],
            },
            {
                name: 'revoke an approval that does not exist',
                rest: [
                    'POST',
                    `/v1/approvals/${other}/revoke`,
                    { reason: 'x' },
                ],
                tool: [
                    'revoke_approval',
                    { approvalId: other, reason: 'x', confirm: true },
                ],
            },
            {
                name: 'link to the preview of a revision that does not exist',
                rest: ['POST', `/v1/revisions/${other}/preview-link`],
                tool: ['get_preview_link', { revisionId: other }],
            },
        ];
        return { groupId, owner, editor, outsider, admin, cases };
    }

    it('are the same as for the REST API', async () => {
        // The owner makes about as many changes here as are allowed in a minute. rate-limit.spec.ts tests the limits.
        const limit = vi.fn(() => Promise.resolve({ success: true }));
        Object.assign(env, { WRITE_LIMITER: { limit } });
        const f = await fixture();
        const other = await createTestGroup();
        const users: [
            name: string,
            user: TestUser,
            scopes: Scope[],
            values?: Parameters<typeof createTestToken>[2],
        ][] = [
            ['owner', f.owner, ALL],
            ['editor', f.editor, ALL],
            ['someone else', f.outsider, ALL],
            ['admin', f.admin, ALL],
            ['editor who can only read', f.editor, ['read']],
            ['owner who can only write', f.owner, ['write']],
            [
                'admin limited to another group',
                f.admin,
                ALL,
                { groupIds: [other.groupId] },
            ],
        ];
        const codes = new Set<string | undefined>();
        for (const [who, user, scopes, values] of users) {
            const { secret } = await createTestToken(user, scopes, values);
            const client = await connectMcp(secret);
            for (const { name, rest, tool } of f.cases) {
                const viaRest = await api(secret, ...rest);
                const viaTool = await callTool(
                    client,
                    tool[0],
                    tool[1] as Record<string, unknown>
                );
                expect(viaTool.code, `${who}: ${name}`).toBe(viaRest.code);
                codes.add(viaRest.code);
            }
        }
        expect(limit).toHaveBeenCalled();
        // Makes sure that the cases are worth something.
        expect([...codes]).toEqual(
            expect.arrayContaining([
                undefined,
                'forbidden',
                'insufficient_scope',
                'not_found',
                'last_owner',
                'revision_not_open',
                'id_taken',
            ])
        );
    }, 60_000);

    it('follow the user, not the token', async () => {
        const { groupId, owner, editor } = await createTestGroup();
        const client = await connectAs(editor);
        await expectTool(client, 'get_group', { groupId });
        await api(
            owner,
            'DELETE',
            `/v1/groups/${groupId}/members/${editor.userId}`
        );
        expect((await callTool(client, 'get_group', { groupId })).code).toBe(
            'forbidden'
        );
    });
});

describe('an agent', () => {
    it('publishes a new translation, and a change', async () => {
        const { groupId, owner, editor } = await createTestGroup();
        const admin = await createUser({ admin: true });
        await api(admin, 'PATCH', `/v1/groups/${groupId}`, {
            requiresApproval: false,
        });
        const client = await connectAs(editor, ['read', 'write', 'publish'], {
            name: 'My agent',
        });
        const waitFor = async (jobId: string) => {
            await waitForJob(jobId);
            const job = await expectTool<Job>(client, 'get_job', { jobId });
            expect(job).toMatchObject({ state: 'succeeded', error: null });
        };
        const importWith = async (
            files: Record<string, string>,
            input: object
        ) => {
            const revision = await expectTool<Revision>(
                client,
                'create_revision',
                { id, ...input }
            );
            const revisionId = revision.id;
            for (const [path, text] of Object.entries(files)) {
                await expectTool(client, 'put_revision_file', {
                    revisionId,
                    path,
                    text,
                });
            }
            const { job } = await expectTool<{ job: Job }>(
                client,
                'submit_revision',
                { revisionId }
            );
            await waitFor(job.id);
            const result = await expectTool<{ revision: Revision }>(
                client,
                'get_revision',
                { revisionId }
            );
            expect(result.revision).toMatchObject({ state: 'ready' });
            return revisionId;
        };

        const me = await expectTool<{ groups: { id: string }[]; via: string }>(
            client,
            'whoami'
        );
        expect(me).toMatchObject({ via: 'mcp', groups: [{ id: groupId }] });
        const id = newTranslationId();
        await expectTool(client, 'create_resource', {
            kind: 'translation',
            id,
            groupId,
            targets: ['free', 'private'],
        });
        const revisionId = await importWith(
            {
                'metadata.json': JSON.stringify(metadataFor(id)),
                'GEN.usfm': text(usfm('GEN', 'In the beginning')),
                'EXO.usfm': text(usfm('EXO')),
            },
            { message: 'First' }
        );
        const { content } = await expectTool<{ content: unknown }>(
            client,
            'get_preview',
            { revisionId, path: 'GEN/1.json' }
        );
        expect(JSON.stringify(content)).toContain('In the beginning');
        expect(
            (
                await callTool(client, 'get_preview', {
                    revisionId,
                    path: 'x.json',
                })
            ).code
        ).toBe('not_found');

        const link = await expectTool<{ booksUrl: string }>(
            client,
            'get_preview_link',
            { revisionId }
        );
        const { pathname } = new URL(link.booksUrl);
        expect((await send(null, 'GET', pathname)).status).toBe(200);

        // Nothing happens without a confirmation.
        const asked = await callTool(client, 'publish_revision', {
            revisionId,
        });
        expect(asked).toMatchObject({
            code: 'confirmation_required',
            summary: {
                resource: { id, status: 'draft' },
                diff: {
                    comparedWith: 'nothing',
                    books: [{ change: 'added' }, { change: 'added' }],
                    chapters: { added: 2, changed: 0, removed: 0 },
                    verses: { added: 4, changed: 0, removed: 0 },
                },
            },
        });
        expect(listedIds()).not.toContain(id);
        const publish = async (revisionId: string) => {
            const { job } = await expectTool<
                z.infer<typeof PublishResultSchema>
            >(client, 'publish_revision', { revisionId, confirm: true });
            await waitFor(job?.id ?? '');
        };
        await publish(revisionId);
        expect(listedIds()).toContain(id);

        // Only the files that change have to be sent.
        const next = await importWith(
            {
                'metadata.json': JSON.stringify(
                    metadataFor(id, { name: 'New name' })
                ),
                'GEN.usfm': text(usfm('GEN', 'In the very beginning')),
                'LEV.usfm': text(usfm('LEV')),
            },
            { fromVersion: 1 }
        );
        const diff = await expectTool<z.infer<typeof RevisionDiffSchema>>(
            client,
            'diff_revision',
            { revisionId: next }
        );
        expect(diff).toEqual({
            revisionId: next,
            comparedWith: 'live_revision',
            base: { revisionId, number: 1 },
            liveRevisionId: revisionId,
            metadata: [{ field: 'name', before: 'Test', after: 'New name' }],
            books: [
                {
                    id: 'GEN',
                    name: 'Name of GEN',
                    change: 'changed',
                    chapters: { added: 0, changed: 1, removed: 0 },
                    verses: { added: 0, changed: 1, removed: 0 },
                },
                {
                    id: 'LEV',
                    name: 'Name of LEV',
                    change: 'added',
                    chapters: { added: 1, changed: 0, removed: 0 },
                    verses: { added: 2, changed: 0, removed: 0 },
                },
            ],
            chapters: { added: 1, changed: 1, removed: 0 },
            verses: { added: 2, changed: 1, removed: 0 },
            profiles: [],
            entities: [],
            changedVerses: ['GEN 1:1'],
        });
        await publish(next);
        expect(JSON.stringify(bucket.json(`/api/${id}/GEN/1.json`))).toContain(
            'In the very beginning'
        );

        // Everything that the agent did can be seen.
        const { entries } = await expectTool<{
            entries: z.infer<typeof AuditEntrySchema>[];
        }>(await connectAs(owner), 'list_audit_log', {
            groupId,
            target: `translation/${id}`,
            limit: 200,
        });
        const byAgent = entries.filter((e) => e.via === 'mcp');
        expect(byAgent.map((e) => e.action).reverse()).toEqual([
            'resource.create',
            'revision.create',
            'revision.update',
            'revision.update',
            'revision.update',
            'revision.submit',
            'revision.share_preview',
            'resource.publish',
            'revision.create',
            'revision.update',
            'revision.update',
            'revision.update',
            'revision.submit',
            'resource.publish',
        ]);
        expect(new Set(byAgent.map((e) => e.clientName))).toEqual(
            new Set(['My agent'])
        );
        expect(new Set(entries.map((e) => e.via))).toEqual(
            new Set(['mcp', 'system'])
        );
    }, 60_000);

    it('has to confirm what can not be undone', async () => {
        const t = await createFreeTranslation();
        const files = {
            'metadata.json': metadataFile(t.id),
            'GEN.usfm': usfm('GEN'),
        };
        await publishFiles(t, files);
        await publishFiles(t, { ...files, 'GEN.usfm': usfm('GEN', 'New') });
        const key = { id: t.id };
        const admin = await connectAs(await createUser({ admin: true }));
        const client = await connectAs(t.editor);
        const status = async () =>
            (
                await expectTool<z.infer<typeof ResourceSchema>>(
                    client,
                    'get_resource',
                    key
                )
            ).status;

        for (const [name, args] of [
            ['unpublish_resource', key],
            ['delete_resource', key],
            ['purge_source_version', { ...key, number: 1, reason: 'x' }],
        ] as const) {
            for (const extra of [{}, { confirm: false }]) {
                const { code, summary } = await callTool(admin, name, {
                    ...args,
                    ...extra,
                });
                expect(code, name).toBe('confirmation_required');
                expect(JSON.stringify(summary)).toContain(t.id);
            }
        }
        // Someone who can't do it isn't asked to confirm it.
        expect(
            (
                await callTool(client, 'purge_source_version', {
                    ...key,
                    number: 1,
                    reason: 'x',
                })
            ).code
        ).toBe('forbidden');
        expect(await status()).toBe('published');

        const purged = await expectTool(admin, 'purge_source_version', {
            ...key,
            number: 1,
            reason: 'x',
            confirm: true,
        });
        expect(purged).toMatchObject({ purgeReason: 'x' });
        const { job } = await expectTool<{ job: Job }>(
            client,
            'unpublish_resource',
            { ...key, confirm: true }
        );
        await waitForJob(job.id);
        expect(await status()).toBe('unpublished');
        expect(
            await expectTool(client, 'delete_resource', {
                ...key,
                confirm: true,
            })
        ).toEqual({ job: null });
    }, 60_000);

    it('reads and downloads sources', async () => {
        const t = await createFreeTranslation();
        const binary = new Uint8Array([0xff, 0, 1, 2]);
        const metadata = metadataFile(t.id);
        const { revision } = await importFiles(t, {
            'metadata.json': metadata,
            'GEN.usfm': usfm('GEN'),
            'cover.png': binary,
        });
        const client = await connectAs(t.editor);
        const key = { id: t.id, number: revision.number };
        expect(
            await expectTool(client, 'get_source_file', {
                ...key,
                path: 'metadata.json',
            })
        ).toMatchObject({ text: text(metadata), base64: null });
        expect(
            await expectTool(client, 'get_source_file', {
                ...key,
                path: 'cover.png',
            })
        ).toMatchObject({ text: null, base64: '/wABAg==' });

        const link = async (args = {}) =>
            new URL(
                (
                    await expectTool<{ url: string }>(
                        client,
                        'get_source_download_url',
                        { ...key, ...args }
                    )
                ).url
            ).pathname;
        const file = await send(null, 'GET', await link({ path: 'cover.png' }));
        expect(new Uint8Array(await file.arrayBuffer())).toEqual(binary);
        expect(file.headers.get('Content-Disposition')).toContain('attachment');
        const zip = await link();
        const all = await unzip(
            new Uint8Array(await (await send(null, 'GET', zip)).arrayBuffer())
        );
        expect(Object.keys(all).sort()).toEqual([
            'GEN.usfm',
            'cover.png',
            'metadata.json',
        ]);

        // Links stop working along with the access of whoever made them.
        await api(
            t.owner,
            'DELETE',
            `/v1/groups/${t.groupId}/members/${t.editor.userId}`
        );
        expect((await send(null, 'GET', zip)).status).toBe(403);
        expect((await send(null, 'GET', '/downloads/fubd_x')).status).toBe(404);
    });

    it('can send binary files, and learns what is wrong with a call', async () => {
        const t = await createFreeTranslation();
        const client = await connectAs(t.editor);
        const { id: revisionId } = await expectTool<Revision>(
            client,
            'create_revision',
            { id: t.id }
        );
        expect(
            await expectTool(client, 'put_revision_file', {
                revisionId,
                path: 'a.bin',
                base64: '/wABAg==',
            })
        ).toEqual({ path: 'a.bin', size: 4 });
        expect(
            await expectTool(client, 'update_revision', {
                revisionId,
                message: 'Typos',
            })
        ).toMatchObject({ id: revisionId, message: 'Typos' });
        const both = { revisionId, path: 'a', text: 'a', base64: 'YQ==' };
        expect((await callTool(client, 'put_revision_file', both)).code).toBe(
            'validation_failed'
        );
        const { code } = await callTool(client, 'create_revision', {
            id: t.id,
            fromVersion: 'one',
        });
        expect(code).toContain('fromVersion');
        const large = 'x'.repeat(5 * 1024 * 1024 + 1);
        expect(
            (
                await callTool(client, 'put_revision_file', {
                    revisionId,
                    path: 'large.usfm',
                    text: large,
                })
            ).code
        ).toBe('limit_exceeded');
    });
});
