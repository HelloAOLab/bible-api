import {
    generateApiForDataset,
    generateFilesForApi,
} from '@helloao/tools/generation/api.js';
import { bookOrderMap } from '@helloao/tools/generation/book-order.js';
import type { DatasetEntityType } from '@helloao/tools/generation/common-types.js';
import {
    prepareDatasetForPublishing,
    type PublishableDataset,
} from '@helloao/tools/publishing/dataset.js';
import { getEnglishName, getNativeName } from 'all-iso-language-codes';
import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import type {
    BookDiffSchema,
    PreviewLinkSchema,
    RevisionDiffSchema,
} from '../src/api-schemas.js';
import { revisions } from '../src/db/schema.js';
import type { RevisionId } from '../src/ids.js';
import {
    COLLECTIONS,
    DatasetBookParser,
    ENTITIES_PER_PART,
    parseEntities,
} from '../src/imports/parse-dataset.js';
import { Issues, type Report } from '../src/imports/report.js';
import { cleanUpDeleted } from '../src/maintenance/deleted.js';
import { GUIDES } from '../src/mcp/guides.js';
import { PUBLISH_OPTIONS } from '../src/publishing/destination.js';
import {
    books,
    categories,
    createDataset,
    datasetFile,
    datasetMetadata,
    family,
    json,
    lexicon,
    reference,
} from './helpers/datasets.js';
import {
    api,
    bucket,
    client,
    createUser,
    db,
    send,
    useFakeServices,
} from './helpers/publisher.js';
import {
    cliPublication,
    finishJob,
    publish,
    publishFiles,
} from './helpers/publishing.js';
import {
    encode,
    expectOk,
    importFiles,
    importRevision,
    newRevision,
    putFiles,
    type Files,
    type JobBody,
} from './helpers/sources.js';

useFakeServices();
afterEach(() => {
    bucket.intercept = () => null;
});

const LIST = '/api/available_datasets.json';
const folderOf = (id: string) => `/api/d/${id}/`;
const read = (path: string) => bucket.json(path) as Record<string, unknown>;
/** Different in every test, because the parsed files are shared. */
const unique = (text: string) => `${text} ${crypto.randomUUID()}`;
const codesOf = (report: Report | null | undefined) =>
    [...(report?.errors ?? []), ...(report?.warnings ?? [])].map((i) => i.code);

type Data = Partial<Record<DatasetEntityType, unknown[]>> & {
    books?: Record<string, object[]>;
};

/** What the CLI would publish for the same data. */
function generate(id: string, data: Data, values: object = {}) {
    const { direction, ...metadata } = datasetMetadata(id, values);
    const { books: own = {}, ...entities } = data;
    const prepared = prepareDatasetForPublishing(
        {
            translations: [],
            commentaries: [],
            datasets: [
                {
                    ...metadata,
                    textDirection: direction,
                    books: Object.entries(own).map(([book, chapters]) => ({
                        id: book,
                        order: bookOrderMap.get(book),
                        chapters: chapters.map((chapter) => ({ chapter })),
                    })),
                    ...Object.fromEntries(
                        Object.entries(entities).map(([name, list]) => [
                            COLLECTIONS[name as DatasetEntityType].field,
                            list,
                        ])
                    ),
                } as unknown as PublishableDataset,
            ],
        },
        (text) => createHash('sha256').update(text).digest('hex')
    );
    return {
        sha256: prepared.datasets?.[0]?.sha256,
        files: new Map(
            generateFilesForApi(
                generateApiForDataset(prepared, {
                    ...PUBLISH_OPTIONS,
                    getEnglishName,
                    getNativeName,
                })
            ).map((f) => [f.path, JSON.stringify(f.content)])
        ),
    };
}

function expectSameFiles(id: string, expected: Map<string, string>) {
    const own = [...expected.keys()].filter((p) => p.startsWith(folderOf(id)));
    expect(own.length).toBeGreaterThan(0);
    expect(bucket.paths(folderOf(id)).sort()).toEqual(own.sort());
    for (const path of own) {
        expect(bucket.files.get(path)?.text, path).toBe(expected.get(path));
    }
    const listOf = (text: string | undefined) =>
        (
            JSON.parse(text ?? '') as { datasets: { id: string }[] }
        ).datasets.filter((d) => d.id === id);
    expect(listOf(bucket.files.get(LIST)?.text)).toEqual(
        listOf(expected.get(LIST))
    );
}

