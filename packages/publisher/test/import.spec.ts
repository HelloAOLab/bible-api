import { describe, expect, it } from 'vitest';
import { parseSource } from '../src/imports/parse-source.js';
import { TranslationMetadataSchema } from '../src/imports/metadata.js';
import type { ReportError } from '../src/imports/report.js';
import { isStorable, toStorable } from '../src/imports/storable.js';
import { useFakeServices } from './helpers/publisher.js';
import {
    bsbFiles,
    createTranslation,
    encode,
    importFiles,
    metadataFile,
    metadataFor,
    usfm,
    type Files,
} from './helpers/sources.js';
import { METADATA_CASES } from './metadata-cases.js';

useFakeServices();

it('imports the BSB', { timeout: 60_000 }, async () => {
    const translation = await createTranslation();
    const { revision, job, files } = await importFiles(
        translation,
        bsbFiles(translation.id)
    );
    expect(revision.report?.errors).toEqual([]);
    expect(revision).toMatchObject({
        state: 'ready',
        number: 1,
        unchanged: false,
        contentSha256: expect.stringMatching(/^[0-9a-f]{64}$/) as string,
    });
    expect(revision.report).toMatchObject({ chapterCount: 1189 });
    expect(revision.report?.books).toHaveLength(66);
    expect(revision.report?.books[0]).toMatchObject({
        id: 'GEN',
        name: 'Genesis',
        path: '01GENBSB.usfm',
        chapters: 50,
        verses: 1533,
    });
    expect(revision.report?.books.at(-1)?.id).toBe('REV');
    expect(job).toMatchObject({
        state: 'succeeded',
        stepsDone: 66,
        stepsTotal: 66,
    });
    expect(files).toHaveLength(67);
});

type Expected = Partial<ReportError>;
/** Every way that an import can fail because of its files, with what the report has to say. */
const FAILURES: Record<string, (id: string) => [Files, Expected]> = {
    'an unknown book': (id) => [
        { 'metadata.json': metadataFile(id), 'XYZ.usfm': usfm('XYZ') },
        { code: 'unknown_book', path: 'XYZ.usfm', book: 'XYZ' },
    ],
    'no license': (id) => [
        {
            'metadata.json': metadataFile(id, { licenseUrl: undefined }),
            'GEN.usfm': usfm('GEN'),
        },
        {
            code: 'license_required',
            path: 'metadata.json',
            message: expect.stringContaining('licenseUrl') as string,
        },
    ],
    'metadata.json that is not JSON': (id) => [
        {
            'metadata.json': encode(`{\n  "id": "${id}",\n  oops\n}`),
            'GEN.usfm': usfm('GEN'),
        },
        { code: 'metadata_invalid', path: 'metadata.json', line: 3, column: 3 },
    ],
    'metadata.json with a wrong value': (id) => [
        {
            'metadata.json': metadataFile(id, { direction: 'up' }),
            'GEN.usfm': usfm('GEN'),
        },
        {
            code: 'metadata_invalid',
            path: 'metadata.json',
            message: expect.stringMatching(/^direction: /) as string,
        },
    ],
    'a link that runs code': (id) => [
        {
            'metadata.json': metadataFile(id, {
                website: 'javascript:alert(1)',
            }),
            'GEN.usfm': usfm('GEN'),
        },
        {
            code: 'metadata_invalid',
            message: expect.stringMatching(/^website: /) as string,
        },
    ],
    'metadata.json with characters that the database refuses': (id) => [
        {
            'metadata.json': metadataFile(id, { name: 'a\u0000b' }),
            'GEN.usfm': usfm('GEN'),
        },
        {
            code: 'metadata_invalid',
            message: 'It has characters that can’t be in a text',
        },
    ],
    'the metadata of another translation': () => [
        {
            'metadata.json': metadataFile('eng_other'),
            'GEN.usfm': usfm('GEN'),
        },
        { code: 'id_mismatch', path: 'metadata.json' },
    ],
    'no metadata.json': () => [
        { 'GEN.usfm': usfm('GEN') },
        { code: 'metadata_missing', path: 'metadata.json' },
    ],
    'nothing to parse': (id) => [
        { 'metadata.json': metadataFile(id), 'README.txt': encode(id) },
        { code: 'no_source_files' },
    ],
    'only front matter': (id) => [
        { 'metadata.json': metadataFile(id), 'FRT.usfm': usfm('FRT') },
        { code: 'no_source_files' },
    ],
    'broken XML': (id) => [
        {
            'metadata.json': metadataFile(id),
            'MAT.usx': encode(
                `<usx version="3.0">\n<book code="MAT" style="id">${id}</book>\n<chapter number="1" </usx>`
            ),
        },
        { code: 'parse_error', path: 'MAT.usx', line: 3 },
    ],
    'USFM with a verse before the first chapter': (id) => [
        {
            'metadata.json': metadataFile(id),
            'GEN.usfm': encode(`\\id GEN ${id}\n\\h Genesis\n\\v 1 Text`),
        },
        { code: 'parse_error', path: 'GEN.usfm', line: 3 },
    ],
    'a file without a book ID': (id) => [
        {
            'metadata.json': metadataFile(id),
            'GEN.usfm': encode(`\\h ${id}\n\\c 1\n\\p\n\\v 1 Text`),
        },
        { code: 'missing_book_id', path: 'GEN.usfm' },
    ],
    'text that is not UTF-8': (id) => [
        {
            'metadata.json': metadataFile(id),
            'GEN.usfm': new Uint8Array([
                ...encode(`\\id GEN ${id}\n`),
                0xe9,
                0x20,
            ]),
        },
        { code: 'not_utf8', path: 'GEN.usfm' },
    ],
    'the same book twice': (id) => [
        {
            'metadata.json': metadataFile(id),
            'a.usfm': usfm('GEN'),
            'b.usfm': usfm('GEN'),
        },
        {
            code: 'duplicate_book',
            path: 'b.usfm',
            message: expect.stringContaining('a.usfm') as string,
        },
    ],
    'the same chapter twice': (id) => [
        {
            'metadata.json': metadataFile(id),
            'GEN.usfm': encode(
                `\\id GEN ${id}\n\\h Genesis\n\\c 1\n\\p\n\\v 1 A\n\\c 1\n\\p\n\\v 1 B`
            ),
        },
        { code: 'duplicate_chapter', path: 'GEN.usfm', chapter: 1 },
    ],
    'a book without chapters': (id) => [
        {
            'metadata.json': metadataFile(id),
            'GEN.usfm': encode(`\\id GEN ${id}\n\\h Genesis`),
        },
        { code: 'empty_book', path: 'GEN.usfm', book: 'GEN' },
    ],
    'a Codex file with the wrong structure': (id) => [
        {
            'metadata.json': metadataFile(id),
            'GEN.codex': encode(JSON.stringify({ cells: [{ kind: id }] })),
        },
        { code: 'parse_error', path: 'GEN.codex' },
    ],
};

