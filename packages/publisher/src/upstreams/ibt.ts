import {
    createIbtMetadata,
    findIbtEpubUrl,
    getIbtPageUrl,
    IBT_TRANSLATIONS,
    type IbtTranslation,
} from '@helloao/tools/sourcing/ibt.js';
import {
    convertOsisEpub,
    EPUB_TEXT_FILE,
    readEpubFiles,
} from '@helloao/tools/sourcing/osis-epub.js';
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

// The Institute for Bible Translation has a page for each ebook, which links to the current EPUB.

/** The ones whose EPUB says that it can be shared. */
const TRANSLATIONS = IBT_TRANSLATIONS.filter((t) => t.includeByDefault);

async function findEpub(translation: IbtTranslation) {
    const pageUrl = getIbtPageUrl(translation);
    const page = await orMissing(fetchText(pageUrl));
    const url = page && findIbtEpubUrl(page, pageUrl, new DOMParser());
    // Every new EPUB has another URL, but they could also replace one.
    const version = url && (await orMissing(fetchVersion(url)));
    return url && version ? { url, version } : null;
}

export const ibt: Provider = {
    loadCatalog: async () => {
        const entries = await mapConcurrently(
            TRANSLATIONS,
            CONNECTIONS,
            async (translation) => {
                const epub = await findEpub(translation);
                if (!epub) {
                    return null;
                }
                const metadata = createIbtMetadata(translation);
                return {
                    sourceId: translation.id,
                    translationId: translation.id,
                    name: metadata.englishName,
                    language: metadata.language,
                    website: metadata.website,
                    fingerprint: await hashJson({ epub, metadata }),
                    details: {
                        redistributable: true,
                        metadata: toMetadata(metadata),
                        files: [epub.url],
                    },
                };
            }
        );
        return entries.filter((e) => e !== null);
    },
    download: async ({ sourceId, details: { files: [url] = [] } }) => {
        const translation = TRANSLATIONS.find((t) => t.id === sourceId);
        if (!translation || !url) {
            throw new PublisherError({ code: 'not_found', what: 'source' });
        }
        const texts = await CompressedTexts.create(
            extractZipBytes(await fetchBytes(url), (path) =>
                EPUB_TEXT_FILE.test(path)
            )
        );
        const parser = new DOMParser();
        const epub = readEpubFiles(texts, parser);
        const conversion = convertOsisEpub(epub, parser);
        return {
            files: new Map(
                conversion.books.map(({ bookId, usx }) => [
                    `${bookId}.usx`,
                    encode(usx),
                ])
            ),
            metadata: toMetadata(
                createIbtMetadata(translation, epub, conversion)
            ),
        };
    },
};
