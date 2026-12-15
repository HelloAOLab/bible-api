import path from 'node:path';
import { createHash } from 'node:crypto';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import fsExtra from 'fs-extra';
import { DOMParser } from 'linkedom';
import { log } from '@helloao/tools';
import type {
    InputTranslationMetadata,
    License,
} from '@helloao/tools/generation/common-types.js';
import { fetchWithRetry } from './fetch-bible.js';
import { ccLicenseFromCode } from './ebible-license.js';
import {
    convertOsisEpub,
    readEpub,
    type Epub,
    type OsisEpubConversion,
} from './osis-epub.js';

const { exists } = fsExtra;

/**
 * The website of the Institute for Bible Translation (IBT) in Moscow, which publishes Bible translations
 * in the languages of Russia and Central Asia.
 */
export const IBT_SITE_URL = 'https://ibtrussia.org/';

/**
 * IBT's terms of use for its Bible texts. Unless otherwise noted, the electronic texts on the website are
 * licensed under CC BY-NC-ND 4.0.
 */
export const IBT_RULES_URL = 'https://ibtrussia.org/rules';

/**
 * The license that IBT's terms of use give its electronic texts, unless otherwise noted.
 */
export const IBT_LICENSE_URL =
    'https://creativecommons.org/licenses/by-nc-nd/4.0/';

/**
 * The attribution that IBT's terms of use require.
 */
export const IBT_ATTRIBUTION =
    '© Institute for Bible Translation, Russia/CIS. License CC BY-NC-ND 4.0: https://creativecommons.org/licenses/by-nc-nd/4.0/';

/**
 * The name of the file that is written into each translation directory that was fetched from IBT.
 * It records where the text came from, and hashes of the EPUB and of the files made from it,
 * so that a translation is only written again when the EPUB, its metadata, or the conversion changes.
 */
export const IBT_MARKER_FILE = 'ibt.txt';

/**
 * The name of the copy of the EPUB that is kept in each translation directory that was fetched from IBT.
 * It lets a translation be converted again (e.g. after a fix to the converter) without downloading the EPUB again,
 * since the EPUB is only downloaded when ibtrussia.org says that it changed (see {@link sourceIbtTranslations}).
 * import-translations only reads USFM, USX, and JSON files, so it is ignored there.
 */
export const IBT_EPUB_FILE = 'source.epub';

/**
 * A Bible text that IBT publishes as an EPUB on ibtrussia.org.
 */
export interface IbtTranslation {
    /**
     * The page of the publication's ebooks on ibtrussia.org, relative to {@link IBT_SITE_URL}
     * (like `uzbek/the-entire-bible/ebook/cyrillic`). The EPUB is found by its link on this page,
     * since the EPUB's own URL changes when IBT publishes a new build.
     */
    page: string;

    /**
     * The ID of the translation in the API.
     */
    id: string;

    /**
     * The ISO 639-3 code of the language.
     */
    language: string;

    /**
     * The name of the translation in its own language. Defaults to the title of the EPUB.
     */
    name?: string;

    /**
     * The English name of the translation.
     */
    englishName: string;

    /**
     * The short name of the translation. Defaults to the ID in upper case.
     */
    shortName?: string;

    /**
     * The direction of the text. Defaults to `ltr`.
     */
    direction?: 'ltr' | 'rtl';

    /**
     * What is known about the license of the text:
     * - `cc-by-nc-nd`: the EPUB states that the text is licensed under CC BY-NC-ND 4.0.
     * - `ibt-terms`: the EPUB states no license, so IBT's terms of use apply, which license IBT's texts under CC BY-NC-ND 4.0 unless otherwise noted.
     * - `copyrighted`: the EPUB names another copyright holder and doesn't state a license, so the text may not be published without permission.
     */
    licenseStatus: 'cc-by-nc-nd' | 'ibt-terms' | 'copyrighted';

    /**
     * The copyright statement of the text, when it is not IBT's.
     */
    copyright?: string;

    /**
     * Whether the translation is fetched when no translations are given.
     * Only texts whose EPUB states the CC BY-NC-ND 4.0 license are.
     */
    includeByDefault?: boolean;

    /**
     * Notes about the text.
     */
    notes?: string;
}

