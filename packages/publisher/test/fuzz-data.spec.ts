import type { DatasetEntityType } from '@helloao/tools/generation/common-types.js';
import { describe, expect, it } from 'vitest';
import {
    CommentaryMetadataSchema,
    type CommentaryMetadata,
} from '../src/imports/metadata.js';
import { parseCommentaryFile } from '../src/imports/parse-commentary.js';
import {
    DatasetBookParser,
    parseEntities,
} from '../src/imports/parse-dataset.js';
import { Issues, type Report } from '../src/imports/report.js';
import {
    commentaryFile,
    commentaryMetadata,
    createCommentary,
    csv,
    tyndale,
} from './helpers/commentaries.js';
import { createRandom, damage, now } from './helpers/damage.js';
import {
    books,
    categories,
    createDataset,
    datasetFile,
    family,
    lexicon,
} from './helpers/datasets.js';
import { useFakeServices } from './helpers/publisher.js';
import { encode, importFiles, type Files } from './helpers/sources.js';

// The same as fuzz.spec.ts, for the formats of commentaries and datasets.

useFakeServices();

const CASES = 100;
const STEP_LIMIT_MS = 60_000;

const JSON_FRAGMENTS = [
    'null',
    '{}',
    '[]',
    '-1',
    '1e999',
    '0.5',
    '99999999999',
    '"../x"',
    '"XYZ"',
    '"__proto__"',
    '"verse":',
    '"endVerse": 1e15,',
    ',',
    '}',
    ']',
    '\u0000',
];
const text = (value: unknown) => JSON.stringify(value, null, 1);
const people = family('A priest');

interface Format {
    seed: string;
    fragments: string[];
    parse: (text: string) => Promise<Pick<Report, 'errors' | 'errorCount'>>;
    /** The name of a file with it. Each one is another chapter or list. */
    fileName: (i: number) => string;
}

const metadata: CommentaryMetadata = CommentaryMetadataSchema.parse(
    commentaryMetadata('test')
);
const commentary = (type: 'commentary/csv' | 'commentary/tyndale-xml') =>
    // eslint-disable-next-line @typescript-eslint/require-await -- The others need it.
    async function parse(text: string) {
        return parseCommentaryFile(text, type, metadata).result.issues;
    };
const collection = (name: DatasetEntityType) =>
    async function parse(text: string) {
        const issues = new Issues(50);
        await parseEntities(
            'test',
            name,
            // eslint-disable-next-line @typescript-eslint/require-await -- The real ones are read from a bucket.
            (async function* () {
                yield { text, path: 'a.json' };
            })(),
            issues,
            () => Promise.resolve()
        );
        return issues;
    };

const FORMATS: Record<string, Format> = {
    csv: {
        seed: new TextDecoder().decode(
            csv(
                ['Genesis', '', '', 'About "Genesis", a book'],
                ...Array.from(
                    { length: 30 },
                    (_, i): [string, string, string, string][] => [
                        ['', `${i + 1}`, '', 'About the chapter'],
                        ['', '', `Genesis ${i + 1}:1`, 'One\nTwo'],
                        ['', '', `Genesis ${i + 1}:3`, 'Three'],
                    ]
                ).flat()
            )
        ),
        fragments: [
            '"',
            '""',
            ',',
            '\n',
            '\r',
            ',,Genesis 99:1,x\n',
            ',99999999999,,x\n',
            ',,1:1:1,x\n',
            'Nowhere,,,x\n',
            'Exodus,,,x\n',
            '\u0000',
            '😀',
        ],
        parse: commentary('commentary/csv'),
        fileName: (i) => `${i}.csv`,
    },
    xml: {
        seed: new TextDecoder().decode(
            tyndale(
                { type: 'Profile', refs: 'Gen.1.1', name: 'Adam', body: 'x' },
                ...Array.from({ length: 30 }, (_, i) => ({
                    type: 'StudyNote' as const,
                    refs: `Gen.${i + 1}.1-3`,
                    body: 'A note',
                }))
            )
        ),
        fragments: [
            '<item>',
            '</item>',
            '<refs>Gen.1.1</refs>',
            '<refs>Xyz.1.1</refs>',
            '<refs/>',
            '<body>',
            '</body>',
            '&nope;',
            '<!DOCTYPE x [<!ENTITY a "b">]>',
            '<![CDATA[x]]>',
            '\u0000',
        ],
        parse: commentary('commentary/tyndale-xml'),
        fileName: (i) => `${i}.xml`,
    },
    chapters: {
        seed: text([...books('In the beginning').GEN, ...books('x').PSA]),
        fragments: JSON_FRAGMENTS,
        // eslint-disable-next-line @typescript-eslint/require-await -- The others need it.
        parse: async (text) => {
            const issues = new Issues(50);
            const parser = new DatasetBookParser('PSA', issues);
            parser.add(text, 'PSA.json');
            parser.finish('test');
            return issues;
        },
        fileName: (i) => `PSA/${i}.json`,
    },
    people: {
        seed: text(people.people),
        fragments: JSON_FRAGMENTS,
        parse: collection('people'),
        fileName: (i) => `people/${i}.json`,
    },
    events: {
        seed: text(people.events),
        fragments: JSON_FRAGMENTS,
        parse: collection('events'),
        fileName: (i) => `events/${i}.json`,
    },
    lexicon: {
        seed: text(lexicon(10, 'word')),
        fragments: JSON_FRAGMENTS,
        parse: collection('lexicon'),
        fileName: (i) => `lexicon/${i}.json`,
    },
    categories: {
        seed: text(categories),
        fragments: JSON_FRAGMENTS,
        parse: collection('categories'),
        fileName: (i) => `categories/${i}.json`,
    },
};

