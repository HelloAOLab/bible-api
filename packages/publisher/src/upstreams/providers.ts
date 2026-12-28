import {
    BSB_METADATA,
    BSB_TRANSLATION_ID,
    BSB_USFM_ZIP_URL,
} from '@helloao/tools/sourcing/bsb.js';
import {
    createEBibleMetadata,
    EBIBLE_CATALOG_URL,
    getEBibleDetailsUrl,
    getEBibleUsfmUrl,
    parseEBibleCatalog,
} from '@helloao/tools/sourcing/ebible.js';
import {
    createFetchBibleMetadata,
    describeFetchBibleTranslation,
    FETCH_BIBLE_COLLECTION_REF,
    FETCH_BIBLE_COLLECTION_REPO,
    FETCH_BIBLE_MANIFEST_URL,
    getFetchBibleBooks,
    type FetchBibleCollectionMeta,
    type FetchBibleManifest,
} from '@helloao/tools/sourcing/fetch-bible.js';
import { getEBibleLicense } from '@helloao/tools/sourcing/licenses.js';
import type { upstreamTranslations } from '../db/schema.js';
import { PublisherError } from '../errors.js';
import { extractZipBytes } from '../imports/archive.js';
import { fetchPublicUrl, toDownloadError } from '../imports/fetch-url.js';
import { LIMITS } from '../limits.js';
import { limitBytes, mapConcurrently, readAll } from '../storage/streams.js';
import { hashBytes, hashJson } from './hash.js';
import type { UpstreamDetails, UpstreamProvider } from './types.js';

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

interface Provider {
    /** Gets everything that the provider has. */
    loadCatalog: () => Promise<CatalogEntry[]>;
    download: (
        entry: Pick<CatalogEntry, 'sourceId' | 'details'>
    ) => Promise<Download>;
}

/** Workers can only have a few connections at once. */
const CONNECTIONS = 5;

async function fetchBytes(url: string): Promise<Uint8Array<ArrayBuffer>> {
    const { body } = await fetchPublicUrl(url);
    try {
        return await readAll(body.pipeThrough(limitBytes('upstream_size')));
    } catch (error) {
        throw toDownloadError(error);
    }
}

const fetchText = async (url: string) =>
    new TextDecoder().decode(await fetchBytes(url));

