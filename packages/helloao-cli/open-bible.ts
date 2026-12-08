import path from 'node:path';
import { createHash } from 'node:crypto';
import {
    appendFile,
    mkdir,
    readdir,
    rename,
    writeFile,
} from 'node:fs/promises';
import fsExtra from 'fs-extra';
import { BlobWriter, Uint8ArrayReader, ZipReader } from '@zip.js/zip.js';
import { log } from '@helloao/tools';
import { bookOrderMap } from '@helloao/tools/generation/book-order.js';

const { exists, readFile } = fsExtra;

/**
 * The URL of the open.bible website.
 */
export const OPEN_BIBLE_URL = 'https://open.bible';

/**
 * The URL of the list of translations that are available in the API.
 * open.bible translations are compared against it.
 */
export const API_TRANSLATIONS_URL =
    'https://bible.helloao.org/api/available_translations.json';

/**
 * The User-Agent that requests to open.bible are sent with.
 * It names the project and links to it, so that open.bible can tell what the requests are and allowlist them.
 */
export const OPEN_BIBLE_USER_AGENT =
    'helloao-bible-api-scanner/1.0 (+https://bible.helloao.org/docs/)';

/**
 * The name of the file (in the open.bible directory) that stores the state of the last scan.
 * Used to find the translations that were added or changed since then.
 */
export const OPEN_BIBLE_STATE_FILE = 'open-bible-scan.json';

/**
 * The name of the file (in the open.bible directory) that every scan appends its changes to, one JSON object per line.
 */
export const OPEN_BIBLE_HISTORY_FILE = 'open-bible-history.jsonl';

/**
 * The name of the file (in the open.bible directory) that the report of the last scan is written to.
 */
export const OPEN_BIBLE_REPORT_FILE = 'open-bible-report.md';

/**
 * The name of the directory (in the open.bible directory) that downloaded USFM/USX files are kept in.
 */
export const OPEN_BIBLE_DOWNLOADS_DIR = 'downloads';

/**
 * A file that can be downloaded for an open.bible translation.
 */
export interface OpenBibleDownload {
    /**
     * The type of resource. e.g. "text", "audio", or "video".
     */
    type: string;

    /**
     * The format of the file. e.g. "USFM", "USX", "RTF", or "MP3".
     */
    format: string;

    /**
     * The URL of the file.
     */
    url: string;
}

/**
 * A license that an open.bible translation is available under.
 */
export interface OpenBibleLicense {
    /**
     * The type of license. e.g. "CC_BY_SA".
     */
    type: string;

    /**
     * The URL of the license.
     */
    url?: string;
}

/**
 * A translation that is listed on https://open.bible/bibles.
 */
export interface OpenBibleEntry {
    /**
     * The slug of the translation's page (https://open.bible/bibles/{slug}).
     */
    slug: string;

    /**
     * The English name of the language. e.g. "Kurama".
     */
    language: string;

    /**
     * The name of the translation. e.g. "Akurumi NT".
     */
    name: string;

    /**
     * The organization that provided the translation.
     */
    provider?: string;

    /**
     * The description of the translation. Often in the form "{language}: {full name} ({scope})".
     */
    description?: string;

    /**
     * How much of the Bible the translation covers, as open.bible labels it.
     * e.g. "BIBLE", "NEW TESTAMENT", "NEW TESTAMENT+", "OLD TESTAMENT", "PORTIONS", or "BIBLE WITH DEUTEROCANON".
     */
    scope?: string;

    /**
     * The country that open.bible lists the translation under.
     */
    country?: string;

    /**
     * The licenses that the translation is available under.
     */
    licenses: OpenBibleLicense[];

    /**
     * The files that can be downloaded for the translation.
     */
    downloads: OpenBibleDownload[];
}

/**
 * A page of the https://open.bible/bibles listing.
 */
export interface OpenBibleListingPage {
    /**
     * The translations on the page.
     */
    entries: OpenBibleEntry[];

    /**
     * The index of the page (starting at 0).
     */
    currentPage?: number;

    /**
     * The number of pages in the listing.
     */
    totalPages?: number;

    /**
     * The number of translations in the listing.
     */
    totalItems?: number;
}

/**
 * The error that is thrown when open.bible refuses a request (e.g. because Cloudflare blocked it).
 */
export class OpenBibleBlockedError extends Error {
    constructor(url: string, status: number) {
        super(
            `open.bible refused the request for ${url} (HTTP ${status}). ` +
                'It is probably blocked by Cloudflare. Save the pages of https://open.bible/bibles from a browser ' +
                '(https://open.bible/bibles?page=1, ?page=2, and so on) into a directory and pass it with --open-bible-pages instead.'
        );
        this.name = 'OpenBibleBlockedError';
    }
}

/**
 * Gets the URL of the given page (starting at 0) of the open.bible listing.
 * @param page The index of the page.
 * @param baseUrl The URL of the open.bible website.
 */
export function getOpenBibleListingUrl(
    page: number,
    baseUrl: string = OPEN_BIBLE_URL
): string {
    const url = `${baseUrl.replace(/\/+$/, '')}/bibles`;
    // The first page has no page parameter, the rest use ?page={index}
    return page === 0 ? url : `${url}?page=${page}`;
}

/**
 * Gets the React Server Components payload that Next.js embeds in the given page HTML.
 * @param html The HTML of the page.
 */
export function extractRscPayload(html: string): string {
    const regex = /self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g;
    let payload = '';
    for (const match of html.matchAll(regex)) {
        payload += JSON.parse(match[1]);
    }
    return payload;
}

/**
 * Parses the rows of a React Server Components payload.
 * Each row is "{id}:{value}", where the value is usually JSON.
 * Rows whose value isn't JSON (e.g. module imports) are skipped.
 * @param payload The payload.
 */
