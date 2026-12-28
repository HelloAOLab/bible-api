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
import { PublisherError } from '../errors.js';
import { extractZipBytes } from '../imports/archive.js';
import { LIMITS } from '../limits.js';
import { mapConcurrently } from '../storage/streams.js';
import {
    CONNECTIONS,
    fetchBytes,
    fetchJson,
    fetchText,
    fetchVersion,
    orMissing,
    toMetadata,
    type CatalogEntry,
    type Download,
    type Provider,
} from './download.js';
import { hashBytes, hashJson } from './hash.js';
import { helloao } from './helloao.js';
import { ibt } from './ibt.js';
import type { UpstreamProvider } from './types.js';
import { wordproject } from './wordproject.js';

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
                const meta = await orMissing(
                    fetchJson<FetchBibleCollectionMeta>(
                        `${COLLECTION_URL}/${id}/meta.json`
                    )
                );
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

const bsb: Provider = {
    loadCatalog: async () => {
        const version = await fetchVersion(BSB_USFM_ZIP_URL);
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
    helloao,
    ibt,
    wordproject,
};

export const hashFiles = async (files: Download['files']) =>
    Object.fromEntries(
        await Promise.all(
            [...files].map(
                async ([path, bytes]) => [path, await hashBytes(bytes)] as const
            )
        )
    );
