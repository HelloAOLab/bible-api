/**
 * Builds search indexes.
 *
 * Usage: pnpm build:index [translation...] [--commentaries <commentary...>]
 *
 * Each translation gets its own index. The commentaries are combined into one index per language,
 * which replaces the previous one, so list every commentary that it should have.
 * Both can be an ID, or the path of a complete.json file.
 */
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { BuiltIndex } from '../src/build.js';
import {
    buildCommentaryIndex,
    type CompleteCommentary,
} from '../src/commentaries.js';
import {
    buildTranslationIndex,
    type CompleteTranslation,
} from '../src/translations.js';
import { INDEX_DIR } from './paths.js';

const API = 'https://bible.helloao.org/api';

async function load<T>(source: string, prefix = ''): Promise<T> {
    if (existsSync(source)) {
        return JSON.parse(await readFile(source, 'utf-8'));
    }
    const url = `${API}/${prefix}${encodeURIComponent(source)}/complete.json`;
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`${url} returned ${response.status}`);
    }
    return (await response.json()) as T;
}

async function write(name: string, { manifest, files }: BuiltIndex) {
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
        `${name}: ${manifest.documents} documents, ${manifest.terms} terms, ${sizes.join(', ')}`
    );
}

const args = process.argv.slice(2);
const flag = args.indexOf('--commentaries');
const translations = flag < 0 ? args : args.slice(0, flag);
const commentaries = flag < 0 ? [] : args.slice(flag + 1);
if (translations.length + commentaries.length === 0) {
    console.error(
        'Usage: pnpm build:index [translation...] [--commentaries <commentary...>]'
    );
    process.exit(1);
}

for (const source of translations) {
    const input = await load<CompleteTranslation>(source);
    await write(input.translation.id, buildTranslationIndex(input));
}

// Find the languages first, so that only one commentary has to be in memory at a time.
const byLanguage = new Map<string, string[]>();
for (const source of commentaries) {
    const { commentary } = await load<CompleteCommentary>(source, 'c/');
    byLanguage.set(commentary.language, [
        ...(byLanguage.get(commentary.language) ?? []),
        source,
    ]);
}
for (const [language, sources] of byLanguage) {
    const inputs = async function* () {
        for (const source of sources) {
            yield await load<CompleteCommentary>(source, 'c/');
        }
    };
    await write(
        `commentaries (${language})`,
        await buildCommentaryIndex(language, inputs())
    );
}
