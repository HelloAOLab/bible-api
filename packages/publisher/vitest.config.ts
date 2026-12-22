import { cloudflareTest } from '@cloudflare/vitest-plugin';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

// The tests run in workerd, against a real Postgres server (see test/global-setup.ts).
export default defineConfig({
    plugins: [
        cloudflareTest(({ inject }) => ({
            wrangler: { configPath: './wrangler.jsonc' },
            miniflare: {
                bindings: {
                    SUPABASE_URL: 'https://project.supabase.test',
                    DASHBOARD_URL: 'https://publisher.test',
                    RESEND_API_KEY: 'resend-key',
                },
                hyperdrives: {
                    HYPERDRIVE: inject('appDatabaseUrl'),
                    TEST_ADMIN_DB: inject('adminDatabaseUrl'),
                },
            },
        })),
    ],
    resolve: {
        alias: {
            '@helloao/tools': path.resolve(
                import.meta.dirname,
                '../helloao-tools'
            ),
        },
    },
    test: {
        globalSetup: './test/global-setup.ts',
        include: ['test/**/*.spec.ts'],
        typecheck: {
            enabled: true,
            include: ['test/**/*.test-d.ts'],
            tsconfig: './tsconfig.json',
        },
    },
});
