import {
    configure,
    Reader,
    Uint8ArrayReader,
    ZipReader,
    ZipWriter,
    type FileEntry,
} from '@zip.js/zip.js';
import { PublisherError } from '../errors.js';
import { LIMITS, type LimitName } from '../limits.js';
import { limitBytes, readAll } from '../storage/streams.js';
import { textLimitOf } from './audio-paths.js';
import { isClutter, parseFilePath, withoutCommonFolder } from './paths.js';

configure({ useWebWorkers: false });

const WINDOW_SIZE = 4 * 1024 * 1024;

/** Reads an archive in R2 in big pieces, because most of its files are small and every read of R2 takes a while. */
class R2Reader extends Reader<R2Bucket> {
    private window = new Uint8Array();
    private start = 0;

    constructor(
        private readonly bucket: R2Bucket,
        private readonly key: string,
        size: number
    ) {
        super(bucket);
        this.size = size;
    }

    override async readUint8Array(
        index: number,
        length: number
    ): Promise<Uint8Array> {
        const end = Math.min(index + length, this.size);
        if (index < this.start || end > this.start + this.window.byteLength) {
            // The list of files is at the end, and is read backwards from there.
            const offset = Math.max(
                0,
                Math.min(index, this.size - WINDOW_SIZE)
            );
            const object = await this.bucket.get(this.key, {
                range: {
                    offset,
                    length: Math.min(
                        Math.max(WINDOW_SIZE, end - offset),
                        this.size - offset
                    ),
                },
            });
            if (!object) {
                throw new Error(`There is no object ${this.key}`);
            }
            this.window = new Uint8Array(await object.arrayBuffer());
            this.start = offset;
        }
        return this.window.slice(index - this.start, end - this.start);
    }
}

export interface ExtractedFile {
    path: string;
    bytes: Uint8Array<ArrayBuffer>;
}

/** Extracts the files of a zip in R2, one at a time. The limits hold for what really comes out, not for what the zip says. */
export function extractZip(
    bucket: R2Bucket,
    key: string,
    size: number
): AsyncGenerator<ExtractedFile> {
    return extract(new R2Reader(bucket, key, size));
}

/** Extracts the files of a small zip that is in memory. Only the ones that are wanted, if that is given. */
export function extractZipBytes(
    bytes: Uint8Array<ArrayBuffer>,
    isWanted?: (path: string) => boolean
): AsyncGenerator<ExtractedFile> {
    return extract(new Uint8ArrayReader(bytes), isWanted);
}

async function* extract(
    source: Reader<unknown>,
    isWanted: (path: string) => boolean = () => true
): AsyncGenerator<ExtractedFile> {
    const reader = new ZipReader(source);
    try {
        const entries: FileEntry[] = [];
        let count = 0;
        let declaredSize = 0;
        for await (const entry of reader.getEntriesGenerator()) {
            count += 1;
            assertWithin('file_count', count);
            declaredSize += entry.uncompressedSize;
            assertWithin('expanded_size', declaredSize);
            if (
                !entry.directory &&
                !isClutter(entry.filename) &&
                isWanted(entry.filename)
            ) {
                entries.push(entry);
            }
        }
        if (entries.some((e) => e.encrypted)) {
            throw invalid('it is encrypted');
        }
        entries.forEach((e) => {
            assertWithin(textLimitOf(e.filename), e.uncompressedSize);
        });
        const paths = withoutCommonFolder(
            entries.map((e) => parseFilePath(e.filename))
        );
        if (new Set(paths).size < paths.length) {
            throw invalid('it has two files with the same path');
        }

        let expanded = 0;
        for (const [i, entry] of entries.entries()) {
            const { readable, writable } = limitBytes(
                textLimitOf(entry.filename)
            );
            const [bytes] = await Promise.all([
                readAll(readable),
                entry.getData(writable),
            ]);
            expanded += bytes.byteLength;
            assertWithin('expanded_size', expanded);
            yield { path: paths[i] ?? '', bytes };
        }
    } catch (error) {
        throw toArchiveError(error);
    } finally {
        await reader.close();
    }
}

function assertWithin(limit: LimitName, value: number) {
    if (value > LIMITS[limit]) {
        throw new PublisherError({ code: 'limit_exceeded', limit });
    }
}

function invalid(reason: string) {
    return new PublisherError({ code: 'archive_invalid', reason });
}

function toArchiveError(error: unknown): PublisherError {
    if (error instanceof PublisherError) {
        return error;
    }
    console.warn('Could not read a zip', error);
    return invalid('it is damaged, or has a format that is not supported');
}

/** Makes a zip while it's being read. `done` settles once everything was written, or failed. */
export function createZip(
    files: Iterable<{
        path: string;
        read: () => Promise<Uint8Array<ArrayBuffer>>;
    }>,
    modifiedAt: Date
): { stream: ReadableStream<Uint8Array>; done: Promise<void> } {
    const { readable, writable } = new TransformStream<
        Uint8Array,
        Uint8Array
    >();
    const write = async () => {
        const zip = new ZipWriter(writable, { lastModDate: modifiedAt });
        try {
            for (const { path, read } of files) {
                await zip.add(path, new Uint8ArrayReader(await read()));
            }
            await zip.close();
        } catch (error) {
            // The reader gets an error, instead of a zip that looks complete.
            await writable.abort(error).catch(() => undefined);
            throw error;
        }
    };
    return { stream: readable, done: write() };
}