export function parseRscRows(payload: string): Map<string, unknown> {
    const rows = new Map<string, unknown>();
    const bytes = Buffer.from(payload, 'utf-8');
    let pos = 0;
    while (pos < bytes.length) {
        const colon = bytes.indexOf(0x3a /* : */, pos);
        if (colon < 0) {
            break;
        }
        const id = bytes.subarray(pos, colon).toString('utf-8').trim();
        if (!/^[0-9a-f]+$/i.test(id)) {
            // Not the start of a row. Skip to the next line.
            const newline = bytes.indexOf(0x0a, pos);
            if (newline < 0) break;
            pos = newline + 1;
            continue;
        }

        if (bytes[colon + 1] === 0x54 /* T */) {
            // Text rows are "{id}:T{hex length in bytes},{text}" and can contain newlines.
            const comma = bytes.indexOf(0x2c /* , */, colon);
            const length = parseInt(
                bytes.subarray(colon + 2, comma).toString('utf-8'),
                16
            );
            if (comma >= 0 && !isNaN(length)) {
                rows.set(
                    id,
                    bytes
                        .subarray(comma + 1, comma + 1 + length)
                        .toString('utf-8')
                );
                pos = comma + 1 + length;
                continue;
            }
        }

        let end = bytes.indexOf(0x0a, colon);
        if (end < 0) end = bytes.length;
        const value = bytes.subarray(colon + 1, end).toString('utf-8');
        try {
            rows.set(id, JSON.parse(value));
        } catch {
            // Imports (I[...]), hints (HL[...]), etc.
        }
        pos = end + 1;
    }
    return rows;
}

type RscElement = [string, unknown, unknown, Record<string, any>];

function isElement(value: unknown): value is RscElement {
    return (
        Array.isArray(value) &&
        value.length === 4 &&
        value[0] === '$' &&
        typeof value[3] === 'object' &&
        value[3] !== null
    );
}

/**
 * Resolves references to other rows (e.g. "$L2c", "$2c" or "$28:3:props:children").
 */
function createResolver(rows: Map<string, unknown>) {
    const resolve = (value: unknown, seen: Set<string>): unknown => {
        if (typeof value !== 'string') {
            return value;
        }
        const match = /^\$L?([0-9a-f]+)(?::(.*))?$/i.exec(value);
        if (!match || !rows.has(match[1]) || seen.has(value)) {
            return value;
        }
        seen.add(value);
        let target: any = resolve(rows.get(match[1]), seen);
        for (const key of match[2]?.split(':') ?? []) {
            target = resolve(target?.[key], seen);
        }
        return target;
    };
    return (value: unknown) => resolve(value, new Set());
}

/**
 * Parses a page of the https://open.bible/bibles listing.
 * The translations are read from the data that Next.js embeds in the page, so the page can be the HTML that was
 * downloaded or that was saved from a browser.
 * @param html The HTML of the page.
 */
export function parseOpenBibleListingPage(html: string): OpenBibleListingPage {
    const rows = parseRscRows(extractRscPayload(html));
    const resolve = createResolver(rows);
    const page: OpenBibleListingPage = { entries: [] };
    const slugs = new Set<string>();

    // Walks the element tree, calling visit() for every element.
    const walk = (
        value: unknown,
        visit: (element: RscElement) => boolean | void,
        depth = 0
    ): void => {
        value = resolve(value);
        if (depth > 200 || value === null || typeof value !== 'object') {
            return;
        }
        if (isElement(value)) {
            if (visit(value) === false) {
                return;
            }
            const props = value[3];
            if (
                props.totalPages !== undefined &&
                typeof props.currentPage === 'number'
            ) {
                page.currentPage = props.currentPage;
                page.totalPages = props.totalPages;
                page.totalItems = props.totalItems;
            }
            walk(props.children, visit, depth + 1);
        } else if (Array.isArray(value)) {
            for (const child of value) {
                walk(child, visit, depth + 1);
            }
        }
    };

    for (const row of rows.values()) {
        walk(row, (element) => {
            const className = String(element[3].className ?? '');
            if (!/\bbg-card\b/.test(className)) {
                return;
            }
            const entry = parseCard(element, walk);
            if (entry && !slugs.has(entry.slug)) {
                slugs.add(entry.slug);
                page.entries.push(entry);
            }
            // Cards don't contain other cards
            return false;
        });
    }

    return page;
}

