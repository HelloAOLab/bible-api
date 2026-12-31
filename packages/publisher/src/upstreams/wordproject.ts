import {
    convertWordprojectBook,
    createWordprojectMetadata,
    getWordprojectTranslationUrl,
    getWordprojectZipUrl,
    parseWordprojectIndex,
    WORDPROJECT_TRANSLATIONS,
} from '@helloao/tools/sourcing/wordproject.js';
import { PublisherError } from '../errors.js';
import { extractZipBytes } from '../imports/archive.js';
import { DOMParser } from '../imports/linkedom.js';
import { mapConcurrently } from '../storage/streams.js';
import {
    CompressedTexts,
    CONNECTIONS,
    fetchBytes,
    fetchText,
    fetchVersion,
    orMissing,
    toMetadata,
    type Provider,
} from './download.js';
import { encode, hashJson } from './hash.js';

// Wordproject has a page for each chapter, and a zip with these pages for most translations.

/** The ones that may be published, and that no other source has. */
const TRANSLATIONS = WORDPROJECT_TRANSLATIONS.filter((t) => t.includeByDefault);

export const wordproject: Provider = {
    loadCatalog: async () =>
        await mapConcurrently(TRANSLATIONS, CONNECTIONS, async (t) => {
            const metadata = createWordprojectMetadata(t);
            // Nothing says when the pages have changed, so the ones without a zip are compared once a month.
            const version =
                (await orMissing(fetchVersion(getWordprojectZipUrl(t)))) ??
                new Date().toISOString().slice(0, 7);
            return {
                sourceId: t.path,
                translationId: t.id,
                name: metadata.englishName,
                language: metadata.language,
                website: metadata.website,
                fingerprint: await hashJson({ version, metadata }),
                details: {
                    redistributable: true,
                    metadata: toMetadata(metadata),
                },
            };
        }),
    download: async ({ sourceId, details: { metadata } }) => {
        const translation = TRANSLATIONS.find((t) => t.path === sourceId);
        if (!translation) {
            throw new PublisherError({ code: 'not_found', what: 'source' });
        }
        const indexUrl = getWordprojectTranslationUrl(translation);
        const zip = await orMissing(
            fetchBytes(getWordprojectZipUrl(translation))
        );
        // Its pages are in one folder, which is removed.
        const pages =
            zip &&
            (await CompressedTexts.create(
                extractZipBytes(zip, (path) => /\.html?$/i.test(path)),
                (path) => new URL(path, indexUrl).href
            ));
        const domParser = new DOMParser();
        const files = new Map<string, Uint8Array<ArrayBuffer>>();
        // The index pages of some zips link to the wrong books.
        const books = parseWordprojectIndex(
            await fetchText(indexUrl, { attempts: 3 }),
            indexUrl,
            domParser
        );
        for (const book of books) {
            const { usx } = await convertWordprojectBook(translation, book, {
                getFromZip: (url) => pages?.get(url),
                getFromWebsite: (url) =>
                    orMissing(fetchText(url, { attempts: 3 })),
                hasZip: pages !== null,
                concurrency: CONNECTIONS,
                warn: (message) => {
                    console.warn(message);
                },
                domParser,
            });
            if (usx !== null) {
                files.set(`${book.bookId}.usx`, encode(usx));
            }
        }
        return { files, metadata };
    },
};