/** One file for each book and collection. */
const filesOf = ({ books: own = {}, ...entities }: Data): Files => ({
    ...Object.fromEntries(
        Object.entries(own).map(([id, chapters]) => [
            `${id}.json`,
            json({ chapters }),
        ])
    ),
    ...Object.fromEntries(
        Object.entries(entities).map(([name, list]) => [
            `${name}.json`,
            json(list),
        ])
    ),
});

describe('publishing a dataset', () => {
    it.each<[string, () => Data]>([
        [
            'references, words and categories',
            () => ({ books: books(unique('In the beginning')), categories }),
        ],
        // It gets chapters that list them.
        ['entities', () => family(unique('A priest'))],
        [
            'books and entities',
            () => ({
                ...family(unique('A priest')),
                books: { GEN: books(unique('x')).GEN },
            }),
        ],
        [
            'more entries than fit into one part',
            () => ({ lexicon: lexicon(ENTITIES_PER_PART + 5, unique('word')) }),
        ],
    ])('makes the same files as the CLI for %s', async (_, create) => {
        const d = await createDataset();
        const values = { licenseNotes: 'Some notes' };
        const data = create();
        const revision = await publishFiles(d, {
            ...datasetFile(d.id, values),
            ...filesOf(data),
        });
        expect(codesOf(revision.report)).toEqual([]);
        const expected = generate(d.id, data, values);
        expect(revision.contentSha256).toBe(expected.sha256);
        expectSameFiles(d.id, expected.files);
    });

    it('uploads what the files lead to first', async () => {
        const d = await createDataset();
        await publishFiles(d, {
            ...datasetFile(d.id),
            ...filesOf(family(unique('A priest'))),
        });
        const uploads = bucket.log.map((l) => l.path);
        const at = (path: string) => {
            const i = uploads.indexOf(folderOf(d.id) + path);
            expect(i, path).toBeGreaterThanOrEqual(0);
            return i;
        };
        expect(at('people/aaron_1.json')).toBeLessThan(at('people.json'));
        expect(at('people.json')).toBeLessThan(at('books.json'));
        expect(at('EXO/4.json')).toBeLessThan(at('books.json'));
        expect(read(`${folderOf(d.id)}EXO/4.json`)).toMatchObject({
            chapter: {
                people: [{ id: 'aaron_1', verses: [14, 27, 28, 29] }],
                places: [{ id: 'egypt', verses: [14] }],
            },
            nextChapterApiLink: `${folderOf(d.id)}EXO/6.json`,
        });
        // Spaces become underscores in addresses.
        expect(read(`${folderOf(d.id)}people/amram_1.json`)).toMatchObject({
            person: { id: 'amram 1' },
        });
    });

    it('takes the files of the API, and files with parts of a collection', async () => {
        const d = await createDataset();
        const data = {
            books: books(unique('In the beginning')),
            categories,
            lexicon: lexicon(3, unique('word')),
        };
        await publishFiles(d, { ...datasetFile(d.id), ...filesOf(data) });
        const published = Object.fromEntries(
            bucket
                .paths(folderOf(d.id))
                .map((path) => [
                    path.slice(folderOf(d.id).length),
                    encode(bucket.files.get(path)?.text ?? ''),
                ])
        );
        const { 'lexicon/G0001.json': one, ...others } = published;
        const { revision } = await importFiles(d, {
            ...datasetFile(d.id),
            ...others,
            // The same, but in a list.
            'lexicon/more.json': json([data.lexicon.at(-1)]),
        });
        expect(one).toBeDefined();
        expect(revision).toMatchObject({ state: 'ready', unchanged: true });
        // The lists: books.json, verses.json, categories.json and lexicon.json.
        expect(codesOf(revision.report)).toEqual(
            Array.from({ length: 4 }, () => 'ignored_file')
        );
    });

    it('replaces a file, and goes back', async () => {
        const d = await createDataset();
        const data = family(unique('A priest'));
        const first = await publishFiles(d, {
            ...datasetFile(d.id),
            ...filesOf(data),
        });
        const next = await newRevision(d.editor, d.path, { fromVersion: 1 });
        await putFiles(d.editor, next.id, { 'events.json': json([]) });
        const { revision } = await importRevision(d.editor, next.id);
        expect(revision.report).toMatchObject({
            entities: [
                { type: 'people', count: 3 },
                { type: 'places', count: 1 },
                { type: 'groups', count: 1 },
            ],
        });
        await publish(d.editor, revision.id);
        expect(read(`${folderOf(d.id)}books.json`)).not.toHaveProperty(
            'dataset.listOfEventsApiLink'
        );
        await publish(d.editor, first.id);
        expectSameFiles(d.id, generate(d.id, data).files);
    });

    it('finds out that the API already has what the CLI has uploaded', async () => {
        const admin = await createUser({ admin: true });
        const { groupId, editor } = await createDataset();
        const id = `test-${crypto.randomUUID().slice(0, 13)}`;
        const data = { ...family(unique('A priest')), categories };
        const booksPath = `${folderOf(id)}books.json`;
        bucket.files.set(booksPath, { text: 'by the CLI', hash: '' });
        await expectOk(
            api(admin, 'PUT', `/v1/system/publications/dataset/${id}`, {
                ...cliPublication(id),
                files: [booksPath],
                sha256: generate(id, data).sha256,
                merged: { [LIST]: { datasets: [{ id }] } },
            })
        );
        const path = `/v1/resources/dataset/${id}`;
        await expectOk(api(admin, 'POST', `${path}/adopt`, { groupId }));
        const { revision } = await importFiles(
            { editor, path },
            { ...datasetFile(id), ...filesOf(data) }
        );
        expect(revision.state).toBe('published');
        expect(bucket.files.get(booksPath)?.text).toBe('by the CLI');
    });

    it('can be unpublished', async () => {
        const d = await createDataset();
        await publishFiles(d, {
            ...datasetFile(d.id),
            ...filesOf(family(unique('A priest'))),
        });
        expect(JSON.stringify(read(LIST))).toContain(d.id);
        const { id } = await expectOk(
            api<JobBody>(d.owner, 'POST', `${d.path}/unpublish`)
        );
        await finishJob(d.owner, id);
        expect(bucket.paths(folderOf(d.id))).toEqual([]);
        expect(JSON.stringify(read(LIST))).not.toContain(d.id);
    });
});

