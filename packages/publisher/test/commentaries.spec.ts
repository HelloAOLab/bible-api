import {
    generateApiForDataset,
    generateFilesForApi,
} from '@helloao/tools/generation/api.js';
import {
    generateDataset,
    type DatasetOutput,
} from '@helloao/tools/generation/dataset.js';
import { prepareDatasetForPublishing } from '@helloao/tools/publishing/dataset.js';
import { getEnglishName, getNativeName } from 'all-iso-language-codes';
import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import type {
    BookDiffSchema,
    PreviewLinkSchema,
    ProposalSchema,
    RevisionDiffSchema,
} from '../src/api-schemas.js';
import { revisions } from '../src/db/schema.js';
import type { RevisionId } from '../src/ids.js';
import { hashCommentaryContent } from '../src/imports/content-hash.js';
import { DOMParser } from '../src/imports/linkedom.js';
import { CommentaryMetadataSchema } from '../src/imports/metadata.js';
import {
    parseCommentaryFile,
    type CommentaryFileType,
} from '../src/imports/parse-commentary.js';
import type { Report } from '../src/imports/report.js';
import { cleanUpDeleted } from '../src/maintenance/deleted.js';
import { GUIDES } from '../src/mcp/guides.js';
import { PUBLISH_OPTIONS } from '../src/publishing/destination.js';
import { shorten } from '../src/services/chapter-diff.js';
import {
    commentaryFile,
    commentaryMetadata,
    createCommentary,
    csv,
    swordModule,
    tyndale,
} from './helpers/commentaries.js';
import {
    api,
    bucket,
    client,
    createUser,
    db,
    fakes,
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
    zip,
    type Files,
    type JobBody,
} from './helpers/sources.js';

useFakeServices();
afterEach(() => {
    bucket.intercept = () => null;
});

const LIST = '/api/available_commentaries.json';
const folderOf = (id: string) => `/api/c/${id}/`;
const read = (path: string) => bucket.json(path) as Record<string, unknown>;
/** Different in every test, because the parsed files are shared. */
const unique = (text: string) => `${text} ${crypto.randomUUID()}`;
const codesOf = (report: Report | null | undefined) =>
    [...(report?.errors ?? []), ...(report?.warnings ?? [])].map((i) => i.code);
const mp3 = () => {
    const bytes = crypto.getRandomValues(new Uint8Array(200));
    bytes.set(encode('ID3'));
    return bytes;
};

/** Two books, with an introduction each. */
const genesisAndExodus = (text = unique('In the beginning')) =>
    csv(
        ['Genesis', '', '', 'About Genesis'],
        ['', '1', '', 'About the chapter'],
        ['', '', 'Genesis 1:1', text],
        ['', '', 'Genesis 1:3', 'Light, "good"'],
        ['', '2', '', ''],
        ['', '', 'Genesis 2:7', 'Dust'],
        ['Exodus', '', '', 'About Exodus'],
        ['', '3', '', ''],
        ['', '', 'Exodus 3:14', 'I am']
    );

/** What the CLI would publish for a dataset. */
function generate(dataset: DatasetOutput): Map<string, string> {
    const prepared = prepareDatasetForPublishing(dataset, (text) =>
        createHash('sha256').update(text).digest('hex')
    );
    return new Map(
        generateFilesForApi(
            generateApiForDataset(prepared, {
                ...PUBLISH_OPTIONS,
                getEnglishName,
                getNativeName,
            })
        ).map((f) => [f.path, JSON.stringify(f.content)])
    );
}

function expectSameFiles(id: string, expected: Map<string, string>) {
    const own = [...expected.keys()].filter((p) => p.startsWith(folderOf(id)));
    expect(own.length).toBeGreaterThan(0);
    expect(bucket.paths(folderOf(id)).sort()).toEqual(own.sort());
    for (const path of own) {
        expect(bucket.files.get(path)?.text, path).toBe(expected.get(path));
    }
    const listOf = (json: string | undefined) =>
        (
            JSON.parse(json ?? '') as { commentaries: { id: string }[] }
        ).commentaries.filter((c) => c.id === id);
    expect(listOf(bucket.files.get(LIST)?.text)).toEqual(
        listOf(expected.get(LIST))
    );
}

