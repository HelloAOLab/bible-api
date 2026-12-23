import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PACKAGE_DIR = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '..'
);

/**
 * The directory that the index files are written to. The paths in it are the R2 keys.
 */
export const INDEX_DIR = path.resolve(PACKAGE_DIR, '../../build/search-index');

export const BUCKET = 'bible-search-index';
