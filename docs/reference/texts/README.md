---
description: 'Reference documentation for author texts in the Free Use Bible API: sermons, talks, and essays grouped by author, with dates, locations, translations, audio, and word-level audio timings.'
---

# Texts

Endpoints for texts that aren't aligned to the Bible's books and chapters, such as sermons, talks, and essays. Texts are grouped by the author that owns them. Each text has one or more numbered parts (for example, the days of a conference), and each part can have text, audio, or both.

-   A text can credit many authors (for example, a speaker and an interpreter), and each part can credit its own authors.
-   A text can have a date and a location, which each part can override.
-   A text has a primary language, and can list additional languages that are also used in it.
-   A translation of a text is its own text, often owned by another author, with a link back to the original.
-   A part's audio is linked like [chapter audio](./translations/standard.md), and can have word-level audio timings, so that apps can highlight each word as it is spoken.

## Available Authors

`GET https://bible.helloao.org/api/available_authors.json`

Gets the list of authors. Includes authors who own no texts but are credited in a text of another author.

### Code Example

::: code-tabs#lang

@tab JavaScript

```ts:no-line-numbers title="fetch-authors.js"
fetch(`https://bible.helloao.org/api/available_authors.json`)
    .then((request) => request.json())
    .then((availableAuthors) => {
        console.log('The API has the following authors:', availableAuthors.authors);
    });
```

@tab cURL

```bash:no-line-numbers
curl https://bible.helloao.org/api/available_authors.json
```

:::

### Structure

```typescript:no-line-numbers title="available-authors.ts"
export interface AvailableAuthors {
    /**
     * The list of authors, sorted by ID.
     */
    authors: Author[];
}

export interface Author {
    /**
     * The ID of the author. Lowercase letters, digits, "-" and "_".
     */
    id: string;

    /**
     * The name of the author.
     */
    name: string;

    /**
     * The website of the author.
     */
    website?: string;

    /**
     * A description of the author.
     */
    description?: string;

    /**
     * The URL of an image of the author.
     */
    imageUrl?: string;

    /**
     * The number of texts that the author owns.
     * Doesn't count the texts of other authors that credit this author.
     */
    numberOfTexts: number;

    /**
     * The API link to the author's texts. (e.g. "/api/t/gracechurch/texts.json")
     */
    listOfTextsApiLink: string;
}
```

## Texts of an Author

`GET https://bible.helloao.org/api/t/{author}/texts.json`

Gets the texts that an author owns, and the texts of other authors that credit them.

-   `author` is the ID of the author. (e.g. `gracechurch`)

### Code Example

::: code-tabs#lang

@tab JavaScript

```ts:no-line-numbers title="fetch-author-texts.js"
const author = 'gracechurch';

fetch(`https://bible.helloao.org/api/t/${author}/texts.json`)
    .then((request) => request.json())
    .then((authorTexts) => {
        console.log('The author has the following texts:', authorTexts.texts);
    });
```

@tab cURL

```bash:no-line-numbers
curl https://bible.helloao.org/api/t/gracechurch/texts.json
```

:::

### Structure

```typescript:no-line-numbers title="author-texts.ts"
export interface AuthorTexts {
    /**
     * The author.
     */
    author: Author;

    /**
     * The texts that the author owns, newest first.
     * Texts without a date come last, sorted by ID.
     */
    texts: AuthorText[];

    /**
     * The texts of other authors that credit this author.
     */
    contributions: AuthorTextSummary[];
}

export interface AuthorText extends AuthorTextInfo {
    /**
     * The parts of the text, in order.
     */
    parts: {
        /**
         * The number of the part, starting at 1.
         */
        number: number;

        /**
         * The title of the part.
         */
        title?: string;

        /**
         * Whether the part has text. False for parts that only have audio.
         */
        hasText: boolean;

        /**
         * The API link to the part. (e.g. "/api/t/gracechurch/easter-2024/1.json")
         */
        link: string;
    }[];
}

