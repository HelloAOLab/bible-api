import type { ZodType } from 'zod';
import {
    COLLECTION_NAMES,
    COLLECTIONS,
    type Schema,
} from '../imports/parse-dataset.js';
import {
    apocryphaBooks,
    bookChapterCountMap,
} from '@helloao/tools/generation/book-order.js';
import {
    LicenseSchema,
    type License,
} from '@helloao/tools/generation/common-types.js';
import { AuthorTextSourceSchema } from '@helloao/tools/generation/texts.js';
import {
    COMMON_LICENSES,
    CommentaryMetadataSchema,
    DatasetMetadataSchema,
    TranslationMetadataSchema,
} from '../imports/metadata-schema.js';
import { AUTHOR_PATH, TEXT_METADATA } from '../imports/text-paths.js';
import { LIMITS, UPLOAD_LIFETIME_DAYS } from '../limits.js';
import { toCompactJson } from './tool.js';

// What agents need to know to get a translation right on the first try. They can read these as MCP resources, or with the
// get_guide tool, because many clients don't show resources to the agent.

export interface Guide {
    readonly title: string;
    readonly description: string;
    readonly mimeType: 'text/markdown' | 'application/json';
    readonly text: () => string;
}

const MB = 1024 * 1024;

const SOURCE_FORMATS = `# Source formats

A revision of a translation has:

- \`metadata.json\`, at the top level. The guide "metadata-schema" has its schema.
- The text. The file extension decides how a file is read:

| Extension | Format |
| --- | --- |
| \`.usfm\` | USFM, usually one file for each book. The easiest to write by hand |
| \`.usx\` | USX (XML), usually one file for each book |
| \`.codex\`, \`.json\` | Codex notebooks |

USFM and USX give the same result: USFM is converted to USX first. So upload the files that the user has, and don't convert them yourself.

Other files are stored with the sources, but not used. SFM files are USFM, so rename them to \`.usfm\`.

Files have to be UTF-8. One file can have at most ${LIMITS.file_size / MB} MB, and a revision ${LIMITS.file_count} files. A translation can also have audio (see the guide "audio").

## A USFM file

\`\`\`
\\id GEN The name of the translation
\\h Genesis
\\toc1 The Book of Genesis
\\mt1 Genesis
\\c 1
\\s1 The Creation
\\p
\\v 1 In the beginning God created the heavens and the earth.
\\v 2 Now the earth was formless and void.
\\q1
\\v 3 Lines of poetry start with \\\\q1 or \\\\q2.
\\f + \\fr 1:3 \\ft A footnote.\\f*
\`\`\`

- \`\\id\` comes first, with the book's ID (see the guide "book-ids").
- \`\\h\` is the name of the book in the language of the translation. It's required.
- \`\\c\` starts a chapter and \`\\v\` a verse. A paragraph marker such as \`\\p\` comes before the first verse.
- Words of Jesus are \`\\wj …\\wj*\`.
- Section headings (\`\\s1\`), titles of psalms (\`\\d\`), footnotes (\`\\f\`) and Strong's numbers (\`\\w word|strong="H7225"\\w*\`) are published too. The API has no place for introductions, cross references (\`\\x\`, \`\\r\`), titles of parts (\`\\ms\`), names of speakers (\`\\sp\`) and pictures, so they are left out. That isn't an error: leave them in the files.

Never change the wording of the text to make a problem go away. If something is missing or looks wrong, tell the user.

## What the check finds

Errors stop a revision from being published. Common ones are a missing or invalid \`metadata.json\`, an unknown book ID, a book without a name, the same book or chapter twice, and a book without verses.
Warnings don't stop it. They say what may be wrong, such as missing chapters or verses. Some translations leave out verses on purpose, so ask the user.
`;

