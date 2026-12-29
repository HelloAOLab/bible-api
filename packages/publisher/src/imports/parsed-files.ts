import type {
    DatasetAuthorText,
    DatasetTranslationBook,
} from '@helloao/tools/generation/dataset.js';
import type { ResourceId, Sha256 } from '../ids.js';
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
export async function loadResult<T>(
    bucket: R2Bucket,
    key: string
): Promise<T | null> {
    const object = await bucket.get(resultKey(key));
    // Only this Worker writes to the bucket, except for uploads, which have other keys.
    return object && (await object.json<T>());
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

export const saveBooks = (
    bucket: R2Bucket,
    key: string,
    books: DatasetTranslationBook[]
) => saveCompressed(bucket, key, books);

/** Keeps the result of parsing a text of an author, along with the text if it has no errors. */
export async function saveParsedText(
    bucket: R2Bucket,
    key: string,
    text: DatasetAuthorText | null,
    result: object
) {
    if (text) {
        await saveCompressed(bucket, key, text);
    }
    await bucket.put(resultKey(key), JSON.stringify(result));
}

async function saveCompressed(bucket: R2Bucket, key: string, value: unknown) {
    const compressed = new Response(JSON.stringify(value)).body?.pipeThrough(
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
export const loadBooks = (bucket: R2Bucket, key: string) =>
    loadCompressed<DatasetTranslationBook[]>(bucket, key);

/** Reads a parsed text of an author. */
export const loadParsedText = (bucket: R2Bucket, key: string) =>
    loadCompressed<DatasetAuthorText>(bucket, key);

async function loadCompressed<T>(bucket: R2Bucket, key: string): Promise<T> {
    const object = await bucket.get(key);
    if (!object) {
        throw new Error(`There is no parsed file ${key}`);
    }
    return await new Response(
        object.body.pipeThrough(new DecompressionStream('gzip'))
    ).json<T>();
}

/** The key of a text of an author, which depends on all of its files. */
export const parsedTextKey = (
    /** The first of its files. The text is deleted along with it. */
    sha256: Sha256,
    authorId: ResourceId,
    filesHash: string,
    processorVersion: string
) => `${parsedPrefix(sha256)}${processorVersion}/${authorId}/${filesHash}/text`;

/** Deletes the texts of an author that were parsed from a file, except for the ones that are used. */
export async function deleteParsedTextsOf(
    bucket: R2Bucket,
    sha256: Sha256,
    authorId: ResourceId,
    used: ReadonlySet<string>
) {
    let cursor: string | undefined;
    do {
        const list = await bucket.list({
            prefix: parsedPrefix(sha256),
            ...(cursor !== undefined && { cursor }),
        });
        await deleteObjects(
            bucket,
            list.objects
                .map((o) => o.key)
                .filter(
                    (key) =>
                        key.split('/')[3] === authorId &&
                        !used.has(key.replace(/\.result\.json$/, ''))
                )
        );
        cursor = list.truncated ? list.cursor : undefined;
    } while (cursor !== undefined);
}

export async function deleteParsed(bucket: R2Bucket, keys: readonly string[]) {
    // The results first, because they mean that the books are there.
    await deleteObjects(bucket, keys.map(resultKey));
    await deleteObjects(bucket, [...keys]);
}
