import {
    hashTranslation,
    prepareDatasetForPublishing,
    type PublishableTranslation,
} from '@helloao/tools/publishing/dataset.js';
import type { Sha256 } from '../ids.js';
import type { TranslationMetadata } from './metadata.js';

/** Makes a translation without books, with only the fields that are published. */
export function toTranslation(
    metadata: TranslationMetadata
): PublishableTranslation {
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
    return translation;
}

/** The hash that a translation has in the API with books that have these hashes, in the order of the canon. */
export function hashBooks(
    translation: PublishableTranslation,
    bookHashes: readonly string[]
): Sha256 {
    return hashTranslation(
        translation,
        translation.license ? JSON.stringify(translation.license) : null,
        bookHashes
    ) as Sha256;
}

/** The hash that the translation has in the API. The books have to be in the order of the canon. */
export function hashContent(
    metadata: TranslationMetadata,
    books: readonly { sha256: string }[]
): Sha256 {
    return hashBooks(
        toTranslation(metadata),
        books.map((b) => b.sha256)
    );
}
