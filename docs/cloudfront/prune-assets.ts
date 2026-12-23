// Deletes the docs bundles that no build has used for a while from S3. Run by
// .github/workflows/deploy-docs-s3.yml after a deploy:
//
//   AWS_S3_BUCKET=... node docs/cloudfront/prune-assets.ts <built assets dir>
//
// See staleAssets.ts for how it picks them.

import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { type AssetObject, KEEP_DAYS, staleAssets } from './staleAssets.ts';

const PREFIX = 'docs/assets/';
// S3 takes up to 1000 keys per request, but they are passed as one command line
// argument, which Linux limits to 128 KB.
const BATCH = 500;

const bucket = process.env.AWS_S3_BUCKET;
const assetsDir = process.argv[2];
if (!bucket || !assetsDir) {
    throw new Error('Usage: AWS_S3_BUCKET=<bucket> prune-assets.ts <dir>');
}

function s3api(...args: string[]) {
    const output = execFileSync(
        'aws',
        ['s3api', ...args, '--bucket', bucket!, '--output', 'json'],
        {
            encoding: 'utf8',
            maxBuffer: 1024 * 1024 * 1024,
            stdio: ['ignore', 'pipe', 'inherit'],
        }
    );
    return output.trim() ? JSON.parse(output) : {};
}

const current = new Set(
    readdirSync(assetsDir, { recursive: true, encoding: 'utf8' }).map(
        (file) => PREFIX + file
    )
);
const objects: AssetObject[] =
    s3api('list-objects-v2', '--prefix', PREFIX).Contents ?? [];
const stale = staleAssets(objects, current, Date.now());

for (let i = 0; i < stale.length; i += BATCH) {
    const Objects = stale.slice(i, i + BATCH).map((Key) => ({ Key }));
    // S3 reports keys it could not delete in the response, and the CLI still
    // exits with 0.
    const { Errors } = s3api(
        'delete-objects',
        '--delete',
        JSON.stringify({ Objects, Quiet: true })
    );
    if (Errors?.length) {
        throw new Error(`Could not delete: ${JSON.stringify(Errors)}`);
    }
}

console.log(
    `Deleted ${stale.length} of ${objects.length} bundles, unused for ${KEEP_DAYS} days.`
);