/**
 * The complete Bibles and New Testaments that IBT publishes as EPUBs.
 * Each one was checked by converting it with {@link convertOsisEpub}: they all have every verse of their books.
 */
export const IBT_TRANSLATIONS: IbtTranslation[] = [
    {
        page: 'uzbek/the-entire-bible/ebook/cyrillic',
        id: 'uzn_ibtc',
        language: 'uzn',
        englishName: 'Uzbek Bible, Cyrillic (IBT)',
        licenseStatus: 'cc-by-nc-nd',
        includeByDefault: true,
    },
    {
        page: 'uzbek/the-entire-bible/ebook',
        id: 'uzn_ibtl',
        language: 'uzn',
        englishName: 'Uzbek Bible, Latin (IBT)',
        licenseStatus: 'cc-by-nc-nd',
        includeByDefault: true,
        notes: 'The same text as uzn_ibtc, in the Latin script.',
    },
    {
        page: 'bashkir/the-entire-bible/ebook',
        id: 'bak_ibtc',
        language: 'bak',
        englishName: 'Bashkir Bible (IBT)',
        licenseStatus: 'cc-by-nc-nd',
        includeByDefault: true,
    },
    {
        page: 'buryat/the-entire-bible/ebook',
        id: 'bxr_ibtc',
        language: 'bxr',
        englishName: 'Buryat Bible (IBT)',
        licenseStatus: 'cc-by-nc-nd',
        includeByDefault: true,
    },
    {
        page: 'karakalpak/the-entire-bible/ebook',
        id: 'kaa_ibtc',
        language: 'kaa',
        englishName: 'Karakalpak Bible, Cyrillic (IBT)',
        licenseStatus: 'cc-by-nc-nd',
        includeByDefault: true,
    },
    {
        page: 'karakalpak/the-entire-bible/ebook/latin',
        id: 'kaa_ibtl',
        language: 'kaa',
        englishName: 'Karakalpak Bible, Latin (IBT)',
        licenseStatus: 'cc-by-nc-nd',
        includeByDefault: true,
        notes: 'The same text as kaa_ibtc, in the Latin script.',
    },
    {
        page: 'ossetic/the-entire-bible/ebook',
        id: 'oss_ibtc',
        language: 'oss',
        englishName: 'Ossetic Bible (IBT)',
        licenseStatus: 'cc-by-nc-nd',
        includeByDefault: true,
    },
    {
        page: 'tatar/the-new-testament/2025/ebook',
        id: 'tat_ibtnt',
        language: 'tat',
        englishName: 'Tatar New Testament 2025 (IBT)',
        licenseStatus: 'cc-by-nc-nd',
        includeByDefault: true,
        notes: 'A newer edition of the New Testament than the one in tat_ibtc.',
    },
    {
        page: 'turkmen/the-entire-bible/ebook/cyrillic',
        id: 'tuk_ibtc',
        language: 'tuk',
        englishName: 'Turkmen Bible, Cyrillic (IBT)',
        licenseStatus: 'cc-by-nc-nd',
        includeByDefault: true,
    },
    {
        page: 'turkmen/the-entire-bible/ebook',
        id: 'tuk_ibtl',
        language: 'tuk',
        englishName: 'Turkmen Bible, Latin (IBT)',
        licenseStatus: 'cc-by-nc-nd',
        includeByDefault: true,
        notes: 'The same text as tuk_ibtc, in the Latin script.',
    },
    {
        page: 'tuvan/the-entire-bible/2025/ebook',
        id: 'tyv_ibtc',
        language: 'tyv',
        englishName: 'Tuvan Bible 2025 (IBT)',
        licenseStatus: 'cc-by-nc-nd',
        includeByDefault: true,
    },
    {
        page: 'altai/the-new-testament/2017/ebook',
        id: 'alt_ibtnt',
        language: 'alt',
        englishName: 'Altai New Testament 2017 (IBT)',
        licenseStatus: 'ibt-terms',
    },
    {
        page: 'bashkir/the-new-testament/ebook',
        id: 'bak_ibtnt',
        language: 'bak',
        englishName: 'Bashkir New Testament (IBT)',
        licenseStatus: 'ibt-terms',
        notes: 'An older edition of the New Testament than the one in bak_ibtc.',
    },
    {
        page: 'buryat/the-new-testament/ebook',
        id: 'bxr_ibtnt',
        language: 'bxr',
        englishName: 'Buryat New Testament (IBT)',
        licenseStatus: 'ibt-terms',
        notes: 'An older edition of the New Testament (2010) than the one in bxr_ibtc.',
    },
    {
        page: 'chechen/the-entire-bible/ebook',
        id: 'che_ibtc',
        language: 'che',
        englishName: 'Chechen Bible (IBT)',
        licenseStatus: 'ibt-terms',
    },
    {
        page: 'chuvash/the-new-testament/ebook',
        id: 'chv_ibtnt',
        language: 'chv',
        englishName: 'Chuvash New Testament (IBT)',
        licenseStatus: 'ibt-terms',
    },
    {
        page: 'crimean-tatar/the-entire-bible/ebook',
        id: 'crh_ibtc',
        language: 'crh',
        englishName: 'Crimean Tatar Bible (IBT)',
        licenseStatus: 'ibt-terms',
    },
    {
        page: 'kazakh/the-entire-bible/ebook',
        id: 'kaz_ibtc',
        language: 'kaz',
        englishName: 'Kazakh Bible (IBT)',
        licenseStatus: 'copyrighted',
        copyright:
            '© Kazakh translation and design: Zhana Omir (New Life) publishers, Istanbul, 1993, 1996, 2000, 2010. All rights reserved.',
        notes: 'Published by IBT, but the copyright belongs to the Zhana Omir (New Life) publishers.',
    },
    {
        page: 'tajik/the-entire-bible/ebook',
        id: 'tgk_ibtc',
        language: 'tgk',
        englishName: 'Tajik Bible (IBT)',
        licenseStatus: 'ibt-terms',
        notes: 'The API already has tgk_ibt from eBible, with 13 books of an IBT Tajik translation.',
    },
    {
        page: 'tajik/the-new-testament/ebook',
        id: 'tgk_ibtnt',
        language: 'tgk',
        englishName: 'Tajik New Testament (IBT)',
        licenseStatus: 'ibt-terms',
    },
    {
        page: 'tatar/the-entire-bible/ebook',
        id: 'tat_ibtc',
        language: 'tat',
        englishName: 'Tatar Bible (IBT)',
        licenseStatus: 'ibt-terms',
    },
];