it.each(Object.entries(FAILURES))(
    'fails with a report for %s, and keeps the sources',
    async (_, make) => {
        const translation = await createTranslation();
        const [files, error] = make(translation.id);
        const { revision, job, ...details } = await importFiles(
            translation,
            files
        );
        expect(revision).toMatchObject({
            state: 'failed',
            contentSha256: null,
            report: {
                errorCount: 1,
                errors: [expect.objectContaining(error) as unknown],
            },
        });
        expect(job?.state).toBe('failed');
        // They are the files of the source version now.
        expect(details.files.map((f) => f.path).sort()).toEqual(
            Object.keys(files).sort()
        );
    }
);

it.each(Object.entries(METADATA_CASES))(
    'says what is wrong with %s in the metadata',
    async (_, { values, issues }) => {
        const translation = await createTranslation();
        const { revision } = await importFiles(translation, {
            'metadata.json': metadataFile(translation.id, values),
            'GEN.usfm': usfm('GEN'),
        });
        expect(revision.report?.errors.map((e) => e.message)).toEqual(
            issues.map((i) => `${i.path}: ${i.message}`)
        );
    }
);

it('reports problems that do not matter as warnings', async () => {
    const translation = await createTranslation();
    const { revision } = await importFiles(translation, {
        'metadata.json': metadataFile(translation.id),
        'README.txt': encode(translation.id),
        'FRT.usfm': usfm('FRT'),
        'GEN.usfm': encode(
            `\\id GEN ${translation.id}\n\\h Genesis\n\\c 1\n\\p\n\\v 1 A\n\\v 3 C\n\\v 3 C\n\\c 2\n\\c 51\n\\p\n\\v 1 A`
        ),
    });
    expect(revision.state).toBe('ready');
    const { report } = revision;
    expect(report).toMatchObject({
        errorCount: 0,
        chapterCount: 3,
        verseCount: 3,
    });
    expect(report?.warnings).toEqual(
        expect.arrayContaining(
            [
                { code: 'ignored_file', path: 'README.txt' },
                { code: 'peripheral_book', path: 'FRT.usfm', book: 'FRT' },
                {
                    code: 'missing_verses',
                    path: 'GEN.usfm',
                    book: 'GEN',
                    chapter: 1,
                },
                {
                    code: 'duplicate_verse',
                    path: 'GEN.usfm',
                    book: 'GEN',
                    chapter: 1,
                },
                {
                    code: 'empty_chapter',
                    path: 'GEN.usfm',
                    book: 'GEN',
                    chapter: 2,
                },
                { code: 'extra_chapters', path: 'GEN.usfm', book: 'GEN' },
                { code: 'missing_chapters', path: 'GEN.usfm', book: 'GEN' },
            ].map((w) => expect.objectContaining(w) as unknown)
        )
    );
    expect(report?.warningCount).toBe(7);
});