describe('publishing a commentary', () => {
    it('makes the same files as the CLI', async () => {
        const c = await createCommentary();
        const values = {
            licenseNotes: 'Some notes',
            licenseNotice: 'Who made it',
        };
        const text = genesisAndExodus();
        await publishFiles(c, {
            ...commentaryFile(c.id, values),
            'notes.csv': text,
        });
        const expected = generate(
            generateDataset(
                [
                    {
                        name: 'notes.csv',
                        fileType: 'commentary/csv',
                        content: new TextDecoder().decode(text),
                        metadata: commentaryMetadata(c.id, values) as never,
                    },
                ],
                new DOMParser()
            )
        );
        expectSameFiles(c.id, expected);
        expect(expected.has(`${folderOf(c.id)}GEN/1.simple.json`)).toBe(true);
    });

    it('puts books together that are in several files, like the ones of Tyndale', async () => {
        const c = await createCommentary();
        const files = {
            'intros.tyndale.xml': tyndale(
                { type: 'BookIntro', refs: 'Exod.1.1', body: 'About Exodus' },
                { type: 'BookIntro', refs: 'Gen.1.1', body: 'About Genesis' }
            ),
            'notes.tyndale.xml': tyndale(
                { type: 'StudyNote', refs: 'Gen.1.1', body: unique('Note') },
                { type: 'StudyNote', refs: 'Gen.2.4-7', body: 'Another' }
            ),
            'summaries.tyndale.xml': tyndale({
                type: 'BookIntroSummary',
                refs: 'Gen.1.1',
                body: 'In short',
            }),
            'profiles.tyndale.xml': tyndale(
                {
                    type: 'Profile',
                    refs: 'Gen.2.4',
                    name: 'TheSerpent',
                    body: 'A snake',
                },
                {
                    type: 'Profile',
                    refs: 'Gen.1.26',
                    name: 'Adam',
                    body: 'The first man',
                }
            ),
        };
        const { revision } = await importFiles(c, {
            ...commentaryFile(c.id),
            ...files,
        });
        expect(revision).toMatchObject({
            state: 'ready',
            report: {
                books: [
                    { id: 'GEN', chapters: 2, verses: 2 },
                    // Tyndale has introductions to books without any notes.
                    { id: 'EXO', chapters: 0, verses: 0 },
                ],
                profileCount: 2,
                chapterCount: 2,
                errorCount: 0,
            },
        });
        await publish(c.editor, revision.id);
        // The CLI has all files at once.
        const expected = generate(
            generateDataset(
                [
                    'notes.tyndale.xml' as const,
                    'intros.tyndale.xml' as const,
                    'summaries.tyndale.xml' as const,
                    'profiles.tyndale.xml' as const,
                ].map((name) => ({
                    name,
                    fileType: 'commentary/tyndale-xml',
                    content: new TextDecoder().decode(files[name]),
                    metadata: commentaryMetadata(c.id) as never,
                })),
                new DOMParser()
            )
        );
        // The CLI keeps only the first file of a book, so its books are put together here.
        expect(read(`${folderOf(c.id)}books.json`)).toMatchObject({
            commentary: { totalNumberOfProfiles: 2, numberOfBooks: 2 },
            books: [
                {
                    id: 'GEN',
                    introduction: 'About Genesis',
                    introductionSummary: 'In short',
                    firstChapterNumber: 1,
                    lastChapterNumber: 2,
                },
                {
                    id: 'EXO',
                    introduction: 'About Exodus',
                    firstChapterNumber: null,
                },
            ],
        });
        const profile = `${folderOf(c.id)}profiles/the-serpent.json`;
        expect(read(profile)).toMatchObject({
            content: ['A snake'],
            profile: { subject: 'About TheSerpent' },
        });
        expect(expected.has(profile)).toBe(true);
        expect(read(`${folderOf(c.id)}profiles.json`)).toMatchObject({
            profiles: [{ id: 'adam' }, { id: 'the-serpent' }],
        });
        expect(read(`${folderOf(c.id)}complete.json`)).toMatchObject({
            commentary: { sha256: revision.contentSha256 },
            books: [{ id: 'GEN', chapters: [{}, {}] }, { id: 'EXO' }],
            profiles: [{ id: 'adam' }, { id: 'the-serpent' }],
        });
        // Nobody gets a link to a profile that isn't there yet.
        const uploads = bucket.log.map((l) => l.path);
        expect(uploads.indexOf(profile)).toBeLessThan(
            uploads.indexOf(`${folderOf(c.id)}profiles.json`)
        );
    });

    it('reads the zip of a SWORD module', async () => {
        const c = await createCommentary();
        const text = unique('In the beginning');
        const archive = await zip(
            swordModule('Test', {
                ot: [
                    ['GEN', 0, 0, 'About Genesis'],
                    ['GEN', 1, 0, 'About the chapter'],
                    ['GEN', 1, 1, `<p>${text}</p>`],
                    ['EXO', 2, 3, 'Bulrushes'],
                ],
                nt: [['JHN', 3, 16, 'For God']],
            })
        );
        const url = `https://example.org/${c.id}.zip`;
        fakes.websites.set(url, () => new Response(archive));
        const { id } = await newRevision(c.editor, c.path);
        await putFiles(c.editor, id, commentaryFile(c.id));
        await expectOk(
            api(c.editor, 'POST', `/v1/revisions/${id}/import-url`, { url })
        );
        const { revision } = await importRevision(c.editor, id);
        expect(revision).toMatchObject({
            state: 'ready',
            report: {
                books: [
                    { id: 'GEN', path: 'mods.d/test.conf', verses: 1 },
                    { id: 'EXO', verses: 1 },
                    { id: 'JHN', verses: 1 },
                ],
                errorCount: 0,
                warningCount: 0,
            },
        });
        await publish(c.editor, revision.id);
        expect(read(`${folderOf(c.id)}GEN/1.json`)).toMatchObject({
            book: { introduction: 'About Genesis' },
            chapter: {
                introduction: 'About the chapter',
                content: [{ number: 1, content: [text] }],
            },
        });
        expect(read(`${folderOf(c.id)}EXO/2.json`)).toMatchObject({
            nextChapterApiLink: `${folderOf(c.id)}JHN/3.json`,
        });

        // The .conf file stays the same when only the text changes.
        const next = await newRevision(c.editor, c.path, { fromVersion: 1 });
        await putFiles(c.editor, next.id, {
            ...swordModule('Test', {
                ot: [['GEN', 1, 1, 'Changed']],
                nt: [['JHN', 3, 16, 'For God']],
            }),
        });
        await publish(
            c.editor,
            (await importRevision(c.editor, next.id)).revision.id
        );
        expect(read(`${folderOf(c.id)}GEN/1.json`)).toMatchObject({
            chapter: { content: [{ content: ['Changed'] }] },
        });
        expect(bucket.paths(`${folderOf(c.id)}EXO/`)).toEqual([]);
    });

    it('has audio', async () => {
        const c = await createCommentary();
        const { revision } = await importFiles(c, {
            ...commentaryFile(c.id),
            'notes.csv': genesisAndExodus(),
            'audio/ann/GEN/1.mp3': mp3(),
            'audio/ann/GEN/1.audioTimings.json': encode('[0.5, 3]'),
            'audio/ann/LEV/1.mp3': mp3(),
        });
        expect(revision.report).toMatchObject({
            audio: [{ reader: 'ann', chapters: 1, timings: 1 }],
            errorCount: 0,
            warnings: [{ code: 'audio_unused', book: 'LEV' }],
        });
        await publish(c.editor, revision.id);
        const folder = folderOf(c.id);
        const recording = `${folder}GEN/1.ann.mp3`;
        expect(bucket.contentType.get(recording)).toBe('audio/mpeg');
        expect(read(`${folder}GEN/1.json`)).toMatchObject({
            thisChapterAudioLinks: { ann: env.API_URL + recording },
            thisChapterAudioTimings: {
                ann: `${folder}GEN/1.ann.audioTimings.json`,
            },
        });
        expect(read(`${folder}GEN/2.json`)).toMatchObject({
            previousChapterAudioLinks: { ann: env.API_URL + recording },
        });
        expect(read(`${folder}GEN/2.json`)).not.toHaveProperty(
            'thisChapterAudioLinks'
        );
        expect(read(`${folder}GEN/1.ann.audioTimings.json`)).toMatchObject({
            commentaryId: c.id,
            verses: [0.5, 3],
        });
        for (const path of bucket.paths(folder)) {
            expect(bucket.files.get(path)?.text).not.toContain('recording:');
        }
    });

    it('finds out that the API already has what the CLI has uploaded', async () => {
        const admin = await createUser({ admin: true });
        const { groupId, editor } = await createCommentary();
        const id = `test-${crypto.randomUUID().slice(0, 13)}`;
        const text = genesisAndExodus();
        const metadata = CommentaryMetadataSchema.parse(commentaryMetadata(id));
        const { books } = parseCommentaryFile(
            new TextDecoder().decode(text),
            'commentary/csv',
            metadata
        );
        const booksPath = `${folderOf(id)}books.json`;
        bucket.files.set(booksPath, { text: 'by the CLI', hash: '' });
        await expectOk(
            api(admin, 'PUT', `/v1/system/publications/commentary/${id}`, {
                ...cliPublication(id),
                files: [booksPath],
                sha256: hashCommentaryContent(
                    metadata,
                    books.map((b) => ({ sha256: b.sha256 ?? '' })),
                    []
                ),
                merged: { [LIST]: { commentaries: [{ id }] } },
            })
        );
        const path = `/v1/resources/commentary/${id}`;
        await expectOk(api(admin, 'POST', `${path}/adopt`, { groupId }));
        const { revision } = await importFiles(
            { editor, path },
            { ...commentaryFile(id), 'notes.csv': text }
        );
        expect(revision.state).toBe('published');
        expect(await expectOk(api(editor, 'GET', path))).toMatchObject({
            status: 'published',
            liveRevisionId: revision.id,
        });
        expect(bucket.files.get(booksPath)?.text).toBe('by the CLI');
    });

    it('can be rolled back and unpublished', async () => {
        const c = await createCommentary();
        const first = await publishFiles(c, {
            ...commentaryFile(c.id),
            'notes.csv': genesisAndExodus(),
        });
        const before = bucket.files.get(`${folderOf(c.id)}GEN/1.json`)?.hash;
        await publishFiles(c, {
            ...commentaryFile(c.id),
            'notes.csv': csv(
                ['Genesis', '', '', ''],
                ['', '', 'Genesis 1:1', unique('Other')]
            ),
        });
        expect(bucket.paths(`${folderOf(c.id)}EXO/`)).toEqual([]);
        await publish(c.editor, first.id);
        expect(bucket.files.get(`${folderOf(c.id)}GEN/1.json`)?.hash).toBe(
            before
        );
        const { id } = await expectOk(
            api<JobBody>(c.owner, 'POST', `${c.path}/unpublish`)
        );
        await finishJob(c.owner, id);
        expect(bucket.paths(folderOf(c.id))).toEqual([]);
        expect(JSON.stringify(read(LIST))).not.toContain(c.id);
    });
});

