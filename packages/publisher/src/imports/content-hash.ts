import {
    hashTranslation,
    prepareDatasetForPublishing,
} from '@helloao/tools/publishing/dataset.js';
import type { Sha256 } from '../ids.js';
import type { TranslationMetadata } from './metadata.js';

/** The hash that the translation has in the API. The books have to be in the order of the canon. */
export function hashContent(
    metadata: TranslationMetadata,
    books: readonly { sha256: string }[]
): Sha256 {
    const { direction, license, licenseNotice, ...rest } = metadata;
    const [translation] = prepareDatasetForPublishing({
        translations: [
            {
                ...rest,
                ...(license && { license }),
                ...(licenseNotice && { licenseNotice }),
                textDirection: direction,
                books: [],
            },
        ],
        commentaries: [],
    }).translations;
    if (!translation) {
        throw new Error('There is no translation');
    }
    return hashTranslation(
        translation,
        translation.license ? JSON.stringify(translation.license) : null,
        books.map((b) => b.sha256)
    ) as Sha256;
}