function parseCard(
    card: RscElement,
    walk: (
        value: unknown,
        visit: (element: RscElement) => boolean | void
    ) => void
): OpenBibleEntry | null {
    let slug: string | undefined;
    let heading: string[] | undefined;
    let provider: string | undefined;
    let description: string | undefined;
    let scope: string | undefined;
    let country: string | undefined;
    let licenses: OpenBibleLicense[] = [];
    let downloads: OpenBibleDownload[] = [];

    const textOf = (value: unknown): string => {
        let text = '';
        const add = (v: unknown) => {
            if (typeof v === 'string' && !v.startsWith('$')) text += v;
            else if (typeof v === 'number') text += String(v);
            else if (Array.isArray(v) && !isElement(v)) v.forEach(add);
        };
        add(value);
        walk(value, (element) => {
            add(element[3].children);
        });
        return text.trim();
    };

    walk(card, (element) => {
        const [, type, , props] = element;
        const className = String(props.className ?? '');
        if (Array.isArray(props.downloads)) {
            downloads = props.downloads
                .filter((d: any) => d && typeof d.url === 'string')
                .map((d: any) => ({
                    type: String(d.type ?? ''),
                    format: String(d.format ?? ''),
                    url: d.url,
                }));
            if (typeof props.projectSlug === 'string') {
                slug = props.projectSlug;
            }
        }
        if (Array.isArray(props.licenses)) {
            licenses = props.licenses.map((l: any) => ({
                type: String(l.licenseType ?? l.type ?? ''),
                url: l.licenseUrl ?? l.url ?? undefined,
            }));
        }
        if (
            !slug &&
            typeof props.href === 'string' &&
            /\/bibles\/[^/?#]+$/.test(props.href)
        ) {
            slug = decodeURIComponent(props.href.replace(/^.*\/bibles\//, ''));
        }
        if (type === 'h3' && !heading) {
            const children = props.children;
            heading = Array.isArray(children)
                ? children.map((c) => (typeof c === 'string' ? c : ''))
                : [textOf(children)];
        }
        if (type === 'span' && /\brounded-full\b/.test(className)) {
            const text = textOf(props.children);
            if (/\bbg-green-/.test(className)) scope ??= text;
            else if (/\bbg-blue-/.test(className)) country ??= text;
        }
        if (type === 'p') {
            const text = textOf(props.children);
            if (text.startsWith('Provided by:')) {
                provider = text.replace(/^Provided by:\s*/, '') || undefined;
            } else if (/\bline-clamp-/.test(className)) {
                description = text || undefined;
            }
        }
    });

    if (!slug || !heading) {
        return null;
    }

    // The heading is "{language}: {name}"
    let language = '';
    let name = '';
    const separator = heading.indexOf(': ');
    if (heading.length >= 3 && separator > 0) {
        language = heading.slice(0, separator).join('').trim();
        name = heading
            .slice(separator + 1)
            .join('')
            .trim();
    } else {
        const text = heading.join('');
        const index = text.indexOf(': ');
        language = index > 0 ? text.slice(0, index).trim() : '';
        name = (index > 0 ? text.slice(index + 2) : text).trim();
    }

    return {
        slug,
        language,
        name,
        provider,
        description,
        scope,
        country,
        licenses,
        downloads,
    };
}

/**
 * The options for fetching the open.bible catalog.
 */
export interface OpenBibleCatalogOptions {
    /**
     * The URL of the open.bible website.
     */
    openBibleUrl?: string;

    /**
     * A directory of pages of the https://open.bible/bibles listing that were saved from a browser.
     * When set, the listing is read from these files instead of being downloaded.
     */
    openBiblePagesDir?: string;

    /**
     * The User-Agent to send with requests to open.bible (the listing and the file downloads).
     * Defaults to OPEN_BIBLE_USER_AGENT.
     */
    userAgent?: string;
}

/**
 * Gets the headers for a request to open.bible.
 */
export function getOpenBibleHeaders(
    options: Pick<OpenBibleCatalogOptions, 'userAgent'>,
    accept?: string
): Record<string, string> {
    return {
        'User-Agent': options.userAgent || OPEN_BIBLE_USER_AGENT,
        ...(accept ? { Accept: accept } : {}),
    };
}

/**
 * Gets every translation that is listed on https://open.bible/bibles.
 * @param options The options.
 */
export async function fetchOpenBibleCatalog(
    options: OpenBibleCatalogOptions = {}
): Promise<OpenBibleEntry[]> {
    const logger = log.getLogger();
    const entries = new Map<string, OpenBibleEntry>();
    const add = (page: OpenBibleListingPage) => {
        for (const entry of page.entries) {
            if (!entries.has(entry.slug)) entries.set(entry.slug, entry);
        }
    };

    if (options.openBiblePagesDir) {
        const files = (await readdir(options.openBiblePagesDir))
            .filter((f) => /\.html?$/i.test(f))
            .sort();
        let totalItems: number | undefined;
        for (const file of files) {
            const page = parseOpenBibleListingPage(
                await readFile(
                    path.join(options.openBiblePagesDir, file),
                    'utf-8'
                )
            );
            totalItems ??= page.totalItems;
            add(page);
        }
        if (totalItems !== undefined && entries.size < totalItems) {
            logger.warn(
                `The saved open.bible pages list ${entries.size} of the ${totalItems} translations. Save the remaining pages to scan them too.`
            );
        }
        return [...entries.values()];
    }

    const fetchPage = async (index: number) => {
        const url = getOpenBibleListingUrl(index, options.openBibleUrl);
        const response = await fetch(url, {
            headers: getOpenBibleHeaders(options, 'text/html'),
        });
        if (response.status === 403 || response.status === 503) {
            throw new OpenBibleBlockedError(url, response.status);
        }
        if (!response.ok) {
            throw new Error(
                `Failed to download ${url}: ${response.status} ${response.statusText}`
            );
        }
        const page = parseOpenBibleListingPage(await response.text());
        if (page.entries.length === 0 && index === 0) {
            throw new Error(
                `Could not find any translations in ${url}. The format of the page may have changed.`
            );
        }
        return page;
    };

    const first = await fetchPage(0);
    add(first);
    const totalPages = first.totalPages ?? 1;
    logger.log(
        `open.bible lists ${first.totalItems ?? first.entries.length} translations on ${totalPages} pages.`
    );
    for (let index = 1; index < totalPages; index++) {
        const page = await fetchPage(index);
        if (page.currentPage !== undefined && page.currentPage !== index) {
            throw new Error(
                `Requested page ${index} of the open.bible listing but got page ${page.currentPage}. The format of the listing may have changed.`
            );
        }
        add(page);
    }

    return [...entries.values()];
}

/**
 * A translation that is available in the API (from available_translations.json).
 */
export interface ApiTranslationSummary {
    id: string;
    name: string;
    englishName: string;
    shortName?: string;
    language: string;
    languageEnglishName?: string;
    numberOfBooks: number;
    listOfBooksApiLink?: string;
}

/**
 * Gets the translations that are available in the API.
 * @param url The URL of available_translations.json.
 */
export async function fetchApiTranslations(
    url: string = API_TRANSLATIONS_URL
): Promise<ApiTranslationSummary[]> {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(
            `Failed to download ${url}: ${response.status} ${response.statusText}`
        );
    }
    const json = (await response.json()) as {
        translations: ApiTranslationSummary[];
    };
    return json.translations;
}

/**
 * Gets the IDs of the books that the given API translation has.
 * @param translation The translation.
 * @param apiTranslationsUrl The URL of available_translations.json. The books URL is resolved relative to it.
 */
export async function fetchApiTranslationBooks(
    translation: ApiTranslationSummary,
    apiTranslationsUrl: string = API_TRANSLATIONS_URL
): Promise<string[]> {
    const url = new URL(
        translation.listOfBooksApiLink ?? `/api/${translation.id}/books.json`,
        apiTranslationsUrl
    ).href;
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(
            `Failed to download ${url}: ${response.status} ${response.statusText}`
        );
    }
    const json = (await response.json()) as { books: { id: string }[] };
    return json.books.map((b) => b.id);
}

/**
 * Normalizes a name so that names can be compared.
 * Removes accents, trademark symbols, "Biblica", punctuation, and case.
 */
export function normalizeName(name: string | undefined | null): string {
    return (name ?? '')
        .replace(/[®™©℠]/g, '')
        .normalize('NFKD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/\bbiblica\b/g, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

function languageTokens(language: string | undefined | null): string {
    return normalizeName(language)
        .split(' ')
        .filter((t) => t && t !== 'standard')
        .sort()
        .join(' ');
}

/**
 * Determines whether the given language names refer to the same language.
 * "Greek, Ancient" and "Ancient Greek" match, as do "Arabic, Standard" and "Arabic".
 */
export function isSameLanguage(a: string | undefined, b: string | undefined) {
    const tokensA = languageTokens(a);
    return tokensA.length > 0 && tokensA === languageTokens(b);
}

function entryNames(entry: OpenBibleEntry): Set<string> {
    const names = [
        entry.name,
        entry.description,
        `${entry.language}: ${entry.name}`,
        entry.description?.replace(/\s*\([^)]*\)\s*$/, ''),
    ];
    return new Set(names.map(normalizeName).filter((n) => n.length > 0));
}

// Words that describe the scope or kind of a translation rather than name it
const GENERIC_NAME_WORDS = new Set([
    'the',
    'and',
    'of',
    'holy',
    'bible',
    'nt',
    'ot',
    'new',
    'old',
    'testament',
    'portion',
    'portions',
    'scripture',
    'scriptures',
    'translation',
    'version',
    'project',
    'open',
]);

/**
 * Removes the generic words (e.g. "Bible", "New Testament", "Portion") from a normalized name.
 */
function looseName(normalized: string): string {
    return normalized
        .split(' ')
        .filter((word) => !GENERIC_NAME_WORDS.has(word))
        .join(' ');
}

function looseNames(names: Set<string>): Set<string> {
    return new Set([...names].map(looseName).filter((n) => n.length > 0));
}

function apiNames(translation: ApiTranslationSummary): Set<string> {
    const englishName = translation.englishName ?? '';
    const names = [
        translation.name,
        translation.englishName,
        translation.shortName,
        // fetch.bible names are "{language}: {name} ({scope})"
        englishName.replace(/\s*\([^)]*\)\s*$/, ''),
        englishName.replace(/^[^:]*:\s*/, '').replace(/\s*\([^)]*\)\s*$/, ''),
    ];
    return new Set(names.map(normalizeName).filter((n) => n.length > 0));
}

