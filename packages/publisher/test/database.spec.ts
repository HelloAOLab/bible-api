import { describe, expect, it } from 'vitest';
import {
    api,
    client,
    createTestGroup,
    createTestResource,
    createTestToken,
    useFakeServices,
} from './helpers/publisher.js';
import {
    createTranslation,
    importFiles,
    newRevision,
    putFiles,
    usfm,
} from './helpers/sources.js';

useFakeServices();

const TABLES = [
    'api_tokens',
    'approvals',
    'audit_log',
    'destinations',
    'group_invites',
    'group_members',
    'groups',
    'jobs',
    'pending_deletes',
    'profiles',
    'proposal_files',
    'proposals',
    'publications',
    'resource_upstreams',
    'resources',
    'revision_files',
    'revisions',
    'source_blobs',
    'source_version_files',
    'source_versions',
    'upstream_providers',
    'upstream_translations',
];

it('covers every table', async () => {
    const rows = await client<{ relname: string; relrowsecurity: boolean }[]>`
        select relname, relrowsecurity from pg_class
        where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
        order by relname`;
    expect(rows).toEqual(
        TABLES.map((relname) => ({ relname, relrowsecurity: true }))
    );
});

// The roles that Supabase's Data API uses. They have grants on every table, so only row-level security protects them.
describe.each(['anon', 'authenticated'])('as the %s role', (role) => {
    it(
        'returns no rows, and accepts no changes',
        { timeout: 30_000 },
        async () => {
            const { groupId, owner, editor } = await createTestGroup();
            await createTestResource(groupId, owner, { status: 'published' });
            await createTestToken(owner, ['read']);
            await api(owner, 'POST', `/v1/groups/${groupId}/invites`, {
                email: 'someone@example.org',
                role: 'editor',
            });
            const translation = await createTranslation();
            await importFiles(translation, { 'GEN.usfm': usfm('GEN') });
            const proposal = await api<{ id: string }>(
                translation.editor,
                'POST',
                `${translation.path}/proposals`,
                { message: 'x' }
            );
            await api(
                translation.editor,
                'PUT',
                `/v1/proposals/${proposal.body.id}/files/${encodeURIComponent('audio/ann/GEN/1.mp3')}`,
                usfm('GEN')
            );
            const { id, editor: requester } = translation;
            await client`insert into approvals (kind, resource_id, revision_id, targets, state, requested_by)
                select 'translation', ${id}, id, '{free}', 'rejected', ${requester.userId}
                from revisions where resource_id = ${id}`;
            const url = `s3://${id}`;
            await client`insert into destinations (url) values (${url})`;
            await client`insert into pending_deletes (destination, path, kind, resource_id, request)
                values (${url}, '/x', 'translation', ${id}, 1)`;
            await client`insert into publications (destination, kind, resource_id, sha256, generator_version, files, merged)
                values (${url}, 'translation', ${id}, '', '', '{}', '{}')`;
            // The tests of updates leave these alone.
            await client`insert into upstream_providers (provider) values ('bsb') on conflict do nothing`;
            await client`insert into upstream_translations
                (provider, source_id, translation_id, name, language, website, fingerprint, details, gone_at)
                values ('ebible', ${`audit-${id}`}, ${id}, '', '', '', '', '{}', now())`;
            await client`insert into resource_upstreams (kind, resource_id, provider, source_id, mode, user_id)
                values ('translation', ${id}, 'ebible', ${`audit-${id}`}, 'off', ${requester.userId})`;
            const open = await newRevision(
                translation.editor,
                translation.path
            );
            await putFiles(translation.editor, open.id, {
                'GEN.usfm': usfm('GEN'),
            });
            const claims = JSON.stringify({ sub: owner.userId, role });

            for (const table of TABLES) {
                const [all] = await client<{ count: number }[]>`
                select count(*)::int as count from ${client(table)}`;
                expect(all?.count, table).toBeGreaterThan(0);

                await client.begin(async (tx) => {
                    await tx`select set_config('request.jwt.claims', ${claims}, true)`;
                    await tx`set local role ${tx(role)}`;
                    expect(await tx`select * from ${tx(table)}`, table).toEqual(
                        []
                    );
                    const deleted = await tx`delete from ${tx(table)}`;
                    expect(deleted.count, table).toBe(0);
                });
            }

            await expect(
                client.begin(async (tx) => {
                    await tx`set local role ${tx(role)}`;
                    await tx`insert into group_members (group_id, user_id, role, added_by)
                    values (${groupId}, ${editor.userId}, 'owner', ${editor.userId})`;
                })
            ).rejects.toThrow('row-level security');
            await expect(
                client.begin(async (tx) => {
                    await tx`set local role ${tx(role)}`;
                    await tx`select * from publisher_private.user_emails(array[${owner.userId}::uuid])`;
                })
            ).rejects.toThrow('permission denied');
        }
    );
});

it.each([
    ['update audit_log', "update audit_log set action = 'x'"],
    ['delete from audit_log', 'delete from audit_log'],
    [
        'change the files of a source version',
        "update source_version_files set path = 'x'",
    ],
    ['delete a source version', 'delete from source_versions'],
    ['read auth.users', 'select * from auth.users'],
])("the Worker can't %s", async (_, query) => {
    await expect(
        client.begin(async (tx) => {
            await tx`set local role publisher_app`;
            await tx.unsafe(query);
        })
    ).rejects.toThrow('permission denied');
});
