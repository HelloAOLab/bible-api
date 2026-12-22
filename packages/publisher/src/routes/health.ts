import { createRoute, z } from '@hono/zod-openapi';
import { sql } from 'drizzle-orm';
import type { CodeHashes } from '@helloao/tools/publishing/versions.js';
import { connect } from '../db/client.js';
import { json, type App } from './common.js';

declare const __HELLOAO_CODE_HASHES__: CodeHashes;

const HealthSchema = z
    .object({
        ok: z.boolean(),
        checks: z.object({
            database: z.boolean(),
            stagingBucket: z.boolean(),
            sourcesBucket: z.boolean(),
        }),
        codeHashes: z.record(z.string(), z.string()).nullable().openapi({
            description:
                'The versions of the processing code, to compare with the CLI',
        }),
    })
    .openapi('Health');

async function works(name: string, check: () => Promise<unknown>) {
    try {
        await check();
        return true;
    } catch (error) {
        console.error(`Health check failed: ${name}`, error);
        return false;
    }
}

export function registerHealthRoute(app: App) {
    app.openapi(
        createRoute({
            method: 'get',
            path: '/healthz',
            operationId: 'getHealth',
            summary: 'Check that the database and the buckets can be reached',
            responses: {
                200: json(HealthSchema, 'Everything works'),
                503: json(HealthSchema, 'Something is not reachable'),
            },
        }),
        async (c) => {
            const [database, stagingBucket, sourcesBucket] = await Promise.all([
                works('database', () =>
                    connect(c.env.HYPERDRIVE.connectionString).execute(
                        sql`select now() from profiles limit 1`
                    )
                ),
                works('staging bucket', () =>
                    c.env.STAGING_BUCKET.list({ limit: 1 })
                ),
                works('sources bucket', () =>
                    c.env.SOURCES_BUCKET.list({ limit: 1 })
                ),
            ]);
            const ok = database && stagingBucket && sourcesBucket;
            const codeHashes =
                typeof __HELLOAO_CODE_HASHES__ === 'undefined'
                    ? null
                    : { ...__HELLOAO_CODE_HASHES__ };
            return c.json(
                {
                    ok,
                    checks: { database, stagingBucket, sourcesBucket },
                    codeHashes,
                },
                ok ? 200 : 503
            );
        }
    );
}