export interface AuthorTextInfo {
    /**
     * The ID of the author that owns the text.
     */
    authorId: string;

    /**
     * The ID of the text, unique within its author.
     */
    id: string;

    /**
     * The title of the text.
     */
    title: string;

    /**
     * A description of the text.
     */
    description?: string;

    /**
     * The ISO 639-3 code of the primary language of the text. (e.g. "eng")
     */
    language: string;

    /**
     * The ISO 639-3 codes of the other languages that are used in the text.
     * Empty if only the primary language is used.
     */
    additionalLanguages: string[];

    /**
     * The direction that the text is written in.
     */
    textDirection: 'ltr' | 'rtl';

    /**
     * When the text was produced, in ISO 8601 format:
     * a year ("2024"), a month ("2024-03"), a day ("2024-03-31"),
     * or a date and time with a UTC offset ("2024-03-31T10:30:00-05:00").
     * Null if it isn't known.
     */
    date: string | null;

    /**
     * Where the text was produced. Null if it isn't known.
     */
    location: AuthorTextLocation | null;

    /**
     * The authors that are credited for the text.
     */
    authors: AuthorCredit[];

    /**
     * The original text, if this text is a translation. Null otherwise.
     */
    translationOf: {
        authorId: string;
        id: string;

        /**
         * The API link to the first part of the original.
         */
        link: string;
    } | null;

    /**
     * The translations of this text.
     */
    translations: {
        authorId: string;
        id: string;
        title: string;

        /**
         * The ISO 639-3 code of the primary language of the translation.
         */
        language: string;

        /**
         * The API link to the first part of the translation.
         */
        link: string;
    }[];

    /**
     * The URL of the license of the text.
     */
    licenseUrl: string;

    /**
     * Notes about the license.
     */
    licenseNotes?: string;

    /**
     * The notice that has to be shown with the text, if any.
     */
    licenseNotice?: string;

    /**
     * The number of parts that the text has.
     */
    numberOfParts: number;

    /**
     * The API link to the first part.
     */
    firstPartApiLink: string;

    /**
     * The API link to the last part.
     */
    lastPartApiLink: string;
}

export interface AuthorTextLocation {
    /**
     * The name of the place. (e.g. "Grace Community Church")
     */
    name: string;

    /**
     * The city or town.
     */
    locality?: string;

    /**
     * The state, province, or region.
     */
    region?: string;

    /**
     * The ISO 3166-1 alpha-2 code of the country. (e.g. "US")
     */
    country?: string;

    /**
     * The latitude, in WGS 84 decimal degrees.
     */
    latitude?: number;

    /**
     * The longitude, in WGS 84 decimal degrees.
     */
    longitude?: number;
}

export interface AuthorCredit {
    /**
     * The ID of the credited author.
     */
    id: string;

    /**
     * The name of the credited author.
     */
    name: string;

    /**
     * The role of the author. (e.g. "speaker", "interpreter", "translator")
     */
    role?: string;
}

export interface AuthorTextSummary {
    authorId: string;
    id: string;
    title: string;
    date: string | null;

    /**
     * The API link to the first part of the text.
     */
    link: string;
}
```

## Text Part

`GET https://bible.helloao.org/api/t/{author}/{text}/{partNumber}.json`

Gets a part of a text: its content, authors, date, location, audio, and links to the next and previous parts.

-   `author` is the ID of the author that owns the text. (e.g. `gracechurch`)
-   `text` is the ID of the text. (e.g. `easter-2024`)
-   `partNumber` is the number of the part, starting at 1.

### Code Example

::: code-tabs#lang

@tab JavaScript

```ts:no-line-numbers title="fetch-text-part.js"
const author = 'gracechurch';
const text = 'easter-2024';
const partNumber = 1;

fetch(`https://bible.helloao.org/api/t/${author}/${text}/${partNumber}.json`)
    .then((request) => request.json())
    .then((part) => {
        console.log('The part has the following content:', part.content);
    });
