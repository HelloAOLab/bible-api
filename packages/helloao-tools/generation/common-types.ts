import { z } from 'zod';
import { BookIdSchema, VerseRefSchema } from '../utils.js';

/**
 * Defines an interface that contains information about a input file.
 */
export type InputFile = InputTranslationFile | InputCommentaryFile;

export interface InputFileBase {
    name?: string;
    content: string;
    sha256?: string;
}

export type InputFileMetadata =
    | InputTranslationMetadata
    | InputCommentaryMetadata;

export interface InputTranslationFile extends InputFileBase {
    fileType: 'usfm' | 'usx' | 'json' | 'lockman';
    metadata: InputTranslationMetadata;
}

export interface InputCommentaryFile extends InputFileBase {
    /**
     * The type of the file.
     * "commentary/sword" files contain a JSON serialized SwordCommentaryContent that was read from a SWORD module.
     */
    fileType: 'commentary/csv' | 'commentary/tyndale-xml' | 'commentary/sword';
    metadata: InputCommentaryMetadata;
}

export type OutputFileContent = object | ReadableStream;

/**
 * Defines an interface that contains information about a output file.
 */
export interface OutputFile {
    /**
     * The path that the file should be stored at.
     */
    path: string;

    /**
     * The content of the file.
     */
    content: OutputFileContent | (() => Promise<OutputFileContent>);

    /**
     * Whether the file can be merged with files of the same name but from other datasets.
     */
    mergable?: boolean;
}

export interface MetadataBase {
    /**
     * The name of the translation.
     */
    name: string;

    /**
     * The english name of the translation.
     */
    englishName: string;

    /**
     * The website for the translation.
     */
    website: string;

    /**
     * The URL that the license for the translation can be found.
     */
    licenseUrl: string;

    /**
     * The notice that should be displayed when displaying content from the translation.
     */
    licenseNotice?: string | null;

    /**
     * The structured license terms that were detected for the translation, if any.
     */
    license?: License | null;

    /**
     * The ISO 639 letter language tag that the translation is primarily in.
     */
    language: string;

    /**
     * The direction that the text is written in.
     */
    direction: 'ltr' | 'rtl';
}

/**
 * Defines a Zod schema for the structured license terms of a translation.
 */
export const LicenseSchema = z
    .object({
        /**
         * Whether attribution to the original source is required when using the translation.
         */
        attribution: z.enum(['required', 'not-required']).meta({
            description:
                'Whether attribution to the original source is required when using the translation.',
        }),

        /**
         * Whether commercial use of the translation is allowed.
         */
        commercialUse: z.enum(['allowed', 'not-allowed']).meta({
            description:
                'Whether commercial use of the translation is allowed.',
        }),

        /**
         * Whether creating and distributing derivative works of the translation is allowed.
         */
        derivatives: z.enum(['allowed', 'not-allowed']).meta({
            description:
                'Whether creating and distributing derivative works of the translation is allowed.',
        }),

        /**
         * Whether derivative works must be distributed under the same license (i.e. a "share-alike" requirement).
         */
        copyleft: z.boolean().meta({
            description:
                'Whether derivative works must be distributed under the same license (i.e. a "share-alike" requirement).',
        }),

        /**
         * Whether the translation has been dedicated to the public domain.
         */
        publicDomain: z.boolean().meta({
            description:
                'Whether the translation has been dedicated to the public domain.',
        }),
    })
    .meta({
        id: 'License',
        description:
            'Defines the structured license terms that were detected for a translation.',
    });

export type License = z.infer<typeof LicenseSchema>;

/**
 * The metadata for a translation that is input into the generator.
 */
export interface InputTranslationMetadata extends MetadataBase {
    /**
     * The ID of the translation.
     */
    id: string;

    /**
     * The short name for the translation.
     */
    shortName: string;
}

/**
 * The metadata for a translation that is input into the generator.
 */
export interface InputCommentaryMetadata extends MetadataBase {
    /**
     * The ID of the commentary.
     */
    id: string;
}

/**
 * Defines a Zod schema for information about a translation.
 */
export const TranslationSchema = z.object({
    /**
     * The ID of the translation.
     */
    id: z.string().meta({
        description: 'The ID of the translation.',
    }),

    /**
     * The name of the translation.
     */
    name: z.string().meta({
        description: 'The name of the translation.',
    }),

    /**
     * The website for the translation.
     */
    website: z.string().meta({
        description: 'The website for the translation.',
    }),

    /**
     * The URL that the license for the translation can be found.
     */
    licenseUrl: z.string().meta({
        description:
            'The URL that the license for the translation can be found.',
    }),

    /**
     * The API-added notes for the license.
     */
    licenseNotes: z.string().nullable().optional().meta({
        description: 'The API-added notes for the license.',
    }),

    /**
     * The notice that should be displayed when displaying content from the translation.
     */
    licenseNotice: z.string().nullable().optional().meta({
        description:
            'The notice that should be displayed when displaying content from the translation.',
    }),

    /**
     * The structured license terms that were detected for the translation, if any.
     */
    license: LicenseSchema.nullable().optional().meta({
        description:
            'The structured license terms that were detected for the translation, if any.',
    }),

    /**
     * The short name for the translation.
     */
    shortName: z.string().optional().meta({
        description: 'The short name for the translation.',
    }),

    /**
     * The English name for the translation.
     */
    englishName: z.string().meta({
        description: 'The English name for the translation.',
    }),

    /**
     * The ISO 639 3-letter language tag that the translation is primarily in.
     */
    language: z.string().meta({
        description:
            'The ISO 639 3-letter language tag that the translation is primarily in.',
    }),

    /**
     * The direction that the language is written in.
     * "ltr" indicates that the text is written from the left side of the page to the right.
     * "rtl" indicates that the text is written from the right side of the page to the left.
     */
    textDirection: z.enum(['ltr', 'rtl']).meta({
        description:
            'The direction that the language is written in. `ltr` indicates that the text is written from the left side of the page to the right. `rtl` indicates that the text is written from the right side of the page to the left.',
    }),

    /**
     * The SHA-256 hash (lowercase hex) of the translation and everything in it.
     * Changes whenever any of its content changes, so it can be used to check whether a downloaded copy is up to date.
     */
    sha256: z.string().optional().meta({
        description:
            'The SHA-256 hash (lowercase hex) of the translation and everything in it. Changes whenever any of its content changes, so it can be used to check whether a downloaded copy is up to date.',
    }),
});

export type Translation = z.infer<typeof TranslationSchema>;

/**
 * Defines a Zod schema for information about a commentary.
 */
export const CommentarySchema = z.object({
    /**
     * The ID of the commentary.
     */
    id: z.string().meta({
        description: 'The ID of the commentary.',
    }),

    /**
     * The name of the commentary.
     */
    name: z.string().meta({
        description: 'The name of the commentary.',
    }),

    /**
     * The website for the commentary.
     */
    website: z.string().meta({
        description: 'The website for the commentary.',
    }),

    /**
     * The URL that the license for the commentary can be found.
     */
    licenseUrl: z.string().meta({
        description:
            'The URL that the license for the commentary can be found.',
    }),

    /**
     * The API-added notes for the license.
     */
    licenseNotes: z.string().nullable().optional().meta({
        description: 'The API-added notes for the license.',
    }),

    /**
     * The notice that should be displayed when displaying content from the commentary.
     */
    licenseNotice: z.string().nullable().optional().meta({
        description:
            'The notice that should be displayed when displaying content from the commentary.',
    }),

    /**
     * The english name for the commentary.
     */
    englishName: z.string().meta({
        description: 'The English name for the commentary.',
    }),

    /**
     * The ISO 639 3-letter language tag that the translation is primarily in.
     */
    language: z.string().meta({
        description:
            'The ISO 639 3-letter language tag that the translation is primarily in.',
    }),

    /**
     * The direction that the language is written in.
     * "ltr" indicates that the text is written from the left side of the page to the right.
     * "rtl" indicates that the text is written from the right side of the page to the left.
     */
    textDirection: z.enum(['ltr', 'rtl']).meta({
        description:
            'The direction that the language is written in. `ltr` indicates that the text is written from the left side of the page to the right. `rtl` indicates that the text is written from the right side of the page to the left.',
    }),

    /**
     * The SHA-256 hash (lowercase hex) of the commentary and everything in it.
     * Changes whenever any of its content changes, so it can be used to check whether a downloaded copy is up to date.
     */
    sha256: z.string().optional().meta({
        description:
            'The SHA-256 hash (lowercase hex) of the commentary and everything in it. Changes whenever any of its content changes, so it can be used to check whether a downloaded copy is up to date.',
    }),
});

export type Commentary = z.infer<typeof CommentarySchema>;

export const DatasetSchema = z.object({
    /**
     * The ID of the dataset.
     */
    id: z.string().meta({
        description: 'The ID of the dataset.',
    }),

    /**
     * The name of the dataset.
     */
    name: z.string().meta({
        description: 'The name of the dataset.',
    }),

    /**
     * The website for the dataset.
     */
    website: z.string().meta({
        description: 'The website for the dataset.',
    }),

    /**
     * The URL that the license for the dataset can be found.
     */
    licenseUrl: z.string().meta({
        description: 'The URL that the license for the dataset can be found.',
    }),

    /**
     * The API-added notes for the license.
     */
    licenseNotes: z.string().nullable().optional().meta({
        description: 'The API-added notes for the license.',
    }),

    /**
     * The English name for the dataset.
     */
    englishName: z.string().meta({
        description: 'The English name for the dataset.',
    }),

    /**
     * The ISO 639 3-letter language tag that the dataset is primarily in.
     */
    language: z.string().meta({
        description:
            'The ISO 639 3-letter language tag that the dataset is primarily in.',
    }),

    /**
     * The direction that the language is written in.
     */
    textDirection: z.enum(['ltr', 'rtl']).meta({
        description: 'The direction that the language is written in.',
    }),

    /**
     * The SHA-256 hash (lowercase hex) of the dataset and everything in it.
     * Changes whenever any of its content changes, so it can be used to check whether a downloaded copy is up to date.
     */
    sha256: z.string().optional().meta({
        description:
            'The SHA-256 hash (lowercase hex) of the dataset and everything in it. Changes whenever any of its content changes, so it can be used to check whether a downloaded copy is up to date.',
    }),
});

export type Dataset = z.infer<typeof DatasetSchema>;

/**
 * Defines a Zod schema for information about a book.
 */
export const TranslationBookSchema = z
    .object({
        /**
         * The ID of the book. Should match the USFM book ID.
         */
        id: BookIdSchema,

        /**
         * The name that the translation provided for the book.
         */
        name: z.string().meta({
            description: 'The name that the translation provided for the book.',
        }),

        /**
         * The common name for the book.
         */
        commonName: z.string().meta({
            description: 'The common name for the book.',
        }),

        /**
         * The short name (abbreviation) that the translation provided for the book.
         * If not available, then one was not provided by the translation.
         */
        shortName: z.string().optional().meta({
            description:
                'The short name (abbreviation) that the translation provided for the book. If not available, then one was not provided by the translation.',
        }),

        /**
         * The title of the book.
         * This is usually a more descriptive version of the book name.
         * If not available, then one was not provided by the translation.
         */
        title: z.string().nullable().meta({
            description:
                'The title of the book. This is usually a more descriptive version of the book name. If not available, then one was not provided by the translation.',
        }),

        /**
         * The numerical order of the book in the translation.
         */
        order: z.number().meta({
            description: 'The numerical order of the book in the translation.',
        }),

        /**
         * Whether the book is an apocryphal book.
         */
        isApocryphal: z.boolean().optional().meta({
            description: 'Whether the book is an apocryphal book.',
        }),

        /**
         * The SHA-256 hash (lowercase hex) of the book and everything in it.
         * Changes whenever any of its content changes, so it can be used to check whether a downloaded copy is up to date.
         */
        sha256: z.string().optional().meta({
            description:
                'The SHA-256 hash (lowercase hex) of the book and everything in it. Changes whenever any of its content changes, so it can be used to check whether a downloaded copy is up to date.',
        }),
    })
    .meta({
        id: 'TranslationBook',
        description: 'Defines the schema for information about a book.',
    });

