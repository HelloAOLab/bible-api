import path from 'node:path';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises';
import fsExtra from 'fs-extra';
import { log } from '@helloao/tools';
import {
    convertWordprojectBook,
    createWordprojectMetadata,
    getWordprojectTranslationUrl,
    getWordprojectZipUrl,
    parseWordprojectChapter as parseChapter,
    parseWordprojectChapterLinks as parseChapterLinks,
    parseWordprojectIndex as parseIndex,
    WORDPROJECT_TRANSLATIONS,
    type WordprojectChapterOptions,
    type WordprojectTranslation,
} from '@helloao/tools/sourcing/wordproject.js';
import {
    configure as configureZip,
    TextWriter,
    Uint8ArrayReader,
    ZipReader,
} from '@zip.js/zip.js';
import { fetchWithRetry } from './fetch-bible.js';
import { createDomParser } from './osis-epub.js';

const { exists } = fsExtra;

export {
    createWordprojectMetadata,
    createWordprojectUsx,
    getWordprojectBookId,
    getWordprojectTranslationUrl,
    getWordprojectVerseText,
    getWordprojectZipUrl,
    WORDPROJECT_BIBLES_URL,
    WORDPROJECT_COPYRIGHT_URL,
    WORDPROJECT_INDEX_URL,
    WORDPROJECT_TRANSLATIONS,
    WORDPROJECT_ZIP_URL,
    type WordprojectBookLink,
    type WordprojectChapter,
    type WordprojectChapterLink,
    type WordprojectChapterOptions,
    type WordprojectText,
    type WordprojectTranslation,
    type WordprojectVerse,
} from '@helloao/tools/sourcing/wordproject.js';

/** Finds the books that are listed on the index page of a Wordproject Bible. */
export const parseWordprojectIndex = (html: string, pageUrl: string) =>
    parseIndex(html, pageUrl, createDomParser());

/** Finds the chapters that a Wordproject book page links to, including the page itself if it is a chapter. */
export const parseWordprojectChapterLinks = (html: string, pageUrl: string) =>
    parseChapterLinks(html, pageUrl, createDomParser());

/** Reads the text of a chapter from a Wordproject chapter page. */
export const parseWordprojectChapter = (
    html: string,
    options?: WordprojectChapterOptions
) => parseChapter(html, createDomParser(), options);

/**
 * The name of the file that is written into each translation directory that was fetched from Wordproject.
 * It records where the text came from so that translations that were already fetched can be skipped.
 */
export const WORDPROJECT_MARKER_FILE = 'wordproject.txt';

/**
 * The IDs of the translations whose Wordproject copy replaces a copy from another source (see {@link WordprojectTranslation.replacesExisting}).
 */
export const WORDPROJECT_REPLACED_TRANSLATION_IDS: readonly string[] =
    WORDPROJECT_TRANSLATIONS.filter((t) => t.replacesExisting).map((t) => t.id);

/**
 * Determines whether the translation in the given directory is replaced by its Wordproject copy and should not be imported.
 * This is the case for translations that are replaced by a Wordproject text (like amh_amh), unless the directory holds the Wordproject copy.
 * @param translationId The ID of the translation (or the name of its directory).
 * @param translationDir The directory that the translation is stored in.
 */
export function isReplacedByWordproject(
    translationId: string,
    translationDir: string
): boolean {
    return (
        WORDPROJECT_REPLACED_TRANSLATION_IDS.includes(translationId) &&
        !existsSync(path.join(translationDir, WORDPROJECT_MARKER_FILE))
    );
}

/**
 * Thrown when a page does not exist on the website.
 */
class PageNotFoundError extends Error {}

/**
 * Reads the pages of a Wordproject zip download.
 * The zip holds a folder (like `kj_new/`) with the same `index.htm` and chapter pages as the website.
 * @param data The contents of the zip file.
 * @param indexUrl The URL of the translation's index page on the website.
 * @returns The HTML of each page, by the URL that the page has on the website.
 */