const AUDIO = `# Audio

This is about translations, and it's the same for commentaries. For authors, see the guide "texts".

A translation can have recordings of its chapters by any number of readers, and timings that say when each verse starts. They are files of a revision, like the text:

| Path | What it is |
| --- | --- |
| \`audio/{reader}/{book}/{chapter}.mp3\` | The recording of a chapter, such as \`audio/hays/GEN/1.mp3\` |
| \`audio/{reader}/{book}/{chapter}.audioTimings.json\` | Its timings |
| \`audio/{any name}.json\` | The timings of many chapters |

- \`{reader}\` is an ID with small letters, digits, \`-\` and \`_\`, such as \`hays\`. Apps show it to people and remember it, so don't change it later. Ask the user what to call a new reader.
- \`{book}\` is a book ID (see the guide "book-ids"). \`{chapter}\` has no zeros in front.
- Recordings have to be MP3, with at most ${LIMITS.audio_file_size / MB} MB each. A revision can have ${LIMITS.audio_file_count} files with audio and ${LIMITS.audio_size / MB / 1024} GB of them. Don't convert or cut recordings without asking the user.
- Only chapters that are in the translation can have audio. Not all of them need it.

## Add audio to a translation

1. create_revision with \`fromVersion\`, so that the text and the other audio stay.
2. Add the recordings: get_upload_urls if you can send files, or import_revision_from_url with a \`path\` for each one that is on a website.
3. Add the timings with put_revision_file. Then submit, look at the report, and publish as always.

Later revisions that start from this one keep the audio, and so do automatic updates. To remove a reader, delete the files in a new revision.

## Propose audio for the translation of another group

1. propose_audio. In the message, say who has recorded it, and that they allow everybody to use and share it. Ask the user, and don't make it up. The group can see the user's name and email address.
2. get_proposal_upload_urls for the recordings and timings of single chapters, and send each file with PUT. A proposal can have ${LIMITS.proposal_file_count} files and ${LIMITS.proposal_size / MB / 1024} GB.
3. submit_proposal. The group has ${UPLOAD_LIFETIME_DAYS} days to decide, and the user gets an email.

If somebody proposes audio for the user's own translation, list_proposals has it. get_proposal says how many files it would replace. The user has to listen to it in the dashboard, because you can't. accept_proposal makes a new revision, which is then checked and published as always.

## Timings

\`verses\` has the second at which each verse starts, in the order of the verses, with one number for each verse of the chapter. It's the same format that the API has at \`/api/{translation}/{book}/{chapter}.{reader}.audioTimings.json\`, so such a file works as it is. This is enough for a chapter:

\`\`\`json
{ "verses": [4.245, 8.308, 18.737] }
\`\`\`

And this for many of them:

\`\`\`json
[
    { "bookId": "GEN", "chapterNumber": 1, "reader": "hays", "verses": [4.245, 8.308, 18.737] },
    { "bookId": "GEN", "chapterNumber": 2, "reader": "hays", "verses": [3.9, 11.2] }
]
\`\`\`

Never make up timings. The report has a warning if a chapter has another number of verses, which often means that the timings belong to another translation. After the text changes, timings and recordings may no longer fit, so tell the user.

Timings also work for a reader that the translation has already in the API, without uploading the recordings.
`;

const COMMENTARIES = `# Commentaries

A commentary (kind "commentary") has notes on verses, and introductions to books and chapters. Its ID has 2 to 64 lowercase letters, digits and dashes, such as "matthew-henry". A revision has \`metadata.json\`, at the top level, and any of these files:

| Files | Format |
| --- | --- |
| \`.csv\` | A table. The easiest to write by hand |
| \`.xml\` | The study notes, book introductions and profiles of Tyndale's open resources |
| \`mods.d/{name}.conf\` and \`modules/…\` | A SWORD module, such as from CrossWire |

A book can be in several files, which are put together. It can't have two introductions, or two different ones for a chapter. Not every book, chapter or verse needs notes. Files have to be UTF-8, except for the ones of modules.

## A CSV file

The first line is skipped. Each other line has a book, a chapter or a verse, and its text in the last column. The text of a book or a chapter is its introduction, which can be empty. Quotes in a text are doubled.

\`\`\`
book,chapter,verse,commentaries
Genesis,,,"The introduction to the book."
,1,,"The introduction to the chapter."
,,Genesis 1:1,"The notes on the verse. He says ""good""."
,,Genesis 1:3,"Verses without notes are left out."
,2,,
,,Genesis 2:4,"The next chapter."
\`\`\`

## A SWORD module

Use import_revision_from_url with the address of its zip, without a \`path\`. For CrossWire's modules, that is \`https://www.crosswire.org/ftpmirror/pub/sword/packages/rawzip/{Name}.zip\`. Its .conf file says what the license is, so read it with the user before you write metadata.json. Don't convert modules yourself.

## Profiles

Tyndale's files can have profiles, which are articles about people and topics. They are at \`profiles.json\`, and each one at \`profiles/{id}.json\`.

## Audio

It works as for translations (see the guide "audio").

## The schema of metadata.json

Unlike a translation, a commentary has no \`shortName\`. The same rules about licenses apply (see the guide "licenses").

\`\`\`json
${JSON.stringify(toCompactJson(CommentaryMetadataSchema, 'input'), null, 2)}
\`\`\`
`;

