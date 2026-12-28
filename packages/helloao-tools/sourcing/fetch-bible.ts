import type {
    InputTranslationMetadata,
    License,
} from '../generation/common-types.js';
import { getTranslationId } from '../utils.js';
import { ccLicenseFromCode, ccLicenseFromUrl } from './licenses.js';

/**
 * The URL of the fetch.bible manifest, which lists every translation that fetch.bible publishes.
 */
export const FETCH_BIBLE_MANIFEST_URL = 'https://v1.fetch.bible/manifest.json';

/**
 * The GitHub repository that the fetch.bible collection is stored in.
 */
export const FETCH_BIBLE_COLLECTION_REPO = 'gracious-tech/fetch_collection';

/**
 * The branch (or other git ref) of the fetch.bible collection repository that translations are downloaded from.
 */
export const FETCH_BIBLE_COLLECTION_REF = 'main';

export interface FetchBibleName {
    local: string;
    local_abbrev: string;
    english: string;
    english_abbrev: string;
}

export interface FetchBibleRestrictions {
    forbid_limitless?: boolean;
    forbid_commercial: boolean;
    forbid_derivatives: boolean | 'same-license';
    forbid_attributionless: boolean;
    forbid_other?: boolean;
}

export interface FetchBibleCopyright {
    attribution: string;
    attribution_url: string;
    licenses: {
        license: string | FetchBibleRestrictions;
        url: string;
    }[];
}

/**
 * A translation as it is listed in the fetch.bible manifest.
 */
export interface FetchBibleManifestItem {
    name: FetchBibleName;
    year: number;
    books_ot: true | string[];
    books_nt: true | string[];
    copyright: FetchBibleCopyright;
    direction: 'ltr' | 'rtl';
    tags?: string[];
}

/**
 * The parts of the fetch.bible manifest that are used for sourcing translations.
 */
export interface FetchBibleManifest {
    bibles: Record<string, FetchBibleManifestItem>;
    books_ordered: string[];
}

/**
 * The meta.json file that the fetch.bible collection stores for each translation.
 */
export interface FetchBibleCollectionMeta {
    name: FetchBibleName;
    year: number | null;
    direction: 'ltr' | 'rtl';
    copyright: FetchBibleCopyright;
    ids: Record<string, string | undefined>;
    source: {
        service: string;
        format: 'usfm' | 'usx';
        url: string | string[] | null;
        updated: string;
        revision: number;
    };
    tags?: string[];
}

/**
 * Gets the lowercase IDs of the books that fetch.bible publishes for the given translation.
 * @param item The manifest entry for the translation.
 * @param booksOrdered The ordered list of all 66 books (from the manifest).
 */
export function getFetchBibleBooks(
    item: Pick<FetchBibleManifestItem, 'books_ot' | 'books_nt'>,
    booksOrdered: string[]
): string[] {
    const ot =
        item.books_ot === true ? booksOrdered.slice(0, 39) : item.books_ot;
    const nt = item.books_nt === true ? booksOrdered.slice(39) : item.books_nt;
    return [...(ot ?? []), ...(nt ?? [])].map((b) => b.toLowerCase());
}

/**
 * Gets the language code from the given fetch.bible translation ID (e.g. "abt_map" -> "abt").
 */
export function getFetchBibleLanguage(id: string): string {
    return id.split('_')[0].toLowerCase();
}

/** What the metadata of a fetch.bible translation is made from. */
export interface FetchBibleTranslationInfo {
    /** The ID that fetch.bible uses. */
    id: string;
    /** The ID in the API. */
    translationId: string;
    languageCode: string;
    name: string;
    englishName: string | null;
    abbreviation: string | null;
    textDirection: string;
}

/** Collects what the metadata of a fetch.bible translation is made from. */
export function describeFetchBibleTranslation(
    id: string,
    item: Pick<FetchBibleManifestItem, 'name' | 'direction'>,
    meta?: Pick<FetchBibleCollectionMeta, 'name' | 'direction'>
): FetchBibleTranslationInfo {
    const name = item.name ?? meta?.name;
    return {
        id,
        translationId: getTranslationId(id),
        languageCode: getFetchBibleLanguage(id),
        name: name.local || name.english || id,
        englishName: name.english || null,
        abbreviation: name.local_abbrev || name.english_abbrev || null,
        textDirection: item.direction ?? meta?.direction ?? 'ltr',
    };
}

/**
 * Gets the license terms for the given fetch.bible copyright information.
 * Returns null if the license can't be determined.
 */
export function fetchBibleLicense(
    copyright: FetchBibleCopyright | null | undefined
): License | null {
    for (const { license, url } of copyright?.licenses ?? []) {
        if (typeof license === 'string') {
            const id = license.toLowerCase();
            if (id === 'public') {
                return ccLicenseFromCode('zero');
            } else if (id.startsWith('cc-')) {
                const terms = ccLicenseFromCode(id.slice(3));
                if (terms) {
                    return terms;
                }
            }
        } else if (license) {
            return {
                attribution: license.forbid_attributionless
                    ? 'required'
                    : 'not-required',
                commercialUse: license.forbid_commercial
                    ? 'not-allowed'
                    : 'allowed',
                derivatives:
                    license.forbid_derivatives === true
                        ? 'not-allowed'
                        : 'allowed',
                copyleft: license.forbid_derivatives === 'same-license',
                publicDomain: false,
            };
        }

        if (url) {
            const terms = ccLicenseFromUrl(url);
            if (terms) {
                return terms;
            }
        }
    }

    return null;
}

/**
 * Creates the metadata.json contents for the given fetch.bible translation.
 */
export function createFetchBibleMetadata(entry: {
    source: FetchBibleTranslationInfo;
    item: Pick<FetchBibleManifestItem, 'copyright'>;
}): InputTranslationMetadata {
    const { source, item } = entry;
    const copyright = item.copyright;

    let shortName = source.abbreviation?.trim();
    if (!shortName) {
        // Skip the language code prefix (e.g., "eng_", "arb_") and use the rest for the short name
        shortName = source.translationId
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '')
            .slice(3);
    }

    const website =
        copyright?.attribution_url ||
        `https://fetch.bible/bibles/${source.id}/`;
    const licenseUrl = copyright?.licenses?.[0]?.url || website;

    const metadata: InputTranslationMetadata = {
        id: source.translationId,
        name: source.name,
        englishName: source.englishName || source.name,
        shortName,
        language: source.languageCode,
        direction: source.textDirection === 'rtl' ? 'rtl' : 'ltr',
        website,
        licenseUrl,
    };

    if (copyright?.attribution) {
        metadata.licenseNotice = copyright.attribution;
    }

    const license = fetchBibleLicense(copyright);
    if (license) {
        metadata.license = license;
    }

    return metadata;
}