export async function readWordprojectZip(
    data: Uint8Array,
    indexUrl: string
): Promise<Map<string, string>> {
    configureZip({ useWebWorkers: false });
    const zip = new ZipReader(new Uint8ArrayReader(data));
    try {
        const entries = (await zip.getEntries()).filter(
            (e) =>
                !e.directory &&
                /\.html?$/i.test(e.filename) &&
                !e.filename.startsWith('__MACOSX/')
        );
        // The root of the Bible is the folder with the shallowest index.htm.
        const index = entries
            .filter((e) => /(^|\/)index\.htm$/i.test(e.filename))
            .sort(
                (a, b) =>
                    a.filename.split('/').length - b.filename.split('/').length
            )[0];
        if (!index) {
            throw new Error('The zip has no index.htm.');
        }
        const root = index.filename.slice(
            0,
            index.filename.length - 'index.htm'.length
        );
        const pages = new Map<string, string>();
        for (const entry of entries) {
            if (!entry.filename.startsWith(root)) {
                continue;
            }
            const relative = entry.filename.slice(root.length);
            const url = new URL(relative, indexUrl).href;
            pages.set(url, await entry.getData!(new TextWriter('utf-8')));
        }
        return pages;
    } finally {
        await zip.close();
    }
}

/**
 * Downloads and reads the zip download of a Wordproject translation.
 * @returns The pages in the zip, or null if Wordproject has no zip for the translation.
 */
async function downloadWordprojectZip(
    zipUrl: string,
    indexUrl: string,
    fetchPage: (url: string) => Promise<Response>
): Promise<Map<string, string> | null> {
    const logger = log.getLogger();
    let response: Response;
    try {
        response = await fetchPage(zipUrl);
    } catch (err) {
        logger.warn(
            `Could not download ${zipUrl}: ${err instanceof Error ? err.message : err}`
        );
        return null;
    }
    if (!response.ok) {
        await response.body?.cancel();
        return null;
    }
    const data = new Uint8Array(await response.arrayBuffer());
    // Missing zips may be answered with an HTML page.
    if (data.length < 4 || data[0] !== 0x50 || data[1] !== 0x4b) {
        return null;
    }
    try {
        return await readWordprojectZip(data, indexUrl);
    } catch (err) {
        logger.warn(
            `Could not read ${zipUrl}: ${err instanceof Error ? err.message : err}`
        );
        return null;
    }
}

/**
 * Finds the Wordproject translations with the given IDs or Wordproject folders.
 * @param ids The translation IDs (like `hau_wp`) or Wordproject folders (like `am` or `new/hau`).
 */
export function findWordprojectTranslations(
    ids: string[],
    translations: WordprojectTranslation[] = WORDPROJECT_TRANSLATIONS
): WordprojectTranslation[] {
    const result: WordprojectTranslation[] = [];
    for (const id of ids) {
        const translation = translations.find(
            (t) => t.id === id || t.path === id
        );
        if (!translation) {
            throw new Error(
                `Unknown Wordproject translation "${id}". Run list-wordproject-translations to see the IDs.`
            );
        }
        if (!result.includes(translation)) {
            result.push(translation);
        }
    }
    return result;
}

/**
 * The options for fetching Wordproject translations.
 */
export interface FetchWordprojectTranslationsOptions {
    /**
     * The IDs (or Wordproject folders) of the translations to fetch. Defaults to the ones that are included by default.
     */
    translations?: string[];

    /**
     * Whether every translation in the catalog should be fetched when no translations are given,
     * instead of only the ones that are included by default (see {@link WordprojectTranslation.includeByDefault}).
     */
    all?: boolean;

    /**
     * Whether only translations that are known to be in the public domain should be fetched.
     */
    publicDomainOnly?: boolean;

    /**
     * Whether translations that were already fetched should be downloaded again.
     */
    overwrite?: boolean;

    /**
     * The directory that books are saved to while a translation is being downloaded.
     * Defaults to `<dir>.partial`, so that unfinished translations are not picked up by import-translations.
     */
    partialDir?: string;