/**
 * The status of an open.bible translation compared to the API.
 * - `new`: no translation in the language is in the API.
 * - `new-in-language`: the API has translations in the language, but none of them match this one by name. It may be new, or it may be in the API under a different name.
 * - `expanded`: the translation is in the API, but open.bible has books that the API doesn't.
 * - `possibly-expanded`: the translation is in the API, and open.bible's label (e.g. "BIBLE") suggests that it has more books than the API, but its files weren't checked.
 * - `covered`: the translation is in the API with at least the books that open.bible has.
 * - `not-text`: open.bible doesn't provide USFM or USX files for the translation (e.g. audio or video).
 */
export type OpenBibleStatus =
    | 'new'
    | 'new-in-language'
    | 'expanded'
    | 'possibly-expanded'
    | 'covered'
    | 'not-text';

/**
 * The comparison of an open.bible translation with the API.
 */
export interface OpenBibleComparison {
    status: OpenBibleStatus;

    /**
     * The ID of the API translation that matches the open.bible translation.
     */
    apiTranslationId?: string;

    /**
     * The number of books that the API translation has.
     */
    apiBooks?: number;

    /**
     * The number of books that the open.bible translation has (counted from its files, or estimated from its label).
     */
    openBibleBooks?: number;

    /**
     * Whether openBibleBooks was estimated from the open.bible label instead of counted from the files.
     */
    estimated?: boolean;

    /**
     * The books that open.bible has but the API doesn't.
     */
    extraBooks?: string[];

    /**
     * The IDs of the API translations that are in the same language (for new-in-language translations).
     */
    sameLanguage?: string[];
}

/**
 * Gets the USFM or USX file of an open.bible translation. USFM is preferred.
 */
export function getOpenBibleTextDownload(
    entry: OpenBibleEntry
): OpenBibleDownload | undefined {
    const text = entry.downloads.filter(
        (d) => d.type.toLowerCase() === 'text' || d.type === ''
    );
    return (
        text.find((d) => d.format.toUpperCase() === 'USFM') ??
        text.find((d) => d.format.toUpperCase() === 'USX')
    );
}

/**
 * Estimates the number of books from the scope that open.bible lists. Returns undefined if it can't be estimated.
 */
export function estimateBooksFromScope(
    scope: string | undefined
): number | undefined {
    switch (scope?.trim().toUpperCase()) {
        case 'BIBLE':
            return 66;
        case 'BIBLE WITH DEUTEROCANON':
            return 67;
        case 'OLD TESTAMENT':
            return 39;
        case 'NEW TESTAMENT':
            return 27;
        case 'NEW TESTAMENT+':
            return 28;
        default:
            return undefined;
    }
}

/**
 * Finds the API translation that matches the given open.bible translation.
 * A translation matches when it is in the same language and one of its names matches one of the open.bible names.
 * @param entry The open.bible translation.
 * @param translations The API translations.
 */