export type TranslationBook = z.infer<typeof TranslationBookSchema>;

/**
 * Defines a Zod schema for information about a book in a commentary.
 */
export const CommentaryBookSchema = z
    .object({
        /**
         * The ID of the book. Should match the USFM book ID.
         */
        id: BookIdSchema,

        /**
         * The name that the commentary provided for the book.
         */
        name: z.string().meta({
            description: 'The name that the commentary provided for the book.',
        }),

        /**
         * The common name for the book.
         */
        commonName: z.string().meta({
            description: 'The common name for the book.',
        }),

        /**
         * The commentary's introduction for the book.
         */
        introduction: z
            .string()
            .nullable()
            .transform((x) => x ?? undefined)
            .optional()
            .pipe(z.string().optional())
            .meta({
                description:
                    "The commentary's introduction for the book. Undefined if the commentary didn't provide an introduction for the book.",
            }),

        /**
         * The summary of the commentary's introduction for the book.
         */
        introductionSummary: z
            .string()
            .nullable()
            .transform((x) => x ?? undefined)
            .optional()
            .pipe(z.string().optional())
            .meta({
                description:
                    "The summary of the commentary's introduction for the book. Undefined if the commentary didn't provide a summary for the book.",
            }),

        /**
         * The order of the book in the Bible.
         */
        order: z.number().meta({
            description: 'The order of the book in the Bible.',
        }),

        /**
         * The SHA-256 hash (lowercase hex) of the book and everything in it.
         * Changes whenever any of its content changes, so it can be used to check whether a downloaded copy is up to date.
         */
        sha256: z.string().optional().meta({
            description:
                'The SHA-256 hash (lowercase hex) of the book and everything in it. Changes whenever any of its content changes, so it can be used to check whether a downloaded copy is up to date.',
        }),
    })
    .meta({
        id: 'CommentaryBook',
        description:
            'Defines the schema for information about a book in a commentary.',
    });

export type CommentaryBook = z.infer<typeof CommentaryBookSchema>;

/**
 * Defines a Zod schema for information about a dataset book.
 */
export const DatasetBookSchema = z
    .object({
        /**
         * The ID of the book. Should match the USFM book ID.
         */
        id: BookIdSchema,

        /**
         * The order of the book in the Bible.
         */
        order: z.number().meta({
            description: 'The order of the book in the Bible.',
        }),

        /**
         * The SHA-256 hash (lowercase hex) of the book and everything in it.
         * Changes whenever any of its content changes, so it can be used to check whether a downloaded copy is up to date.
         */
        sha256: z.string().optional().meta({
            description:
                'The SHA-256 hash (lowercase hex) of the book and everything in it. Changes whenever any of its content changes, so it can be used to check whether a downloaded copy is up to date.',
        }),
    })
    .meta({
        id: 'DatasetBook',
        description:
            'Defines the schema for information about a book in a dataset.',
    });

export type DatasetBook = z.infer<typeof DatasetBookSchema>;

/**
 * Defines a Zod schema for information about a chapter in a dataset.
 */
export const DatasetBookChapterSchema = z
    .object({
        /**
         * The data for the chapter.
         */
        chapter: z
            .lazy(() => DatasetChapterDataSchema)
            .meta({
                description: 'The data for the chapter.',
            }),
    })
    .meta({
        id: 'DatasetBookChapter',
        description:
            'Defines the schema for information about a chapter in a dataset.',
    });

export type DatasetBookChapter = z.infer<typeof DatasetBookChapterSchema>;

export const DatasetChapterDataSchema = z
    .object({
        /**
         * The number of the chapter.
         */
        number: z.number().meta({
            description: 'The number of the chapter.',
        }),

        /**
         * The content of the chapter.
         */
        content: z.array(z.lazy(() => DatasetChapterVerseContentSchema)).meta({
            description: 'The content of the chapter.',
        }),
    })
    .meta({
        id: 'DatasetChapterData',
        description:
            'Defines the schema for information about a chapter in a dataset.',
    });

export type DatasetChapterData = z.infer<typeof DatasetChapterDataSchema>;

/**
 * Defines a Zod schema for the original languages of the Bible.
 */
export const OriginalLanguageSchema = z.enum(['hebrew', 'aramaic', 'greek']);

/**
 * Defines a Zod schema for information about a word in an interlinear dataset verse.
 */
export const DatasetInterlinearWordSchema = z
    .object({
        /**
         * The 1-based rank of the word in the original text's order.
         */
        pos: z.number().meta({
            description:
                "The 1-based rank of the word in the original text's order.",
        }),

        /**
         * The 1-based rank of the word in the BSB's English order.
         */
        bsbPos: z.number().meta({
            description:
                "The 1-based rank of the word in the Berean Standard Bible's English order.",
        }),

        /**
         * The language of the word.
         */
        language: OriginalLanguageSchema.meta({
            description: 'The language of the word.',
        }),

        /**
         * The word in the original script. NFC-normalized.
         */
        text: z.string().meta({
            description: 'The word in the original script. NFC-normalized.',
        }),

        /**
         * The transliteration of the word.
         */
        transliteration: z.string().nullable().meta({
            description: 'The transliteration of the word.',
        }),

        /**
         * The short grammatical parsing code of the word.
         */
        parsing: z.string().nullable().meta({
            description: 'The short grammatical parsing code of the word.',
        }),

        /**
         * The spelled-out grammatical parsing of the word.
         */
        parsingFull: z.string().nullable().meta({
            description: 'The spelled-out grammatical parsing of the word.',
        }),

        /**
         * The zero-padded Strong's number of the word. Matches the KJV's `.words.json` values. Other translations may need zero-padding and suffix stripping before joining.
         */
        strongs: z.string().nullable().meta({
            description:
                "The zero-padded Strong's number of the word, such as `H0430` or `G3056`. Matches the KJV's `.words.json` values. Other translations' values may need zero-padding and suffix stripping before joining. Null when the source gives the word no Strong's number.",
        }),

        /**
         * The BSB's English phrase for the word.
         */
        gloss: z.string().nullable().meta({
            description:
                "The Berean Standard Bible's English phrase for the word. Null when the BSB leaves the word untranslated.",
        }),
    })
    .meta({
        id: 'DatasetInterlinearWord',
        description:
            'Defines the schema for an original-language word in an interlinear dataset verse.',
    });

export type DatasetInterlinearWord = z.infer<
    typeof DatasetInterlinearWordSchema
>;

/**
 * Defines a Zod schema for a verse in a dataset chapter that lists cross references.
 */
export const DatasetChapterVerseReferencesSchema = z
    .object({
        /**
         * The number of the verse.
         */
        verse: z.number().meta({
            description: 'The number of the verse.',
        }),

        /**
         * The list of references for the verse.
         */
        references: z.array(z.lazy(() => ScoredVerseRefSchema)).meta({
            description: 'The list of references for the verse.',
        }),
    })
    .meta({
        id: 'DatasetChapterVerseReferences',
        description:
            'Defines the schema for a verse in a dataset chapter that lists references to other verses.',
    });

export type DatasetChapterVerseReferences = z.infer<
    typeof DatasetChapterVerseReferencesSchema
>;

/**
 * Defines a Zod schema for a verse in a dataset chapter that lists interlinear words.
 */
export const DatasetChapterVerseWordsSchema = z
    .object({
        /**
         * The number of the verse.
         */
        verse: z.number().meta({
            description: 'The number of the verse.',
        }),

        /**
         * The original-language words of the verse, in original-text order.
         */
        words: z.array(DatasetInterlinearWordSchema).meta({
            description:
                'The original-language words of the verse, in original-text order.',
        }),
    })
    .meta({
        id: 'DatasetChapterVerseWords',
        description:
            'Defines the schema for a verse in a dataset chapter that lists its original-language words.',
    });

export type DatasetChapterVerseWords = z.infer<
    typeof DatasetChapterVerseWordsSchema
>;

/**
 * Defines a Zod schema for a verse in a dataset chapter that lists the categories it belongs to.
 */
export const DatasetChapterVerseCategoriesSchema = z
    .object({
        /**
         * The number of the verse.
         * If `endVerse` is present, then this is the verse that the passage starts at.
         */
        verse: z.number().meta({
            description:
                'The number of the verse. If `endVerse` is present, then this is the verse that the passage starts at.',
        }),

        /**
         * The verse that the passage ends at.
         * Omitted if the entry is a single verse.
         */
        endVerse: z.number().optional().meta({
            description:
                'The verse that the passage ends at. Omitted if the entry is a single verse.',
        }),

        /**
         * The IDs of the categories that the verse belongs to, most relevant first.
         */
        categories: z.array(z.string()).meta({
            description:
                'The IDs of the categories that the verse belongs to, most relevant first. Each ID matches a category in the `categories` collection of the dataset (`/api/d/{dataset}/categories/{id}.json`).',
        }),

        /**
         * The first year that the verse can be the verse of the day.
         * Omitted if the verse has always been in the list.
         */
        addedIn: z.number().optional().meta({
            description:
                'The first year that the verse can be the verse of the day. Omitted if the verse has always been in the list.',
        }),

        /**
         * The first year that the verse can no longer be the verse of the day.
         * Omitted if the verse hasn't been removed from the list.
         */
        removedIn: z.number().optional().meta({
            description:
                "The first year that the verse can no longer be the verse of the day. Removed verses stay in the dataset so that the verses of earlier years can still be picked. Omitted if the verse hasn't been removed from the list.",
        }),
    })
    .meta({
        id: 'DatasetChapterVerseCategories',
        description:
            'Defines the schema for a verse (or short passage) in a dataset chapter that lists the categories it belongs to.',
    });

export type DatasetChapterVerseCategories = z.infer<
    typeof DatasetChapterVerseCategoriesSchema
>;

/**
 * Defines a Zod schema for information about a verse in a dataset chapter.
 * A verse carries `references`, `words`, or `categories`, depending on the dataset.
 */
export const DatasetChapterVerseContentSchema = z
    .union([
        DatasetChapterVerseReferencesSchema,
        DatasetChapterVerseWordsSchema,
        DatasetChapterVerseCategoriesSchema,
    ])
    .meta({
        id: 'DatasetChapterVerseContent',
        description:
            'Defines the schema for information about a verse in a dataset chapter. A verse carries `references` (cross references), `words` (interlinear words), or `categories` (verse of the day candidates), depending on the dataset.',
    });

export type DatasetChapterVerseContent = z.infer<
    typeof DatasetChapterVerseContentSchema
>;

/**
 * Defines an interface that contains information about a verse reference that has an arbitrary score attached to it.
 */
export const ScoredVerseRefSchema = VerseRefSchema.extend({
    score: z.number().meta({
        description:
            'The score for the verse reference. The meaning of the score is arbitrary and is determined by the dataset.',
    }),
}).meta({
    id: 'ScoredVerseRef',
    description:
        'Defines the schema for information about a verse reference that has an arbitrary score attached to it.',
});

export type ScoredVerseRef = z.infer<typeof ScoredVerseRefSchema>;

/**
 * Defines a Zod schema for a reference to another entity (person, place, event, or people group) in a dataset.
 */
/**
 * Defines a Zod schema for the type of an entity in a dataset.
 * Matches the collection segment of the entity API paths.
 */
export const DatasetEntityTypeSchema = z
    .enum(['people', 'places', 'events', 'groups', 'lexicon', 'categories'])
    .meta({
        id: 'DatasetEntityType',
        description:
            'The type of an entity in a dataset. Matches the collection segment of the entity API paths, so the API link for an entity can be constructed as `/api/d/{dataset}/{type}/{id}.json`.',
    });