    /**
     * The number of pages to download at once. Defaults to 4.
     */
    concurrency?: number;

    /**
     * Whether to download each Bible as a zip file when Wordproject offers one. Defaults to true.
     * Bibles without a zip (and pages missing from a zip) are downloaded page by page from the website.
     */
    zip?: boolean;

    /**
     * The catalog to pick translations from. Defaults to {@link WORDPROJECT_TRANSLATIONS}.
     */
    catalog?: WordprojectTranslation[];

    /**
     * The function used to download pages. Defaults to {@link fetchWithRetry}.
     */
    fetch?: (url: string) => Promise<Response>;
}

/**
 * Picks the translations that should be fetched.
 */
export function selectWordprojectTranslations(
    options: FetchWordprojectTranslationsOptions
): WordprojectTranslation[] {
    const catalog = options.catalog ?? WORDPROJECT_TRANSLATIONS;
    let selected =
        options.translations && options.translations.length > 0
            ? findWordprojectTranslations(options.translations, catalog)
            : catalog.filter((t) => options.all || t.includeByDefault);
    if (options.publicDomainOnly) {
        selected = selected.filter((t) => t.publicDomain);
    }
    return selected;
}

/**
 * Downloads Bible texts from wordproject.org and converts them into USX 3.0.
 *
 * Each translation is written to `<dir>/<id>/` as one USX file per book plus a `metadata.json`,
 * so the directory can be imported with the import-translations command.
 * Books are saved to `<dir>.partial/<id>/` as they are downloaded, so an interrupted download continues where it stopped.
 * The translation's directory is only replaced once every book has been downloaded.
 * @param dir The directory that the translations should be written to.
 * @param options The options.
 * @returns The IDs of the translations that were downloaded.
 */