export function findApiTranslation(
    entry: OpenBibleEntry,
    translations: ApiTranslationSummary[]
): {
    match?: ApiTranslationSummary;
    sameLanguage: ApiTranslationSummary[];
} {
    const sameLanguage = translations.filter((t) =>
        isSameLanguage(entry.language, t.languageEnglishName)
    );
    const names = entryNames(entry);
    let candidates = sameLanguage.filter((t) =>
        [...apiNames(t)].some((n) => names.has(n))
    );
    if (candidates.length === 0) {
        // Try again without the generic words, so that "Abureni" matches "Abureni NT"
        const loose = looseNames(names);
        candidates = sameLanguage.filter((t) =>
            [...looseNames(apiNames(t))].some((n) => loose.has(n))
        );
    }
    // Prefer the translation with the most books if several match
    candidates.sort((a, b) => b.numberOfBooks - a.numberOfBooks);
    return { match: candidates[0], sameLanguage };
}

/**
 * Compares an open.bible translation with the API.
 * @param entry The open.bible translation.
 * @param translations The API translations.
 * @param books The books that the open.bible translation has, if its files were checked.
 * @param apiBooks The books that the matching API translation has, if they are known.
 */
export function compareOpenBibleEntry(
    entry: OpenBibleEntry,
    translations: ApiTranslationSummary[],
    books?: string[],
    apiBooks?: string[]
): OpenBibleComparison {
    const { match, sameLanguage } = findApiTranslation(entry, translations);
    const counted = books?.length;
    const estimate = estimateBooksFromScope(entry.scope);
    const openBibleBooks = counted ?? estimate;
    const estimated = counted === undefined && estimate !== undefined;

    if (!getOpenBibleTextDownload(entry)) {
        return {
            status: 'not-text',
            apiTranslationId: match?.id,
            apiBooks: match?.numberOfBooks,
        };
    }

    if (!match) {
        return {
            status: sameLanguage.length > 0 ? 'new-in-language' : 'new',
            openBibleBooks,
            estimated: estimated || undefined,
            sameLanguage:
                sameLanguage.length > 0
                    ? sameLanguage.map((t) => t.id)
                    : undefined,
        };
    }

    const comparison: OpenBibleComparison = {
        status: 'covered',
        apiTranslationId: match.id,
        apiBooks: match.numberOfBooks,
        openBibleBooks,
        estimated: estimated || undefined,
    };

    if (books && apiBooks) {
        const known = new Set(apiBooks.map((b) => b.toUpperCase()));
        const extra = books.filter((b) => !known.has(b.toUpperCase()));
        if (extra.length > 0) {
            comparison.status = 'expanded';
            comparison.extraBooks = extra;
        }
    } else if (
        openBibleBooks !== undefined &&
        openBibleBooks > match.numberOfBooks
    ) {
        comparison.status = estimated ? 'possibly-expanded' : 'expanded';
    }

    return comparison;
}

/**
 * Gets the IDs of the books in the given USFM or USX file contents.
 */
export function getBooksFromText(text: string): string[] {
    const ids = [
        ...text.matchAll(/^﻿?\s*\\id\s+([A-Z0-9]{3})\b/gim),
        ...text.matchAll(/<book\b[^>]*\bcode="([A-Z0-9]{3})"/gi),
    ].map((m) => m[1].toUpperCase());
    return ids.filter((id) => bookOrderMap.has(id));
}

/**
 * Gets the IDs of the books in a downloaded open.bible file.
 * The file can be a zip of USFM or USX files, or a single USFM or USX file.
 * @param data The contents of the file.
 */
export async function getBooksFromDownload(
    data: Uint8Array
): Promise<string[]> {
    const books = new Set<string>();
    const isZip = data[0] === 0x50 && data[1] === 0x4b; // PK
    if (isZip) {
        const zip = new ZipReader(new Uint8ArrayReader(data));
        try {
            for (const entry of await zip.getEntries()) {
                if (
                    entry.directory ||
                    !entry.getData ||
                    !/\.(usfm|sfm|ptx|usx|xml|txt)$/i.test(entry.filename)
                ) {
                    continue;
                }
                const blob = await entry.getData(new BlobWriter());
                for (const id of getBooksFromText(await blob.text())) {
                    books.add(id);
                }
            }
        } finally {
            await zip.close();
        }
    } else {
        for (const id of getBooksFromText(new TextDecoder().decode(data))) {
            books.add(id);
        }
    }
    return [...books].sort(
        (a, b) => (bookOrderMap.get(a) ?? 999) - (bookOrderMap.get(b) ?? 999)
    );
}

/**
 * The state of an open.bible translation that is stored between scans.
 */
export interface OpenBibleTrackedEntry {
    entry: OpenBibleEntry;

    /**
     * The SHA-256 hash of the entry. Changes whenever anything in the listing changes (e.g. a new file is uploaded).
     */
    sha256: string;

    /**
     * The date of the first scan that found the translation.
     */
    firstSeenDate: string;

    /**
     * The date of the last scan that found the translation.
     */
    lastSeenDate: string;

    /**
     * The date of the last scan that found that the translation changed.
     */
    lastChangedDate: string;

    /**
     * The date of the first scan that didn't find the translation anymore.
     */
    removedDate?: string;

    /**
     * The books in the downloaded USFM/USX file.
     */
    books?: string[];

    /**
     * The URL of the file that the books were read from. When the URL changes, the file is downloaded again.
     */
    booksUrl?: string;

    /**
     * The path (relative to the open.bible directory) that the file was saved to.
     */
    downloadPath?: string;

    /**
     * The error from the last attempt to download the file.
     */
    downloadError?: string;

    /**
     * The comparison with the API from the last scan.
     */
    comparison?: OpenBibleComparison;
}

/**
 * The state that is stored between open.bible scans.
 */
export interface OpenBibleScanState {
    /**
     * The date of the last scan.
     */
    lastScanDate?: string;

    /**
     * The tracked translations, by slug.
     */
    entries: Record<string, OpenBibleTrackedEntry>;
}

