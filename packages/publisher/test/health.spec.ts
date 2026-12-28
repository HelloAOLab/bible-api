import { expect, it } from 'vitest';
import { api, client, useFakeServices } from './helpers/publisher.js';

useFakeServices();

it('reports that the database and both buckets are reachable', async () => {
    const { status, body } = await api(null, 'GET', '/healthz');
    expect(status).toBe(200);
    expect(body).toMatchObject({
        ok: true,
        checks: { database: true, stagingBucket: true, sourcesBucket: true },
    });
});

it('leaves no database connections open after the requests', async () => {
    const countConnections = async () => {
        const [row] = await client<{ count: number }[]>`
            select count(*)::int as count from pg_stat_activity
            where usename = 'publisher_app' and datname = current_database()
            and query like '%from profiles limit 1%'`;
        return row?.count;
    };
    for (let i = 0; i < 30; i++) {
        await api(null, 'GET', '/healthz');
    }
    await expect.poll(countConnections, { timeout: 5000 }).toBeLessThan(5);
});

it('tells everyone how to sign in', async () => {
    const { status, body } = await api(null, 'GET', '/v1/config');
    expect(status).toBe(200);
    expect(body).toEqual({
        supabaseUrl: 'https://project.supabase.test',
        supabasePublishableKey: 'sb_publishable_test',
        mcpUrl: 'https://publisher.test/mcp',
        apiUrl: 'https://api.test',
        targets: ['free', 'private'],
    });
});
