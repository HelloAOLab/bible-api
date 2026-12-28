import type { InputTranslationMetadata } from '../generation/common-types.js';

/**
 * The URL of the zip file that contains the USFM files of the Berean Standard Bible.
 */
export const BSB_USFM_ZIP_URL = 'https://bereanbible.com/bsb_usfm.zip';

/**
 * The ID of the Berean Standard Bible in the API.
 */
export const BSB_TRANSLATION_ID = 'BSB';

/**
 * The metadata that is used for the BSB when the meta directory doesn't have a BSB.json file.
 */
export const BSB_METADATA: InputTranslationMetadata = {
    id: BSB_TRANSLATION_ID,
    name: 'Berean Standard Bible',
    direction: 'ltr',
    englishName: 'Berean Standard Bible',
    language: 'eng',
    licenseUrl: 'https://berean.bible/',
    shortName: 'BSB',
    website: 'https://berean.bible/',
    license: {
        attribution: 'not-required',
        commercialUse: 'allowed',
        derivatives: 'allowed',
        copyleft: false,
        publicDomain: true,
    },
};
