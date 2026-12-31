/**
 * Runs wrangler for the publisher (packages/publisher), and injects the hashes of the processing code into the Worker,
 * the same way that build.ts does for the CLI. Both need the same hashes to agree on which files are up to date.
 */
import { spawnSync } from 'child_process';
import { getCodeHashes } from './code-hashes.js';

const args = process.argv.slice(2);
const hashes = await getCodeHashes();
const result = spawnSync(
    'wrangler',
    [...args, '--define', `__HELLOAO_CODE_HASHES__:${JSON.stringify(hashes)}`],
    { stdio: 'inherit' }
);
if (result.error) {
    throw result.error;
}
process.exit(result.status ?? 1);
