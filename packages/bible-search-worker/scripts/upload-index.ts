/**
 * Uploads the current build of every generated index to R2.
 *
 * Usage: pnpm upload:local   (the bucket that `wrangler dev` uses)
 *        pnpm upload:remote  (the real bucket)
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import {
    FORMAT_VERSION,
    buildKey,
    manifestKey,
    type Manifest,
} from '../src/format.js';
import { BUCKET, INDEX_DIR, PACKAGE_DIR } from './paths.js';

const target = process.argv[2];
if (target !== '--local' && target !== '--remote') {
    console.error('Usage: upload-index.ts --local | --remote');
    process.exit(1);
}

for (const id of readdirSync(path.join(INDEX_DIR, `v${FORMAT_VERSION}`))) {
    const { build }: Manifest = JSON.parse(
        readFileSync(path.join(INDEX_DIR, manifestKey(id)), 'utf-8')
    );
    // The manifest is last, so searches never use a build that is only partly uploaded.
    const keys = [
        buildKey(id, build, 'core.bin'),
        buildKey(id, build, 'postings.bin'),
        buildKey(id, build, 'verses.bin'),
        manifestKey(id),
    ];
    for (const key of keys) {
        console.log(`Uploading ${key}`);
        execFileSync(
            'pnpm',
            [
                'exec',
                'wrangler',
                'r2',
                'object',
                'put',
                `${BUCKET}/${key}`,
                '--file',
                path.join(INDEX_DIR, key),
                target,
            ],
            { cwd: PACKAGE_DIR, stdio: ['ignore', 'ignore', 'inherit'] }
        );
    }
}