const DATASETS = `# Datasets

A dataset (kind "dataset") has data about the Bible, such as cross references, the words of the original languages, or people and places. Its ID has 2 to 64 lowercase letters, digits and dashes, such as "open-cross-ref". A revision has \`metadata.json\`, at the top level, and any of these JSON files, in UTF-8:

| Files | What they have |
| --- | --- |
| \`{book}.json\`, such as \`GEN.json\` | \`{ "chapters": [{ "number": 1, "content": […] }] }\` |
| \`{book}/{any name}.json\` | One chapter, or a part of them, in the same form |
| \`{collection}.json\`, or \`{collection}/{any name}.json\` | A list of entities, or a single one |

The collections are ${COLLECTION_NAMES.map((c) => `\`${c}\``).join(', ')}. A file can have at most ${LIMITS.file_size / MB} MB, so split long lists, such as \`lexicon/1.json\` and \`lexicon/2.json\`. Files of 4 MB are safe. The API's own files for chapters and entities can be used as they are. Lists that the API makes, such as \`books.json\`, are left out.

## Chapters

Each item of \`content\` is about a verse, and has one of these:

\`\`\`json
{ "verse": 1, "references": [{ "book": "JHN", "chapter": 1, "verse": 1, "endVerse": 3, "score": 368 }] }
{ "verse": 1, "words": [{ "pos": 1, "bsbPos": 1, "language": "hebrew", "text": "בְּרֵאשִׁ֖ית", "transliteration": "bə·rê·šîṯ", "parsing": "Prep-b | N-fs", "parsingFull": null, "strongs": "H7225", "gloss": "In the beginning" }] }
{ "verse": 1, "endVerse": 3, "categories": ["creation"] }
\`\`\`

References are sorted by their score, highest first. Categories are IDs of the collection \`categories\`.

## Entities

\`\`\`json
[{ "id": "aaron_1", "name": "Aaron", "father": [{ "id": "amram_1", "type": "people", "name": "Amram" }], "references": [{ "book": "EXO", "chapter": 4, "verse": 14 }] }]
\`\`\`

- An ID is part of an address: letters, digits, spaces, \`.\`, \`-\` and \`_\`. It can't be there twice in a collection.
- Links to other entities have their \`id\` and \`type\`, which is the collection. The API adds the address.
- If there are people, places or events, but no books, the API makes chapters that list who and what is in them.
- Fields that the API doesn't have are left out, with a warning.

These are the required fields, and all others that there are:

${Object.entries(COLLECTIONS)
    .map(([name, { schema }]) => {
        const fields = Object.entries(schema.shape).map(([field, type]) =>
            (type as Schema).safeParse(undefined).success
                ? field
                : `**${field}**`
        );
        return `- \`${name}\`: ${fields.join(', ')}`;
    })
    .join('\n')}

In reports and diffs, \`entities\` says how many there are, and which ones change. For the details, use diff_revision_book with a collection as the \`bookId\`, such as "people". A preview of an entity is at \`people/aaron_1.json\`. Datasets have no audio.

## The schema of metadata.json

A dataset has no \`shortName\`, \`license\` and \`licenseNotice\`. The same rules about licenses apply (see the guide "licenses").

\`\`\`json
${JSON.stringify(toCompactJson(DatasetMetadataSchema, 'input'), null, 2)}
\`\`\`
`;