export type DatasetEntityType = z.infer<typeof DatasetEntityTypeSchema>;

export const DatasetEntityRefSchema = z
    .object({
        /**
         * The ID of the entity that is being referenced.
         */
        id: z.string().meta({
            description: 'The ID of the entity that is being referenced.',
        }),

        /**
         * The type of the entity that is being referenced.
         * Matches the collection segment of the entity's API link,
         * so the link can be constructed as `/api/d/{dataset}/{type}/{id}.json`.
         */
        type: DatasetEntityTypeSchema.meta({
            description:
                "The type of the entity that is being referenced. Matches the collection segment of the entity's API link, so the link can be constructed as `/api/d/{dataset}/{type}/{id}.json`.",
        }),

        /**
         * The name of the entity that is being referenced.
         */
        name: z.string().optional().meta({
            description: 'The name of the entity that is being referenced.',
        }),

        /**
         * The API link for the entity that is being referenced.
         * Only present in API responses.
         */
        apiLink: z.string().optional().meta({
            description:
                'The API link for the entity that is being referenced. Relative to the API origin. Only present in API responses.',
        }),
    })
    .meta({
        id: 'DatasetEntityRef',
        description:
            'Defines the schema for a reference to another entity (person, place, event, or people group) in a dataset.',
    });

export type DatasetEntityRef = z.infer<typeof DatasetEntityRefSchema>;

/**
 * Defines a Zod schema for information about a person in a dataset.
 */
export const DatasetPersonSchema = z
    .object({
        /**
         * The ID of the person.
         */
        id: z.string().meta({
            description: 'The ID of the person.',
        }),

        /**
         * The name of the person.
         */
        name: z.string().meta({
            description: 'The name of the person.',
        }),

        /**
         * Other names that the person is called by.
         */
        alsoCalled: z.array(z.string()).optional().meta({
            description: 'Other names that the person is called by.',
        }),

        /**
         * Whether the name of the person is a proper name.
         */
        isProperName: z.boolean().optional().meta({
            description: 'Whether the name of the person is a proper name.',
        }),

        /**
         * The gender of the person.
         */
        gender: z.string().optional().meta({
            description: 'The gender of the person.',
        }),

        /**
         * The description of the person.
         * Each string is a paragraph.
         */
        description: z.array(z.string()).optional().meta({
            description:
                'The description of the person. Each string is a paragraph.',
        }),

        /**
         * The year that the person was born.
         * Negative numbers are years BC. Positive numbers are years AD.
         */
        birthYear: z.number().optional().meta({
            description:
                'The year that the person was born. Negative numbers are years BC. Positive numbers are years AD.',
        }),

        /**
         * The year that the person died.
         * Negative numbers are years BC. Positive numbers are years AD.
         */
        deathYear: z.number().optional().meta({
            description:
                'The year that the person died. Negative numbers are years BC. Positive numbers are years AD.',
        }),

        /**
         * The earliest year that the person is mentioned in.
         * Negative numbers are years BC. Positive numbers are years AD.
         */
        minYear: z.number().optional().meta({
            description:
                'The earliest year that the person is mentioned in. Negative numbers are years BC. Positive numbers are years AD.',
        }),

        /**
         * The latest year that the person is mentioned in.
         * Negative numbers are years BC. Positive numbers are years AD.
         */
        maxYear: z.number().optional().meta({
            description:
                'The latest year that the person is mentioned in. Negative numbers are years BC. Positive numbers are years AD.',
        }),

        /**
         * The place that the person was born in.
         */
        birthPlace: DatasetEntityRefSchema.optional().meta({
            description: 'The place that the person was born in.',
        }),

        /**
         * The place that the person died in.
         */
        deathPlace: DatasetEntityRefSchema.optional().meta({
            description: 'The place that the person died in.',
        }),

        /**
         * The father(s) of the person.
         */
        father: z.array(DatasetEntityRefSchema).optional().meta({
            description: 'The father(s) of the person.',
        }),

        /**
         * The mother(s) of the person.
         */
        mother: z.array(DatasetEntityRefSchema).optional().meta({
            description: 'The mother(s) of the person.',
        }),

        /**
         * The partners (spouses) of the person.
         */
        partners: z.array(DatasetEntityRefSchema).optional().meta({
            description: 'The partners (spouses) of the person.',
        }),

        /**
         * The children of the person.
         */
        children: z.array(DatasetEntityRefSchema).optional().meta({
            description: 'The children of the person.',
        }),

        /**
         * The siblings of the person.
         */
        siblings: z.array(DatasetEntityRefSchema).optional().meta({
            description: 'The siblings of the person.',
        }),

        /**
         * The half-siblings of the person that share the same mother.
         */
        halfSiblingsSameMother: z
            .array(DatasetEntityRefSchema)
            .optional()
            .meta({
                description:
                    'The half-siblings of the person that share the same mother.',
            }),

        /**
         * The half-siblings of the person that share the same father.
         */
        halfSiblingsSameFather: z
            .array(DatasetEntityRefSchema)
            .optional()
            .meta({
                description:
                    'The half-siblings of the person that share the same father.',
            }),

        /**
         * The people groups that the person is a member of.
         */
        memberOf: z.array(DatasetEntityRefSchema).optional().meta({
            description: 'The people groups that the person is a member of.',
        }),

        /**
         * The events that the person participated in.
         */
        events: z.array(DatasetEntityRefSchema).optional().meta({
            description: 'The events that the person participated in.',
        }),

        /**
         * The list of Bible references that mention the person.
         * Sorted by book order, chapter, and verse.
         * Consecutive verses in the same chapter are collapsed into a single reference using `endVerse`.
         */
        references: z.array(VerseRefSchema).meta({
            description:
                'The list of Bible references that mention the person. Sorted by book order, chapter, and verse. Consecutive verses in the same chapter are collapsed into a single reference using `endVerse`.',
        }),
    })
    .meta({
        id: 'DatasetPerson',
        description:
            'Defines the schema for information about a person in a dataset.',
    });

export type DatasetPerson = z.infer<typeof DatasetPersonSchema>;

/**
 * Defines a Zod schema for information about a place in a dataset.
 */
export const DatasetPlaceSchema = z
    .object({
        /**
         * The ID of the place.
         */
        id: z.string().meta({
            description: 'The ID of the place.',
        }),

        /**
         * The name of the place.
         */
        name: z.string().meta({
            description: 'The name of the place.',
        }),

        /**
         * The name of the place as it appears in the King James Version.
         */
        kjvName: z.string().optional().meta({
            description:
                'The name of the place as it appears in the King James Version.',
        }),

        /**
         * The name of the place as it appears in the English Standard Version.
         */
        esvName: z.string().optional().meta({
            description:
                'The name of the place as it appears in the English Standard Version.',
        }),

        /**
         * Other names that the place is called by.
         */
        aliases: z.array(z.string()).optional().meta({
            description: 'Other names that the place is called by.',
        }),

        /**
         * The type of geographical feature that the place is.
         * For example, "City", "Region", "Mountain", "Water", etc.
         */
        featureType: z.string().optional().meta({
            description:
                'The type of geographical feature that the place is. For example, "City", "Region", "Mountain", "Water", etc.',
        }),

        /**
         * The sub-type of geographical feature that the place is.
         */
        featureSubType: z.string().optional().meta({
            description:
                'The sub-type of geographical feature that the place is.',
        }),

        /**
         * The latitude of the place.
         */
        latitude: z.number().optional().meta({
            description: 'The latitude of the place.',
        }),

        /**
         * The longitude of the place.
         */
        longitude: z.number().optional().meta({
            description: 'The longitude of the place.',
        }),

        /**
         * How precise the latitude and longitude of the place are.
         */
        precision: z.string().optional().meta({
            description:
                'How precise the latitude and longitude of the place are.',
        }),

        /**
         * The description of the place.
         * Each string is a paragraph.
         */
        description: z.array(z.string()).optional().meta({
            description:
                'The description of the place. Each string is a paragraph.',
        }),

        /**
         * The comment on the place from the dataset authors.
         */
        comment: z.string().optional().meta({
            description: 'The comment on the place from the dataset authors.',
        }),

        /**
         * The root place for this place.
         * For example, the root place of "Sea of Galilee" and "Sea of Tiberias" is the same body of water.
         */
        rootPlace: DatasetEntityRefSchema.optional().meta({
            description:
                'The root place for this place. Different names for the same geographical location share the same root place.',
        }),

        /**
         * The place that this place is a duplicate of.
         */
        duplicateOf: DatasetEntityRefSchema.optional().meta({
            description: 'The place that this place is a duplicate of.',
        }),

        /**
         * The people that have been at the place.
         */
        people: z.array(DatasetEntityRefSchema).optional().meta({
            description: 'The people that have been at the place.',
        }),

        /**
         * The people that were born at the place.
         */
        peopleBorn: z.array(DatasetEntityRefSchema).optional().meta({
            description: 'The people that were born at the place.',
        }),

        /**
         * The people that died at the place.
         */
        peopleDied: z.array(DatasetEntityRefSchema).optional().meta({
            description: 'The people that died at the place.',
        }),

        /**
         * The events that happened at the place.
         */
        events: z.array(DatasetEntityRefSchema).optional().meta({
            description: 'The events that happened at the place.',
        }),

        /**
         * The list of Bible references that mention the place.
         * Sorted by book order, chapter, and verse.
         * Consecutive verses in the same chapter are collapsed into a single reference using `endVerse`.
         */
        references: z.array(VerseRefSchema).meta({
            description:
                'The list of Bible references that mention the place. Sorted by book order, chapter, and verse. Consecutive verses in the same chapter are collapsed into a single reference using `endVerse`.',
        }),
    })
    .meta({
        id: 'DatasetPlace',
        description:
            'Defines the schema for information about a place in a dataset.',
    });

export type DatasetPlace = z.infer<typeof DatasetPlaceSchema>;

/**
 * Defines a Zod schema for information about an event in a dataset.
 */
export const DatasetEventSchema = z
    .object({
        /**
         * The ID of the event.
         */
        id: z.string().meta({
            description: 'The ID of the event.',
        }),

        /**
         * The name of the event.
         */
        name: z.string().meta({
            description: 'The name of the event.',
        }),

        /**
         * The date that the event started at.
         * Negative numbers are years BC. Positive numbers are years AD.
         * More specific dates use the `YYYY-MM-DD` format.
         */
        startDate: z.string().optional().meta({
            description:
                'The date that the event started at. Negative numbers are years BC. Positive numbers are years AD. More specific dates use the `YYYY-MM-DD` format.',
        }),

        /**
         * The duration of the event.
         * For example, "1D" is one day and "40Y" is fourty years.
         */
        duration: z.string().optional().meta({
            description:
                'The duration of the event. For example, "1D" is one day and "40Y" is fourty years.',
        }),

        /**
         * The people that participated in the event.
         */
        participants: z.array(DatasetEntityRefSchema).optional().meta({
            description: 'The people that participated in the event.',
        }),

        /**
         * The places that the event happened at.
         */
        locations: z.array(DatasetEntityRefSchema).optional().meta({
            description: 'The places that the event happened at.',
        }),

        /**
         * The people groups that participated in the event.
         */
        groups: z.array(DatasetEntityRefSchema).optional().meta({
            description: 'The people groups that participated in the event.',
        }),

        /**
         * The event that this event is a part of.
         */
        partOf: DatasetEntityRefSchema.optional().meta({
            description: 'The event that this event is a part of.',
        }),

        /**
         * The event that happened before this event.
         */
        predecessor: DatasetEntityRefSchema.optional().meta({
            description: 'The event that happened before this event.',
        }),

        /**
         * The list of Bible references that describe the event.
         * Sorted by book order, chapter, and verse.
         * Consecutive verses in the same chapter are collapsed into a single reference using `endVerse`.
         */
        references: z.array(VerseRefSchema).meta({
            description:
                'The list of Bible references that describe the event. Sorted by book order, chapter, and verse. Consecutive verses in the same chapter are collapsed into a single reference using `endVerse`.',
        }),
    })
    .meta({
        id: 'DatasetEvent',
        description:
            'Defines the schema for information about an event in a dataset.',
    });

