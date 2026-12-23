import {
    apocryphaBooks,
    bookChapterCountMap,
} from '@helloao/tools/generation/book-order.js';
import { TranslationMetadataSchema } from '../imports/metadata.js';
import { LIMITS } from '../limits.js';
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

Files have to be UTF-8. One file can have at most ${LIMITS.file_size / MB} MB, and a revision ${LIMITS.file_count} files.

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

const LICENSES = `# Licenses

Everything in the API can be used by anyone, so the user has to be allowed to publish the text. Never guess a license. If the user hasn't told you what it is, ask them.

In \`metadata.json\`:

- \`licenseUrl\` is required. It leads to a page with the license, or to a statement by the copyright holder.
- \`website\` is required. It's the website of the translation or its publisher.
- \`licenseNotice\` is text that has to be shown along with the translation, such as an attribution. Copy it exactly.
- \`license\` says the same for programs. Leave it out if you aren't sure about any of its fields.

| License | attribution | commercialUse | derivatives | copyleft | publicDomain |
| --- | --- | --- | --- | --- | --- |
| Public domain, CC0 | not-required | allowed | allowed | false | true |
| CC BY | required | allowed | allowed | false | false |
| CC BY-SA | required | allowed | allowed | true | false |
| CC BY-ND | required | allowed | not-allowed | false | false |
| CC BY-NC | required | not-allowed | allowed | false | false |
| CC BY-NC-SA | required | not-allowed | allowed | true | false |
| CC BY-NC-ND | required | not-allowed | not-allowed | false | false |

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
        description: 'The JSON Schema that metadata.json is checked against',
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
        description: 'Which files a translation can have, with an example',
        mimeType: 'text/markdown',
        text: () => SOURCE_FORMATS,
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