/**
 * The changes that a scan found, as appended to the history file.
 */
export interface OpenBibleScanChanges {
    date: string;

    /**
     * The number of translations listed on open.bible.
     */
    total: number;

    /**
     * The translations that were added to open.bible since the last scan.
     */
    added: OpenBibleChange[];

    /**
     * The translations whose listing changed since the last scan.
     */
    changed: OpenBibleChange[];

    /**
     * The translations that were removed from open.bible since the last scan.
     */
    removed: OpenBibleChange[];

    /**
     * The translations that became new or expanded compared to the API since the last scan.
     */
    newCandidates: OpenBibleChange[];
}

/**
 * A translation in the scan history.
 */
export interface OpenBibleChange {
    slug: string;
    language: string;
    name: string;
    status?: OpenBibleStatus;
    apiTranslationId?: string;
    openBibleBooks?: number;
    apiBooks?: number;
}

/**
 * The result of scanning open.bible.
 */
export interface OpenBibleScanResult {
    state: OpenBibleScanState;
    changes: OpenBibleScanChanges;
}

/**
 * The options for scanning open.bible.
 */
export interface ScanOpenBibleOptions extends OpenBibleCatalogOptions {
    /**
     * The URL of available_translations.json of the API to compare with.
     */
    apiTranslationsUrl?: string;

    /**
     * Whether the USFM/USX files of translations that may be new or expanded should be downloaded to count their books.
     * Defaults to true.
     */
    downloadFiles?: boolean;

    /**
     * The number of files to download at once. Defaults to 4.
     */
    downloadConcurrency?: number;

    /**
     * The date of the scan. Defaults to now.
     */
    date?: Date;

    /**
     * The translations that were listed on open.bible.
     * If omitted, they are fetched (see fetchOpenBibleCatalog()).
     */
    catalog?: OpenBibleEntry[];

    /**
     * The translations in the API.
     * If omitted, they are fetched from apiTranslationsUrl.
     */
    apiTranslations?: ApiTranslationSummary[];
}

/**
 * Loads the state of the last scan from the given directory.
 * @param dir The open.bible directory.
 */
export async function loadOpenBibleScanState(
    dir: string
): Promise<OpenBibleScanState> {
    const file = path.join(dir, OPEN_BIBLE_STATE_FILE);
    if (!(await exists(file))) {
        return { entries: {} };
    }
    return JSON.parse(await readFile(file, 'utf-8')) as OpenBibleScanState;
}

function hashEntry(entry: OpenBibleEntry): string {
    return createHash('sha256').update(JSON.stringify(entry)).digest('hex');
}

function toChange(tracked: OpenBibleTrackedEntry): OpenBibleChange {
    return {
        slug: tracked.entry.slug,
        language: tracked.entry.language,
        name: tracked.entry.name,
        status: tracked.comparison?.status,
        apiTranslationId: tracked.comparison?.apiTranslationId,
        openBibleBooks: tracked.comparison?.openBibleBooks,
        apiBooks: tracked.comparison?.apiBooks,
    };
}

/**
 * Whether the USFM/USX file of the given translation should be downloaded to count its books.
 * Files are downloaded for translations that aren't in the API, and for translations that may have more books than the API.
 */
function needsBookCount(comparison: OpenBibleComparison): boolean {
    switch (comparison.status) {
        case 'new':
        case 'new-in-language':
        case 'possibly-expanded':
            return true;
        case 'covered':
            // The label can't tell us how many books "PORTIONS" has
            return comparison.openBibleBooks === undefined;
        default:
            return false;
    }
}

const CANDIDATE_STATUSES: OpenBibleStatus[] = [
    'new',
    'new-in-language',
    'expanded',
    'possibly-expanded',
];

/**
 * Scans https://open.bible/bibles for translations that aren't in the API, or that have more books than the API has.
 *
 * The state of the scan is stored in the given directory (see OPEN_BIBLE_STATE_FILE), so that every scan can tell which translations
 * were added or changed since the last one. Every scan appends its changes to OPEN_BIBLE_HISTORY_FILE and writes a report to OPEN_BIBLE_REPORT_FILE.
 *
 * The USFM (or USX) files of translations that may be new or expanded are downloaded into the downloads directory to count their books.
 * They are only downloaded again when open.bible lists a different file.
 * @param dir The directory that the scan state, history, report, and downloaded files are stored in.
 * @param options The options.
 */