it('replaces what the database can’t store in reports', () => {
    const value = { a: ['x\0y', { '\uD800': '😀\uDE00' }], b: null, c: 1 };
    expect(isStorable(value)).toBe(false);
    const stored = toStorable(value);
    expect(stored).toEqual({
        a: ['x\uFFFDy', { '\uFFFD': '😀\uFFFD' }],
        b: null,
        c: 1,
    });
    expect(isStorable(stored)).toBe(true);
});

it('keeps an endless list of problems short', async () => {
    const chapters = Array.from({ length: 700 }, (_, i) => `\\c ${i + 1}\n`);
    const { result } = parseSource(
        `\\id GEN\n\\h Genesis\n${chapters.join('')}`,
        'usfm',
        TranslationMetadataSchema.parse(metadataFor('eng_x'))
    );
    expect(result.issues.warnings).toHaveLength(50);
    expect(result.issues.warningCount).toBeGreaterThanOrEqual(700);
    await Promise.resolve();
});

describe('USFM', () => {
    const parse = (text: string) =>
        parseSource(
            `\\id GEN\n\\h Genesis\n\\c 1\n\\p\n${text}`,
            'usfm',
            TranslationMetadataSchema.parse(metadataFor('eng_x'))
        );

    it('gives the same content as USX', () => {
        const { books } = parse(
            '\\v 1 See \\+ref Ps. 1|PSA 1:1\\+ref*.\n\\ms BOOK 2\n\\q1 One\n\\q1 Two'
        );
        const usx = parseSource(
            '<usx version="3.0"><book code="GEN" style="id"/><para style="h">Genesis</para><chapter number="1" style="c"/>' +
                '<para style="p"><verse number="1" style="v"/>See Ps. 1.</para>\n<para style="q1">One</para>\n' +
                '<para style="q1">Two<verse eid="GEN 1:1"/></para></usx>',
            'usx',
            TranslationMetadataSchema.parse(metadataFor('eng_x'))
        );
        expect(books).toHaveLength(1);
        expect(books).toEqual(usx.books);
    });

    it('has no numbers that would keep the parser busy', () => {
        expect(parse('\\v 1 A\n\\v 999999999 B').result).toMatchObject({
            books: [],
            issues: { errors: [{ code: 'parse_error', line: 6, column: 1 }] },
        });
    });

    it('has no paragraphs that would keep the parser busy', () => {
        const { errors } = parse(`\\v 1 ${'\\add a\\add* b '.repeat(20_000)}`)
            .result.issues;
        expect(errors).toMatchObject([
            {
                code: 'parse_error',
                message: expect.stringContaining('too many parts') as string,
            },
        ]);
        // The line would be one of the USX.
        expect(errors[0]).not.toHaveProperty('line');
    });

    it('reports a missing verse once', () => {
        expect(parse('\\v 1 A\n\\v 3 C').result.issues.warnings).toEqual([
            expect.objectContaining({ code: 'missing_verses' }),
            expect.objectContaining({ code: 'missing_chapters' }),
        ]);
    });
});

describe('what is parsed again', () => {
    it('is nothing, if only the metadata changes', async () => {
        const translation = await createTranslation();
        const { id } = translation;
        const first = await importFiles(translation, {
            'metadata.json': metadataFile(id),
            'GEN.usfm': usfm('GEN'),
        });
        const second = await importFiles(
            translation,
            { 'metadata.json': metadataFile(id, { licenseNotice: 'New' }) },
            { fromVersion: 1 }
        );
        expect(second.revision.state).toBe('ready');
        expect(second.revision.report?.books).toEqual(
            first.revision.report?.books
        );
        expect(second.revision.contentSha256).not.toBe(
            first.revision.contentSha256
        );
    });
});