describe('checking a dataset', () => {
    const check = async (files: Files, values?: object) => {
        const d = await createDataset();
        const { revision } = await importFiles(d, {
            ...datasetFile(d.id, values),
            ...files,
        });
        return revision;
    };
    const chapterOf = (...content: unknown[]) =>
        json({ chapters: [{ number: 1, content }], x: unique('') });
    const person = (values: object) => ({
        id: 'a',
        name: unique('A'),
        references: [],
        ...values,
    });

    it.each<[string, () => Files, string[], object?]>([
        ['no files', () => ({}), ['no_source_files']],
        [
            'metadata with fields that a dataset doesn’t have',
            () => ({ 'people.json': json([person({})]) }),
            ['metadata_invalid'],
            { shortName: 'X' },
        ],
        [
            'other files',
            () => ({ 'a.csv': encode(unique('x')) }),
            ['no_source_files', 'ignored_file'],
        ],
        [
            'an unknown book',
            () => ({ 'XYZ.json': chapterOf() }),
            ['unknown_book'],
        ],
        [
            'broken JSON',
            () => ({ 'GEN.json': encode(`{"chapters": ${unique('')}`) }),
            ['parse_error'],
        ],
        [
            'a file about another book',
            () => ({
                'GEN/1.json': json({
                    book: { id: 'EXO' },
                    chapter: { number: 1, content: [] },
                    x: unique(''),
                }),
            }),
            ['data_invalid'],
        ],
        [
            'a chapter that is there twice',
            () => ({
                'GEN/1.json': chapterOf({ verse: 1, references: [] }),
                'GEN/2.json': chapterOf({ verse: 2, references: [] }),
            }),
            ['duplicate_chapter'],
        ],
        [
            'verses without data, or with two kinds of it',
            () => ({
                'GEN.json': chapterOf(
                    { verse: 1 },
                    { verse: 2, references: [], words: [] }
                ),
            }),
            ['data_invalid', 'data_invalid'],
        ],
        [
            'references that can’t be right',
            () => ({
                'GEN.json': chapterOf({
                    verse: 1,
                    references: [
                        reference('ABC', 1, 1, { score: 1 }),
                        // It needs a score.
                        reference('GEN', 1, 1),
                    ],
                }),
                'people.json': json([
                    person({
                        references: [
                            // The API would go through all of them.
                            reference('GEN', 1, 1, { endVerse: 1e12 }),
                            reference('GEN', 0.5, 1),
                        ],
                    }),
                ]),
            }),
            Array.from({ length: 4 }, () => 'data_invalid'),
        ],
        [
            'IDs that would be another file',
            () => ({
                'people.json': json([
                    person({ id: '../../eng_kjv/books' }),
                    person({ id: '..' }),
                    person({ id: '' }),
                ]),
            }),
            ['data_invalid', 'data_invalid', 'data_invalid'],
        ],
        [
            'two entities with the same file',
            () => ({
                'people/1.json': json([person({ id: 'a b' })]),
                'people/2.json': json([person({ id: 'a_b' })]),
            }),
            ['duplicate_entity'],
        ],
        [
            'words without a sense',
            () => ({
                'lexicon.json': json([
                    {
                        id: unique('G').slice(0, 9),
                        language: 'greek',
                        senses: [],
                    },
                ]),
            }),
            ['data_invalid'],
        ],
        [
            'only a list of the API',
            () => ({
                'people.json': json({
                    dataset: { id: unique('') },
                    people: [{ id: 'a' }],
                }),
            }),
            ['no_source_files', 'ignored_file'],
        ],
    ])('does not accept %s', async (_, files, codes, values) => {
        const { state, report } = await check(files(), values);
        expect(state).toBe('failed');
        expect(codesOf(report).sort()).toEqual([...codes].sort());
    });

    it('warns about fields and links that lead nowhere', async () => {
        const { state, report } = await check({
            'GEN.json': chapterOf(
                { verse: 1, categories: ['nothing'] },
                { verse: 2, categories: [], note: 'x' }
            ),
            'people.json': json([
                person({
                    height: 3,
                    father: [{ id: 'nobody', type: 'people', apiLink: '/x' }],
                }),
            ]),
        });
        expect(state).toBe('ready');
        expect(codesOf(report).sort()).toEqual([
            'broken_link',
            'unknown_field',
            'unknown_field',
        ]);
        const messages = report?.warnings.map((w) => w.message).join('\n');
        expect(messages).toContain('height');
        expect(messages).toContain('people/nobody (from people/a)');
        expect(messages).toContain('categories/nothing (from GEN)');
    });

    it('never fails because of what is in a file', async () => {
        const values = [
            '',
            '{',
            'null',
            '1',
            '"x"',
            '[]',
            '{}',
            '[null, 1, [], {}]',
            '{"chapters": [null, {"number": 1}, {"number": 1, "content": [null, {"verse": {}}]}]}',
            '{"chapter": {"number": 1, "content": [{"verse": 1, "references": [null]}]}}',
            '{"book": null, "chapter": {"number": 1e999, "content": 1}}',
            '{"dataset": {}, "people": []}',
            '{"person": {"id": {}, "references": {"a": [{"book": 1, "chapter": 1}]}}}',
            '{"__proto__": {"id": "a"}, "id": "a", "name": "x", "references": []}',
            `${'['.repeat(5000)}${']'.repeat(5000)}`,
        ];
        for (const text of values) {
            const issues = new Issues(50);
            const parser = new DatasetBookParser('GEN', issues);
            expect(
                () => {
                    parser.add(text, 'GEN.json');
                    parser.finish('test');
                },
                text.slice(0, 50)
            ).not.toThrow();
            for (const collection of Object.keys(COLLECTIONS)) {
                await parseEntities(
                    'test',
                    collection as DatasetEntityType,
                    // eslint-disable-next-line @typescript-eslint/require-await -- The real ones are read from a bucket.
                    (async function* () {
                        yield { text, path: 'a.json' };
                    })(),
                    issues,
                    () => Promise.resolve()
                );
            }
        }
    });
});