export async function scanOpenBible(
    dir: string,
    options: ScanOpenBibleOptions = {}
): Promise<OpenBibleScanResult> {
    const logger = log.getLogger();
    const date = (options.date ?? new Date()).toISOString();
    const apiTranslationsUrl =
        options.apiTranslationsUrl ?? API_TRANSLATIONS_URL;
    await mkdir(dir, { recursive: true });

    logger.log('Fetching the open.bible catalog and the API translations...');
    const [catalog, apiTranslations] = await Promise.all([
        options.catalog ?? fetchOpenBibleCatalog(options),
        options.apiTranslations ?? fetchApiTranslations(apiTranslationsUrl),
    ]);
    const previous = await loadOpenBibleScanState(dir);
    const isFirstScan = !previous.lastScanDate;

    const state: OpenBibleScanState = { lastScanDate: date, entries: {} };
    const changes: OpenBibleScanChanges = {
        date,
        total: catalog.length,
        added: [],
        changed: [],
        removed: [],
        newCandidates: [],
    };
    const apiBooksCache = new Map<string, Promise<string[] | undefined>>();
    const getApiBooks = (id: string) => {
        let books = apiBooksCache.get(id);
        if (!books) {
            const translation = apiTranslations.find((t) => t.id === id)!;
            books = fetchApiTranslationBooks(
                translation,
                apiTranslationsUrl
            ).catch((err) => {
                logger.warn(`Could not get the books of ${id}:`, err);
                return undefined;
            });
            apiBooksCache.set(id, books);
        }
        return books;
    };

    // Track the listed translations
    for (const entry of catalog) {
        const old = previous.entries[entry.slug];
        const sha256 = hashEntry(entry);
        const tracked: OpenBibleTrackedEntry = {
            ...old,
            entry,
            sha256,
            firstSeenDate: old && !old.removedDate ? old.firstSeenDate : date,
            lastSeenDate: date,
            lastChangedDate:
                old && !old.removedDate && old.sha256 === sha256
                    ? old.lastChangedDate
                    : date,
            removedDate: undefined,
        };
        // The books are only known for the file they were read from
        const download = getOpenBibleTextDownload(entry);
        if (tracked.booksUrl && tracked.booksUrl !== download?.url) {
            delete tracked.books;
            delete tracked.booksUrl;
            delete tracked.downloadError;
        }
        tracked.comparison = compareOpenBibleEntry(
            entry,
            apiTranslations,
            tracked.books
        );
        state.entries[entry.slug] = tracked;
    }

    // Count the books of the translations that may be new or expanded
    // Files that failed to download are tried again, since most failures (e.g. Cloudflare or the network) are temporary.
    const toDownload = Object.values(state.entries).filter(
        (t) =>
            options.downloadFiles !== false &&
            !t.books &&
            needsBookCount(t.comparison!)
    );
    if (toDownload.length > 0) {
        logger.log(
            `Downloading the files of ${toDownload.length} open.bible translations to count their books...`
        );
        await mkdir(path.join(dir, OPEN_BIBLE_DOWNLOADS_DIR), {
            recursive: true,
        });
    }
    let downloaded = 0;
    await runConcurrently(
        toDownload,
        options.downloadConcurrency ?? 4,
        async (tracked) => {
            const download = getOpenBibleTextDownload(tracked.entry)!;
            tracked.booksUrl = download.url;
            try {
                const data = await downloadOpenBibleFile(download.url, options);
                const books = await getBooksFromDownload(data);
                const fileName = `${safeFileName(tracked.entry.slug)}.${download.format.toLowerCase()}${data[0] === 0x50 && data[1] === 0x4b ? '.zip' : ''}`;
                const relativePath = path.join(
                    OPEN_BIBLE_DOWNLOADS_DIR,
                    fileName
                );
                const tempPath = path.join(dir, relativePath + '.tmp');
                await writeFile(tempPath, data);
                await rename(tempPath, path.join(dir, relativePath));
                tracked.books = books;
                tracked.downloadPath = relativePath;
                delete tracked.downloadError;
                downloaded++;
                if (downloaded % 25 === 0) {
                    logger.log(
                        `   Downloaded ${downloaded} of ${toDownload.length}`
                    );
                }
            } catch (err) {
                tracked.downloadError = String((err as Error)?.message ?? err);
                logger.warn(
                    `Could not download ${download.url} (${tracked.entry.slug}): ${tracked.downloadError}`
                );
            }
        }
    );

    // Compare again with the counted books, checking which books the API has for translations that match
    await runConcurrently(Object.values(state.entries), 8, async (tracked) => {
        let apiBooks: string[] | undefined;
        const comparison = compareOpenBibleEntry(
            tracked.entry,
            apiTranslations,
            tracked.books
        );
        if (
            tracked.books &&
            comparison.apiTranslationId &&
            comparison.status !== 'not-text' &&
            tracked.books.length > 0
        ) {
            apiBooks = await getApiBooks(comparison.apiTranslationId);
        }
        tracked.comparison = apiBooks
            ? compareOpenBibleEntry(
                  tracked.entry,
                  apiTranslations,
                  tracked.books,
                  apiBooks
              )
            : comparison;
    });

    // Find the changes since the last scan
    for (const tracked of Object.values(state.entries)) {
        const old = previous.entries[tracked.entry.slug];
        if (!old || old.removedDate) {
            changes.added.push(toChange(tracked));
        } else if (old.sha256 !== tracked.sha256) {
            changes.changed.push(toChange(tracked));
        }
        const isCandidate = CANDIDATE_STATUSES.includes(
            tracked.comparison!.status
        );
        const wasCandidate =
            !!old?.comparison &&
            !old.removedDate &&
            CANDIDATE_STATUSES.includes(old.comparison.status);
        if (isCandidate && !wasCandidate && !isFirstScan) {
            changes.newCandidates.push(toChange(tracked));
        }
    }
    for (const [slug, old] of Object.entries(previous.entries)) {
        if (state.entries[slug]) {
            continue;
        }
        state.entries[slug] = {
            ...old,
            removedDate: old.removedDate ?? date,
        };
        if (!old.removedDate) {
            changes.removed.push(toChange(old));
        }
    }

    await writeFile(
        path.join(dir, OPEN_BIBLE_STATE_FILE),
        JSON.stringify(state, null, 2) + '\n'
    );
    await appendFile(
        path.join(dir, OPEN_BIBLE_HISTORY_FILE),
        JSON.stringify(changes) + '\n'
    );
    await writeFile(
        path.join(dir, OPEN_BIBLE_REPORT_FILE),
        createOpenBibleReport(state, changes)
    );

    logOpenBibleScanSummary(state, changes, isFirstScan);
    logger.log(
        `The open.bible report was written to ${path.join(dir, OPEN_BIBLE_REPORT_FILE)}`
    );

    return { state, changes };
}

async function downloadOpenBibleFile(
    url: string,
    options: Pick<OpenBibleCatalogOptions, 'userAgent'>
): Promise<Uint8Array> {
    const response = await fetch(url, {
        headers: getOpenBibleHeaders(options),
    });
    if (response.status === 403 || response.status === 503) {
        throw new OpenBibleBlockedError(url, response.status);
    }
    if (!response.ok) {
        throw new Error(
            `Failed to download ${url}: ${response.status} ${response.statusText}`
        );
    }
    return new Uint8Array(await response.arrayBuffer());
}

