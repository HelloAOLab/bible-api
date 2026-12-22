/// <reference types="@cloudflare/vitest-plugin/types" />

declare namespace Cloudflare {
    interface Env {
        /** Connects as the owner of the database, to set up what tests need. Only exists in tests (see vitest.config.ts). */
        TEST_ADMIN_DB: Hyperdrive;
    }
    interface GlobalProps {
        mainModule: typeof import('../src/index.js');
    }
}