async function fetchJson<T>(url: string): Promise<T> {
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
const toMetadata = (metadata: object): UpstreamDetails['metadata'] =>
    Object.fromEntries(
        Object.entries(metadata).filter(([, v]) => v !== undefined)
    );

/** Gets the USFM files of a zip, without the folders that they are in. */
async function downloadUsfm(url: string): Promise<Download['files']> {
    const files: Download['files'] = new Map();
    let size = 0;
    for await (const { path, bytes } of extractZipBytes(
        await fetchBytes(url),
        (path) => /\.u?sfm$/i.test(path)
    )) {
        const name = (path.split('/').at(-1) ?? '').replace(
            /\.u?sfm$/i,
            '.usfm'
        );
        size += bytes.byteLength;
        if (size > LIMITS.upstream_size) {
            throw new PublisherError({
                code: 'limit_exceeded',
                limit: 'upstream_size',
            });
        }
        if (files.has(name)) {
            throw new PublisherError({
                code: 'archive_invalid',
                reason: `it has two files with the name ${name}`,
            });
        }
        files.set(name, bytes);
    }
    return files;
}

const ebible: Provider = {
    loadCatalog: async () =>
        await Promise.all(
            parseEBibleCatalog(await fetchText(EBIBLE_CATALOG_URL)).map(
                async ({ row, copyright, redistributable, ...info }) => {
                    const metadata = createEBibleMetadata(info, null);
                    return {
                        sourceId: info.id,
                        translationId: info.translationId,
                        name: metadata.englishName,
                        language: info.languageCode,
                        website: metadata.website,
                        fingerprint: await hashJson(row),
                        details: {
                            redistributable,
                            copyright,
                            metadata: toMetadata(metadata),
                        },
                    };
                }
            )
        ),
    download: async ({ sourceId, details: { copyright, metadata } }) => {
        // If the page isn't there right now, that must not look as if the license was gone.
        const page = await fetchText(getEBibleDetailsUrl(sourceId));
        const license = getEBibleLicense(copyright, page);
        return {
            files: await downloadUsfm(getEBibleUsfmUrl(sourceId)),
            metadata: { ...metadata, ...(license && { license }) },
        };
    },
};

const COLLECTION_URL = `https://raw.githubusercontent.com/${FETCH_BIBLE_COLLECTION_REPO}/${FETCH_BIBLE_COLLECTION_REF}/bibles`;

const fetchBible: Provider = {
    loadCatalog: async () => {
        const manifest = await fetchJson<FetchBibleManifest>(
            FETCH_BIBLE_MANIFEST_URL
        );
        const entries = await mapConcurrently(
            Object.entries(manifest.bibles),
            CONNECTIONS,
            async ([id, item]): Promise<CatalogEntry | null> => {
                // It changes whenever fetch.bible updates the translation from its own source.
                const meta = await fetchJson<FetchBibleCollectionMeta>(
                    `${COLLECTION_URL}/${id}/meta.json`
                ).catch((error: unknown) => {
                    if (isMissing(error)) {
                        return null;
                    }
                    throw error;
                });
                const format = meta?.source.format;
                if (!meta || (format !== 'usfm' && format !== 'usx')) {
                    return null;
                }
                const info = describeFetchBibleTranslation(id, item, meta);
                const metadata = createFetchBibleMetadata({
                    source: info,
                    item,
                });
                return {
                    sourceId: id,
                    translationId: info.translationId,
                    name: metadata.englishName,
                    language: info.languageCode,
                    website: metadata.website,
                    fingerprint: await hashJson({ item, meta }),
                    details: {
                        redistributable: true,
                        metadata: toMetadata(metadata),
                        files: getFetchBibleBooks(
                            item,
                            manifest.books_ordered
                        ).map((book) => `${format}/${book}.${format}`),
                        ...(meta.ids.ebible && { ebibleId: meta.ids.ebible }),
                    },
                };
            }
        );
        return entries.filter((e) => e !== null);
    },
    download: async ({ sourceId, details: { files = [], metadata } }) => {
        const all: Download['files'] = new Map();
        let size = 0;
        await mapConcurrently(files, CONNECTIONS, async (path) => {
            const bytes = await fetchBytes(
                `${COLLECTION_URL}/${sourceId}/${path}`
            );
            size += bytes.byteLength;
            if (size > LIMITS.upstream_size) {
                throw new PublisherError({
                    code: 'limit_exceeded',
                    limit: 'upstream_size',
                });
            }
            // Such as "GEN.usx", like the CLI.
            const [book = '', extension = ''] =
                path.split('/').at(-1)?.split('.') ?? [];
            all.set(`${book.toUpperCase()}.${extension}`, bytes);
        });
        return { files: all, metadata };
    },
};

const isMissing = (error: unknown) =>
    error instanceof PublisherError &&
    error.info.code === 'download_failed' &&
    error.info.reason.endsWith(' 404');

const bsb: Provider = {
    loadCatalog: async () => {
        const { headers, body } = await fetchPublicUrl(BSB_USFM_ZIP_URL);
        await body.cancel();
        const version = headers.get('ETag') ?? headers.get('Last-Modified');
        return [
            {
                sourceId: BSB_TRANSLATION_ID,
                translationId: BSB_TRANSLATION_ID,
                name: BSB_METADATA.englishName,
                language: BSB_METADATA.language,
                website: BSB_METADATA.website,
                // Without a version, it's downloaded every time. That only does something if the files are different.
                fingerprint: version ?? crypto.randomUUID(),
                details: {
                    redistributable: true,
                    metadata: toMetadata(BSB_METADATA),
                },
            },
        ];
    },
    download: async ({ details: { metadata } }) => ({
        files: await downloadUsfm(BSB_USFM_ZIP_URL),
        metadata,
    }),
};

export const PROVIDERS: Record<UpstreamProvider, Provider> = {
    ebible,
    'fetch-bible': fetchBible,
    bsb,
};

export const hashFiles = async (files: Download['files']) =>
    Object.fromEntries(
        await Promise.all(
            [...files].map(
                async ([path, bytes]) => [path, await hashBytes(bytes)] as const
            )
        )
    );
