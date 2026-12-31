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
                    SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test',
                    PUBLISHER_URL: 'https://publisher.test',
                    DASHBOARD_URL: 'https://dashboard.test',
                    API_URL: 'https://api.test',
                    SES_REGION: 'eu-west-1',
                    SES_ACCESS_KEY_ID: 'ses-key-id',
                    SES_SECRET_ACCESS_KEY: 'ses-secret',
                    S3_ACCESS_KEY_ID: 's3-key-id',
                    S3_SECRET_ACCESS_KEY: 's3-secret',
                    CLOUDFRONT_DISTRIBUTION_ID: 'TESTDISTRIBUTION',
                    PRIVATE_API_URL: 'https://private.test',
                    PRIVATE_CLOUDFRONT_DISTRIBUTION_ID: 'PRIVATEDISTRIBUTION',
                    R2_ACCOUNT_ID: 'test-account',
                    R2_ACCESS_KEY_ID: 'r2-key-id',
                    R2_SECRET_ACCESS_KEY: 'r2-secret',
                },
                hyperdrives: {
                    HYPERDRIVE: inject('appDatabaseUrl'),
                    TEST_ADMIN_DB: inject('adminDatabaseUrl'),
                    TEST_RESTORED_DB: inject('restoredDatabaseUrl'),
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
        // The first test of a file waits for the Worker to start, and imports run in real workflows.
        testTimeout: 30_000,
        include: ['test/**/*.spec.ts'],
        typecheck: {
            enabled: true,
            include: ['test/**/*.test-d.ts'],
            tsconfig: './tsconfig.json',
        },
    },
});