export async function fetchWordprojectTranslations(
    dir: string,
    options: FetchWordprojectTranslationsOptions = {}
): Promise<string[]> {
    const logger = log.getLogger();
    const translations = selectWordprojectTranslations(options);
    const concurrency = options.concurrency ?? 4;
    const fetchPage = options.fetch ?? ((url: string) => fetchWithRetry(url));
    const domParser = createDomParser();
    const downloaded: string[] = [];
    const failed: string[] = [];

    const getPage = async (url: string): Promise<string> => {
        const response = await fetchPage(url);
        if (!response.ok) {
            await response.body?.cancel();
            const message = `Failed to download ${url}: ${response.status} ${response.statusText}`;
            throw response.status === 404
                ? new PageNotFoundError(message)
                : new Error(message);
        }
        return await response.text();
    };

    logger.log(`Fetching ${translations.length} Wordproject translation(s).`);

    for (const translation of translations) {
        const translationDir = path.resolve(dir, translation.id);
        const partDir = path.resolve(
            options.partialDir ?? `${path.resolve(dir)}.partial`,
            translation.id
        );
        const indexUrl = getWordprojectTranslationUrl(translation);
        const metadata =
            JSON.stringify(createWordprojectMetadata(translation), null, 4) +
            '\n';

        if (
            !options.overwrite &&
            (await exists(path.join(translationDir, WORDPROJECT_MARKER_FILE)))
        ) {
            // Keep the metadata up to date with the catalog without downloading the text again.
            await writeFile(
                path.join(translationDir, 'metadata.json'),
                metadata,
                'utf-8'
            );
            logger.log(
                `${translation.id} was already downloaded. Skipping. (Use --overwrite to download it again.)`
            );
            continue;
        }

        if (!translation.publicDomain) {
            logger.warn(
                `${translation.id}: Wordproject does not publish license terms for this text. Check that it may be published before importing it.`
            );
        }

        try {
            let zipPages: Map<string, string> | null = null;
            let source = indexUrl;
            if (options.zip !== false) {
                const zipUrl = getWordprojectZipUrl(translation);
                zipPages = await downloadWordprojectZip(
                    zipUrl,
                    indexUrl,
                    fetchPage
                );
                if (zipPages) {
                    source = zipUrl;
                    logger.log(
                        `Downloaded ${translation.id} from ${zipUrl} (${zipPages.size} pages)`
                    );
                } else {
                    logger.log(
                        `${translation.id} has no zip download. Downloading each chapter from ${indexUrl}`
                    );
                }
            } else {
                logger.log(`Downloading ${translation.id} from ${indexUrl}`);
            }
            let missingFromZip = 0;
            let incompleteInZip = 0;

            // The book list always comes from the website, since the index pages in some zips link books to the wrong folder
            // (the Danish zip links Zechariah to Malachi's folder, for example).
            let indexPage: string;
            try {
                indexPage = await getPage(indexUrl);
            } catch (err) {
                const zipIndex = zipPages?.get(indexUrl);
                if (zipIndex === undefined) {
                    throw err;
                }
                logger.warn(
                    `${translation.id}: could not download ${indexUrl}, so the book list in the zip is used: ${err instanceof Error ? err.message : err}`
                );
                indexPage = zipIndex;
            }
            const books = parseWordprojectIndex(indexPage, indexUrl);
            if (books.length === 0) {
                throw new Error(`No books were found on ${indexUrl}`);
            }

            await mkdir(partDir, { recursive: true });
            const existing = new Set(await readdir(partDir));

            let bookCount = 0;
            for (const book of books) {
                const fileName = `${book.bookId.toLowerCase()}.usx`;
                if (existing.has(fileName)) {
                    bookCount++;
                    continue;
                }
                const converted = await convertWordprojectBook(
                    translation,
                    book,
                    {
                        getFromZip: (url) => zipPages?.get(url),
                        getFromWebsite: (url) =>
                            getPage(url).catch((err: unknown) => {
                                if (err instanceof PageNotFoundError) {
                                    return null;
                                }
                                throw err;
                            }),
                        hasZip: zipPages !== null,
                        concurrency,
                        warn: (message) => logger.warn(message),
                        domParser,
                    }
                );
                missingFromZip += converted.missingFromZip;
                incompleteInZip += converted.incompleteInZip;
                if (converted.usx === null) {
                    continue;
                }
                const filePath = path.join(partDir, fileName);
                await writeFile(`${filePath}.tmp`, converted.usx, 'utf-8');
                await rename(`${filePath}.tmp`, filePath);
                bookCount++;
                logger.log(
                    `${translation.id} ${book.bookId}: ${converted.chapters} chapter(s)`
                );
            }

            if (bookCount === 0) {
                throw new Error('No books could be converted.');
            }
            if (incompleteInZip > 0) {
                logger.log(
                    `${translation.id}: ${incompleteInZip} chapter(s) were incomplete in the zip and were downloaded from the website.`
                );
            }
            if (missingFromZip > 0) {
                logger.log(
                    `${translation.id}: ${missingFromZip} page(s) were missing from the zip and were downloaded from the website.`
                );
            }

            await writeFile(
                path.join(partDir, 'metadata.json'),
                metadata,
                'utf-8'
            );
            await writeFile(
                path.join(partDir, WORDPROJECT_MARKER_FILE),
                `Source: ${source}\n`,
                'utf-8'
            );
            await rm(translationDir, { recursive: true, force: true });
            await mkdir(path.dirname(translationDir), { recursive: true });
            await rename(partDir, translationDir);
            logger.log(
                `Saved ${translation.id} (${bookCount} books) to ${translationDir}`
            );
            downloaded.push(translation.id);
        } catch (err) {
            // Keep the partial directory so that the next run continues where this one stopped.
            logger.error(
                `Failed to download ${translation.id}: ${err instanceof Error ? err.message : err}`
            );
            failed.push(translation.id);
        }
    }

    if (failed.length > 0) {
        throw new Error(
            `Failed to download ${failed.length} Wordproject translation(s): ${failed.join(', ')}. Run the command again to continue.`
        );
    }

    return downloaded;
}