export type DatasetEvent = z.infer<typeof DatasetEventSchema>;

/**
 * Defines a Zod schema for information about a people group in a dataset.
 */
export const DatasetPeopleGroupSchema = z
    .object({
        /**
         * The ID of the people group.
         */
        id: z.string().meta({
            description: 'The ID of the people group.',
        }),

        /**
         * The name of the people group.
         */
        name: z.string().meta({
            description: 'The name of the people group.',
        }),

        /**
         * The people that are members of the people group.
         */
        members: z.array(DatasetEntityRefSchema).optional().meta({
            description: 'The people that are members of the people group.',
        }),

        /**
         * The events that the people group participated in.
         */
        events: z.array(DatasetEntityRefSchema).optional().meta({
            description: 'The events that the people group participated in.',
        }),

        /**
         * The list of Bible references that mention the people group.
         * Sorted by book order, chapter, and verse.
         * Consecutive verses in the same chapter are collapsed into a single reference using `endVerse`.
         */
        references: z.array(VerseRefSchema).meta({
            description:
                'The list of Bible references that mention the people group. Sorted by book order, chapter, and verse. Consecutive verses in the same chapter are collapsed into a single reference using `endVerse`.',
        }),
    })
    .meta({
        id: 'DatasetPeopleGroup',
        description:
            'Defines the schema for information about a people group in a dataset.',
    });

export type DatasetPeopleGroup = z.infer<typeof DatasetPeopleGroupSchema>;

/**
 * Defines a Zod schema for a sense of a lexicon entry in a dataset.
 */
export const DatasetLexiconSenseSchema = z
    .object({
        /**
         * The extended ID of the sense.
         */
        id: z.string().meta({
            description:
                "The extended ID of the sense, such as `H0001G`. Equal to the base Strong's number when the number has a single sense.",
        }),

        /**
         * The language of the sense.
         */
        language: OriginalLanguageSchema.meta({
            description: 'The language of the sense.',
        }),

        /**
         * The lemma of the sense in the original script.
         */
        lemma: z.string().meta({
            description: 'The lemma of the sense in the original script.',
        }),

        /**
         * The transliteration of the lemma.
         */
        transliteration: z.string().nullable().meta({
            description: 'The transliteration of the lemma.',
        }),

        /**
         * The part of speech (morphology) code of the sense.
         */
        partOfSpeech: z.string().nullable().meta({
            description: 'The part of speech (morphology) code of the sense.',
        }),

        /**
         * The short English gloss of the sense.
         */
        gloss: z.string().nullable().meta({
            description: 'The short English gloss of the sense.',
        }),

        /**
         * The definition of the sense as plain text. Paragraphs are separated by blank lines.
         */
        definition: z.string().meta({
            description:
                'The definition of the sense as plain text. Paragraphs are separated by blank lines.',
        }),
    })
    .meta({
        id: 'DatasetLexiconSense',
        description:
            'Defines the schema for a sense of a lexicon entry in a dataset.',
    });

export type DatasetLexiconSense = z.infer<typeof DatasetLexiconSenseSchema>;

/**
 * Defines a Zod schema for a lexicon entry in a dataset.
 * There is one entry per base Strong's number.
 */
export const DatasetLexiconEntrySchema = z
    .object({
        /**
         * The zero-padded Strong's number of the entry.
         */
        id: z.string().meta({
            description:
                "The zero-padded Strong's number of the entry, such as `H0430` or `G3056`.",
        }),

        /**
         * The language of the entry.
         */
        language: OriginalLanguageSchema.meta({
            description:
                "The language of the entry. This is the language of the entry's first sense.",
        }),

        /**
         * The senses of the entry, in ID order.
         */
        senses: z.array(DatasetLexiconSenseSchema).meta({
            description: 'The senses of the entry, in ID order.',
        }),
    })
    .meta({
        id: 'DatasetLexiconEntry',
        description:
            "Defines the schema for a lexicon entry in a dataset. There is one entry per base Strong's number.",
    });

export type DatasetLexiconEntry = z.infer<typeof DatasetLexiconEntrySchema>;

/**
 * Defines a Zod schema for a verse in a category of a dataset.
 */
export const DatasetCategoryVerseSchema = VerseRefSchema.extend({
    /**
     * The first year that the verse can be the verse of the day.
     * Omitted if the verse has always been in the list.
     */
    addedIn: z.number().optional().meta({
        description:
            'The first year that the verse can be the verse of the day. Omitted if the verse has always been in the list.',
    }),

    /**
     * The first year that the verse can no longer be the verse of the day.
     * Omitted if the verse hasn't been removed from the list.
     */
    removedIn: z.number().optional().meta({
        description:
            "The first year that the verse can no longer be the verse of the day. Removed verses stay in the dataset so that the verses of earlier years can still be picked. Omitted if the verse hasn't been removed from the list.",
    }),
}).meta({
    id: 'DatasetCategoryVerse',
    description:
        'Defines the schema for a verse (or short passage) in a category of a dataset.',
});

export type DatasetCategoryVerse = z.infer<typeof DatasetCategoryVerseSchema>;

/**
 * Defines a Zod schema for the dates of a holiday that a category of verses is for.
 */
export const DatasetCategoryHolidaySchema = z
    .object({
        /**
         * The month of a holiday that falls on the same date every year (1 for January).
         */
        month: z.number().optional().meta({
            description:
                'The month of a holiday that falls on the same date every year (1 for January). Omitted for holidays whose date changes every year.',
        }),

        /**
         * The day of the month of a holiday that falls on the same date every year.
         */
        day: z.number().optional().meta({
            description:
                'The day of the month of a holiday that falls on the same date every year. Omitted for holidays whose date changes every year.',
        }),

        /**
         * The dates of a holiday whose date changes every year, as YYYY-MM-DD strings (Gregorian calendar).
         */
        dates: z.array(z.string()).optional().meta({
            description:
                'The dates of a holiday whose date changes every year (such as Resurrection Sunday), as `YYYY-MM-DD` strings in the Gregorian calendar, in order. They are precomputed for a range of years, so the holiday is only observed in the years that are listed. Omitted for holidays that fall on the same date every year.',
        }),
    })
    .meta({
        id: 'DatasetCategoryHoliday',
        description:
            'Defines the schema for the dates of a holiday that a category of verses is for. A holiday either falls on the same `month` and `day` every year, or lists its `dates`.',
    });

export type DatasetCategoryHoliday = z.infer<
    typeof DatasetCategoryHolidaySchema
>;

/**
 * Defines a Zod schema for a category of verses in a dataset.
 */
export const DatasetCategorySchema = z
    .object({
        /**
         * The ID of the category. e.g. "hope"
         */
        id: z.string().meta({
            description: 'The ID of the category, such as `hope`.',
        }),

        /**
         * The English name of the category.
         */
        name: z.string().meta({
            description: 'The English name of the category, such as `Hope`.',
        }),

        /**
         * The description of what the verses in the category are about.
         */
        description: z.string().meta({
            description:
                'The description of what the verses in the category are about.',
        }),

        /**
         * The verses that belong to the category, in canonical order.
         */
        /**
         * The dates of the holiday that the category is for.
         * Omitted for categories that aren't for a holiday.
         */
        holiday: DatasetCategoryHolidaySchema.optional().meta({
            description:
                "The dates of the holiday that the category is for. On those dates, the verse of the day is one of the category's verses, and the category's verses aren't used on other days. Omitted for categories that aren't for a holiday.",
        }),

        verses: z.array(DatasetCategoryVerseSchema).meta({
            description:
                'The verses (or short passages) that belong to the category, in canonical order. Includes verses that have been removed from the list (see `removedIn`).',
        }),
    })
    .meta({
        id: 'DatasetCategory',
        description:
            'Defines the schema for a category of verses in a dataset.',
    });

export type DatasetCategory = z.infer<typeof DatasetCategorySchema>;

/**
 * Defines a Zod schema for information about a profile in a commentary.
 */
export const CommentaryProfileSchema = z.object({
    /**
     * The ID of the profile.
     */
    id: z.string().meta({
        description: 'The ID of the profile.',
    }),

    /**
     * The subject of the profile.
     */
    subject: z.string().meta({
        description: 'The subject of the profile.',
    }),

    /**
     * The Bible reference that the profile is associated with.
     */
    reference: VerseRefSchema.nullable().meta({
        description:
            "The Bible reference that the profile is associated with. Null if the profile isn't associated with a specific Bible reference.",
    }),
});

export type CommentaryProfile = z.infer<typeof CommentaryProfileSchema>;

/**
 * Defines a Zod schema for information about a book chapter.
 */
export const TranslationBookChapterSchema = z
    .object({
        /**
         * The information for the chapter.
         */
        chapter: z
            .lazy(() => ChapterDataSchema)
            .meta({
                description: 'The information for the chapter.',
            }),

        /**
         * The links to different audio versions for the chapter.
         */
        thisChapterAudioLinks: z
            .lazy(() => TranslationBookChapterAudioLinksSchema)
            .meta({
                description:
                    'The links to different audio versions for the chapter.',
            }),

        /**
         * The audio timings (per-verse start times, in seconds) for different audio versions for the chapter.
         */
        thisChapterAudioTimings: z
            .lazy(() => TranslationBookChapterAudioTimingsSchema)
            .meta({
                description:
                    'The audio timings (per-verse start times, in seconds) for different audio versions for the chapter.',
            }),

        /**
         * The word-level annotations for the chapter's verses.
         * Omitted if the translation doesn't have any word-level annotations for the chapter.
         */
        thisChapterWords: z
            .lazy(() => TranslationBookChapterWordsSchema)
            .optional()
            .meta({
                description:
                    "The word-level annotations (Strong's numbers and related source data) for the chapter's verses. Omitted if the translation doesn't have any word-level annotations for the chapter.",
            }),
    })
    .meta({
        id: 'TranslationBookChapter',
        description: 'Defines the schema for information about a book chapter.',
    });

export type TranslationBookChapter = z.infer<
    typeof TranslationBookChapterSchema
>;

/**
 * Defines a Zod schema for information about a book chapter in a commentary.
 */
export const CommentaryBookChapterSchema = z
    .object({
        /**
         * The information for the chapter.
         */
        chapter: z
            .lazy(() => CommentaryChapterDataSchema)
            .meta({
                description: 'The information for the chapter.',
            }),

        /**
         * The links to different audio versions for the chapter.
         * Omitted if the chapter doesn't have any audio.
         */
        thisChapterAudioLinks: z
            .lazy(() => TranslationBookChapterAudioLinksSchema)
            .optional()
            .meta({
                description:
                    "The links to different audio versions for the chapter. Omitted if the chapter doesn't have any audio.",
            }),

        /**
         * The audio timings (the start times of the comments on each verse, in seconds) for different audio versions for the chapter.
         * Omitted if the chapter doesn't have any audio timings.
         */
        thisChapterAudioTimings: z
            .lazy(() => TranslationBookChapterAudioTimingsSchema)
            .optional()
            .meta({
                description:
                    "The audio timings (the start times of the comments on each verse, in seconds) for different audio versions for the chapter. Omitted if the chapter doesn't have any audio timings.",
            }),
    })
    .meta({
        id: 'CommentaryBookChapter',
        description:
            'Defines the schema for information about a book chapter in a commentary.',
    });

