import type { PublishTarget } from '../../src/targets.js';
import { ResourceIdSchema } from '../../src/ids.js';
import { client, createTestGroup, createTestResource } from './publisher.js';
import { encode, type Files } from './sources.js';

/** A dataset in a group of its own, which doesn't need approvals. */
export async function createDataset(targets: PublishTarget[] = ['free']) {
    const { groupId, owner, editor } = await createTestGroup();
    await client`update groups set requires_approval = false where id = ${groupId}`;
    const resource = await createTestResource(groupId, editor, {
        kind: 'dataset',
        id: ResourceIdSchema.parse(`test-${crypto.randomUUID().slice(0, 13)}`),
        targets,
    });
    return { groupId, owner, editor, ...resource };
}

export const datasetMetadata = (id: string, values: object = {}) => ({
    id,
    name: 'Data',
    englishName: 'Data',
    language: 'eng',
    direction: 'ltr',
    licenseUrl: 'https://example.com/license',
    website: 'https://example.com',
    ...values,
});

export const json = (value: unknown) => encode(JSON.stringify(value));

export const datasetFile = (id: string, values?: object): Files => ({
    'metadata.json': json(datasetMetadata(id, values)),
});

export const reference = (
    book: string,
    chapter: number,
    verse: number,
    values: object = {}
) => ({ book, chapter, verse, ...values });

/** People and places that link to each other. */
export const family = (text: string) => ({
    people: [
        {
            // Not in the order of the schema.
            name: 'Aaron',
            id: 'aaron_1',
            gender: 'Male',
            description: [text],
            father: [{ type: 'people', id: 'amram 1', name: 'Amram' }],
            references: [
                reference('EXO', 4, 14),
                reference('EXO', 4, 27, { endVerse: 29 }),
                reference('LEV', 8, 1),
            ],
        },
        {
            id: 'amram 1',
            name: 'Amram',
            children: [{ id: 'aaron_1', type: 'people', name: 'Aaron' }],
            references: [reference('EXO', 6, 18)],
        },
        { id: 'Zed', name: 'Before the others', references: [] },
    ],
    places: [
        {
            id: 'egypt',
            name: 'Egypt',
            latitude: 30.1,
            longitude: 31.2,
            people: [{ id: 'aaron_1', type: 'people' }],
            references: [reference('EXO', 4, 14), reference('GEN', 12, 10)],
        },
    ],
    events: [
        {
            id: 'exodus',
            name: 'The exodus',
            startDate: '-1446',
            participants: [{ id: 'aaron_1', type: 'people' }],
            locations: [{ id: 'egypt', type: 'places' }],
            groups: [{ id: 'levites', type: 'groups' }],
            references: [reference('EXO', 12, 31)],
        },
    ],
    groups: [
        {
            id: 'levites',
            name: 'Levites',
            members: [{ id: 'aaron_1', type: 'people' }],
            references: [],
        },
    ],
});

/** Books with each kind of verses. */
export const books = (text: string) => ({
    GEN: [
        {
            number: 2,
            content: [
                { verse: 1, references: [] },
                {
                    verse: 4,
                    references: [
                        reference('PSA', 90, 2, { score: 5 }),
                        // It ends in the next chapter.
                        reference('JHN', 1, 40, { endVerse: 3, score: 50 }),
                    ],
                },
            ],
        },
        {
            number: 1,
            content: [
                {
                    verse: 1,
                    words: [
                        {
                            pos: 1,
                            bsbPos: 1,
                            language: 'hebrew',
                            text: 'בְּרֵאשִׁ֖ית',
                            transliteration: null,
                            parsing: null,
                            parsingFull: null,
                            strongs: 'H7225',
                            gloss: text,
                        },
                    ],
                },
            ],
        },
    ],
    PSA: [
        {
            number: 23,
            content: [
                { verse: 1, categories: ['comfort', 'easter'] },
                {
                    verse: 1,
                    endVerse: 3,
                    categories: ['comfort'],
                    addedIn: 2026,
                },
            ],
        },
    ],
});

export const categories = [
    {
        id: 'comfort',
        name: 'Comfort',
        description: 'Comforting',
        verses: [reference('PSA', 23, 1)],
    },
    {
        id: 'easter',
        name: 'Easter',
        description: 'About Easter',
        holiday: { dates: ['2026-04-05'] },
        verses: [reference('PSA', 23, 1), reference('MAT', 28, 6)],
    },
];

/** Entries of a lexicon. */
export const lexicon = (count: number, text: string) =>
    Array.from({ length: count }, (_, i) => ({
        id: `G${String(count - i).padStart(4, '0')}`,
        language: 'greek',
        senses: [
            {
                id: 'a',
                language: 'greek',
                lemma: `λόγος ${i}`,
                transliteration: null,
                partOfSpeech: null,
                gloss: null,
                definition: `${text} ${i}`,
            },
        ],
    }));