function safeFileName(name: string): string {
    return name.replace(/[^\p{L}\p{N}._-]+/gu, '_');
}

async function runConcurrently<T>(
    items: T[],
    concurrency: number,
    fn: (item: T) => Promise<void>
): Promise<void> {
    let next = 0;
    const workers = Array.from(
        { length: Math.max(1, Math.min(concurrency, items.length)) },
        async () => {
            while (next < items.length) {
                await fn(items[next++]);
            }
        }
    );
    await Promise.all(workers);
}

function countByStatus(state: OpenBibleScanState) {
    const counts = new Map<OpenBibleStatus, number>();
    for (const tracked of Object.values(state.entries)) {
        if (tracked.removedDate || !tracked.comparison) continue;
        const status = tracked.comparison.status;
        counts.set(status, (counts.get(status) ?? 0) + 1);
    }
    return counts;
}

function logOpenBibleScanSummary(
    state: OpenBibleScanState,
    changes: OpenBibleScanChanges,
    isFirstScan: boolean
) {
    const logger = log.getLogger();
    const counts = countByStatus(state);
    logger.log('');
    logger.log('OPEN.BIBLE SCAN:');
    logger.log(`   Listed translations: ${changes.total}`);
    logger.log(`   Not in the API: ${counts.get('new') ?? 0}`);
    logger.log(
        `   Not matched in a language the API has (review): ${counts.get('new-in-language') ?? 0}`
    );
    logger.log(
        `   More books than the API: ${counts.get('expanded') ?? 0} (and ${counts.get('possibly-expanded') ?? 0} that may have more, based on their label)`
    );
    logger.log(`   Already in the API: ${counts.get('covered') ?? 0}`);
    logger.log(`   Audio/video only: ${counts.get('not-text') ?? 0}`);
    if (isFirstScan) {
        logger.log('   This was the first scan.');
    } else {
        logger.log(
            `   Since the last scan: ${changes.added.length} added, ${changes.changed.length} changed, ${changes.removed.length} removed`
        );
        for (const change of changes.newCandidates) {
            logger.log(
                `   NEW ${change.status}: ${change.slug} (${change.language}: ${change.name})${change.apiTranslationId ? ` - API: ${change.apiTranslationId}` : ''}`
            );
        }
    }
}

function escapeCell(text: string | number | undefined): string {
    return String(text ?? '')
        .replace(/\|/g, '\\|')
        .replace(/\s+/g, ' ');
}

/**
 * Creates a Markdown report of the translations that are new or expanded compared to the API.
 */
export function createOpenBibleReport(
    state: OpenBibleScanState,
    changes: OpenBibleScanChanges
): string {
    const counts = countByStatus(state);
    const active = Object.values(state.entries).filter((t) => !t.removedDate);
    const lines: string[] = [
        '# open.bible scan',
        '',
        `Scanned ${changes.total} translations on ${changes.date}.`,
        '',
        `- Not in the API: ${counts.get('new') ?? 0}`,
        `- Not matched in a language the API has: ${counts.get('new-in-language') ?? 0}`,
        `- More books than the API: ${counts.get('expanded') ?? 0}`,
        `- May have more books than the API (from their label): ${counts.get('possibly-expanded') ?? 0}`,
        `- Already in the API: ${counts.get('covered') ?? 0}`,
        `- Audio/video only: ${counts.get('not-text') ?? 0}`,
        '',
        `Since the previous scan: ${changes.added.length} added, ${changes.changed.length} changed, ${changes.removed.length} removed, ${changes.newCandidates.length} newly found to be new or expanded.`,
        '',
    ];

    const section = (
        title: string,
        status: OpenBibleStatus,
        description: string
    ) => {
        const items = active
            .filter((t) => t.comparison?.status === status)
            .sort(
                (a, b) =>
                    a.entry.language.localeCompare(b.entry.language) ||
                    a.entry.name.localeCompare(b.entry.name)
            );
        lines.push(`## ${title} (${items.length})`, '', description, '');
        if (items.length === 0) {
            lines.push('None.', '');
            return;
        }
        lines.push(
            '| Language | Translation | Scope | Books | API | API books | License | First seen |',
            '| --- | --- | --- | --- | --- | --- | --- | --- |'
        );
        for (const t of items) {
            const c = t.comparison!;
            const books =
                c.openBibleBooks === undefined
                    ? t.downloadError
                        ? 'download failed'
                        : ''
                    : `${c.openBibleBooks}${c.estimated ? ' (est.)' : ''}${c.extraBooks ? ` (+${c.extraBooks.join(', ')})` : ''}`;
            const sameLanguage = c.sameLanguage ?? [];
            const api =
                c.apiTranslationId ??
                (sameLanguage.length > 5
                    ? `${sameLanguage.slice(0, 5).join(', ')} and ${sameLanguage.length - 5} more`
                    : sameLanguage.join(', '));
            lines.push(
                `| ${escapeCell(t.entry.language)} | [${escapeCell(t.entry.name)}](${OPEN_BIBLE_URL}/bibles/${encodeURIComponent(t.entry.slug)}) | ${escapeCell(t.entry.scope)} | ${escapeCell(books)} | ${escapeCell(api)} | ${escapeCell(c.apiBooks)} | ${escapeCell(t.entry.licenses.map((l) => l.type).join(', '))} | ${escapeCell(t.firstSeenDate.slice(0, 10))} |`
            );
        }
        lines.push('');
    };

    section(
        'Not in the API',
        'new',
        'No translation in the language is in the API.'
    );
    section(
        'More books than the API',
        'expanded',
        'The translation is in the API, but open.bible has books that the API does not.'
    );
    section(
        'May have more books than the API',
        'possibly-expanded',
        "open.bible's label suggests more books than the API has, but the files were not checked."
    );
    section(
        'Not matched in a language the API has',
        'new-in-language',
        'The API has translations in the language (listed in the API column), but none of them match this one by name. Check whether it is new.'
    );

    return lines.join('\n');
}