export type CommentaryBookChapter = z.infer<typeof CommentaryBookChapterSchema>;

/**
 * Defines a Zod schema for the audio links for a book chapter.
 */
export const TranslationBookChapterAudioLinksSchema = z
    .record(z.string(), z.string())
    .meta({
        id: 'TranslationBookChapterAudioLinks',
        description:
            'Defines the schema for the audio links for a book chapter.',
    });

export type TranslationBookChapterAudioLinks = z.infer<
    typeof TranslationBookChapterAudioLinksSchema
>;

/**
 * Defines a Zod schema for the audio timings for a book chapter.
 * Maps a reader ID to the list of times (in seconds) that each verse starts, in verse order.
 */
export const TranslationBookChapterAudioTimingsSchema = z
    .record(z.string(), z.array(z.number()))
    .meta({
        id: 'TranslationBookChapterAudioTimings',
        description:
            'Defines the schema for the audio timings for a book chapter. Maps a reader ID to the list of times (in seconds) that each verse starts, in verse order.',
    });

export type TranslationBookChapterAudioTimings = z.infer<
    typeof TranslationBookChapterAudioTimingsSchema
>;

/**
 * Defines a Zod schema for a word-level annotation in a chapter.
 *
 * The annotation is anchored to a range of characters in a single item of a
 * verse's content, so that consumers can highlight exactly the characters that
 * it applies to.
 */
export const ChapterWordSchema = z
    .object({
        /**
         * The index of the item in the verse's content array that the annotation applies to.
         */
        contentIndex: z.number().meta({
            description:
                "The index of the item in the verse's content array that the annotation applies to.",
        }),

        /**
         * The index of the first character of the annotated word.
         */
        start: z.number().meta({
            description:
                "The index of the first character of the annotated word in the content item's text.",
        }),

        /**
         * The index after the last character of the annotated word.
         */
        end: z.number().meta({
            description:
                "The index after the last character of the annotated word in the content item's text. That is, text.slice(start, end) is the annotated word.",
        }),

        /**
         * The Strong's number(s) for the word.
         */
        strongs: z.array(z.string()).optional().meta({
            description:
                "The Strong's number(s) for the word. Omitted if the translation only provided other annotations for the word.",
        }),

        /**
         * The dictionary (citation) form of the word.
         */
        lemma: z.string().optional().meta({
            description:
                'The dictionary (citation) form of the word. Omitted if the translation did not provide one.',
        }),

        /**
         * The morphology parse code for the word.
         */
        morph: z.string().optional().meta({
            description:
                'The morphology parse code for the word. Omitted if the translation did not provide one.',
        }),

        /**
         * The pointer to the word in the source text.
         */
        srcloc: z.string().optional().meta({
            description:
                'The pointer to the word in the source text, in the <sourceName>:<location> format. Omitted if the translation did not provide one.',
        }),

        /**
         * Which occurrence of the source word this word is.
         */
        occurrence: z.number().optional().meta({
            description:
                'Which occurrence of the source word this word is. 1-based. Omitted if the translation did not provide one.',
        }),

        /**
         * The total number of times that the source word occurs.
         */
        occurrences: z.number().optional().meta({
            description:
                'The total number of times that the source word occurs. Omitted if the translation did not provide one.',
        }),
    })
    .meta({
        id: 'ChapterWord',
        description:
            "Defines the schema for a word-level annotation in a chapter. The annotation is anchored to a range of characters in a single item of a verse's content.",
    });

export type ChapterWord = z.infer<typeof ChapterWordSchema>;

/**
 * Defines a Zod schema for the word-level annotations for a book chapter.
 * Maps a verse number to the list of annotated words in the verse, in order.
 */
export const TranslationBookChapterWordsSchema = z
    .record(z.string(), z.array(z.lazy(() => ChapterWordSchema)))
    .meta({
        id: 'TranslationBookChapterWords',
        description:
            'Defines the schema for the word-level annotations for a book chapter. Maps a verse number to the list of annotated words in the verse, in order.',
    });

export type TranslationBookChapterWords = z.infer<
    typeof TranslationBookChapterWordsSchema
>;

/**
 * Defines a Zod schema for information about data in a chapter.
 */
export const ChapterDataSchema = z.object({
    /**
     * The number of the chapter.
     */
    number: z.number().meta({
        description: 'The number of the chapter.',
    }),

    /**
     * The content of the chapter.
     */
    content: z.array(z.lazy(() => ChapterContentSchema)).meta({
        description: 'The content of the chapter.',
    }),

    /**
     * The list of footnotes for the chapter.
     */
    footnotes: z.array(z.lazy(() => ChapterFootnoteSchema)).meta({
        description: 'The list of footnotes for the chapter.',
    }),
});

export type ChapterData = z.infer<typeof ChapterDataSchema>;

/**
 * Defines a Zod schema for information about data in a chapter in a commentary.
 */
export const CommentaryChapterDataSchema = z.object({
    /**
     * The number of the chapter.
     */
    number: z.number().meta({
        description: 'The number of the chapter.',
    }),

    /**
     * The introduction that the commentary provided to the chapter.
     * Not all commentaries provide an introduction to a chapter.
     */
    introduction: z.string().optional().meta({
        description:
            'The introduction that the commentary provided to the chapter. Not all commentaries provide an introduction to a chapter.',
    }),

    /**
     * The content of the chapter.
     */
    content: z.array(z.lazy(() => ChapterVerseSchema)).meta({
        description: 'The content of the chapter.',
    }),
});

export type CommentaryChapterData = z.infer<typeof CommentaryChapterDataSchema>;

/**
 * A Zod schema for a heading in a chapter.
 */
export const ChapterHeadingSchema = z
    .object({
        /**
         * Indicates that the content represents a heading.
         */
        type: z.literal('heading'),

        /**
         * The content for the heading.
         * If multiple strings are included in the array, they should be concatenated with a space.
         */
        content: z.array(z.string()).meta({
            description:
                'The content for the heading. If multiple strings are included in the array, they should be concatenated with a space.',
        }),
    })
    .meta({
        id: 'ChapterHeading',
        description: 'Defines the schema for a heading in a chapter.',
    });

export type ChapterHeading = z.infer<typeof ChapterHeadingSchema>;

/**
 * A Zod schema for the source paragraph marker of a line break that starts a paragraph.
 */
const ParagraphMarkerSchema = z.string().optional().meta({
    description:
        'The source paragraph marker (without its backslash) when the line break starts a new paragraph, for example `p`, `m`, `pi1` or `mi`. Omitted for plain line breaks.',
});

/**
 * A Zod schema for a line break in a chapter.
 */
export const ChapterLineBreakSchema = z
    .object({
        /**
         * Indicates that the content represents a line break.
         */
        type: z.literal('line_break'),

        /**
         * The source paragraph marker when the line break starts a new paragraph.
         */
        paragraph: ParagraphMarkerSchema,
    })
    .meta({
        id: 'ChapterLineBreak',
        description: 'Defines the schema for a line break in a chapter.',
    });

export type ChapterLineBreak = z.infer<typeof ChapterLineBreakSchema>;

/**
 * A Zod schema for a Hebrew Subtitle in a chapter.
 * These are often used included as informational content that appeared in the original manuscripts.
 * For example, Psalms 49 has the Hebrew Subtitle "To the choirmaster. A Psalm of the Sons of Korah."
 */
export const ChapterHebrewSubtitleSchema = z
    .object({
        /**
         * Indicates that the content represents a Hebrew Subtitle.
         */
        type: z.literal('hebrew_subtitle'),

        /**
         * The list of content that is contained in the subtitle.
         * Each element in the list could be a string, formatted text, or a footnote reference.
         */
        content: z
            .array(
                z.union([
                    z.string(),
                    z.lazy(() => FormattedTextSchema),
                    z.lazy(() => VerseFootnoteReferenceSchema),
                ])
            )
            .meta({
                description:
                    'The content that is contained in the subtitle. Each element in the list could be a string, formatted text, or a footnote reference.',
            }),
    })
    .meta({
        id: 'ChapterHebrewSubtitle',
        description: 'Defines the schema for a Hebrew Subtitle in a chapter.',
    });

export type ChapterHebrewSubtitle = z.infer<typeof ChapterHebrewSubtitleSchema>;

/**
 * A Zod schema for a verse in a chapter.
 */
export const ChapterVerseSchema = z
    .object({
        /**
         * Indicates that the content is a verse.
         */
        type: z.literal('verse'),

        /**
         * The number of the verse.
         */
        number: z.number().meta({
            description: 'The number of the verse.',
        }),

        /**
         * The list of content for the verse.
         * Each element in the list could be a string, formatted text, or a footnote reference.
         */
        content: z
            .array(
                z.union([
                    z.string(),
                    z.lazy(() => FormattedTextSchema),
                    z.lazy(() => InlineHeadingSchema),
                    z.lazy(() => InlineLineBreakSchema),
                    z.lazy(() => VerseFootnoteReferenceSchema),
                ])
            )
            .meta({
                description:
                    'The list of content for the verse. Each element in the list could be a string, formatted text, or a footnote reference.',
            }),
    })
    .meta({
        id: 'ChapterVerse',
        description: 'Defines the schema for a verse in a chapter.',
    });

export type ChapterVerse = z.infer<typeof ChapterVerseSchema>;

/**
 * A union type that represents a single piece of chapter content.
 * A piece of chapter content can be one of the following things:
 * - A heading.
 * - A line break.
 * - A verse.
 * - A Hebrew Subtitle.
 */
export const ChapterContentSchema = z
    .discriminatedUnion('type', [
        ChapterHeadingSchema,
        ChapterLineBreakSchema,
        ChapterVerseSchema,
        ChapterHebrewSubtitleSchema,
    ])
    .meta({
        id: 'ChapterContent',
        description:
            'Defines a union type that represents a single piece of chapter content. A piece of chapter content can be one of the following things: A heading, a line break, a verse, or a Hebrew Subtitle.',
    });

/**
 * A union type that represents a single piece of chapter content.
 * A piece of chapter content can be one of the following things:
 * - A heading.
 * - A line break.
 * - A verse.
 * - A Hebrew Subtitle.
 */
export type ChapterContent = z.infer<typeof ChapterContentSchema>;

/**
 * A Zod schema for formatted text. That is, text that is formatted in a particular manner.
 */
export const FormattedTextSchema = z
    .object({
        /**
         * The text that is formatted.
         */
        text: z.string().meta({
            description: 'The text that is formatted.',
        }),

        /**
         * Whether the text represents a poem.
         * The number indicates the level of indent.
         *
         * Common in Psalms.
         */
        poem: z.number().optional().meta({
            description:
                'Whether the text represents a poem. The number indicates the level of indent. Common in Psalms.',
        }),

        /**
         * Whether the text represents the Words of Jesus.
         */
        wordsOfJesus: z.boolean().optional().meta({
            description: 'Whether the text represents the Words of Jesus.',
        }),
    })
    .meta({
        id: 'FormattedText',
        description:
            'Defines the schema for formatted text. That is, text that is formatted in a particular manner.',
    });

export type FormattedText = z.infer<typeof FormattedTextSchema>;

/**
 * A Zod schema for a heading that is embedded in a verse.
 */
export const InlineHeadingSchema = z
    .object({
        /**
         * The text of the heading.
         */
        heading: z.string().meta({
            description: 'The text of the heading.',
        }),
    })
    .meta({
        id: 'InlineHeading',
        description:
            'Defines the schema for a heading that is embedded in a verse.',
    });

export type InlineHeading = z.infer<typeof InlineHeadingSchema>;

/**
 * A Zod schema for a line break that is embedded in a verse.
 */
