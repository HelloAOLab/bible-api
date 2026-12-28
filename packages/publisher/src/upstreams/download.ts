import { gunzipSync, gzipSync } from 'node:zlib';
import type { upstreamTranslations } from '../db/schema.js';
import { PublisherError } from '../errors.js';
import type { ExtractedFile } from '../imports/archive.js';
import { fetchPublicUrl, toDownloadError } from '../imports/fetch-url.js';
import { limitBytes, readAll } from '../storage/streams.js';
import type { UpstreamDetails } from './types.js';

// What the providers have in common.

/** A translation in the list of a provider. */
export type CatalogEntry = Pick<
    typeof upstreamTranslations.$inferSelect,
    | 'sourceId'
    | 'translationId'
    | 'name'
    | 'language'
    | 'website'
    | 'fingerprint'
    | 'details'
>;

/** What was downloaded of a translation. */
export interface Download {
    files: Map<string, Uint8Array<ArrayBuffer>>;
    metadata: Record<string, unknown>;
}

export interface Provider {
    /** Gets everything that the provider has. */
    loadCatalog: () => Promise<CatalogEntry[]>;
    download: (
        entry: Pick<CatalogEntry, 'sourceId' | 'details'>
    ) => Promise<Download>;
}

/** Workers can only have a few connections at once. */
export const CONNECTIONS = 5;

/** Some have files of 10 MB on slow servers. */
const TIMEOUT_MS = 120_000;

export async function fetchBytes(
    url: string
): Promise<Uint8Array<ArrayBuffer>> {
    try {
        const { body } = await fetchPublicUrl(url, TIMEOUT_MS);
        return await readAll(body.pipeThrough(limitBytes('upstream_size')));
    } catch (error) {
        throw toDownloadError(error, TIMEOUT_MS);
    }
}

/** Gets a text. With a lot of small pages, it's better to try again than to start all over. */
export async function fetchText(
    url: string,
    { attempts = 1 } = {}
): Promise<string> {
    for (let attempt = 1; ; attempt++) {
        try {
            return new TextDecoder().decode(await fetchBytes(url));
        } catch (error) {
            if (attempt >= attempts || isMissing(error)) {
                throw error;
            }
            await scheduler.wait(1000 * attempt);
        }
    }
}

/** What a server says about the version of a file, without downloading it. Null if it says nothing. */
export async function fetchVersion(url: string): Promise<string | null> {
    const { headers, body } = await fetchPublicUrl(url);
    await body.cancel();
    return headers.get('ETag') ?? headers.get('Last-Modified');
}

const isMissing = (error: unknown) =>
    error instanceof PublisherError &&
    error.info.code === 'download_failed' &&
    error.info.reason.endsWith(' 404');

/** Turns a download of something that isn't there into null. */
export async function orMissing<T>(download: Promise<T>): Promise<T | null> {
    try {
        return await download;
    } catch (error) {
        if (isMissing(error)) {
            return null;
        }
        throw error;
    }
}

export async function fetchJson<T>(url: string): Promise<T> {
    try {
        return JSON.parse(await fetchText(url)) as T;
    } catch (error) {
        throw error instanceof SyntaxError
            ? new PublisherError({
                  code: 'download_failed',
                  reason: 'the server sent something that is not JSON',
              })
            : error;
    }
}

/** The metadata of the tools, without the fields that have nothing. */
export const toMetadata = (metadata: object): UpstreamDetails['metadata'] =>
    Object.fromEntries(
        Object.entries(metadata).filter(([, v]) => v !== undefined)
    );

/** The texts of an archive. They would need much more memory than the archive, so each one stays compressed until it's read. */
export class CompressedTexts {
    private readonly texts = new Map<string, Uint8Array>();

    static async create(
        files: AsyncIterable<ExtractedFile>,
        toKey: (path: string) => string = (path) => path
    ): Promise<CompressedTexts> {
        const result = new CompressedTexts();
        for await (const { path, bytes } of files) {
            result.texts.set(toKey(path), gzipSync(bytes, { level: 1 }));
        }
        return result;
    }

    get(key: string): string | undefined {
        const bytes = this.texts.get(key);
        return bytes && new TextDecoder().decode(gunzipSync(bytes));
    }

    has(key: string): boolean {
        return this.texts.has(key);
    }

    keys() {
        return this.texts.keys();
    }
}
