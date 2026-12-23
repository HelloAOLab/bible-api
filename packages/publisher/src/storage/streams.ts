import { LIMITS, type LimitName } from '../limits.js';
import { PublisherError } from '../errors.js';

/** Fails once more than the limit has been read, so that nothing depends on a size that someone else declared. */
export function limitBytes(
    limit: LimitName
): TransformStream<Uint8Array, Uint8Array> {
    let total = 0;
    return new TransformStream({
        transform(chunk, controller) {
            total += chunk.byteLength;
            if (total > LIMITS[limit]) {
                throw new PublisherError({ code: 'limit_exceeded', limit });
            }
            controller.enqueue(chunk);
        },
    });
}

/** Reads a whole stream into memory. The stream has to be limited. */
export async function readAll(
    stream: ReadableStream<Uint8Array>
): Promise<Uint8Array<ArrayBuffer>> {
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

const PART_SIZE = 8 * 1024 * 1024;

/**
 * Writes a stream of any length to R2, which otherwise needs to know the length first.
 * The object only exists once everything has been written. Returns its size.
 */
export async function putStream(
    bucket: R2Bucket,
    key: string,
    stream: ReadableStream<Uint8Array>
): Promise<number> {
    let upload: R2MultipartUpload | null = null;
    const parts: R2UploadedPart[] = [];
    // Every part except the last has to have the same size.
    let buffer = new Uint8Array(PART_SIZE);
    let used = 0;
    let size = 0;
    const reader = stream.getReader();
    try {
        for (;;) {
            const { done, value: chunk } = await reader.read();
            if (done) {
                break;
            }
            size += chunk.byteLength;
            let rest = chunk;
            while (rest.byteLength > 0) {
                const taken = rest.subarray(0, PART_SIZE - used);
                buffer.set(taken, used);
                used += taken.byteLength;
                rest = rest.subarray(taken.byteLength);
                if (used === PART_SIZE) {
                    upload ??= await bucket.createMultipartUpload(key);
                    parts.push(
                        await upload.uploadPart(parts.length + 1, buffer)
                    );
                    buffer = new Uint8Array(PART_SIZE);
                    used = 0;
                }
            }
        }
        const last = buffer.subarray(0, used);
        if (!upload) {
            await bucket.put(key, last);
        } else {
            if (used > 0) {
                parts.push(await upload.uploadPart(parts.length + 1, last));
            }
            await upload.complete(parts);
        }
        return size;
    } catch (error) {
        // Stops the download too. It has failed already if it was the reason.
        await reader.cancel(error).catch(() => undefined);
        await upload?.abort();
        throw error;
    }
}

/** Runs a task for each item, but only a few at the same time. The results are in the order of the items. */
export async function mapConcurrently<T, R>(
    items: readonly T[],
    concurrency: number,
    task: (item: T) => Promise<R>
): Promise<R[]> {
    const results: R[] = [];
    const queue = items.entries();
    await Promise.all(
        Array.from({ length: concurrency }, async () => {
            for (const [i, item] of queue) {
                results[i] = await task(item);
            }
        })
    );
    return results;
}

/** Replaces a text wherever it is in a file, which can be too large to have in memory. */
export function replaceText(
    from: string,
    to: string
): ReadableWritablePair<Uint8Array, Uint8Array> {
    const decoder = new TextDecoder();
    const encoder = new TextEncoder();
    let rest = '';
    return new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
            const text = (
                rest + decoder.decode(chunk, { stream: true })
            ).replaceAll(from, to);
            // The next chunk may complete what the end of this one starts with.
            const end = Math.max(0, text.length - from.length + 1);
            rest = text.slice(end);
            controller.enqueue(encoder.encode(text.slice(0, end)));
        },
        flush(controller) {
            controller.enqueue(encoder.encode(rest + decoder.decode()));
        },
    });
}