describe('comparing versions of a dataset', () => {
    const diffOf = async <T>(
        d: Awaited<ReturnType<typeof createDataset>>,
        id: string,
        path = ''
    ) =>
        await expectOk(
            api<T>(d.editor, 'GET', `/v1/revisions/${id}/diff${path}`)
        );

    it('finds the changed verses and entities', async () => {
        const d = await createDataset();
        const text = unique('A priest');
        const before = { ...family(text), books: books(text) };
        const first = await publishFiles(d, {
            ...datasetFile(d.id),
            ...filesOf(before),
        });
        const after = { ...family(text), books: books('God') };
        const [aaron, amram] = after.people;
        const [, , later] = after.books.GEN[0]?.content ?? [];
        expect(later).toBeUndefined();
        const { revision } = await importFiles(d, {
            ...datasetFile(d.id, { name: 'New' }),
            ...filesOf({
                ...after,
                people: [
                    { ...aaron, birthYear: -1574 },
                    amram,
                    { id: 'moses', name: 'Moses', references: [] },
                ],
            }),
        });
        const diff = await diffOf<z.infer<typeof RevisionDiffSchema>>(
            d,
            revision.id
        );
        expect(diff).toMatchObject({
            metadata: [{ field: 'name', before: 'Data', after: 'New' }],
            books: [{ id: 'GEN', name: 'Genesis', change: 'changed' }],
            changedVerses: ['GEN 1:1'],
            entities: [
                {
                    type: 'people',
                    counts: { added: 1, changed: 1, removed: 1 },
                    changes: [
                        { id: 'Zed', change: 'removed' },
                        { id: 'aaron_1', name: 'Aaron', change: 'changed' },
                        { id: 'moses', name: 'Moses', change: 'added' },
                    ],
                },
            ],
        });
        const genesis = await diffOf<z.infer<typeof BookDiffSchema>>(
            d,
            revision.id,
            '/GEN'
        );
        expect(genesis.chapters).toMatchObject([
            { number: 1, differences: [{ type: 'verse', verse: 1 }] },
        ]);
        const [difference] = genesis.chapters[0]?.differences ?? [];
        expect(difference?.before).toContain(`gloss: ${text}`);
        expect(difference?.after).toContain('gloss: God');
        expect(await diffOf(d, revision.id, '/people')).toMatchObject({
            change: 'changed',
            fields: [
                { field: 'aaron_1: birthYear', before: null, after: -1574 },
            ],
        });
        expect(await diffOf(d, revision.id, '/places')).toMatchObject({
            change: null,
        });
        expect(await diffOf(d, first.id, '?against=previous')).toMatchObject({
            comparedWith: 'nothing',
            entities: [{ type: 'people', counts: { added: 3 } }, {}, {}, {}],
        });
    });
});