export const InlineLineBreakSchema = z
    .object({
        /**
         * Indicates that the content represents a line break.
         */
        lineBreak: z.literal(true),

        /**
         * The source paragraph marker when the line break starts a new paragraph.
         */
        paragraph: ParagraphMarkerSchema,
    })
    .meta({
        id: 'InlineLineBreak',
        description:
            'Defines the schema for a line break that is embedded in a verse.',
    });

export type InlineLineBreak = z.infer<typeof InlineLineBreakSchema>;

/**
 * A Zod schema for a footnote reference in a verse or a Hebrew Subtitle.
 */
export const VerseFootnoteReferenceSchema = z
    .object({
        /**
         * The ID of the note.
         */
        noteId: z.number().meta({
            description: 'The ID of the note.',
        }),
    })
    .meta({
        id: 'VerseFootnoteReference',
        description:
            'Defines the schema for a footnote reference in a verse or a Hebrew Subtitle.',
    });

export type VerseFootnoteReference = z.infer<
    typeof VerseFootnoteReferenceSchema
>;

/**
 * A Zod schema for information about a footnote.
 */
export const ChapterFootnoteSchema = z
    .object({
        /**
         * The ID of the note that is referenced.
         */
        noteId: z.number().meta({
            description: 'The ID of the note that is referenced.',
        }),

        /**
         * The text of the footnote.
         */
        text: z.string().meta({
            description: 'The text of the footnote.',
        }),

        /**
         * The verse reference for the footnote.
         */
        reference: z
            .object({
                chapter: z.number(),
                verse: z.number(),
            })
            .optional()
            .meta({
                description:
                    "The verse reference for the footnote. Undefined if the footnote isn't associated with a specific verse.",
            }),

        /**
         * The caller that should be used for the footnote.
         * For footnotes, a "caller" is the character that is used in the text to reference to footnote.
         *
         * For example, in the text:
         * Hello (a) World
         *
         * ----
         * (a) This is a footnote.
         *
         * The "(a)" is the caller.
         *
         * If "+", then the caller should be autogenerated.
         * If null, then the caller should be empty.
         * If a string, then the caller should be that string.
         */
        caller: z.union([z.literal('+'), z.string(), z.null()]).meta({
            description:
                'The caller that should be used for the footnote. For footnotes, a "caller" is the character that is used in the text to reference to footnote. For example, in the text: Hello (a) World ---- (a) This is a footnote. The "(a)" is the caller. If "+", then the caller should be autogenerated. If null, then the caller should be empty. If a string, then the caller should be that string.',
        }),
    })
    .meta({
        id: 'ChapterFootnote',
        description: 'Defines the schema for information about a footnote.',
    });

export type ChapterFootnote = z.infer<typeof ChapterFootnoteSchema>;

/**
 * A Zod schema for a range of text inside a simplified verse.
 *
 * Ranges are expressed as offsets into the `text` property of the verse that contains them.
 * Offsets are measured in UTF-16 code units, which is what JavaScript's `String.prototype.length`,
 * `String.prototype.slice()`, and `String.prototype.substring()` use.
 */
export const SimpleTextRangeSchema = z
    .object({
        /**
         * The index of the first character in the range.
         */
        start: z.number().meta({
            description:
                'The index of the first character of the range in the verse text. Measured in UTF-16 code units.',
        }),

        /**
         * The index after the last character in the range.
         */
        end: z.number().meta({
            description:
                'The index after the last character of the range in the verse text. Measured in UTF-16 code units.',
        }),
    })
    .meta({
        id: 'SimpleTextRange',
        description:
            'Defines the schema for a range of text inside a simplified verse. Ranges are expressed as offsets into the text of the verse that contains them, measured in UTF-16 code units.',
    });

export type SimpleTextRange = z.infer<typeof SimpleTextRangeSchema>;

/**
 * A Zod schema for a range of text inside a simplified verse that represents a line of poetry.
 */
export const SimplePoemRangeSchema = SimpleTextRangeSchema.extend({
    /**
     * The level of indent that the poem line should be displayed with.
     */
    level: z.number().meta({
        description:
            'The level of indent that the line of poetry should be displayed with.',
    }),
}).meta({
    id: 'SimplePoemRange',
    description:
        'Defines the schema for a range of text inside a simplified verse that represents a line of poetry.',
});

export type SimplePoemRange = z.infer<typeof SimplePoemRangeSchema>;

/**
 * A Zod schema for a footnote in a simplified verse.
 */
export const SimpleVerseFootnoteSchema = z
    .object({
        /**
         * The ID of the note.
         */
        noteId: z.number().meta({
            description: 'The ID of the note.',
        }),

        /**
         * The index in the verse text that the footnote caller should be inserted at.
         */
        offset: z.number().meta({
            description:
                'The index in the verse text that the footnote caller should be inserted at. Measured in UTF-16 code units.',
        }),

        /**
         * The text of the footnote.
         */
        text: z.string().meta({
            description: 'The text of the footnote.',
        }),

        /**
         * The caller that should be used for the footnote.
         * See ChapterFootnote for more information.
         */
        caller: z.union([z.literal('+'), z.string(), z.null()]).meta({
            description:
                'The caller that should be used for the footnote. If "+", then the caller should be autogenerated. If null, then the caller should be empty. If a string, then the caller should be that string.',
        }),
    })
    .meta({
        id: 'SimpleVerseFootnote',
        description:
            'Defines the schema for a footnote in a simplified verse. Unlike the footnotes in the regular chapter format, simplified footnotes include the position that they occur at in the verse text.',
    });

export type SimpleVerseFootnote = z.infer<typeof SimpleVerseFootnoteSchema>;

/**
 * A Zod schema for a heading that is embedded in a simplified verse.
 */
export const SimpleInlineHeadingSchema = z
    .object({
        /**
         * The index in the verse text that the heading occurs at.
         */
        offset: z.number().meta({
            description:
                'The index in the verse text that the heading occurs at. Measured in UTF-16 code units.',
        }),

        /**
         * The text of the heading.
         */
        text: z.string().meta({
            description: 'The text of the heading.',
        }),
    })
    .meta({
        id: 'SimpleInlineHeading',
        description:
            'Defines the schema for a heading that is embedded in a simplified verse.',
    });

export type SimpleInlineHeading = z.infer<typeof SimpleInlineHeadingSchema>;

/** A paragraph start in the text of a simplified verse. */
export const SimpleVerseParagraphSchema = z
    .object({
        offset: z.number().meta({
            description:
                'The index in the verse text, measured in UTF-16 code units.',
        }),
        style: z.string().meta({
            description: 'The source paragraph marker without its backslash.',
        }),
    })
    .meta({
        id: 'SimpleVerseParagraph',
        description: 'A paragraph start in the text of a simplified verse.',
    });

export type SimpleVerseParagraph = z.infer<typeof SimpleVerseParagraphSchema>;

/**
 * A Zod schema for a verse in a simplified chapter.
 */
export const SimpleChapterVerseSchema = z
    .object({
        /**
         * Indicates that the content is a verse.
         */
        type: z.literal('verse'),

        /**
         * The number of the verse.
         */
        number: z.number().meta({
            description: 'The number of the verse.',
        }),

        /**
         * The text of the verse.
         */
        text: z.string().meta({
            description:
                'The text of the verse. Lines of poetry and line breaks are separated by newline (\\n) characters.',
        }),

        /**
         * The footnotes that occur in the verse.
         */
        footnotes: z.array(SimpleVerseFootnoteSchema).meta({
            description: 'The footnotes that occur in the verse.',
        }),

        /**
         * The headings that occur in the verse.
         */
        headings: z.array(SimpleInlineHeadingSchema).optional().meta({
            description:
                'The headings that occur in the middle of the verse. Omitted if the verse contains no inline headings.',
        }),

        paragraphs: z.array(SimpleVerseParagraphSchema).optional().meta({
            description:
                'The positions and source styles of paragraphs that start inside the verse.',
        }),

        /**
         * The ranges of text that represent the Words of Jesus.
         */
        wordsOfJesus: z.array(SimpleTextRangeSchema).optional().meta({
            description:
                'The ranges of the verse text that represent the Words of Jesus. Omitted if the verse contains none.',
        }),

        /**
         * The ranges of text that represent lines of poetry.
         */
        poem: z.array(SimplePoemRangeSchema).optional().meta({
            description:
                'The ranges of the verse text that represent lines of poetry. Omitted if the verse contains none.',
        }),
    })
    .meta({
        id: 'SimpleChapterVerse',
        description: 'Defines the schema for a verse in a simplified chapter.',
    });

export type SimpleChapterVerse = z.infer<typeof SimpleChapterVerseSchema>;

/**
 * A Zod schema for a Hebrew Subtitle in a simplified chapter.
 */
export const SimpleChapterHebrewSubtitleSchema = SimpleChapterVerseSchema.omit({
    type: true,
    number: true,
})
    .extend({
        /**
         * Indicates that the content represents a Hebrew Subtitle.
         */
        type: z.literal('hebrew_subtitle'),
    })
    .meta({
        id: 'SimpleChapterHebrewSubtitle',
        description:
            'Defines the schema for a Hebrew Subtitle in a simplified chapter.',
    });

export type SimpleChapterHebrewSubtitle = z.infer<
    typeof SimpleChapterHebrewSubtitleSchema
>;

/**
 * A Zod schema for a heading in a simplified chapter.
 */
export const SimpleChapterHeadingSchema = z
    .object({
        /**
         * Indicates that the content represents a heading.
         */
        type: z.literal('heading'),

        /**
         * The text of the heading.
         */
        text: z.string().meta({
            description: 'The text of the heading.',
        }),
    })
    .meta({
        id: 'SimpleChapterHeading',
        description:
            'Defines the schema for a heading in a simplified chapter.',
    });

export type SimpleChapterHeading = z.infer<typeof SimpleChapterHeadingSchema>;

/**
 * A union type that represents a single piece of content in a simplified chapter.
 * A piece of chapter content can be one of the following things:
 * - A heading.
 * - A line break.
 * - A verse.
 * - A Hebrew Subtitle.
 */
export const SimpleChapterContentSchema = z
    .discriminatedUnion('type', [
        SimpleChapterHeadingSchema,
        ChapterLineBreakSchema,
        SimpleChapterVerseSchema,
        SimpleChapterHebrewSubtitleSchema,
    ])
    .meta({
        id: 'SimpleChapterContent',
        description:
            'Defines a union type that represents a single piece of content in a simplified chapter. A piece of chapter content can be one of the following things: A heading, a line break, a verse, or a Hebrew Subtitle.',
    });

export type SimpleChapterContent = z.infer<typeof SimpleChapterContentSchema>;

/**
 * A Zod schema for the data in a simplified chapter.
 */
export const SimpleChapterDataSchema = z
    .object({
        /**
         * The number of the chapter.
         */
        number: z.number().meta({
            description: 'The number of the chapter.',
        }),

        /**
         * The content of the chapter.
         */
        content: z.array(SimpleChapterContentSchema).meta({
            description: 'The content of the chapter.',
        }),

        /**
         * The footnotes that could not be associated with a verse.
         */
        footnotes: z.array(ChapterFootnoteSchema).meta({
            description:
                'The list of footnotes that could not be associated with a verse. Footnotes that belong to a verse are included on the verse itself, so this list is usually empty.',
        }),
    })
    .meta({
        id: 'SimpleChapterData',
        description:
            'Defines the schema for the data in a simplified chapter. Unlike the regular chapter format, each verse contains a single text string and the footnotes/formatting are represented by offsets into that string.',
    });

export type SimpleChapterData = z.infer<typeof SimpleChapterDataSchema>;

/**
 * A Zod schema for the data in a simplified commentary chapter.
 */
