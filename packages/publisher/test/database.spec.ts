import { describe, expect, it } from 'vitest';
import {
    api,
    client,
    createTestGroup,
    createTestResource,
    createTestToken,
    useFakeServices,
} from './helpers/publisher.js';

useFakeServices();

const TABLES = [
    'api_tokens',
    'audit_log',
    'group_invites',
    'group_members',
    'groups',
    'profiles',
    'resources',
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
    it('returns no rows, and accepts no changes', async () => {
        const { groupId, owner, editor } = await createTestGroup();
        await createTestResource(groupId, owner, { status: 'published' });
        await createTestToken(owner, ['read']);
        await api(owner, 'POST', `/v1/groups/${groupId}/invites`, {
            email: 'someone@example.org',
            role: 'editor',
        });
        const claims = JSON.stringify({ sub: owner.userId, role });

        for (const table of TABLES) {
            const [all] = await client<{ count: number }[]>`
                select count(*)::int as count from ${client(table)}`;
            expect(all?.count, table).toBeGreaterThan(0);

            await client.begin(async (tx) => {
                await tx`select set_config('request.jwt.claims', ${claims}, true)`;
                await tx`set local role ${tx(role)}`;
                expect(await tx`select * from ${tx(table)}`, table).toEqual([]);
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
    });
});

it.each([
    ['update audit_log', "update audit_log set action = 'x'"],
    ['delete from audit_log', 'delete from audit_log'],
    ['read auth.users', 'select * from auth.users'],
])("the Worker can't %s", async (_, query) => {
    await expect(
        client.begin(async (tx) => {
            await tx`set local role publisher_app`;
            await tx.unsafe(query);
        })
    ).rejects.toThrow('permission denied');
});
