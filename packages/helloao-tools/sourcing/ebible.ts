import papaparse from 'papaparse';
import type {
    InputTranslationMetadata,
    License,
} from '../generation/common-types.js';
import {
    getFirstNonEmpty,
    getTranslationId,
    normalizeLanguage,
} from '../utils.js';

/** eBible's list of the translations that it has, as CSV. */
export const EBIBLE_CATALOG_URL =
    'https://ebible.org/Scriptures/translations.csv';

export const getEBibleDetailsUrl = (id: string) =>
    `https://ebible.org/Scriptures/details.php?id=${id}`;

export const getEBibleUsfmUrl = (id: string) =>
    `https://ebible.org/Scriptures/${id}_usfm.zip`;

/** The ID that an eBible translation has in the API. */
export function getEBibleTranslationId(
    languageCode: string,
    fcbhId: string
): string {
    return getTranslationId(
        `${languageCode.toLowerCase()}_${fcbhId.slice(3).toLowerCase()}`
    );
}

/** What the metadata of an eBible translation is made from. */
export interface EBibleTranslationInfo {
    /** The ID that eBible uses. e.g. "engwebp" */
    id: string;
    /** The ID in the API. */
    translationId: string;
    title: string;
    shortTitle?: string | null;
    languageCode: string;
    textDirection?: string | null;
}

/** Creates the metadata.json contents for the given eBible translation. */
export function createEBibleMetadata(
    source: EBibleTranslationInfo,
    license: License | null
): InputTranslationMetadata {
    const language = normalizeLanguage(source.languageCode);
    const englishName = getFirstNonEmpty(
        source.shortTitle?.normalize('NFKC')?.replace(/\p{Diacritic}/gu, '')!,
        source.title
    );

    let shortName: string | null = null;
    if (language === 'eng') {
        // for english translations,
        // use the uppercase letters of the title
        // or translationId
        shortName = source.title
            .replace(/[^A-Z]/g, '')
            .toUpperCase()
            .slice(0, 5);

        if (shortName.length <= 2) {
            // If the short name is too short, fallback to the default short name
            shortName = null;
        }
    }

    if (!shortName) {
        // Skip the language code prefix (e.g., "eng_", "arb_") and use the rest for the short name
        shortName = source.translationId
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '')
            .slice(3);
    }

    const metadata: InputTranslationMetadata = {
        id: source.translationId,
        name: getFirstNonEmpty(
            source.title,
            source.shortTitle!,
            source.translationId
        ),
        direction: /rtl/gi.test(source.textDirection ?? 'ltr') ? 'rtl' : 'ltr',
        englishName: englishName,
        language: language,
        licenseUrl: getEBibleDetailsUrl(source.id),
        shortName: shortName,
        website: getEBibleDetailsUrl(source.id),
    };

    if (license) {
        metadata.license = license;
    }

    return metadata;
}

export interface EBibleCatalogEntry extends EBibleTranslationInfo {
    copyright: string;
    /** Whether eBible lets others share it. */
    redistributable: boolean;
    /** Every column, to find out whether something has changed. */
    row: Record<string, string>;
}

/** Reads eBible's list of translations. The ones without an FCBH ID are left out, because their ID in the API comes from that, and so are the
 * ones that can't be downloaded. */
export function parseEBibleCatalog(csv: string): EBibleCatalogEntry[] {
    const { data } = papaparse.parse<Record<string, string>>(csv.trim(), {
        header: true,
    });
    return data.flatMap((row) => {
        const get = (column: string) => (row[column] ?? '').trim();
        const id = get('translationId');
        const languageCode = get('languageCode');
        const fcbhId = get('FCBHID');
        if (
            !id ||
            !languageCode ||
            !fcbhId ||
            get('downloadable').toUpperCase() === 'FALSE'
        ) {
            return [];
        }
        return [
            {
                id,
                translationId: getEBibleTranslationId(languageCode, fcbhId),
                title: get('title'),
                shortTitle: get('shortTitle'),
                languageCode,
                textDirection: get('textDirection'),
                copyright: get('Copyright'),
                redistributable:
                    get('Redistributable').toUpperCase() === 'TRUE',
                row,
            },
        ];
    });
}
