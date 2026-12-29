/**
 * Writes the API files of a translation on this computer, the way that the publisher makes them: one book at a time.
 * Prints what it adds to the merged files, as JSON.
 * A test of the CLI uses it to check that both publish the same files.
 *
 * Usage: tsx scripts/build-translation.ts <output folder> <folder with metadata.json and the files>
 */
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { bookOrderMap } from '@helloao/tools/generation/book-order.js';
import { RevisionIdSchema } from '../src/ids.js';
import { hashContent } from '../src/imports/content-hash.js';
import {
    checkMetadata,
    TranslationMetadataSchema,
} from '../src/imports/metadata-schema.js';
import { parseSource } from '../src/imports/parse-source.js';
import { saveParsed } from '../src/imports/parsed-files.js';
import { TranslationBuild } from '../src/publishing/translation-build.js';

const order = (id: string) => bookOrderMap.get(id) ?? 0;

/** The parts of an R2 bucket that a build needs, in memory. */
function createBucket(): R2Bucket {
    const objects = new Map<string, Uint8Array<ArrayBuffer>>();
    const toBytes = async (value: BodyInit) =>
        new Uint8Array(await new Response(value).arrayBuffer());
    const bucket = {
        put: async (key: string, value: BodyInit) => {
            objects.set(key, await toBytes(value));
        },
        get: (key: string) => {
            const bytes = objects.get(key);
            return Promise.resolve(
                bytes
                    ? {
                          body: new Response(bytes).body,
                          uploaded: new Date(),
                      }
                    : null
            );
        },
        createMultipartUpload: (key: string) => {
            const parts: Uint8Array<ArrayBuffer>[] = [];
            return Promise.resolve({
                uploadPart: async (number: number, value: BodyInit) => {
                    parts[number - 1] = await toBytes(value);
                },
                complete: async () => {
                    objects.set(key, await toBytes(new Blob(parts)));
                },
            });
        },
    };
    return bucket as unknown as R2Bucket;
}

const [output = '', folder = ''] = process.argv.slice(2);

function write(path: string, content: string) {
    const file = join(output, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, content);
}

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

const metadata = readMetadata(folder);
const bucket = createBucket();
const books: { id: string; sha256: string; key: string }[] = [];
for (const name of readdirSync(folder)) {
    const type = extname(name).slice(1);
    if (type !== 'usfm' && type !== 'usx') {
        continue;
    }
    const text = readFileSync(join(folder, name), 'utf-8');
    const parsed = parseSource(text, type, metadata);
    const key = `parsed/${name}`;
    await saveParsed(bucket, key, parsed.books, parsed.result);
    books.push(...parsed.result.books.map((b) => ({ ...b, key })));
}
books.sort((a, b) => order(a.id) - order(b.id));

const build = new TranslationBuild(
    bucket,
    {
        kind: 'translation',
        revisionId: RevisionIdSchema.parse(crypto.randomUUID()),
        contentSha256: hashContent(metadata, books),
        parsedBooks: books.map(({ id, key }) => ({ bookId: id, key })),
        readMetadata: () => Promise.resolve(metadata),
        readBlob: () => Promise.reject(new Error('There is no audio')),
    },
    null
);
await build.buildComplete();
await build.finish();
const manifest = await build.manifest();
if (!manifest) {
    throw new Error('The build has no manifest');
}

const written = new Set<string>();
for (const { id } of books) {
    for (const { path, content } of (await build.buildBook(id)).files) {
        write(path, content);
        written.add(path);
    }
}
for (const path of Object.keys(manifest.files)) {
    if (!written.has(path)) {
        const content = await build.readFile(path);
        if (content === null) {
            throw new Error(`The build has no ${path}`);
        }
        write(path, await new Response(content).text());
    }
}
process.stdout.write(JSON.stringify(manifest.merged));