describe('the guide for agents', () => {
    it('has a CSV file that works', () => {
        const [, example = ''] =
            /```\n(book,.*?)```/s.exec(GUIDES.commentaries.text()) ?? [];
        const { books, result } = parseCommentaryFile(
            example,
            'commentary/csv',
            CommentaryMetadataSchema.parse(commentaryMetadata('test'))
        );
        expect(result.issues).toMatchObject({ errorCount: 0, warningCount: 0 });
        expect(books).toMatchObject([
            {
                id: 'GEN',
                introduction: 'The introduction to the book.',
                chapters: [
                    {
                        chapter: {
                            introduction: 'The introduction to the chapter.',
                            content: [
                                {
                                    content: [
                                        'The notes on the verse. He says "good".',
                                    ],
                                },
                                { number: 3 },
                            ],
                        },
                    },
                    { chapter: { number: 2 } },
                ],
            },
        ]);
    });
});

describe('checking a commentary', () => {
    const check = async (files: Files, values?: object) => {
        const c = await createCommentary();
        const { revision } = await importFiles(c, {
            ...commentaryFile(c.id, values),
            ...files,
        });
        return revision;
    };

    it('needs metadata without a short name', async () => {
        const { state, report } = await check(
            { 'a.csv': genesisAndExodus() },
            { shortName: 'X' }
        );
        expect(state).toBe('failed');
        expect(codesOf(report)).toEqual(['metadata_invalid']);
    });

    it('accepts license terms, which the API has no field for', async () => {
        const { state } = await check(
            { 'a.csv': genesisAndExodus() },
            {
                license: {
                    publicDomain: true,
                    commercialUse: 'allowed',
                    derivatives: 'allowed',
                    attribution: 'not-required',
                    copyleft: false,
                },
            }
        );
        expect(state).toBe('ready');
    });

    it.each<[string, () => Files, string[]]>([
        ['no files', () => ({}), ['no_source_files']],
        [
            'files that it can’t read',
            () => ({ 'a.usfm': encode(unique('x')) }),
            ['no_source_files', 'ignored_file'],
        ],
        [
            'a file without notes',
            () => ({ 'a.csv': encode(`a,b,c,d ${unique('')}\n`) }),
            ['no_source_files'],
        ],
        [
            'an unknown book',
            () => ({ 'a.csv': csv(['Nowhere', '', '', unique('x')]) }),
            ['parse_error'],
        ],
        [
            'broken XML',
            () => ({ 'a.xml': encode(`<items>${unique('')}`) }),
            ['parse_error'],
        ],
        [
            'two introductions of a book',
            () => ({
                'a.csv': csv(['Genesis', '', '', unique('One')]),
                'b.csv': csv(['Genesis', '', '', unique('Two')]),
            }),
            ['duplicate_introduction'],
        ],
        [
            'a chapter that is there twice',
            () => ({
                'a.csv': csv(
                    ['Genesis', '', '', unique('One')],
                    ['', '1', '', 'A'],
                    ['', '1', '', 'B']
                ),
            }),
            ['duplicate_chapter'],
        ],
        [
            'two profiles with the same ID',
            () => ({
                'a.xml': tyndale({
                    type: 'Profile',
                    refs: 'Gen.1.1',
                    name: 'Adam',
                    body: unique('One'),
                }),
                'b.xml': tyndale(
                    {
                        type: 'Profile',
                        refs: 'Gen.1.1',
                        name: 'Adam',
                        body: unique('Two'),
                    },
                    { type: 'StudyNote', refs: 'Gen.1.1', body: 'x' }
                ),
            }),
            ['duplicate_profile'],
        ],
        [
            'a profile that would be another file',
            () => ({
                'a.xml': tyndale(
                    {
                        type: 'Profile',
                        refs: 'Gen.1.1',
                        name: '../../eng_kjv/books',
                        body: unique('One'),
                    },
                    { type: 'StudyNote', refs: 'Gen.1.1', body: 'x' }
                ),
            }),
            ['profile_invalid'],
        ],
        [
            'a module without its files',
            () => ({
                'mods.d/a.conf': encode(
                    `# ${unique('')}\n[A]\nModDrv=zCom\nDataPath=./modules/comments/zcom/a/\n`
                ),
            }),
            ['parse_error'],
        ],
        [
            'a module that is a Bible',
            () => ({
                'mods.d/a.conf': encode(
                    `# ${unique('')}\n[A]\nModDrv=zText\nDataPath=./modules/a/\n`
                ),
            }),
            ['parse_error'],
        ],
    ])('does not accept %s', async (_, files, codes) => {
        const { state, report } = await check(files());
        expect(state).toBe('failed');
        expect(codesOf(report).sort()).toEqual(codes.sort());
    });

    it('puts the notes of two files on the same verse together', async () => {
        const c = await createCommentary();
        const { revision } = await importFiles(c, {
            ...commentaryFile(c.id),
            'a.csv': csv(
                ['Genesis', '', '', unique('One')],
                ['', '', 'Genesis 1:2', 'Second'],
                ['', '', 'Genesis 1:3', 'Third']
            ),
            'b.csv': csv(
                ['Genesis', '', '', ''],
                ['', '1', '', 'About the chapter'],
                ['', '', 'Genesis 1:1', unique('First')],
                ['', '', 'Genesis 1:2', 'More']
            ),
        });
        expect(codesOf(revision.report)).toEqual(['duplicate_verse']);
        await publish(c.editor, revision.id);
        expect(read(`${folderOf(c.id)}GEN/1.json`)).toMatchObject({
            chapter: {
                introduction: 'About the chapter',
                content: [
                    { number: 1 },
                    { number: 2, content: ['Second', 'More'] },
                    { number: 3 },
                ],
            },
        });
    });

    it('never fails because of what is in a file', () => {
        const metadata = CommentaryMetadataSchema.parse(
            commentaryMetadata('test')
        );
        const types: CommentaryFileType[] = [
            'commentary/csv',
            'commentary/tyndale-xml',
            'commentary/sword',
        ];
        const contents = [
            '',
            '{',
            '"',
            'null',
            '{"entries":[{}]}',
            '<items/>',
            '<item typename="Profile" name="a"><refs/><body/><title/></item>',
            'a\nGenesis\n,x\n,,Genesis 1:x,\n,,1:1,"',
            '\0\ud800',
        ];
        for (const type of types) {
            for (const content of contents) {
                expect(() =>
                    parseCommentaryFile(content, type, metadata)
                ).not.toThrow();
            }
        }
    });
});