const TEXTS = `# Authors and their texts

The API also has other texts than the Bible, such as sermons, letters and books. They belong to an author, which is a resource of the kind "author" with an ID such as "charles-spurgeon". A revision has the author and all of their texts:

| Path | What it is |
| --- | --- |
| \`${AUTHOR_PATH}\` | Required. \`{ "name": "Charles Spurgeon" }\`, and maybe \`website\`, \`description\` and \`imageUrl\` |
| \`{text}/${TEXT_METADATA}\` | What the text is. Its schema is below |
| \`{text}/{part}.txt\` | The plain text of a part, such as \`all-of-grace/1.txt\`. An empty line starts a new paragraph |
| \`{text}/{part}.{audio}.mp3\` | A recording of a part |
| \`{text}/{part}.{audio}.timings.json\` | When each word is spoken: \`{ "words": [{ "text": "In", "start": 0.2, "end": 0.4 }] }\` |

- IDs have small letters, digits, \`-\` and \`_\`. They are in the links of the API, so choose them with the user.
- Parts are numbered from 1 without gaps, such as the chapters of a book. A short text has only part 1. Each part needs text or audio.
- Without \`authors\`, a text is by the author that it belongs to. Everyone who is credited has to be an author in the same API. For someone without own texts, an ${AUTHOR_PATH} is enough.
- \`translationOf\` leads from a translation to the original, which needs another language and as many parts. The original gets a link back.
- An uploaded recording doesn't have to be in \`audio\`. That is for recordings on other websites, and for details.
- \`licenseUrl\` is required, as for translations (see the guide "licenses"). Never guess it, or who has written something.
- In reports and diffs, a text is a book, its parts are chapters, and its paragraphs are verses.

When an author is published, others that link to them are updated by themselves.

## The schema of ${TEXT_METADATA}

\`\`\`json
${JSON.stringify(toCompactJson(AuthorTextSourceSchema as unknown as ZodType, 'input'), null, 2)}
\`\`\`
`;

const LICENSE_FIELDS = Object.keys(LicenseSchema.shape) as (keyof License)[];
const LICENSE_TABLE = [
    ['License', ...LICENSE_FIELDS],
    ['---', ...LICENSE_FIELDS.map(() => '---')],
    ...Object.entries(COMMON_LICENSES).map(([name, license]) => [
        name,
        ...LICENSE_FIELDS.map((field) => String(license[field])),
    ]),
]
    .map((row) => `| ${row.join(' | ')} |`)
    .join('\n');

const LICENSES = `# Licenses

Everything in the API can be used by anyone, so the user has to be allowed to publish the text. Never guess a license. If the user hasn't told you what it is, ask them.

In \`metadata.json\`:

- \`licenseUrl\` is required. It leads to a page with the license, or to a statement by the copyright holder.
- \`website\` is required. It's the website of the translation or its publisher.
- \`licenseNotice\` is text that has to be shown along with the translation, such as an attribution. Copy it exactly.
- \`license\` says the same for programs. Leave it out if you aren't sure about any of its fields.

${LICENSE_TABLE}

An admin looks at the license before a new translation is published for the first time.
`;

const bookIds = () => {
    const rows = [...bookChapterCountMap].map(
        ([id, chapters]) => `| ${id} | ${chapters} |`
    );
    return `# Book IDs

The \`\\id\` of a USFM file, and the folder of the book in the API.

| ID | Chapters |
| --- | --- |
${rows.join('\n')}

These other books are known too: ${[...apocryphaBooks.keys()].join(', ')}.

Front matter and other files that aren't scripture (such as FRT, INT, BAK, GLO) are left out, with a warning.
`;
};

export const GUIDES = {
    'metadata-schema': {
        title: 'The schema of metadata.json',
        description: 'The JSON Schema for the metadata.json of a translation',
        mimeType: 'application/json',
        text: () =>
            JSON.stringify(
                toCompactJson(TranslationMetadataSchema, 'input'),
                null,
                2
            ),
    },
    'source-formats': {
        title: 'Source formats',
        description: 'The files of a translation, with an example',
        mimeType: 'text/markdown',
        text: () => SOURCE_FORMATS,
    },
    audio: {
        title: 'Audio',
        description: 'How to add recordings and timings',
        mimeType: 'text/markdown',
        text: () => AUDIO,
    },
    commentaries: {
        title: 'Commentaries',
        description: 'The files of a commentary',
        mimeType: 'text/markdown',
        text: () => COMMENTARIES,
    },
    datasets: {
        title: 'Datasets',
        description: 'The files of a dataset',
        mimeType: 'text/markdown',
        text: () => DATASETS,
    },
    texts: {
        title: 'Authors and their texts',
        description: 'The files of an author, for sermons, books and so on',
        mimeType: 'text/markdown',
        text: () => TEXTS,
    },
    'book-ids': {
        title: 'Book IDs',
        description: 'The IDs of the books, and how many chapters they have',
        mimeType: 'text/markdown',
        text: bookIds,
    },
    licenses: {
        title: 'Licenses',
        description: 'What to say about the license of a translation',
        mimeType: 'text/markdown',
        text: () => LICENSES,
    },
} as const satisfies Record<string, Guide>;
export type GuideName = keyof typeof GUIDES;
export const GUIDE_NAMES = Object.keys(GUIDES) as [GuideName, ...GuideName[]];

export const guideUri = (name: GuideName) => `fubapi://docs/${name}`;