```

@tab cURL

```bash:no-line-numbers
curl https://bible.helloao.org/api/t/gracechurch/easter-2024/1.json
```

:::

### Content

The content of a part is a list of blocks. Today, every block is a paragraph, whose content is strings and line breaks (`{ "lineBreak": true }`). More block types and formatting will be added later, so:

-   Skip any block whose `type` you don't know.
-   Render an unknown object in a paragraph that has a string `text` as that text, and ignore other unknown objects.
-   Ignore fields that you don't know.

Parts that only have audio have `hasText: false` and an empty `content`.

### Structure

```typescript:no-line-numbers title="text-part.ts"
export interface AuthorTextPart {
    /**
     * The ID of the author that owns the text.
     */
    authorId: string;

    /**
     * The ID of the text.
     */
    textId: string;

    /**
     * The number of the part, starting at 1.
     */
    number: number;

    /**
     * The title of the part.
     */
    title?: string;

    /**
     * The information about the text that the part belongs to.
     */
    text: AuthorTextInfo;

    /**
     * The authors that are credited for the part. Defaults to the authors of the text.
     */
    authors: AuthorCredit[];

    /**
     * When the part was produced. Defaults to the date of the text.
     */
    date: string | null;

    /**
     * Where the part was produced. Defaults to the location of the text.
     */
    location: AuthorTextLocation | null;

    /**
     * Whether the part has text. False for parts that only have audio.
     */
    hasText: boolean;

    /**
     * The content of the part. Empty if the part has no text.
     */
    content: AuthorTextContent[];

    /**
     * The API link to this part.
     */
    thisPartLink: string;

    /**
     * The API link to the next part. Null if this is the last part.
     */
    nextPartApiLink: string | null;

    /**
     * The API link to the previous part. Null if this is the first part.
     */
    previousPartApiLink: string | null;

    /**
     * Maps an audio ID (e.g. "original") to the URL of the audio file for this part.
     */
    thisPartAudioLinks: { [audio: string]: string };

    /**
     * Maps an audio ID to the API link of the word-level timings for that audio.
     * Only includes audio that has timings.
     */
    thisPartAudioTimings: { [audio: string]: string };

    /**
     * Maps an audio ID to more information about the audio.
     */
    thisPartAudio: {
        [audio: string]: {
            /**
             * The ISO 639-3 code of the language that is spoken in the audio.
             */
            language?: string;

            /**
             * The length of the audio, in seconds.
             */
            durationSeconds?: number;

            /**
             * Whether the text of the part was transcribed from this audio.
             */
            isTranscriptSource?: boolean;
        };
    };

    /**
     * The audio links of the next part. Null if this is the last part.
     */
    nextPartAudioLinks: { [audio: string]: string } | null;

    /**
     * The audio links of the previous part. Null if this is the first part.
     */
    previousPartAudioLinks: { [audio: string]: string } | null;

    /**
     * The audio timings links of the next part. Null if this is the last part.
     */
    nextPartAudioTimings: { [audio: string]: string } | null;

    /**
     * The audio timings links of the previous part. Null if this is the first part.
     */
    previousPartAudioTimings: { [audio: string]: string } | null;

    /**
     * The API link to the same part of the original, if the text is a translation. Null otherwise.
     */
    translationOfPartLink: string | null;

    /**
     * Maps "{authorId}/{textId}" of each translation to the API link of the same part of that translation.
     */
    translationPartLinks: { [translation: string]: string };
}

export type AuthorTextContent = AuthorTextParagraph;

export interface AuthorTextParagraph {
    type: 'paragraph';