describe('previewing a dataset', () => {
    it('shows its files, without a link to Seed Bible', async () => {
        const d = await createDataset();
        const { revision } = await importFiles(d, {
            ...datasetFile(d.id),
            ...filesOf(family(unique('A priest'))),
        });
        const base = `/preview/${revision.id}${folderOf(d.id)}`;
        const get = async (path: string) =>
            (await api(d.editor, 'GET', base + path)).body;
        expect(await get('books.json')).toMatchObject({
            books: [{ id: 'GEN' }, { id: 'EXO' }, { id: 'LEV' }],
        });
        expect(await get('people.json')).toMatchObject({
            people: [{ id: 'Zed' }, { id: 'aaron_1' }, { id: 'amram 1' }],
        });
        expect(await get('people/aaron_1.json')).toMatchObject({
            person: {
                father: [{ apiLink: `${base}people/amram_1.json` }],
            },
        });
        expect(await get('EXO/12.json')).toMatchObject({ numberOfEvents: 1 });
        for (const missing of ['people/x.json', 'MAT/1.json', 'x/y.json']) {
            expect(
                (await api(d.editor, 'GET', base + missing)).status,
                missing
            ).toBe(404);
        }
        const link = await expectOk(
            api<z.infer<typeof PreviewLinkSchema>>(
                d.editor,
                'POST',
                `/v1/revisions/${revision.id}/preview-link`
            )
        );
        expect(link.seedBibleUrl).toBeNull();
        const response = await send(
            null,
            'GET',
            new URL(link.booksUrl).pathname
        );
        expect(await response.json()).toMatchObject({ dataset: { id: d.id } });
    });
});

