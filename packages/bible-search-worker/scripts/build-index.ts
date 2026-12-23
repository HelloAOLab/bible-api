/**
 * Builds the search index of the given translations.
 *
 * Usage: pnpm build:index <translation ID or path to a complete.json file...>
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { buildIndex, type CompleteTranslation } from '../src/build.js';
import { INDEX_DIR } from './paths.js';

const API = 'https://bible.helloao.org/api';

async function load(source: string): Promise<CompleteTranslation> {
    if (existsSync(source)) {
        return JSON.parse(await readFile(source, 'utf-8'));
    }
    const url = `${API}/${encodeURIComponent(source)}/complete.json`;
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`${url} returned ${response.status}`);
    }
    return (await response.json()) as CompleteTranslation;
}

const sources = process.argv.slice(2);
if (sources.length === 0) {
    console.error('Usage: pnpm build:index <translation ID or path...>');
    process.exit(1);
}

for (const source of sources) {
    const input = await load(source);
    const start = performance.now();
    const { manifest, files } = buildIndex(input);
    const elapsed = Math.round(performance.now() - start);
    for (const { key, data } of files) {
        const file = path.join(INDEX_DIR, key);
        await mkdir(path.dirname(file), { recursive: true });
        await writeFile(file, data);
    }
    const sizes = files
        .slice(0, 3)
        .map(
            (f) =>
                `${path.basename(f.key)} ${(f.data.length / 1e6).toFixed(2)} MB`
        );
    console.log(
        `${input.translation.id}: ${manifest.verses} verses, ${manifest.terms} terms, ${sizes.join(', ')} (${elapsed} ms)`
    );
}