    /**
     * The content of the paragraph.
     */
    content: (string | { lineBreak: true })[];
}
```

### Example

```json:no-line-numbers title="/api/t/gracechurch/easter-2024/1.json"
{
    "authorId": "gracechurch",
    "textId": "easter-2024",
    "number": 1,
    "text": {
        "authorId": "gracechurch",
        "id": "easter-2024",
        "title": "Easter",
        "language": "eng",
        "additionalLanguages": [
            "spa"
        ],
        "textDirection": "ltr",
        "date": "2024-03-31T10:30:00-05:00",
        "location": {
            "name": "Grace Community Church",
            "locality": "Dallas",
            "region": "TX",
            "country": "US",
            "latitude": 32.7767,
            "longitude": -96.797
        },
        "authors": [
            {
                "id": "jsmith",
                "name": "John Smith",
                "role": "speaker"
            },
            {
                "id": "jdoe",
                "name": "Jane Doe",
                "role": "interpreter"
            }
        ],
        "translationOf": null,
        "translations": [
            {
                "authorId": "traducciones",
                "id": "pascua-2024",
                "title": "Pascua",
                "language": "spa",
                "link": "/api/t/traducciones/pascua-2024/1.json"
            }
        ],
        "licenseUrl": "https://example.com/license",
        "numberOfParts": 2,
        "firstPartApiLink": "/api/t/gracechurch/easter-2024/1.json",
        "lastPartApiLink": "/api/t/gracechurch/easter-2024/2.json",
        "description": "An Easter sermon."
    },
    "authors": [
        {
            "id": "jsmith",
            "name": "John Smith",
            "role": "speaker"
        },
        {
            "id": "jdoe",
            "name": "Jane Doe",
            "role": "interpreter"
        }
    ],
    "date": "2024-03-31T10:30:00-05:00",
    "location": {
        "name": "Grace Community Church",
        "locality": "Dallas",
        "region": "TX",
        "country": "US",
        "latitude": 32.7767,
        "longitude": -96.797
    },
    "hasText": true,
    "content": [
        {
            "type": "paragraph",
            "content": [
                "Grace to you.",
                {
                    "lineBreak": true
                },
                "And peace."
            ]
        },
        {
            "type": "paragraph",
            "content": [
                "Let us pray."
            ]
        }
    ],
    "thisPartLink": "/api/t/gracechurch/easter-2024/1.json",
    "nextPartApiLink": "/api/t/gracechurch/easter-2024/2.json",
    "previousPartApiLink": null,
    "thisPartAudioLinks": {
        "original": "https://audio.bible.helloao.org/api/t/gracechurch/easter-2024/1/audio/original.mp3"
    },
    "thisPartAudioTimings": {
        "original": "/api/t/gracechurch/easter-2024/1.original.audioTimings.json"
    },
    "thisPartAudio": {
        "original": {
            "durationSeconds": 2.5,
            "isTranscriptSource": true
        }
    },
    "nextPartAudioLinks": {
        "original": "https://audio.bible.helloao.org/api/t/gracechurch/easter-2024/2/audio/original.mp3"
    },
    "nextPartAudioTimings": {},
    "previousPartAudioLinks": null,
    "previousPartAudioTimings": null,
    "translationOfPartLink": null,
    "translationPartLinks": {
        "traducciones/pascua-2024": "/api/t/traducciones/pascua-2024/1.json"
    },
    "title": "Sermon"
}
```

## Text Part Audio Timings

`GET https://bible.helloao.org/api/t/{author}/{text}/{partNumber}.{audio}.audioTimings.json`

Gets the word-level audio timings for a part, for one audio. The audio that has timings are the keys of the part's `thisPartAudioTimings`.

-   `author` is the ID of the author that owns the text. (e.g. `gracechurch`)
-   `text` is the ID of the text. (e.g. `easter-2024`)
-   `partNumber` is the number of the part, starting at 1.
-   `audio` is the ID of the audio. (e.g. `original`)

Each timed word points at a range of characters in the part's content: `block` is the index of the block in `content`, `item` is the index of the string in that block's `content`, and `start` and `end` are the range of the word in that string. Ranges are in UTF-16 code units, which is how JavaScript, Java, Kotlin, and C# index strings (in Swift, use `string.utf16`). Words are in the order they appear in the text, and some words may be untimed.

