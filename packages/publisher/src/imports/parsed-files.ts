import type { DatasetTranslationBook } from '@helloao/tools/generation/dataset.js';
import type { Sha256 } from '../ids.js';
import { deleteObjects } from '../storage/uploads.js';
import type { TranslationMetadata } from './metadata.js';
import type { FileResult } from './report.js';

// Parsed files are kept in the staging bucket. Their keys have everything that the result depends on, so that a file
// that is in many versions is only parsed once. A source's parsed files are deleted along with it.

/** What all parsed forms of a source file have in common. */
export function parsedPrefix(sha256: Sha256): string {
    return `parsed/${sha256}/`;
}

export function parsedKey(
    sha256: Sha256,
    fileType: string,
    { id, language }: Pick<TranslationMetadata, 'id' | 'language'>,
    processorVersion: string
): string {
    return `${parsedPrefix(sha256)}${processorVersion}/${id}/${language}/${fileType}`;
}

const resultKey = (key: string) => `${key}.result.json`;

/** Gets the result of parsing the file earlier, if it was. */
export async function loadResult(
    bucket: R2Bucket,
    key: string
): Promise<FileResult | null> {
    const object = await bucket.get(resultKey(key));
    // Only this Worker writes to the bucket, except for uploads, which have other keys.
    return object && (await object.json<FileResult>());
}

export async function saveParsed(
    bucket: R2Bucket,
    key: string,
    books: DatasetTranslationBook[],
    result: FileResult
) {
    await saveBooks(bucket, key, books);
    // Last, because its existence means that the books are there.
    await bucket.put(resultKey(key), JSON.stringify(result));
}

export async function saveBooks(
    bucket: R2Bucket,
    key: string,
    books: DatasetTranslationBook[]
) {
    const compressed = new Response(JSON.stringify(books)).body?.pipeThrough(
        new CompressionStream('gzip')
    );
    await bucket.put(key, await new Response(compressed).arrayBuffer());
}

/** The key of a book with its audio. It's next to the parsed file without it, so that they are deleted together. */
export const withAudioKey = (key: string, bookId: string, audioHash: string) =>
    `${key}.audio/${bookId}/${audioHash}`;

/** The key of the parsed file that audio was added to, or the same one if it has none. */
export const withoutAudio = (key: string) => key.replace(/\.audio\/.*$/, '');

/** Reads the books of a parsed file. */
export async function loadBooks(
    bucket: R2Bucket,
    key: string
): Promise<DatasetTranslationBook[]> {
    const object = await bucket.get(key);
    if (!object) {
        throw new Error(`There is no parsed file ${key}`);
    }
    return await new Response(
        object.body.pipeThrough(new DecompressionStream('gzip'))
    ).json<DatasetTranslationBook[]>();
}

export async function deleteParsed(bucket: R2Bucket, keys: readonly string[]) {
    // The results first, because they mean that the books are there.
    await deleteObjects(bucket, keys.map(resultKey));
    await deleteObjects(bucket, [...keys]);
}