describe('comparing versions of a commentary', () => {
    it('finds the changed introductions, notes, audio and profiles', async () => {
        const c = await createCommentary();
        const text = unique('Old');
        const filesOf = (intro: string, chapter: string, note: string) => ({
            ...commentaryFile(c.id),
            'a.csv': csv(
                ['Genesis', '', '', intro],
                ['', '1', '', chapter],
                ['', '', 'Genesis 1:1', note],
                ['', '', 'Genesis 1:2', 'Same']
            ),
        });
        const profile = (name: string, body: string) =>
            tyndale({ type: 'Profile', refs: 'Gen.1.1', name, body });
        await publishFiles(c, {
            ...filesOf('Intro', 'Chapter', text),
            'p.xml': profile('Adam', text),
        });
        const { revision } = await importFiles(c, {
            ...filesOf('Better', 'Changed', 'New'),
            'p.xml': profile('Eve', text),
            'audio/ann/GEN/1.mp3': mp3(),
        });
        const diff = await expectOk(
            api<z.infer<typeof RevisionDiffSchema>>(
                c.editor,
                'GET',
                `/v1/revisions/${revision.id}/diff`
            )
        );
        expect(diff).toMatchObject({
            books: [{ id: 'GEN', change: 'changed' }],
            chapters: { added: 0, changed: 1, removed: 0 },
            verses: { added: 0, changed: 1, removed: 0 },
            changedVerses: ['GEN 1:1'],
            profiles: [
                { id: 'adam', subject: 'About Adam', change: 'removed' },
                { id: 'eve', subject: 'About Eve', change: 'added' },
            ],
        });
        const book = await expectOk(
            api<z.infer<typeof BookDiffSchema>>(
                c.editor,
                'GET',
                `/v1/revisions/${revision.id}/diff/GEN`
            )
        );
        expect(book.fields).toEqual([
            { field: 'introduction', before: 'Intro', after: 'Better' },
        ]);
        expect(book.chapters).toMatchObject([
            {
                number: 1,
                differences: [
                    { type: 'introduction', before: 'Chapter' },
                    { type: 'verse', verse: 1, before: text, after: 'New' },
                    { type: 'audio', after: 'ann (audio)' },
                ],
            },
        ]);
    });

    it('leaves out what is the same in long notes', () => {
        const same = 'word '.repeat(5000);
        const [a, b] = shorten(`${same}old${same}`, `${same}new${same}`);
        expect(a).toContain(' old');
        expect(b).toContain(' new');
        expect(a.length).toBeLessThan(500);
        expect(a.startsWith('…') && a.endsWith('…')).toBe(true);
        expect(shorten('a', 'b')).toEqual(['a', 'b']);
        const [, added] = shorten('', same);
        expect(added).toHaveLength(2001);
    });
});