`blocks` has the time that each block starts, which is useful for scrolling to the paragraph that is being read.

### Code Example

::: code-tabs#lang

@tab JavaScript

```ts:no-line-numbers title="highlight-current-word.js"
const base = 'https://bible.helloao.org';
const part = await fetch(`${base}/api/t/gracechurch/easter-2024/1.json`).then((r) => r.json());
const timings = await fetch(`${base}${part.thisPartAudioTimings.original}`).then((r) => r.json());

const audio = new Audio(part.thisPartAudioLinks.original);
audio.addEventListener('timeupdate', () => {
    const word = timings.words.find(
        (w) => w.startTime <= audio.currentTime && audio.currentTime < w.endTime
    );
    if (word) {
        const text = part.content[word.block].content[word.item];
        console.log('Now playing:', text.slice(word.start, word.end));
    }
});
audio.play();
```

@tab cURL

```bash:no-line-numbers
curl https://bible.helloao.org/api/t/gracechurch/easter-2024/1.original.audioTimings.json
```

:::

### Structure

```typescript:no-line-numbers title="text-part-audio-timings.ts"
export interface AuthorTextPartAudioTimings {
    authorId: string;
    textId: string;
    partNumber: number;

    /**
     * The ID of the audio that the timings are for.
     */
    audio: string;

    /**
     * The URL of the audio file.
     */
    audioLink: string;

    /**
     * The API link to the part that the timings are for.
     */
    thisPartLink: string;

    /**
     * The API link to the next part. Null if this is the last part.
     */
    nextPartLink: string | null;

    /**
     * The API link to the previous part. Null if this is the first part.
     */
    previousPartLink: string | null;

    /**
     * The API link to these timings.
     */
    thisPartAudioTimingsLink: string;

    /**
     * The timed words, in the order they appear in the text.
     * Ranges don't overlap, and startTime never decreases.
     */
    words: AuthorTextWordTiming[];

    /**
     * The startTime of the first timed word in each block of the part's content,
     * or null if none of the block's words are timed. Has one entry per block.
     */
    blocks: (number | null)[];
}

export interface AuthorTextWordTiming {
    /**
     * The index of the block in the part's content.
     */
    block: number;

    /**
     * The index of the item in the block's content.
     */
    item: number;

    /**
     * The start of the word in the item, in UTF-16 code units.
     */
    start: number;

    /**
     * The end of the word in the item (exclusive), in UTF-16 code units.
     */
    end: number;

    /**
     * When the word starts, in seconds from the start of the audio file.
     */
    startTime: number;

    /**
     * When the word ends, in seconds from the start of the audio file.
     */
    endTime: number;
}
```

### Example

```json:no-line-numbers title="/api/t/gracechurch/easter-2024/1.original.audioTimings.json (first 3 words)"
{
    "authorId": "gracechurch",
    "textId": "easter-2024",
    "partNumber": 1,
    "audio": "original",
    "audioLink": "https://audio.bible.helloao.org/api/t/gracechurch/easter-2024/1/audio/original.mp3",
    "thisPartLink": "/api/t/gracechurch/easter-2024/1.json",
    "nextPartLink": "/api/t/gracechurch/easter-2024/2.json",
    "previousPartLink": null,
    "thisPartAudioTimingsLink": "/api/t/gracechurch/easter-2024/1.original.audioTimings.json",
    "words": [
        {
            "block": 0,
            "item": 0,
            "start": 0,
            "end": 5,
            "startTime": 0.12,
            "endTime": 0.48
        },
        {
            "block": 0,
            "item": 0,
            "start": 6,
            "end": 8,
            "startTime": 0.48,
            "endTime": 0.6
        },
        {
            "block": 0,
            "item": 0,
            "start": 9,
            "end": 12,
            "startTime": 0.6,
            "endTime": 0.95
        }
    ],
    "blocks": [
        0.12,
        2
    ]
}
```
