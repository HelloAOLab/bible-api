/**
 * Prints what the publisher makes of translations on this computer, as JSON: their books, hashes and problems.
 * A test of the CLI uses it to check that both import translations in the same way.
 *
 * Usage: tsx scripts/parse-translation.ts <folder with metadata.json and the files>...
 */
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { bookOrderMap } from '@helloao/tools/generation/book-order.js';
import { hashContent } from '../src/imports/content-hash.js';
import {
    checkMetadata,
    TranslationMetadataSchema,
} from '../src/imports/metadata-schema.js';
import { parseSource } from '../src/imports/parse-source.js';

const order = (id: string) => bookOrderMap.get(id) ?? 0;

function readMetadata(folder: string) {
    const fields = JSON.parse(
        readFileSync(join(folder, 'metadata.json'), 'utf-8')
    ) as Record<string, unknown>;
    const { metadata } = checkMetadata(
        fields,
        String(fields.id),
        TranslationMetadataSchema
    );
    if (!metadata) {
        throw new Error(`The metadata of ${folder} is not valid`);
    }
    return metadata;
}

const translations = process.argv.slice(2).map((folder) => {
    const metadata = readMetadata(folder);
    const results = readdirSync(folder).flatMap((name) => {
        const type = extname(name).slice(1);
        if (type !== 'usfm' && type !== 'usx') {
            return [];
        }
        const text = readFileSync(join(folder, name), 'utf-8');
        return [parseSource(text, type, metadata).result];
    });
    const books = results
        .flatMap((result) => result.books)
        .sort((a, b) => order(a.id) - order(b.id));
    return {
        sha256: hashContent(metadata, books),
        books: books.map(({ id, sha256, chapters, verses }) => ({
            id,
            sha256,
            chapters,
            verses,
        })),
        errors: results.flatMap((result) => result.issues.errors),
    };
});
process.stdout.write(JSON.stringify(translations));