const casesOf = ({ seed, fragments }: Format) =>
    Array.from({ length: CASES }, (_, i) =>
        damage(seed, fragments, createRandom(i + 1))
    );

describe.each(Object.entries(FORMATS))('damaged %s', (name, format) => {
    it('never crashes or takes long to parse', async () => {
        expect((await format.parse(format.seed)).errors).toEqual([]);
        let failed = 0;
        for (const [i, text] of casesOf(format).entries()) {
            const start = await now();
            const { errors, errorCount } = await format.parse(text);
            expect((await now()) - start, `${name} ${i}`).toBeLessThan(
                STEP_LIMIT_MS / 10
            );
            for (const { message } of errors) {
                expect(message, `${name} ${i}`).not.toBe('');
            }
            failed += errorCount > 0 ? 1 : 0;
        }
        // Otherwise the corpus tests nothing.
        expect(failed).toBeGreaterThan(CASES / 10);
    });

    it('ends with a report when it is imported', async () => {
        const isCommentary = name === 'csv' || name === 'xml';
        const resource = isCommentary
            ? await createCommentary()
            : await createDataset();
        const files: Files = isCommentary
            ? commentaryFile(resource.id)
            : datasetFile(resource.id);
        for (const [i, text] of casesOf(format).entries()) {
            const content = encode(text.toWellFormed());
            if (content.byteLength > 0) {
                files[format.fileName(i)] = content;
            }
        }
        const { revision, job } = await importFiles(resource, files);
        expect(revision.state).toBe('failed');
        expect(revision.report?.errorCount).toBeGreaterThan(0);
        expect(revision.report?.errors.map((e) => e.code)).not.toContain(
            'internal'
        );
        expect(
            revision.report?.errors.filter((e) =>
                e.message.includes('time and memory limits')
            )
        ).toEqual([]);
        expect(job?.state).toBe('failed');
    });
});

it('has enough cases', () => {
    expect(Object.keys(FORMATS).length * CASES).toBeGreaterThanOrEqual(500);
});

it.each<[string, string, string]>([
    ['chapters', 'chapters', `[${'{"number":1},'.repeat(300_000)}1]`],
    [
        'references',
        'people',
        text([
            {
                id: 'a',
                name: 'A',
                references: [
                    { book: 'GEN', chapter: 1, verse: 1, endVerse: 1e15 },
                ],
            },
        ]),
    ],
    ['nested lists', 'people', '['.repeat(1_000_000)],
    [
        'entities with the same ID',
        'people',
        `[${'{"id":"a"},'.repeat(300_000)}1]`,
    ],
])('refuses endless %s quickly', async (_, name, text) => {
    const start = await now();
    const result = await FORMATS[name]?.parse(text);
    expect(result?.errorCount).toBeGreaterThan(0);
    expect((await now()) - start).toBeLessThan(STEP_LIMIT_MS / 3);
});