describe('previewing a commentary', () => {
    it('shows its files, without a link to Seed Bible', async () => {
        const c = await createCommentary();
        const { revision } = await importFiles(c, {
            ...commentaryFile(c.id),
            'notes.csv': genesisAndExodus(),
            'p.xml': tyndale({
                type: 'Profile',
                refs: 'Gen.1.1',
                name: 'Adam',
                body: unique('One'),
            }),
        });
        const base = `/preview/${revision.id}`;
        for (const [path, content] of [
            ['books.json', { books: [{ id: 'GEN' }, { id: 'EXO' }] }],
            ['GEN/1.json', { numberOfVerses: 2 }],
            ['profiles/adam.json', { profile: { id: 'adam' } }],
            ['complete.json', { profiles: [{ id: 'adam' }] }],
        ] as const) {
            expect(
                (await api(c.editor, 'GET', `${base}${folderOf(c.id)}${path}`))
                    .body
            ).toMatchObject(content);
        }
        const link = await expectOk(
            api<z.infer<typeof PreviewLinkSchema>>(
                c.editor,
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
        expect(await response.json()).toMatchObject({
            commentary: { id: c.id },
        });
    });
});

describe('proposing audio for a commentary', () => {
    it('is possible for everyone', async () => {
        const c = await createCommentary();
        await publishFiles(c, {
            ...commentaryFile(c.id),
            'notes.csv': genesisAndExodus(),
        });
        const reader = await createUser();
        const { status, body } = await api<z.infer<typeof ProposalSchema>>(
            reader,
            'POST',
            `${c.path}/proposals`,
            { message: 'My voice' }
        );
        expect(status).toBe(201);
        expect(
            await api(
                reader,
                'PUT',
                `/v1/proposals/${body.id}/files/${encodeURIComponent('audio/ann/GEN/1.mp3')}`,
                mp3()
            )
        ).toMatchObject({ status: 200 });
    });
});

describe('removing versions of a commentary', () => {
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
    const filesOf = (id: string, text: string): Files => ({
        ...commentaryFile(id),
        'intro.csv': csv(['Genesis', '', '', id]),
        'notes.csv': csv(
            ['Genesis', '', '', ''],
            ['', '', 'Genesis 1:1', text]
        ),
        'exodus.csv': csv(['Exodus', '', '', id]),
        'p.xml': tyndale({
            type: 'Profile',
            refs: 'Gen.1.1',
            name: 'Adam',
            body: text,
        }),
    });

    it('deletes what was made of it, except for what others have', async () => {
        const c = await createCommentary();
        const old = await importFiles(c, filesOf(c.id, unique('Must go')));
        const { revision } = await importFiles(c, filesOf(c.id, unique('New')));
        const [before, after] = [
            await keysOf(old.revision.id),
            await keysOf(revision.id),
        ];
        const admin = await createUser({ admin: true });
        await expectOk(
            api(
                admin,
                'POST',
                `${c.path}/sources/${old.revision.number}/purge`,
                { reason: 'A takedown' }
            )
        );
        const gone = before.filter((k) => !after.includes(k));
        // The book that was put together, and the profiles.
        expect(gone).toHaveLength(2);
        expect(await Promise.all(gone.map(exists))).toEqual([false, false]);
        expect(await Promise.all(after.map(exists))).toEqual([
            true,
            true,
            true,
        ]);
        await publish(c.editor, revision.id);
        // The files can still be imported again.
        const again = await importFiles(c, filesOf(c.id, unique('Again')));
        expect(again.revision.state).toBe('ready');
    });

    it('deletes what was made for a commentary that was deleted long ago', async () => {
        const c = await createCommentary();
        const { revision } = await importFiles(
            c,
            filesOf(c.id, unique('Text'))
        );
        const keys = await keysOf(revision.id);
        await expectOk(api(c.owner, 'DELETE', c.path));
        await client`update resources set deleted_at = now() - interval '31 days'
            where kind = 'commentary' and id = ${c.id}`;
        expect(await cleanUpDeleted(db, env.STAGING_BUCKET)).toBeGreaterThan(0);
        expect(keys).toHaveLength(3);
        expect(await Promise.all(keys.map(exists))).toEqual([
            false,
            false,
            false,
        ]);
        expect(await keysOf(revision.id)).toEqual([]);
    });
});
