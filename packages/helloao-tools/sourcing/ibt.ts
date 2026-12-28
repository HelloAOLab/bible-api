import type {
    InputTranslationMetadata,
    License,
} from '../generation/common-types.js';
import { ccLicenseFromCode } from './licenses.js';
import type { Epub, OsisEpubConversion } from './osis-epub.js';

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
 * @param domParser The parser for HTML, such as the one of the browser or of linkedom.
 * @returns The absolute URL of the EPUB, or null if the page has none.
 */
export function findIbtEpubUrl(
    html: string,
    pageUrl: string,
    domParser: DOMParser
): string | null {
    const doc = domParser.parseFromString(html, 'text/html');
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
export function ccShortName(url: string): string {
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