/**
 * Gets the URL of the ebook page of an IBT translation.
 */
export function getIbtPageUrl(translation: IbtTranslation): string {
    return new URL(translation.page, IBT_SITE_URL).href;
}

/**
 * Finds the link to the EPUB on an ibtrussia.org ebook page.
 * @param html The HTML of the page.
 * @param pageUrl The URL of the page.
 * @returns The absolute URL of the EPUB, or null if the page has none.
 */
export function findIbtEpubUrl(html: string, pageUrl: string): string | null {
    const doc = new DOMParser().parseFromString(
        html,
        'text/html'
    ) as unknown as Document;
    for (const link of Array.from(doc.querySelectorAll('a[href]'))) {
        const href = link.getAttribute('href') ?? '';
        if (/\.epub(\?|#|$)/i.test(href)) {
            return new URL(href, pageUrl).href;
        }
    }
    return null;
}

/**
 * Gets the short name of a Creative Commons license URL (like `CC BY-NC-ND 4.0`).
 */
function ccShortName(url: string): string {
    const match = /\/(licenses|publicdomain)\/([a-z-]+)\/([0-9.]+)/i.exec(url);
    if (!match) {
        return url;
    }
    return match[2].toLowerCase() === 'zero'
        ? `CC0 ${match[3]}`
        : `CC ${match[2].toUpperCase()} ${match[3]}`;
}

/**
 * Creates the metadata.json contents for an IBT translation.
 * @param translation The translation.
 * @param epub The EPUB of the translation, if it was downloaded.
 * @param conversion The result of converting the EPUB, if it was converted.
 */
export function createIbtMetadata(
    translation: IbtTranslation,
    epub?: Epub | null,
    conversion?: OsisEpubConversion | null
): InputTranslationMetadata {
    const website = getIbtPageUrl(translation);
    let license: License | null = null;
    let licenseUrl: string = IBT_RULES_URL;
    let licenseNotice: string;
    if (translation.licenseStatus === 'copyrighted') {
        licenseNotice = `${translation.copyright ?? 'This text is copyrighted.'} Downloaded from the Institute for Bible Translation (${website}).`;
    } else {
        // The EPUB's own license wins over IBT's terms of use.
        const url = conversion?.licenseUrl ?? IBT_LICENSE_URL;
        license = conversion?.license ?? ccLicenseFromCode('by-nc-nd') ?? null;
        licenseUrl = url;
        licenseNotice =
            url === IBT_LICENSE_URL
                ? `${IBT_ATTRIBUTION}. Downloaded from ${website}.`
                : `© Institute for Bible Translation, Russia/CIS. License ${ccShortName(url)}: ${url}. Downloaded from ${website}.`;
    }
    return {
        id: translation.id,
        name:
            translation.name ?? epub?.metadata.title ?? translation.englishName,
        englishName: translation.englishName,
        shortName: translation.shortName ?? translation.id.toUpperCase(),
        language: translation.language,
        direction: translation.direction ?? 'ltr',
        website,
        licenseUrl,
        licenseNotice,
        license,
    };
}

/**
 * Finds the IBT translations with the given IDs or ibtrussia.org pages.
 * @param ids The translation IDs (like `uzn_ibtc`) or pages (like `uzbek/the-entire-bible/ebook/cyrillic`).
 */
export function findIbtTranslations(
    ids: string[],
    translations: IbtTranslation[] = IBT_TRANSLATIONS
): IbtTranslation[] {
    const result: IbtTranslation[] = [];
    for (const id of ids) {
        const page = id
            .replace(/^https?:\/\/(www\.)?ibtrussia\.org\//, '')
            .replace(/[?#].*$/, '')
            .replace(/\/$/, '');
        const translation = translations.find(
            (t) => t.id === id || t.page === page
        );
        if (!translation) {
            throw new Error(
                `Unknown IBT translation "${id}". Run list-ibt-translations to see the IDs.`
            );
        }
        if (!result.includes(translation)) {
            result.push(translation);
        }
    }
    return result;
}

/**
 * The options for fetching IBT translations.
 */
export interface FetchIbtTranslationsOptions {
    /**
     * The IDs (or ibtrussia.org pages) of the translations to fetch. Defaults to the ones that are included by default.
     */
    translations?: string[];

    /**
     * Whether every translation in the catalog should be fetched when no translations are given,
     * instead of only the ones that are included by default (see {@link IbtTranslation.includeByDefault}).
     */
    all?: boolean;

    /**
     * Whether translations should be written again even if they haven't changed.
     * Without it, a translation whose EPUB, metadata, and converted files are the same as the last time is left as it is.
     */
    overwrite?: boolean;

    /**
     * The catalog to pick translations from. Defaults to {@link IBT_TRANSLATIONS}.
     */
    catalog?: IbtTranslation[];

    /**
     * The function used to download pages and EPUBs. Defaults to {@link fetchWithRetry}.
     */
    fetch?: (url: string, init?: RequestInit) => Promise<Response>;
}

/**
 * Picks the translations that should be fetched.
 */
export function selectIbtTranslations(
    options: FetchIbtTranslationsOptions
): IbtTranslation[] {
    const catalog = options.catalog ?? IBT_TRANSLATIONS;
    return options.translations && options.translations.length > 0
        ? findIbtTranslations(options.translations, catalog)
        : catalog.filter((t) => options.all || t.includeByDefault);
}

/**
 * The options for writing a converted EPUB to a translation directory.
 */
export interface WriteOsisEpubTranslationOptions {
    /**
     * The metadata of the translation.
     */
    metadata: InputTranslationMetadata;

    /**
     * The name and contents of a file that records where the text came from, if any.
     */
    marker?: { name: string; contents: string };

    /**
     * Other files to write into the directory, like a copy of the EPUB.
     */
    files?: { name: string; contents: Uint8Array | string }[];
}

/**
 * Writes the books of a converted EPUB to `<dir>` as USX files, plus a `metadata.json`.
 * The files are written to `<dir>.partial` first, which replaces `<dir>` once every file is written.
 * @param dir The directory of the translation.
 * @param conversion The converted EPUB.
 * @param options The options.
 */
export async function writeOsisEpubTranslation(
    dir: string,
    conversion: OsisEpubConversion,
    options: WriteOsisEpubTranslationOptions
): Promise<void> {
    const partial = `${path.resolve(dir)}.partial`;
    await rm(partial, { recursive: true, force: true });
    await mkdir(partial, { recursive: true });
    for (const book of conversion.books) {
        await writeFile(
            path.join(partial, `${book.bookId.toLowerCase()}.usx`),
            book.usx,
            'utf-8'
        );
    }
    await writeFile(
        path.join(partial, 'metadata.json'),
        JSON.stringify(options.metadata, null, 4) + '\n',
        'utf-8'
    );
    if (options.marker) {
        await writeFile(
            path.join(partial, options.marker.name),
            options.marker.contents,
            'utf-8'
        );
    }
    for (const file of options.files ?? []) {
        await writeFile(path.join(partial, file.name), file.contents);
    }
    await rm(dir, { recursive: true, force: true });
    await mkdir(path.dirname(path.resolve(dir)), { recursive: true });
    await rename(partial, dir);
}

/**
 * Logs a summary of a converted EPUB.
 */
export function logOsisEpubConversion(
    id: string,
    conversion: OsisEpubConversion
) {
    const logger = log.getLogger();
    const chapters = conversion.books.reduce((n, b) => n + b.chapters, 0);
    const verses = conversion.books.reduce((n, b) => n + b.verses, 0);
    const combined = conversion.books.flatMap((b) => b.combinedVerses);
    const empty = conversion.books.flatMap((b) => b.emptyVerses);
    logger.log(
        `${id}: ${conversion.books.length} books, ${chapters} chapters, ${verses} verses` +
            (combined.length > 0
                ? ` (${combined.length} of them combine verses, like ${combined.slice(0, 3).join(', ')})`
                : '')
    );
    if (empty.length > 0) {
        logger.warn(
            `${id}: ${empty.length} verse(s) have no text: ${empty.slice(0, 20).join(', ')}${empty.length > 20 ? ', …' : ''}`
        );
    }
    for (const warning of conversion.warnings.slice(0, 20)) {
        logger.warn(`${id}: ${warning}`);
    }
    if (conversion.warnings.length > 20) {
        logger.warn(
            `${id}: ${conversion.warnings.length - 20} more warning(s).`
        );
    }
}

/**
 * The result of sourcing IBT translations.
 */
export interface SourceIbtTranslationsResult {
    /**
     * The IDs of the translations that were written (because they are new or changed).
     */
    downloaded: string[];

    /**
     * The IDs of the translations that are the same as the last time they were fetched, and were left as they are.
     */
    unchanged: string[];

    /**
     * The IDs of the translations that could not be downloaded or converted.
     */
    failed: string[];
}

/**
 * Creates the contents of the marker file of an IBT translation.
 * @param source Where the EPUB came from (its URL, or the path of the file).
 * @param pageUrl The ibtrussia.org page of the translation.
 * @param epub The bytes of the EPUB.
 * @param conversion The converted EPUB.
 * @param metadata The metadata of the translation.
 */
export function createIbtMarker(
    source: string,
    pageUrl: string,
    epub: Uint8Array,
    conversion: OsisEpubConversion,
    metadata: InputTranslationMetadata,
    validators: IbtEpubValidators = {}
): string {
    const output = createHash('sha256');
    output.update(JSON.stringify(metadata));
    for (const book of conversion.books) {
        output.update(`\0${book.bookId}\0${book.usx}`);
    }
    return (
        `Source: ${source}\n` +
        `Page: ${pageUrl}\n` +
        `SHA-256: ${sha256(epub)}\n` +
        (validators.etag ? `ETag: ${validators.etag}\n` : '') +
        (validators.lastModified
            ? `Last-Modified: ${validators.lastModified}\n`
            : '') +
        `Output SHA-256: ${output.digest('hex')}\n`
    );
}

/**
 * The HTTP validators of a downloaded EPUB, which are sent back to ask the server whether the EPUB changed.
 */
export interface IbtEpubValidators {
    /**
     * The `ETag` header of the response.
     */
    etag?: string;

    /**
     * The `Last-Modified` header of the response.
     */
    lastModified?: string;
}

/**
 * Reads the fields of an IBT marker file (see {@link createIbtMarker}).
 */
export function parseIbtMarker(
    marker: string
): { source?: string; sha256?: string } & IbtEpubValidators {
    const fields = new Map<string, string>();
    for (const line of marker.split('\n')) {
        const i = line.indexOf(': ');
        if (i > 0) fields.set(line.slice(0, i), line.slice(i + 2).trim());
    }
    return {
        source: fields.get('Source'),
        sha256: fields.get('SHA-256'),
        etag: fields.get('ETag'),
        lastModified: fields.get('Last-Modified'),
    };
}

function sha256(data: Uint8Array): string {
    return createHash('sha256').update(data).digest('hex');
}

/**
 * Gets the EPUB of a translation: from the server when it is new or changed, or from the copy that was kept
 * the last time when the server says that it hasn't changed (304 Not Modified).
 * @param url The URL of the EPUB.
 * @param translationDir The directory that the translation was written to last time.
 * @param fetchUrl The function that downloads the EPUB.
 * @param conditional Whether the server may be asked if the EPUB changed. When false, the EPUB is always downloaded.
 */
async function getIbtEpub(
    url: string,
    translationDir: string,
    fetchUrl: (url: string, init?: RequestInit) => Promise<Response>,
    conditional: boolean
): Promise<{
    data: Uint8Array;
    validators: IbtEpubValidators;
    notModified: boolean;
}> {
    const previous = conditional
        ? await readPreviousIbtEpub(url, translationDir)
        : null;
    const headers: Record<string, string> = {};
    if (previous?.etag) headers['If-None-Match'] = previous.etag;
    if (previous?.lastModified)
        headers['If-Modified-Since'] = previous.lastModified;

    const response = await fetchUrl(
        url,
        Object.keys(headers).length > 0 ? { headers } : undefined
    );
    if (response.status === 304 && previous) {
        await response.body?.cancel();
        return {
            data: previous.data,
            validators: {
                // A 304 may send newer validators
                etag: response.headers.get('etag') ?? previous.etag,
                lastModified:
                    response.headers.get('last-modified') ??
                    previous.lastModified,
            },
            notModified: true,
        };
    }
    if (!response.ok) {
        await response.body?.cancel();
        throw new Error(
            `Failed to download ${url}: ${response.status} ${response.statusText}`
        );
    }
    return {
        data: new Uint8Array(await response.arrayBuffer()),
        validators: {
            etag: response.headers.get('etag') ?? undefined,
            lastModified: response.headers.get('last-modified') ?? undefined,
        },
        notModified: false,
    };
}

/**
 * Reads the EPUB that was kept the last time the translation was fetched from the given URL,
 * if it is intact and the server's validators for it were recorded.
 */
async function readPreviousIbtEpub(
    url: string,
    translationDir: string
): Promise<({ data: Uint8Array } & IbtEpubValidators) | null> {
    const marker = await readFileIfExists(
        path.join(translationDir, IBT_MARKER_FILE)
    );
    if (!marker) return null;
    const fields = parseIbtMarker(marker);
    if (fields.source !== url || (!fields.etag && !fields.lastModified)) {
        return null;
    }
    const file = path.join(translationDir, IBT_EPUB_FILE);
    if (!(await exists(file))) return null;
    const data = new Uint8Array(await readFile(file));
    if (sha256(data) !== fields.sha256) return null;
    return { data, etag: fields.etag, lastModified: fields.lastModified };
}

/**
 * Downloads Bible texts from ibtrussia.org, converts them to USX, and writes each one to `<dir>/<id>/`
 * with a `metadata.json`, so that the directory can be imported with import-translations.
 * Each translation's EPUB is downloaded and converted every time, but its directory is only written
 * when the EPUB, the metadata, or the converted files changed (or with `overwrite`).
 * A translation that fails doesn't stop the others.
 * @param dir The directory that the translations should be written to.
 * @param options The options.
 */
export async function sourceIbtTranslations(
    dir: string,
    options: FetchIbtTranslationsOptions = {}
): Promise<SourceIbtTranslationsResult> {
    const logger = log.getLogger();
    const translations = selectIbtTranslations(options);
    const fetchUrl =
        options.fetch ??
        ((url: string, init?: RequestInit) => fetchWithRetry(url, init));
    const result: SourceIbtTranslationsResult = {
        downloaded: [],
        unchanged: [],
        failed: [],
    };

    const download = async (url: string): Promise<Response> => {
        const response = await fetchUrl(url);
        if (!response.ok) {
            await response.body?.cancel();
            throw new Error(
                `Failed to download ${url}: ${response.status} ${response.statusText}`
            );
        }
        return response;
    };

    logger.log(`Fetching ${translations.length} IBT translation(s).`);

    for (const translation of translations) {
        const translationDir = path.resolve(dir, translation.id);
        try {
            const pageUrl = getIbtPageUrl(translation);
            const page = await (await download(pageUrl)).text();
            const epubUrl = findIbtEpubUrl(page, pageUrl);
            if (!epubUrl) {
                throw new Error(`No EPUB was found on ${pageUrl}`);
            }
            logger.log(`Checking ${translation.id} at ${epubUrl}`);
            const { data, validators, notModified } = await getIbtEpub(
                epubUrl,
                translationDir,
                fetchUrl,
                !options.overwrite
            );
            logger.log(
                notModified
                    ? `${translation.id}: the EPUB has not changed, so the copy from last time is used.`
                    : `Downloaded ${translation.id} (${data.length} bytes).`
            );
            const epub = await readEpub(data);
            const conversion = convertOsisEpub(epub);
            if (conversion.books.length === 0) {
                throw new Error(`No books were found in ${epubUrl}`);
            }
            const metadata = createIbtMetadata(translation, epub, conversion);
            const marker = createIbtMarker(
                epubUrl,
                pageUrl,
                data,
                conversion,
                metadata,
                validators
            );
            if (
                !options.overwrite &&
                (await readFileIfExists(
                    path.join(translationDir, IBT_MARKER_FILE)
                )) === marker &&
                // The kept copy must be intact too, or it would never be repaired
                (notModified ||
                    (await isIntactCopy(
                        path.join(translationDir, IBT_EPUB_FILE),
                        data
                    )))
            ) {
                logger.log(`${translation.id} is up to date. Skipping.`);
                result.unchanged.push(translation.id);
                continue;
            }

            if (translation.licenseStatus === 'copyrighted') {
                logger.warn(
                    `${translation.id}: this text is copyrighted by someone other than IBT (${translation.copyright ?? 'see the EPUB'}). Do not publish it without permission.`
                );
            }
            logOsisEpubConversion(translation.id, conversion);
            if (
                translation.licenseStatus === 'cc-by-nc-nd' &&
                !conversion.licenseUrl
            ) {
                logger.warn(
                    `${translation.id}: the EPUB no longer states a license, so IBT's terms of use (${IBT_RULES_URL}) are used for its license.`
                );
            } else if (
                conversion.licenseUrl &&
                conversion.licenseUrl !== IBT_LICENSE_URL
            ) {
                logger.warn(
                    `${translation.id}: the EPUB states the license ${conversion.licenseUrl}, which is used instead of CC BY-NC-ND 4.0.`
                );
            }

            await writeOsisEpubTranslation(translationDir, conversion, {
                metadata,
                marker: { name: IBT_MARKER_FILE, contents: marker },
                files: [{ name: IBT_EPUB_FILE, contents: data }],
            });
            logger.log(
                `Saved ${translation.id} (${conversion.books.length} books) to ${translationDir}`
            );
            result.downloaded.push(translation.id);
        } catch (err) {
            logger.error(
                `Failed to download ${translation.id}: ${err instanceof Error ? err.message : err}`
            );
            result.failed.push(translation.id);
        }
    }

    return result;
}

/**
 * Downloads Bible texts from ibtrussia.org (see {@link sourceIbtTranslations}), and throws if any of them failed.
 * @param dir The directory that the translations should be written to.
 * @param options The options.
 * @returns The IDs of the translations that were written.
 */
export async function fetchIbtTranslations(
    dir: string,
    options: FetchIbtTranslationsOptions = {}
): Promise<string[]> {
    const result = await sourceIbtTranslations(dir, options);
    if (result.failed.length > 0) {
        throw new Error(
            `Failed to download ${result.failed.length} IBT translation(s): ${result.failed.join(', ')}.`
        );
    }
    return result.downloaded;
}

/**
 * Determines whether the given file has the same contents as the given data.
 */
async function isIntactCopy(file: string, data: Uint8Array): Promise<boolean> {
    return (
        (await exists(file)) &&
        Buffer.from(await readFile(file)).equals(Buffer.from(data))
    );
}

async function readFileIfExists(file: string): Promise<string | null> {
    return (await exists(file)) ? await readFile(file, 'utf-8') : null;
}

/**
 * The options for converting an EPUB file that is already downloaded.
 */
export interface ConvertOsisEpubFileOptions {
    /**
     * The ID of the translation. When it is in the IBT catalog, the catalog's metadata is used.
     */
    id: string;

    /**
     * The ISO 639-3 code of the language. Required unless the ID is in the IBT catalog.
     */
    language?: string;

    /**
     * The name of the translation in its own language. Defaults to the EPUB's title.
     */
    name?: string;

    /**
     * The English name of the translation. Defaults to the name.
     */
    englishName?: string;

    /**
     * The short name of the translation. Defaults to the ID in upper case.
     */
    shortName?: string;

    /**
     * The website of the translation.
     */
    website?: string;

    /**
     * The direction of the text. Defaults to `ltr`.
     */
    direction?: string;

    /**
     * The catalog to look the ID up in. Defaults to {@link IBT_TRANSLATIONS}.
     */
    catalog?: IbtTranslation[];
}

/**
 * Converts an osis-converters EPUB file that is already downloaded and writes it to `<dir>/<id>/`,
 * ready for import-translations.
 * @param file The path of the EPUB file.
 * @param dir The directory that the translation should be written to.
 * @param options The options.
 */
export async function convertOsisEpubFile(
    file: string,
    dir: string,
    options: ConvertOsisEpubFileOptions
): Promise<{
    dir: string;
    metadata: InputTranslationMetadata;
    conversion: OsisEpubConversion;
}> {
    const direction = options.direction ?? 'ltr';
    if (direction !== 'ltr' && direction !== 'rtl') {
        throw new Error(
            `The direction must be ltr or rtl, not "${options.direction}".`
        );
    }
    const catalogEntry = (options.catalog ?? IBT_TRANSLATIONS).find(
        (t) => t.id === options.id
    );
    if (!catalogEntry && !options.language) {
        throw new Error(
            `The language of ${options.id} must be given, since it is not in the IBT catalog.`
        );
    }

    const data = new Uint8Array(await readFile(file));
    const epub = await readEpub(data);
    const conversion = convertOsisEpub(epub);
    if (conversion.books.length === 0) {
        throw new Error(`No books were found in ${file}`);
    }
    logOsisEpubConversion(options.id, conversion);

    let metadata: InputTranslationMetadata;
    if (catalogEntry) {
        metadata = createIbtMetadata(catalogEntry, epub, conversion);
    } else {
        if (!conversion.licenseUrl) {
            log.getLogger().warn(
                `${options.id}: the EPUB states no license. Check the license of the text and fill in metadata.json before publishing it.`
            );
        }
        const name = options.name ?? epub.metadata.title ?? options.id;
        metadata = {
            id: options.id,
            name,
            englishName: options.englishName ?? name,
            shortName: options.shortName ?? options.id.toUpperCase(),
            language: options.language!,
            direction,
            website: options.website ?? '',
            licenseUrl: conversion.licenseUrl ?? '',
            licenseNotice: conversion.licenseUrl
                ? `Licensed under ${ccShortName(conversion.licenseUrl)}: ${conversion.licenseUrl}.`
                : '',
            license: conversion.license,
        };
    }
    // Options that were given explicitly win over the catalog.
    if (catalogEntry) {
        if (options.name) metadata.name = options.name;
        if (options.englishName) metadata.englishName = options.englishName;
        if (options.shortName) metadata.shortName = options.shortName;
        if (options.language) metadata.language = options.language;
        if (options.website) metadata.website = options.website;
        if (options.direction) metadata.direction = direction;
    }

    const out = path.resolve(dir, options.id);
    await writeOsisEpubTranslation(out, conversion, {
        metadata,
        marker: catalogEntry
            ? {
                  name: IBT_MARKER_FILE,
                  contents: createIbtMarker(
                      path.resolve(file),
                      getIbtPageUrl(catalogEntry),
                      data,
                      conversion,
                      metadata
                  ),
              }
            : undefined,
    });
    return { dir: out, metadata, conversion };
}
