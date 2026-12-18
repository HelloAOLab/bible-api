import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { download } from './cache.js';

const source =
    'https://github.com/VictorUvarov/bible-api/releases/download/lexicon-voices-v1';
const inputs = {
    'daniel-aramaic':
        '508c21a64d80c84a1c62f7f5ffcbcdb28d59462c5e0b2d8ec2d8ff65d95c8199',
    thorsten:
        'e842243ba98c034ce1603cc1382868bdb2b76ab1dea471f64c15bd09cc1edefa',
    daniel: '0c0be4e052980887e81d3baf799cdb8a98930e38ac2d07bcbc190db0f4c14363',
    'daniel-greek':
        '5f2ce7711b7fe2525223af3a91e2d7a4ef705b5fb5fbf960ea4f05a0d2ef7b2e',
};
const digest =
    '6c64cc5a604c76cd04463bcd66773ed03ad820d76507da0a8be3568084770a29';

export async function voiceArchive(cache, override) {
    mkdirSync(cache, { recursive: true });
    if (override?.startsWith('https://')) {
        const file = join(cache, digest + '.tar');
        await download(override, file, digest, 300000);
        return file;
    }
    const file = override ?? join(cache, 'voices.tar');
    if (
        existsSync(file) &&
        createHash('sha256').update(readFileSync(file)).digest('hex') === digest
    )
        return file;
    if (override)
        throw new Error('Missing voice archive or unexpected checksum');

    for (const [label, hash] of Object.entries(inputs)) {
        const name = label + '.zip';
        console.log('Fetching verified voice set', label);
        await download(source + '/' + name, join(cache, name), hash, 300000);
    }
    execFileSync(
        'python3',
        ['scripts/pronunciation/pack_voices.py', cache, file, digest],
        { stdio: 'inherit' }
    );
    return file;
}
