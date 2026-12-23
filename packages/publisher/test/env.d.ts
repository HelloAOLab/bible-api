/// <reference types="@cloudflare/vitest-plugin/types" />

declare namespace Cloudflare {
    interface Env {
        /** Connects as the owner of the database, to set up what tests need. Only exists in tests (see vitest.config.ts). */
        TEST_ADMIN_DB: Hyperdrive;
        /** An empty database, for testing that the sources can be restored. */
        TEST_RESTORED_DB: Hyperdrive;
    }
    interface GlobalProps {
        mainModule: typeof import('../src/index.js');
    }
}

interface ImportMeta {
    /** Vite's way of reading files from disk while the tests are built. */
    glob<T>(
        pattern: string | string[],
        options: { query: '?raw'; import: 'default'; eager: true }
    ): Record<string, T>;
}

declare module '*?raw' {
    const text: string;
    export default text;
}
