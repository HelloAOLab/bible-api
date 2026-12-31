# Translations, Books, & Chapters

Endpoints for browsing translations, listing their books, and fetching chapter content. You can also search the translations and read chapters from them on the [Explore translations](../../explore.md) page.

Chapter content, complete-translation downloads, and word-level annotations are each available in two formats:

-   [**Standard format**](./standard.md) - the original, structured format. Verse content is a list of pieces (plain text, formatted text, footnote references, etc.) that you assemble yourself.
-   [**Simplified format**](./simplified.md) - a flattened format where the content of each verse is a single string, with footnotes, poetry, and other markup expressed as offsets into that string.

Use whichever format best fits how you plan to render or process the text.

## Available Translations

`GET https://bible.helloao.org/api/available_translations.json`

Gets the list of available translations in the API.

### Code Example

::: code-tabs#lang

@tab JavaScript

```ts:no-line-numbers title="fetch-translations.js"
fetch(`https://bible.helloao.org/api/available_translations.json`)
    .then(request => request.json())
    .then(availableTranslations => {
        console.log('The API has the following translations:', availableTranslations);
    });
```

@tab cURL

```bash:no-line-numbers
curl https://bible.helloao.org/api/available_translations.json
```

:::

### Structure

```typescript:no-line-numbers title="available-translations.ts"
export interface AvailableTranslations {
    /**
     * The list of translations.
     */
    translations: Translation[];
}

interface Translation {
    /**
     * The ID of the translation.
     */
    id: string;

    /**
     * The name of the translation.
     * This is usually the name of the translation in the translation's language.
     */
    name: string;

    /**
     * The English name of the translation.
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
     * The API-added notes for the license.
     * Null or undefined if there are no notes.
     */
    licenseNotes?: string | null;

    /**
     * The notice that should be displayed when displaying content from the translation.
     * Null or undefined if the translation doesn't have a notice.
     */
    licenseNotice?: string | null;

    /**
     * The structured license terms that were detected for the translation.
     * Null or undefined if the terms could not be determined.
     * In that case, check the page at licenseUrl for the terms.
     */
    license?: License | null;

    /**
     * The short name for the translation.
     */
    shortName: string;

    /**
     * The ISO 639  3-letter language tag that the translation is primarily in.
     */
    language: string;

    /**
     * Gets the name of the language that the translation is in.
     * Null or undefined if the name of the language is not known.
     */
    languageName?: string;

    /**
     * Gets the name of the language in English.
     * Null or undefined if the language doesn't have an english name.
     */
    languageEnglishName?: string;

    /**
     * The direction that the language is written in.
     * "ltr" indicates that the text is written from the left side of the page to the right.
     * "rtl" indicates that the text is written from the right side of the page to the left.
     */
    textDirection: 'ltr' | 'rtl';

    /**
     * The SHA-256 hash (lowercase hex) of the translation and everything in it.
     * Changes whenever any of its content changes, so it can be used to check whether a downloaded copy is up to date.
     * Files about a part of the translation (single chapters) don't have it, so that they only change when their own content does.
     */
    sha256?: string;

    /**
     * The available list of formats.
     */
    availableFormats: ('json' | 'usfm')[];

    /**
     * The API link for the list of available books for this translation.
     */
    listOfBooksApiLink: string;

    /**
     * The number of books that are contained in this translation.
     *
     * Complete translations should have the same number of books as the Bible (66).
     */
    numberOfBooks: number;

    /**
     * The total number of chapters that are contained in this translation.
     *
     * Complete translations should have the same number of chapters as the Bible (1,189).
     */
    totalNumberOfChapters: number;

    /**
     * The total number of verses that are contained in this translation.
     *
     * Complete translations should have the same number of verses as the Bible (around 31,102 - some translations exclude verses based on the aparent likelyhood of existing in the original source texts).
     */
    totalNumberOfVerses: number;

    /**
     * The total number of apocryphal books that are contained in this translation.
     * Omitted if the translation does not include apocrypha.
     */
    numberOfApocryphalBooks?: number;

    /**
     * The total number of apocryphal chapters that are contained in this translation.
     * Omitted if the translation does not include apocrypha.
     */
    totalNumberOfApocryphalChapters?: number;

    /**
     * the total number of apocryphal verses that are contained in this translation.
     * Omitted if the translation does not include apocrypha.
     */
    totalNumberOfApocryphalVerses?: number;
}

/**
 * Defines the structured license terms that were detected for a translation.
 */
interface License {
    /**
     * Whether attribution to the original source is required when using the translation.
     */
    attribution: 'required' | 'not-required';

    /**
     * Whether commercial use of the translation is allowed.
     */
    commercialUse: 'allowed' | 'not-allowed';

    /**
     * Whether creating and distributing derivative works of the translation is allowed.
     */
    derivatives: 'allowed' | 'not-allowed';

    /**
     * Whether derivative works must be distributed under the same license (i.e. a "share-alike" requirement).
     */
    copyleft: boolean;

