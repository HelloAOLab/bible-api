import type { DatasetEntityType } from '@helloao/tools/generation/common-types.js';
import type { DatasetCommentaryProfile } from '@helloao/tools/generation/dataset.js';
import {
    hashCommentary,
    hashCommentaryProfile,
    hashDataset,
    hashTranslation,
    prepareDatasetForPublishing,
    type PublishableCommentary,
    type PublishableDataset,
    type PublishableTranslation,
} from '@helloao/tools/publishing/dataset.js';
import type { Sha256 } from '../ids.js';
import type {
    CommentaryMetadata,
    DatasetMetadata,
    TranslationMetadata,
} from './metadata.js';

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

/** Makes a commentary without books and profiles, with only the fields that are published. */
export function toCommentary({
    direction,
    license,
    licenseNotes = null,
    licenseNotice = null,
    ...rest
}: CommentaryMetadata): PublishableCommentary {
    const [commentary] = prepareDatasetForPublishing({
        translations: [],
        commentaries: [
            {
                ...rest,
                licenseNotes,
                licenseNotice,
                textDirection: direction,
                books: [],
                profiles: [],
            },
        ],
    }).commentaries;
    if (!commentary) {
        throw new Error('There is no commentary');
    }
    return commentary;
}

/** The hash that the commentary has in the API. The books have to be in the order of the canon. */
export function hashCommentaryContent(
    metadata: CommentaryMetadata,
    books: readonly { sha256: string }[],
    profiles: readonly DatasetCommentaryProfile[]
): Sha256 {
    const commentary = toCommentary(metadata);
    const [sorted] = prepareDatasetForPublishing({
        translations: [],
        commentaries: [{ ...commentary, profiles: [...profiles] }],
    }).commentaries;
    return hashCommentary(
        commentary,
        books.map((b) => b.sha256),
        (sorted?.profiles ?? []).map((p) =>
            hashCommentaryProfile(commentary.id, {
                id: p.id,
                json: JSON.stringify(p),
            })
        )
    ) as Sha256;
}

/** Makes a dataset without books and entities, with only the fields that are published. */
export function toDataset({
    direction,
    licenseNotes = null,
    ...rest
}: DatasetMetadata): PublishableDataset {
    const [dataset] =
        prepareDatasetForPublishing({
            translations: [],
            commentaries: [],
            datasets: [
                { ...rest, licenseNotes, textDirection: direction, books: [] },
            ],
        }).datasets ?? [];
    if (!dataset) {
        throw new Error('There is no dataset');
    }
    return dataset;
}

/** The order in which the entities are part of the hash. The one of their types. */
const HASHED_COLLECTIONS = [
    'categories',
    'events',
    'lexicon',
    'groups',
    'people',
    'places',
] as const satisfies DatasetEntityType[];

/** The hash that the dataset has in the API. The books have to be in the order of the canon, the entities sorted by ID. */
export const hashDatasetContent = (
    metadata: DatasetMetadata,
    books: readonly { sha256: string }[],
    entities: Partial<Record<DatasetEntityType, readonly { sha256: string }[]>>
): Sha256 =>
    hashDataset(
        toDataset(metadata),
        books.map((b) => b.sha256),
        HASHED_COLLECTIONS.flatMap((c) =>
            (entities[c] ?? []).map((e) => e.sha256)
        )
    ) as Sha256;
