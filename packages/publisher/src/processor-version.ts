import type { CodeHashes } from '@helloao/tools/publishing/versions.js';

declare const __HELLOAO_CODE_HASHES__: CodeHashes;

/** The hashes of the processing code, which the build injects. Null in tests. */
export const CODE_HASHES: CodeHashes | null =
    typeof __HELLOAO_CODE_HASHES__ === 'undefined'
        ? null
        : __HELLOAO_CODE_HASHES__;

/** Raise this when a change in `src/imports` gives other results for the same files. */
const IMPORT_VERSION = 1;

/** Changes whenever the parsers do, which makes everything that was parsed before out of date. */
export const PROCESSOR_VERSION = `${CODE_HASHES?.dataset.slice(0, 16) ?? 'dev'}-${IMPORT_VERSION}`;

/** The same for the texts of authors. */
export const TEXTS_VERSION = `texts-${CODE_HASHES?.texts?.slice(0, 16) ?? 'dev'}-${IMPORT_VERSION}`;