describe('removing versions of a dataset', () => {
    const keysOf = async (id: string) => {
        const [row] = await db
            .select()
            .from(revisions)
            .where(eq(revisions.id, id as RevisionId));
        return [
            ...(row?.parsedBooks ?? []).map((b) => b.key),
            ...(row?.parsedProfiles ? [row.parsedProfiles] : []),
        ];
    };
    const exists = async (key: string) =>
        (await env.STAGING_BUCKET.head(key)) !== null;
    const dataOf = (same: string, text: string): Files =>
        filesOf({
            people: [{ id: 'a', name: same, references: [] }],
            places: [{ id: 'b', name: text, references: [] }],
        });

    it('deletes what was made of it, except for what others have', async () => {
        const d = await createDataset();
        const same = unique('Same');
        const make = async (text: string) =>
            await importFiles(d, {
                ...datasetFile(d.id),
                ...dataOf(same, unique(text)),
            });
        const old = await make('Must go');
        const { revision } = await make('New');
        const before = await keysOf(old.revision.id);
        const after = await keysOf(revision.id);
        const admin = await createUser({ admin: true });
        await expectOk(
            api(
                admin,
                'POST',
                `${d.path}/sources/${old.revision.number}/purge`,
                { reason: 'A takedown' }
            )
        );
        const gone = before.filter((k) => !after.includes(k));
        // The place and the index.
        expect(gone).toHaveLength(2);
        expect(await Promise.all(gone.map(exists))).toEqual([false, false]);
        expect(await Promise.all(after.map(exists))).toEqual([
            true,
            true,
            true,
        ]);
        await publish(d.editor, revision.id);
        expect((await make('Again')).revision.state).toBe('ready');
    });

    it('deletes everything that was made for one that was deleted long ago', async () => {
        const d = await createDataset();
        const { revision } = await importFiles(d, {
            ...datasetFile(d.id),
            ...dataOf(unique('x'), unique('y')),
            'GEN.json': json({
                chapters: [
                    { number: 1, content: [{ verse: 1, references: [] }] },
                ],
                x: d.id,
            }),
        });
        const own = async () => {
            const { objects } = await env.STAGING_BUCKET.list({
                prefix: 'parsed/',
            });
            return objects.map((o) => o.key).filter((k) => k.includes(d.id));
        };
        expect((await own()).length).toBeGreaterThan(3);
        await expectOk(api(d.owner, 'DELETE', d.path));
        await client`update resources set deleted_at = now() - interval '31 days'
            where kind = 'dataset' and id = ${d.id}`;
        expect(await cleanUpDeleted(db, env.STAGING_BUCKET)).toBeGreaterThan(0);
        expect(await own()).toEqual([]);
        expect(await keysOf(revision.id)).toEqual([]);
    });
});

describe('the guide for agents', () => {
    const text = GUIDES.datasets.text();

    it('has examples that work', async () => {
        const [content = '', people = ''] = [
            ...text.matchAll(/```json\n(.*?)```/gs),
        ].map((m) => m[1]);
        const verses = content
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line) as unknown);
        expect(verses).toHaveLength(3);
        const issues = new Issues(50);
        const parser = new DatasetBookParser('GEN', issues);
        parser.add(
            JSON.stringify(
                verses.map((v, i) => ({ number: i + 1, content: [v] }))
            ),
            'GEN.json'
        );
        expect(parser.finish('test').result.book).toMatchObject({
            chapters: 3,
        });
        const { index } = await parseEntities(
            'test',
            'people',
            // eslint-disable-next-line @typescript-eslint/require-await -- The real ones are read from a bucket.
            (async function* () {
                yield { text: people, path: 'people.json' };
            })(),
            issues,
            () => Promise.resolve()
        );
        expect(index).toHaveLength(1);
        expect(issues).toMatchObject({ errorCount: 0, warningCount: 0 });
    });

    it('has every field of an entity', () => {
        expect(text).toContain('- `people`: **id**, **name**, alsoCalled');
        expect(text).toContain('**senses**');
        expect(text).not.toContain('undefined');
    });
});