    /**
     * Whether the translation has been dedicated to the public domain.
     */
    publicDomain: boolean;
}
```

### Licenses

Each translation is published under its own license, so check a translation's terms before you use it.

-   `licenseUrl` always links to the full license terms.
-   `licenseNotice`, when present, is the copyright or attribution notice to display alongside content from the translation.
-   `licenseNotes` contains notes added by the API, such as changes that were made to the source text.
-   `license`, when present, summarizes the terms in a form your code can check. For example, you can filter the list down to translations that allow commercial use:

```ts:no-line-numbers title="commercial-translations.js"
fetch(`https://bible.helloao.org/api/available_translations.json`)
    .then(request => request.json())
    .then(({ translations }) => {
        const commercial = translations.filter(
            t => t.license?.commercialUse === 'allowed'
        );
        console.log('Translations that allow commercial use:', commercial);
    });
```

`license` is only set when the terms could be detected automatically. Translations without it may still allow your use, so read the page at `licenseUrl` for those.

### Example

```json:no-line-numbers title="/api/available_translations.json"
{
    "translations": [
        {
            "id": "BSB",
            "name": "Berean Standard Bible",
            "website": "https://berean.bible/",
            "licenseUrl": "https://berean.bible/",
            "shortName": "BSB",
            "englishName": "Berean Standard Bible",
            "language": "eng",
            "textDirection": "ltr",
            "availableFormats": [
                "json"
            ],
            "listOfBooksApiLink": "/api/BSB/books.json",
            "numberOfBooks": 66,
            "totalNumberOfChapters": 1189,
            "totalNumberOfVerses": 31086,
            "languageName": "English",
            "languageEnglishName": "English"
        }
    ]
}
```

## List Books in a Translation

`GET https://bible.helloao.org/api/{translation}/books.json`

Gets the list of books that are available for the given translation.

-   `translation` is the ID of the translation (e.g. `BSB`).

### Code Example

::: code-tabs#lang

@tab JavaScript

```ts:no-line-numbers title="fetch-books.js"
const translation = 'BSB';

// Get the list of books for the BSB translation
fetch(`https://bible.helloao.org/api/${translation}/books.json`)
    .then(request => request.json())
    .then(books => {
        console.log('The BSB has the following books:', books);
    });
```

@tab cURL

```bash:no-line-numbers
curl https://bible.helloao.org/api/BSB/books.json
```

:::

### Structure

```typescript:no-line-numbers title="books.ts"
export interface TranslationBooks {
    /**
     * The translation information for the books.
     */
    translation: Translation;

    /**
     * The list of books that are available for the translation.
     */
    books: TranslationBook[];
}

interface TranslationBook {
    /**
     * The ID of the book.
     */
    id: string;

    /**
     * The name that the translation provided for the book.
     */
    name: string;

    /**
     * The common name for the book.
     */
    commonName: string;

    /**
     * The short name (abbreviation) that the translation provided for the book.
     * If not available, then one was not provided by the translation.
     */
    shortName?: string;

    /**
     * The title of the book.
     * This is usually a more descriptive version of the book name.
     * If not available, then one was not provided by the translation.
     */
    title: string | null;

    /**
     * The numerical order of the book in the translation.
     */
    order: number;

    /**
     * The number of chapters that the book contains.
     */
    numberOfChapters: number;

    /**
     * The number of the first chapter in the book.
     */
    firstChapterNumber: number;

    /**
     * The link to the first chapter of the book.
     */
    firstChapterApiLink: string;

    /**
     * The number of the last chapter in the book.
     */
    lastChapterNumber: number;

    /**
     * The link to the last chapter of the book.
     */
    lastChapterApiLink: string;

    /**
     * The number of verses that the book contains.
     */
    totalNumberOfVerses: number;

    /**
     * Whether the book is an apocryphal book.
     * Omitted if the translation is canonical.
     */
    isApocryphal?: boolean;

    /**
     * The SHA-256 hash (lowercase hex) of the book and everything in it.
     * Changes whenever any of its content changes, so it can be used to check whether a downloaded copy is up to date.
     * The files of single chapters don't have it, so that they only change when their own content does.
     */
    sha256?: string;
}
```

### Example

```json:no-line-numbers title="/api/BSB/books.json"
{
    "translation": {
        "id": "BSB",
        "name": "Berean Standard Bible",
        "website": "https://berean.bible/",
        "licenseUrl": "https://berean.bible/",
        "shortName": "BSB",
        "englishName": "Berean Standard Bible",
        "language": "eng",
        "textDirection": "ltr",
        "availableFormats": [
            "json"
        ],
        "listOfBooksApiLink": "/api/BSB/books.json",
        "numberOfBooks": 66,
        "totalNumberOfChapters": 1189,
        "totalNumberOfVerses": 31086,
        "languageName": "English",
        "languageEnglishName": "English"
    },
    "books": [
        {
            "id": "GEN",
            "name": "Genesis",
            "commonName": "Genesis",
            "shortName": "Gen",
            "title": "Genesis",
            "order": 1,
            "numberOfChapters": 50,
            "firstChapterNumber": 1,
            "firstChapterApiLink": "/api/BSB/GEN/1.json",
            "lastChapterNumber": 50,
            "lastChapterApiLink": "/api/BSB/GEN/50.json",
            "totalNumberOfVerses": 1533
        },
    ]
}
```