export const SimpleCommentaryChapterDataSchema = z
    .object({
        /**
         * The number of the chapter.
         */
        number: z.number().meta({
            description: 'The number of the chapter.',
        }),

        /**
         * The introduction that the commentary provided to the chapter.
         */
        introduction: z.string().optional().meta({
            description:
                'The introduction that the commentary provided to the chapter. Not all commentaries provide an introduction to a chapter.',
        }),

        /**
         * The content of the chapter.
         */
        content: z.array(SimpleChapterVerseSchema).meta({
            description: 'The content of the chapter.',
        }),
    })
    .meta({
        id: 'SimpleCommentaryChapterData',
        description:
            'Defines the schema for the data in a simplified commentary chapter.',
    });

export type SimpleCommentaryChapterData = z.infer<
    typeof SimpleCommentaryChapterDataSchema
>;

/**
 * Defines a Zod schema for information about a book chapter, using the simplified
 * chapter format.
 */
export const SimpleTranslationBookChapterSchema =
    TranslationBookChapterSchema.extend({
        /**
         * The simplified information for the chapter.
         */
        chapter: z
            .lazy(() => SimpleChapterDataSchema)
            .meta({
                description: 'The simplified information for the chapter.',
            }),

        /**
         * The word-level annotations for the chapter's verses, using the simplified format.
         */
        thisChapterWords: z
            .lazy(() => SimpleTranslationBookChapterWordsSchema)
            .optional()
            .meta({
                description:
                    "The word-level annotations (Strong's numbers and related source data) for the chapter's verses, with their offsets remapped onto the simplified verse text. Omitted if the translation doesn't have any word-level annotations for the chapter.",
            }),
    }).meta({
        id: 'SimpleTranslationBookChapter',
        description:
            'Defines the schema for information about a book chapter, using the simplified chapter format.',
    });

export type SimpleTranslationBookChapter = z.infer<
    typeof SimpleTranslationBookChapterSchema
>;

/**
 * A Zod schema for a word-level annotation in a simplified chapter.
 *
 * Unlike the regular annotations, these are anchored to a range of characters in the
 * text of a verse, since the simplified format replaces the verse's content array with
 * a single string.
 */
export const SimpleChapterWordSchema = ChapterWordSchema.omit({
    contentIndex: true,
}).meta({
    id: 'SimpleChapterWord',
    description:
        "Defines the schema for a word-level annotation in a simplified chapter. The annotation is anchored to a range of characters in the verse's text.",
});

export type SimpleChapterWord = z.infer<typeof SimpleChapterWordSchema>;

/**
 * Defines a Zod schema for the word-level annotations for a book chapter, using the
 * simplified format.
 * Maps a verse number to the list of annotated words in the verse, in order.
 */
export const SimpleTranslationBookChapterWordsSchema = z
    .record(z.string(), z.array(z.lazy(() => SimpleChapterWordSchema)))
    .meta({
        id: 'SimpleTranslationBookChapterWords',
        description:
            'Defines the schema for the word-level annotations for a book chapter, using the simplified format. Maps a verse number to the list of annotated words in the verse, in order.',
    });

export type SimpleTranslationBookChapterWords = z.infer<
    typeof SimpleTranslationBookChapterWordsSchema
>;

/*
 * Author texts
 *
 * Texts that aren't aligned to the Bible's books and chapters (sermons, talks, essays, series),
 * grouped by the author that owns them. See openspec/changes/add-author-texts.
 */

/**
 * Defines a Zod schema for an author of texts.
 * Maps to an entry in the /api/available_authors.json endpoint.
 */
export const AuthorSchema = z
    .object({
        id: z.string().meta({
            description:
                'The ID of the author. Matches `^[a-z0-9][a-z0-9_-]*$`.',
        }),
        name: z.string().meta({
            description: 'The name of the author.',
        }),
        website: z.string().optional().meta({
            description: "The author's website. Omitted if there is none.",
        }),
        description: z.string().optional().meta({
            description:
                'A short description of the author. Omitted if there is none.',
        }),
        imageUrl: z.string().optional().meta({
            description:
                'The URL of an image of the author. Omitted if there is none.',
        }),
        numberOfTexts: z.number().meta({
            description:
                'The number of texts that the author owns. Texts that only credit the author are not counted.',
        }),
        listOfTextsApiLink: z.string().meta({
            description:
                "The API link to the author's list of texts (`/api/t/{author}/texts.json`).",
        }),
    })
    .meta({
        id: 'Author',
        description:
            'Defines the schema for an author of texts. An author can own texts, be credited in texts that other authors own, or both.',
    });

export type Author = z.infer<typeof AuthorSchema>;

/**
 * Defines a Zod schema for an author that is credited in a text.
 */
export const AuthorCreditSchema = z
    .object({
        id: z.string().meta({
            description:
                'The ID of the credited author. Matches an author in `/api/available_authors.json`.',
        }),
        name: z.string().meta({
            description: 'The name of the credited author.',
        }),
        role: z.string().optional().meta({
            description:
                'The role of the author, for example `speaker`, `author`, `translator`, `interpreter` or `editor`. Free text: clients should accept roles they do not know. Omitted if no role was given.',
        }),
    })
    .meta({
        id: 'AuthorCredit',
        description: 'Defines the schema for an author that is credited.',
    });

export type AuthorCredit = z.infer<typeof AuthorCreditSchema>;

/**
 * Defines a Zod schema for the place that a text was produced.
 */
export const AuthorTextLocationSchema = z
    .object({
        name: z.string().meta({
            description:
                'The name of the place, for example `Grace Community Church`.',
        }),
        locality: z.string().optional().meta({
            description: 'The city or town.',
        }),
        region: z.string().optional().meta({
            description: 'The state, province or region.',
        }),
        country: z.string().optional().meta({
            description: 'The ISO 3166-1 alpha-2 country code, e.g. `US`.',
        }),
        latitude: z.number().optional().meta({
            description: 'The latitude in WGS 84 decimal degrees.',
        }),
        longitude: z.number().optional().meta({
            description: 'The longitude in WGS 84 decimal degrees.',
        }),
    })
    .meta({
        id: 'AuthorTextLocation',
        description:
            'Defines the schema for the place that a text was produced, such as where a sermon was preached.',
    });

export type AuthorTextLocation = z.infer<typeof AuthorTextLocationSchema>;

/**
 * Defines a Zod schema for the link from a translation to the text that it translates.
 */
export const AuthorTextTranslationOfSchema = z
    .object({
        authorId: z.string().meta({
            description: 'The ID of the author that owns the original text.',
        }),
        id: z.string().meta({
            description: 'The ID of the original text.',
        }),
        link: z.string().meta({
            description: 'The API link to the first part of the original text.',
        }),
    })
    .meta({
        id: 'AuthorTextTranslationOf',
        description:
            'Defines the schema for the link from a translated text to the original text that it translates.',
    });

export type AuthorTextTranslationOf = z.infer<
    typeof AuthorTextTranslationOfSchema
>;

/**
 * Defines a Zod schema for a translation of a text, as listed on the original text.
 */
export const AuthorTextTranslationSchema = z
    .object({
        authorId: z.string().meta({
            description: 'The ID of the author that owns the translation.',
        }),
        id: z.string().meta({
            description: 'The ID of the translated text.',
        }),
        title: z.string().meta({
            description: 'The title of the translated text.',
        }),
        language: z.string().meta({
            description:
                'The primary language of the translated text (ISO 639-3).',
        }),
        link: z.string().meta({
            description: 'The API link to the first part of the translation.',
        }),
    })
    .meta({
        id: 'AuthorTextTranslation',
        description:
            'Defines the schema for a translation of a text, as listed on the original text.',
    });

export type AuthorTextTranslation = z.infer<typeof AuthorTextTranslationSchema>;

/**
 * Defines a Zod schema for a part, as listed on its text.
 */
export const AuthorTextPartSummarySchema = z
    .object({
        number: z.number().meta({
            description: 'The number of the part, starting at 1.',
        }),
        title: z.string().optional().meta({
            description: 'The title of the part. Omitted if it has none.',
        }),
        hasText: z.boolean().meta({
            description:
                'Whether the part has text. False for an audio-only part, which has audio but no transcript yet.',
        }),
        link: z.string().meta({
            description: 'The API link to the part.',
        }),
    })
    .meta({
        id: 'AuthorTextPartSummary',
        description: 'Defines the schema for a part, as listed on its text.',
    });

export type AuthorTextPartSummary = z.infer<typeof AuthorTextPartSummarySchema>;

/**
 * Defines a Zod schema for the information about a text.
 */
export const AuthorTextInfoSchema = z
    .object({
        authorId: z.string().meta({
            description: 'The ID of the author that owns the text.',
        }),
        id: z.string().meta({
            description:
                'The ID of the text. Unique within its author. Matches `^[a-z0-9][a-z0-9_-]*$`.',
        }),
        title: z.string().meta({
            description: 'The title of the text.',
        }),
        description: z.string().optional().meta({
            description: 'A description of the text. Omitted if there is none.',
        }),
        language: z.string().meta({
            description:
                'The primary language of the text, as an ISO 639-3 code.',
        }),
        additionalLanguages: z.array(z.string()).meta({
            description:
                'The other languages that are used in the text (ISO 639-3), ordered by how much each is used. Never contains `language`. Empty when there are none.',
        }),
        textDirection: z.enum(['ltr', 'rtl']).meta({
            description:
                'The direction that the primary language is written in.',
        }),
        date: z.string().nullable().meta({
            description:
                'When the text was produced, as an ISO 8601 string at the precision that is known: `YYYY`, `YYYY-MM`, `YYYY-MM-DD`, or a date-time with a UTC offset. Null when unknown.',
        }),
        location: z
            .lazy(() => AuthorTextLocationSchema)
            .nullable()
            .meta({
                description: 'Where the text was produced. Null when unknown.',
            }),
        authors: z.array(z.lazy(() => AuthorCreditSchema)).meta({
            description:
                'The authors credited in any part of the text, each once, in order of first appearance.',
        }),
        translationOf: z
            .lazy(() => AuthorTextTranslationOfSchema)
            .nullable()
            .meta({
                description:
                    'The original text, when this text is a translation of it. Null for texts that are not translations.',
            }),
        translations: z.array(z.lazy(() => AuthorTextTranslationSchema)).meta({
            description:
                'The translations of this text, sorted by language, then author ID, then ID. Empty when there are none.',
        }),
        licenseUrl: z.string().meta({
            description: 'The URL of the license for the text.',
        }),
        licenseNotes: z.string().nullable().optional().meta({
            description: 'The API-added notes for the license.',
        }),
        licenseNotice: z.string().nullable().optional().meta({
            description:
                'The notice that should be displayed when displaying the text.',
        }),
        license: LicenseSchema.nullable().optional().meta({
            description: 'The structured license terms for the text, if known.',
        }),
        numberOfParts: z.number().meta({
            description:
                'The number of parts in the text. Parts are numbered from 1 to numberOfParts.',
        }),
        firstPartApiLink: z.string().meta({
            description: 'The API link to the first part.',
        }),
        lastPartApiLink: z.string().meta({
            description: 'The API link to the last part.',
        }),
    })
    .meta({
        id: 'AuthorTextInfo',
        description:
            'Defines the schema for the information about a text, without its list of parts.',
    });

export type AuthorTextInfo = z.infer<typeof AuthorTextInfoSchema>;

/**
 * Defines a Zod schema for a text, including its list of parts.
 */
export const AuthorTextSchema = AuthorTextInfoSchema.extend({
    parts: z.array(z.lazy(() => AuthorTextPartSummarySchema)).meta({
        description: 'The parts of the text, in order.',
    }),
}).meta({
    id: 'AuthorText',
    description:
        'Defines the schema for a text: one work, such as a sermon, talk, essay or series, made of one or more parts.',
});

export type AuthorText = z.infer<typeof AuthorTextSchema>;

/**
 * Defines a Zod schema for a text that credits an author but is owned by another author.
 */
export const AuthorTextSummarySchema = z
    .object({
        authorId: z.string().meta({
            description: 'The ID of the author that owns the text.',
        }),
        id: z.string().meta({
            description: 'The ID of the text.',
        }),
        title: z.string().meta({
            description: 'The title of the text.',
        }),
        date: z.string().nullable().meta({
            description: 'When the text was produced (ISO 8601), or null.',
        }),
        link: z.string().meta({
            description: 'The API link to the first part of the text.',
        }),
    })
    .meta({
        id: 'AuthorTextSummary',
        description:
            'Defines the schema for a short summary of a text that is owned by another author.',
    });

export type AuthorTextSummary = z.infer<typeof AuthorTextSummarySchema>;

/**
 * Defines a Zod schema for a paragraph of a text.
 */
export const AuthorTextParagraphSchema = z
    .object({
        type: z.literal('paragraph'),
        content: z
            .array(z.union([z.string(), z.lazy(() => InlineLineBreakSchema)]))
            .meta({
                description:
                    'The content of the paragraph: strings and line breaks. Render an unknown object that has a string `text` as that text, and ignore other unknown objects.',
            }),
    })
    .meta({
        id: 'AuthorTextParagraph',
        description: 'Defines the schema for a paragraph of a text.',
    });

export type AuthorTextParagraph = z.infer<typeof AuthorTextParagraphSchema>;

/**
 * Defines a Zod schema for a block of text content.
 * More block types will be added: clients must skip block types they do not know.
 */
export const AuthorTextContentSchema = z
    .discriminatedUnion('type', [AuthorTextParagraphSchema])
    .meta({
        id: 'AuthorTextContent',
        description:
            'Defines a block of text content. Only `paragraph` exists today. More block types will be added: skip any block whose `type` you do not know.',
    });

export type AuthorTextContent = z.infer<typeof AuthorTextContentSchema>;

/**
 * Defines a Zod schema for the audio links of a part.
 */
export const AuthorTextPartAudioLinksSchema = z
    .record(z.string(), z.string())
    .meta({
        id: 'AuthorTextPartAudioLinks',
        description:
            'Maps an audio ID (for example `original`) to the URL of that audio file for the part. Has the same shape as the audio links of a chapter.',
    });

export type AuthorTextPartAudioLinks = z.infer<
    typeof AuthorTextPartAudioLinksSchema
>;

/**
 * Defines a Zod schema for the audio timings links of a part.
 */
export const AuthorTextPartAudioTimingsLinksSchema = z
    .record(z.string(), z.string())
    .meta({
        id: 'AuthorTextPartAudioTimingsLinks',
        description:
            'Maps an audio ID to the API link of the word-level timings file for that audio of the part.',
    });

export type AuthorTextPartAudioTimingsLinks = z.infer<
    typeof AuthorTextPartAudioTimingsLinksSchema
>;

/**
 * Defines a Zod schema for the information about one audio of a part.
 */
export const AuthorTextPartAudioSchema = z
    .object({
        language: z.string().optional().meta({
            description:
                'The language spoken in the audio (ISO 639-3). Omitted if not given.',
        }),
        durationSeconds: z.number().optional().meta({
            description:
                'The length of the audio in seconds. Omitted if not known.',
        }),
        isTranscriptSource: z.boolean().optional().meta({
            description:
                "True for the recording that the part's text is a transcript of. At most one audio per part has it.",
        }),
    })
    .meta({
        id: 'AuthorTextPartAudio',
        description:
            'Defines the schema for information about one audio of a part.',
    });

export type AuthorTextPartAudio = z.infer<typeof AuthorTextPartAudioSchema>;

/**
 * Defines a Zod schema for the timing of a word in a part's audio.
 */
export const AuthorTextWordTimingSchema = z
    .object({
        block: z.number().meta({
            description: "The index of the block in the part's content.",
        }),
        item: z.number().meta({
            description:
                "The index of the item in that block's content. The item is a string (or an object with a string `text`).",
        }),
        start: z.number().meta({
            description:
                "The index of the word's first character in the item's text, in UTF-16 code units.",
        }),
        end: z.number().meta({
            description:
                "The index after the word's last character, in UTF-16 code units. text.slice(start, end) is the word.",
        }),
        startTime: z.number().meta({
            description:
                'When the word starts, in seconds from the start of the audio file.',
        }),
        endTime: z.number().meta({
            description:
                'When the word ends, in seconds from the start of the audio file.',
        }),
    })
    .meta({
        id: 'AuthorTextWordTiming',
        description:
            "Defines the schema for the timing of a word in a part's audio. The word is located by a range of characters in one item of the part's content.",
    });

export type AuthorTextWordTiming = z.infer<typeof AuthorTextWordTimingSchema>;

/**
 * Defines a Zod schema for a part of a text.
 * Maps to the /api/t/{author}/{id}/{partNumber}.json endpoint.
 */
export const AuthorTextPartSchema = z
    .object({
        authorId: z.string().meta({
            description: 'The ID of the author that owns the text.',
        }),
        textId: z.string().meta({
            description: 'The ID of the text.',
        }),
        number: z.number().meta({
            description: 'The number of the part, starting at 1.',
        }),
        title: z.string().optional().meta({
            description: 'The title of the part. Omitted if it has none.',
        }),
        text: z
            .lazy(() => AuthorTextInfoSchema)
            .meta({
                description:
                    'The information about the text that the part belongs to.',
            }),
        authors: z.array(z.lazy(() => AuthorCreditSchema)).meta({
            description: 'The authors credited in this part, in credit order.',
        }),
        date: z.string().nullable().meta({
            description:
                "When this part was produced (ISO 8601): the part's own date, or the text's. Null when unknown.",
        }),
        location: z
            .lazy(() => AuthorTextLocationSchema)
            .nullable()
            .meta({
                description:
                    "Where this part was produced: the part's own location, or the text's. Null when unknown.",
            }),
        hasText: z.boolean().meta({
            description:
                'Whether the part has text. False for an audio-only part, whose content is empty until a transcript is added.',
        }),
        content: z.array(z.lazy(() => AuthorTextContentSchema)).meta({
            description:
                'The content of the part, as blocks. Skip blocks whose type you do not know.',
        }),
        thisPartLink: z.string().meta({
            description: 'The API link to this part.',
        }),
        nextPartApiLink: z.string().nullable().meta({
            description:
                'The API link to the next part. Null on the last part.',
        }),
        previousPartApiLink: z.string().nullable().meta({
            description:
                'The API link to the previous part. Null on the first part.',
        }),
        thisPartAudioLinks: z
            .lazy(() => AuthorTextPartAudioLinksSchema)
            .meta({
                description:
                    'The audio files for this part, keyed by audio ID. Empty when there are none.',
            }),
        thisPartAudioTimings: z
            .lazy(() => AuthorTextPartAudioTimingsLinksSchema)
            .meta({
                description:
                    'The word-level timings files for this part, keyed by audio ID. Empty when there are none.',
            }),
        thisPartAudio: z
            .record(
                z.string(),
                z.lazy(() => AuthorTextPartAudioSchema)
            )
            .meta({
                description:
                    'Information about each audio of this part, keyed by audio ID.',
            }),
        nextPartAudioLinks: z
            .lazy(() => AuthorTextPartAudioLinksSchema)
            .nullable()
            .meta({
                description:
                    'The audio files for the next part. Null on the last part.',
            }),
        nextPartAudioTimings: z
            .lazy(() => AuthorTextPartAudioTimingsLinksSchema)
            .nullable()
            .meta({
                description:
                    'The timings files for the next part. Null on the last part.',
            }),
        previousPartAudioLinks: z
            .lazy(() => AuthorTextPartAudioLinksSchema)
            .nullable()
            .meta({
                description:
                    'The audio files for the previous part. Null on the first part.',
            }),
        previousPartAudioTimings: z
            .lazy(() => AuthorTextPartAudioTimingsLinksSchema)
            .nullable()
            .meta({
                description:
                    'The timings files for the previous part. Null on the first part.',
            }),
        translationOfPartLink: z.string().nullable().meta({
            description:
                'When the text is a translation, the API link to the part with the same number in the original. Null otherwise.',
        }),
        translationPartLinks: z.record(z.string(), z.string()).meta({
            description:
                'Maps `{authorId}/{id}` of each translation of the text to its part with the same number. Empty when there are none.',
        }),
    })
    .meta({
        id: 'AuthorTextPart',
        description:
            'Defines the schema for a part of a text. Maps to the /api/t/{author}/{id}/{partNumber}.json endpoint.',
    });

export type AuthorTextPart = z.infer<typeof AuthorTextPartSchema>;

/**
 * Defines a Zod schema for the word-level audio timings of a part.
 * Maps to the /api/t/{author}/{id}/{partNumber}.{audio}.audioTimings.json endpoint.
 */
export const AuthorTextPartAudioTimingsSchema = z
    .object({
        authorId: z.string().meta({
            description: 'The ID of the author that owns the text.',
        }),
        textId: z.string().meta({
            description: 'The ID of the text.',
        }),
        partNumber: z.number().meta({
            description: 'The number of the part.',
        }),
        audio: z.string().meta({
            description: 'The ID of the audio that the timings are for.',
        }),
        audioLink: z.string().meta({
            description: 'The URL of the audio file that the timings are for.',
        }),
        thisPartLink: z.string().meta({
            description: 'The API link to the part.',
        }),
        nextPartLink: z.string().nullable().meta({
            description:
                'The API link to the next part. Null on the last part.',
        }),
        previousPartLink: z.string().nullable().meta({
            description:
                'The API link to the previous part. Null on the first part.',
        }),
        thisPartAudioTimingsLink: z.string().meta({
            description: 'The API link to this timings file.',
        }),
        words: z.array(z.lazy(() => AuthorTextWordTimingSchema)).meta({
            description:
                'The timed words, in the order they appear in the text. Ranges do not overlap and startTime never decreases. Words can be left untimed.',
        }),
        blocks: z.array(z.number().nullable()).meta({
            description:
                "The startTime of the first timed word in each block of the part's content, or null if none of its words are timed. Has one entry per block.",
        }),
    })
    .meta({
        id: 'AuthorTextPartAudioTimings',
        description:
            'Defines the schema for the word-level audio timings of a part, for one audio. Maps to the /api/t/{author}/{id}/{partNumber}.{audio}.audioTimings.json endpoint.',
    });

export type AuthorTextPartAudioTimings = z.infer<
    typeof AuthorTextPartAudioTimingsSchema
>;

/**
 * The list of available authors.
 * Maps to the /api/available_authors.json endpoint.
 */
export const ApiAvailableAuthorsSchema = z
    .object({
        authors: z.array(z.lazy(() => AuthorSchema)).meta({
            description:
                'The authors that own a text or are credited in one, sorted by ID.',
        }),
    })
    .meta({
        id: 'ApiAvailableAuthors',
        description:
            'The list of available authors. Maps to the /api/available_authors.json endpoint.',
    });

export type ApiAvailableAuthors = z.infer<typeof ApiAvailableAuthorsSchema>;

/**
 * The texts of an author.
 * Maps to the /api/t/{author}/texts.json endpoint.
 */
export const ApiAuthorTextsSchema = z
    .object({
        author: z
            .lazy(() => AuthorSchema)
            .meta({
                description: 'The author.',
            }),
        texts: z.array(z.lazy(() => AuthorTextSchema)).meta({
            description:
                'The texts that the author owns, newest first. Texts without a date come last, sorted by ID.',
        }),
        contributions: z.array(z.lazy(() => AuthorTextSummarySchema)).meta({
            description:
                'The texts owned by other authors that credit this author, newest first.',
        }),
    })
    .meta({
        id: 'ApiAuthorTexts',
        description:
            'The texts of an author. Maps to the /api/t/{author}/texts.json endpoint.',
    });

export type ApiAuthorTexts = z.infer<typeof ApiAuthorTextsSchema>;
