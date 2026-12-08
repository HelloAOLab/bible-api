import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';
import {
    chooseSources,
    copyBooksFromList,
    createSourceReport,
    findBookGaps,
    findDuplicateTranslations,
    formatGaps,
    getBookGroup,
    readTranslationBooks,
    SourceChoice,
    updateSourceChoiceGaps,
} from './source-choices.js';
import { sourceAllTranslations } from './actions.js';
import { fetchEBibleMetadata } from './ebible.js';
import {
    fetchFetchBibleCatalog,
    FETCH_BIBLE_MARKER_FILE,
    FetchBibleCatalogEntry,
} from './fetch-bible.js';
import { EBibleSource, FetchBibleSource } from './prisma-gen/client.js';

jest.mock('./conversion.js', () => ({
    ...jest.requireActual('./conversion.js'),
    findBibleMultiConverterJar: jest.fn(async () => '/fake/converter.jar'),
    promptForBibleMultiConverter: jest.fn(async () => null),
    convertUsfmToUsx3: jest.fn(async () => true),
}));
jest.mock('./ebible.js', () => ({
    fetchEBibleMetadata: jest.fn(),
}));
jest.mock('./fetch-bible.js', () => ({
    ...jest.requireActual('./fetch-bible.js'),
    fetchFetchBibleCatalog: jest.fn(),
}));

const encoder = new TextEncoder();

function ebibleSource(overrides: Partial<EBibleSource> = {}): EBibleSource {
    return {
        id: 'engtest',
        translationId: 'eng_test',
        title: 'Test Bible',
        shortTitle: 'Test',
        textDirection: 'ltr',
        languageCode: 'eng',
        copyright: 'Public Domain',
        description: 'Test',
        oldTestamentBooks: 0,
        oldTestamentChapters: 0,
        oldTestamentVerses: 0,
        newTestamentBooks: 2,
        newTestamentChapters: 2,
        newTestamentVerses: 2,
        apocryphaBooks: 0,
        apocryphaChapters: 0,
        apocryphaVerses: 0,
        redistributable: 'TRUE' as any,
        FCBHID: 'ENGTST',
        sourceDate: '2024-01-01T00:00:00.000Z' as any,
        updateDate: '2024-01-01T00:00:00.000Z' as any,
        usfmDownloadDate: null,
        usfmDownloadPath: null,
        usfmZipUrl: null,
        usfmZipEtag: null,
        sha256: 'abc123',
        usfmPreprocessingVersion: null,
        ...overrides,
    };
}

function fetchBibleEntry(
    books: string[],
    overrides: Partial<FetchBibleSource> = {}
): FetchBibleCatalogEntry {
    const source: FetchBibleSource = {
        id: 'eng_fbt',
        translationId: 'eng_fbt',
        languageCode: 'eng',
        name: 'Test',
        englishName: 'Test',
        abbreviation: 'TST',
        textDirection: 'ltr',
        year: 2024,
        ebibleId: 'engtest',
        sourceService: 'ebible',
        sourceFormat: 'usfm',
        sourceUpdated: null,
        sourceRevision: null,
        attribution: null,
        attributionUrl: null,
        gitCommitSha: null,
        gitTreeSha: `tree-${books.join('-')}`,
        downloadDate: null,
        downloadPath: null,
        sha256: `sha-${books.join('-')}`,
        usfmPreprocessingVersion: null,
        ...overrides,
    };
    return {
        source,
        item: {
            name: {
                local: 'Test',
                local_abbrev: '',
                english: 'Test',
                english_abbrev: 'TST',
            },
            year: 2024,
            books_ot: [],
            books_nt: books,
            direction: 'ltr',
            copyright: {
                licenses: [{ license: 'public', url: null }],
                attribution: '',
                attribution_url: '',
            },
            tags: [],
        } as any,
        meta: {} as any,
        books,
        collectionUrl: 'https://example.com/collection',
    };
}

function choice(overrides: Partial<SourceChoice> = {}): SourceChoice {
    return {
        translationId: 'eng_test',
        ebible: { id: 'engtest', OT: 0, NT: 2, DC: 0 },
        fetchBible: {
            id: 'eng_fbt',
            translationId: 'eng_fbt',
            ...copyBooksFromList(['mat', 'mrk', 'luk']),
        },
        chosen: 'fetch-bible',
        gaps: [],
        ...overrides,
    };
}

describe('getBookGroup()', () => {
    it('should find the part of the Bible of a book', () => {
        expect(getBookGroup('GEN')).toBe('OT');
        expect(getBookGroup('mal')).toBe('OT');
        expect(getBookGroup('MAT')).toBe('NT');
        expect(getBookGroup('REV')).toBe('NT');
        expect(getBookGroup('TOB')).toBe('DC');
        expect(getBookGroup('FRT')).toBeUndefined();
    });
});

describe('copyBooksFromList()', () => {
    it('should count the books in each part and sort them', () => {
        expect(
            copyBooksFromList(['rev', 'GEN', 'mat', 'MAT', 'tob', 'frt'])
        ).toEqual({
            OT: 1,
            NT: 2,
            DC: 1,
            books: ['GEN', 'MAT', 'REV', 'TOB'],
        });
    });
});

describe('findBookGaps()', () => {
    it('should list the books that the chosen copy is missing when both lists are known', () => {
        // The chosen copy has 20 books, the other has 10, but only the other has Revelation
        const nt = [
            'MAT',
            'MRK',
            'LUK',
            'JHN',
            'ACT',
            'ROM',
            '1CO',
            '2CO',
            'GAL',
            'EPH',
            'PHP',
            'COL',
            '1TH',
            '2TH',
            '1TI',
            '2TI',
            'TIT',
            'PHM',
            'HEB',
            'JAS',
        ];
        const chosen = copyBooksFromList(nt);
        const other = copyBooksFromList([...nt.slice(0, 9), 'REV']);
        expect(findBookGaps(chosen, other)).toEqual([
            { group: 'NT', books: ['REV'], atLeast: 1 },
        ]);
        expect(findBookGaps(other, chosen)).toEqual([
            {
                group: 'NT',
                books: nt.slice(9),
                atLeast: 11,
            },
        ]);
    });

    it('should find books that are certainly missing from the counts', () => {
        expect(
            findBookGaps(
                { OT: 39, NT: 5, DC: 0 },
                copyBooksFromList(['mat', 'mrk', 'luk', 'jhn', 'act', 'rom'])
            )
        ).toEqual([{ group: 'NT', atLeast: 1 }]);
    });

    it('should report books that may be missing when the counts do not tell', () => {
        // The other copy has fewer NT books, but they may be different ones
        expect(
            findBookGaps(copyBooksFromList(['mat', 'mrk', 'luk']), {
                OT: 0,
                NT: 2,
                DC: 0,
            })
        ).toEqual([{ group: 'NT', atLeast: 0 }]);
    });

    it('should not report a part that the chosen copy has completely', () => {
        expect(
            findBookGaps({ OT: 0, NT: 27, DC: 0 }, { OT: 0, NT: 5, DC: 0 })
        ).toEqual([]);
    });

    it('should report deuterocanonical books, which have no complete set', () => {
        expect(
            findBookGaps({ OT: 39, NT: 27, DC: 7 }, { OT: 39, NT: 27, DC: 7 })
        ).toEqual([{ group: 'DC', atLeast: 0 }]);
    });
});

describe('formatGaps()', () => {
    it('should describe the gaps', () => {
        expect(
            formatGaps([
                { group: 'NT', books: ['REV'], atLeast: 1 },
                { group: 'OT', atLeast: 3 },
                { group: 'DC', atLeast: 0 },
            ])
        ).toBe('NT: REV; OT: at least 3 books; DC: may be missing books');
    });
});

describe('chooseSources()', () => {
    it('should choose the copy with the most books and keep the eBible translation ID', () => {
        const choices = chooseSources(
            [ebibleSource()],
            [fetchBibleEntry(['mat', 'mrk', 'luk'])]
        );
        expect(choices).toEqual([
            expect.objectContaining({
                translationId: 'eng_test',
                chosen: 'fetch-bible',
                ebible: { id: 'engtest', OT: 0, NT: 2, DC: 0 },
                fetchBible: expect.objectContaining({
                    id: 'eng_fbt',
                    NT: 3,
                    books: ['MAT', 'MRK', 'LUK'],
                }),
            }),
        ]);
    });

    it('should prefer eBible when both copies have the same number of books', () => {
        expect(
            chooseSources(
                [ebibleSource()],
                [fetchBibleEntry(['mat', 'rev'])]
            )[0].chosen
        ).toBe('ebible');
    });

    it('should match by translation ID when fetch.bible does not know the eBible ID', () => {
        const choices = chooseSources(
            [ebibleSource()],
            [
                fetchBibleEntry(['mat'], {
                    id: 'eng_test',
                    translationId: 'eng_test',
                    ebibleId: null,
                }),
                fetchBibleEntry(['mat'], {
                    id: 'eng_other',
                    translationId: 'eng_other',
                    ebibleId: null,
                }),
            ]
        );
        expect(choices.map((c) => c.fetchBible.id)).toEqual(['eng_test']);
    });
});

describe('updateSourceChoiceGaps()', () => {
    it('should compare the chosen copy with the other one', () => {
        const c = updateSourceChoiceGaps(
            choice({
                ebible: { id: 'engtest', ...copyBooksFromList(['mat', 'rev']) },
            })
        );
        expect(c.gaps).toEqual([{ group: 'NT', books: ['REV'], atLeast: 1 }]);
    });
});

describe('files', () => {
    let dir: string;
    beforeEach(async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'source-choices-'));
    });
    afterEach(async () => {
        await rm(dir, { recursive: true, force: true });
    });

    it('should read the books of a translation directory', async () => {
        await writeFile(path.join(dir, '41MAT.usfm'), '\\id MAT Test\n\\c 1\n');
        await writeFile(
            path.join(dir, 'REV.usx'),
            '<?xml version="1.0"?><usx version="3.0"><book code="REV" style="id"/></usx>'
        );
        await writeFile(path.join(dir, 'metadata.json'), '{}');
        expect(await readTranslationBooks(dir)).toEqual(['MAT', 'REV']);
        expect(
            await readTranslationBooks(path.join(dir, 'missing'))
        ).toBeUndefined();
    });

    it('should find translation IDs in more than one directory', async () => {
        for (const p of ['a/eng_web', 'a/eng_kjv', 'b/ENG_WEB', 'b/eng_bsb']) {
            await mkdir(path.join(dir, p), { recursive: true });
        }
        await writeFile(path.join(dir, 'a', 'ignorelist.txt'), '');
        expect(
            await findDuplicateTranslations([
                path.join(dir, 'a'),
                path.join(dir, 'b'),
                path.join(dir, 'missing'),
            ])
        ).toEqual([
            {
                translationId: 'eng_web',
                dirs: [path.join(dir, 'a'), path.join(dir, 'b')],
            },
        ]);
    });
});

describe('createSourceReport()', () => {
    it('should list the copies that are missing books', () => {
        const missing = updateSourceChoiceGaps(
            choice({
                ebible: { id: 'engtest', ...copyBooksFromList(['mat', 'rev']) },
            })
        );
        const possibly = updateSourceChoiceGaps(
            choice({
                translationId: 'eng_two',
                ebible: { id: 'engtwo', OT: 0, NT: 2, DC: 0 },
            })
        );
        const report = createSourceReport(
            [missing, possibly],
            [{ translationId: 'eng_web', dirs: ['a', 'b'] }]
        );
        expect(report).toContain('## Missing books (1)');
        expect(report).toContain(
            '| eng_test | fetch-bible | engtest | 2 (2 NT) | eng_fbt | 3 (3 NT) | NT: REV |'
        );
        expect(report).toContain('## Possibly missing books (1)');
        expect(report).toContain('NT: may be missing books');
        expect(report).toContain('## Downloaded from fetch.bible (2)');
        expect(report).toContain('| eng_web | a, b |');
    });
});

describe('sourceAllTranslations() source choices', () => {
    const originalFetch = global.fetch;
    let dir: string;
    let ebibleDir: string;
    let fetchBibleDir: string;
    let reportPath: string;

    async function createZip(
        files: Record<string, string>
    ): Promise<Uint8Array> {
        const writer = new Uint8ArrayWriter();
        const zip = new ZipWriter(writer);
        for (const [file, content] of Object.entries(files)) {
            await zip.add(file, new Uint8ArrayReader(encoder.encode(content)));
        }
        await zip.close();
        return await writer.getData();
    }

    beforeEach(async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'source-all-'));
        ebibleDir = path.join(dir, 'ebible');
        fetchBibleDir = path.join(dir, 'fetch-bible');
        reportPath = path.join(dir, 'source-report.md');
        const zip = await createZip({
            '41MATengtest.usfm': '\\id MAT\n\\c 1\n\\p\n\\v 1 Text.\n',
            '96REVengtest.usfm': '\\id REV\n\\c 1\n\\p\n\\v 1 Text.\n',
        });
        global.fetch = jest.fn(async (url: any) => {
            const u = String(url);
            if (u.includes('details.php')) {
                return new Response('engtest_usfm.zip');
            }
            if (u.endsWith('_usfm.zip')) {
                return new Response(zip);
            }
            const book = /([a-z0-9]{3})\.usfm$/i.exec(u)?.[1] ?? 'MAT';
            return new Response(
                `\\id ${book.toUpperCase()}\n\\c 1\n\\p\n\\v 1 Text.\n`
            );
        }) as any;
        (fetchEBibleMetadata as jest.Mock).mockResolvedValue([ebibleSource()]);
    });

    afterEach(async () => {
        global.fetch = originalFetch;
        await rm(dir, { recursive: true, force: true });
    });

    const run = () =>
        sourceAllTranslations(ebibleDir, undefined, {
            db: path.join(dir, 'bible-api.db'),
            convertToUsx3: false,
            fetchBibleDir,
            includeOsis: false,
            includeBsb: false,
            reportPath,
        });

    it('should use the copy with the most books and remove the other one', async () => {
        // eBible's copy (Matthew and Revelation) was downloaded before
        await mkdir(path.join(ebibleDir, 'eng_test'), { recursive: true });
        await writeFile(
            path.join(ebibleDir, 'eng_test', 'MAT.usfm'),
            '\\id MAT\n'
        );
        await writeFile(
            path.join(ebibleDir, 'eng_test', 'REV.usfm'),
            '\\id REV\n'
        );

        // fetch.bible's copy has more books, but not Revelation
        (fetchFetchBibleCatalog as jest.Mock).mockResolvedValue([
            fetchBibleEntry(['mat', 'mrk', 'luk']),
        ]);
        const first = await run();

        expect(first.downloaded).toEqual(['eng_test']);
        // fetch.bible's copy keeps eBible's translation ID
        expect(
            existsSync(
                path.join(fetchBibleDir, 'eng_test', FETCH_BIBLE_MARKER_FILE)
            )
        ).toBe(true);
        expect(
            JSON.parse(
                await readFile(
                    path.join(fetchBibleDir, 'eng_test', 'metadata.json'),
                    'utf-8'
                )
            ).id
        ).toBe('eng_test');
        // eBible's copy is removed so that only one copy is imported
        expect(existsSync(path.join(ebibleDir, 'eng_test'))).toBe(false);
        expect(first.duplicates).toEqual([]);
        expect(first.sourceChoices).toEqual([
            expect.objectContaining({
                chosen: 'fetch-bible',
                gaps: [{ group: 'NT', books: ['REV'], atLeast: 1 }],
            }),
        ]);
        const report = await readFile(reportPath, 'utf-8');
        expect(report).toContain('## Missing books (1)');
        expect(report).toContain('NT: REV');

        // fetch.bible's copy loses books, so eBible's copy is used again
        (fetchFetchBibleCatalog as jest.Mock).mockResolvedValue([
            fetchBibleEntry(['mat']),
        ]);
        const second = await run();

        expect(second.downloaded).toEqual(['eng_test']);
        expect(existsSync(path.join(fetchBibleDir, 'eng_test'))).toBe(false);
        expect(
            await readTranslationBooks(path.join(ebibleDir, 'eng_test'))
        ).toEqual(['MAT', 'REV']);
        expect(second.sourceChoices).toEqual([
            expect.objectContaining({ chosen: 'ebible', gaps: [] }),
        ]);
    });

    it('should replace the copy in place when both sources share a directory', async () => {
        (fetchFetchBibleCatalog as jest.Mock).mockResolvedValue([
            fetchBibleEntry(['mat']),
        ]);
        const shared = () =>
            sourceAllTranslations(ebibleDir, undefined, {
                db: path.join(dir, 'bible-api.db'),
                convertToUsx3: false,
                includeOsis: false,
                includeBsb: false,
                reportPath,
            });
        // eBible's copy has as many books, so it is used
        await shared();
        expect(
            await readTranslationBooks(path.join(ebibleDir, 'eng_test'))
        ).toEqual(['MAT', 'REV']);

        // fetch.bible's copy gains books, so it replaces eBible's copy
        (fetchFetchBibleCatalog as jest.Mock).mockResolvedValue([
            fetchBibleEntry(['mat', 'mrk', 'luk']),
        ]);
        await shared();
        expect(
            existsSync(
                path.join(ebibleDir, 'eng_test', FETCH_BIBLE_MARKER_FILE)
            )
        ).toBe(true);
        expect(
            await readTranslationBooks(path.join(ebibleDir, 'eng_test'))
        ).toEqual(['MAT', 'MRK', 'LUK']);

        // And eBible's copy replaces it again when it has as many books
        (fetchFetchBibleCatalog as jest.Mock).mockResolvedValue([
            fetchBibleEntry(['mat']),
        ]);
        await shared();
        expect(
            existsSync(
                path.join(ebibleDir, 'eng_test', FETCH_BIBLE_MARKER_FILE)
            )
        ).toBe(false);
        expect(
            await readTranslationBooks(path.join(ebibleDir, 'eng_test'))
        ).toEqual(['MAT', 'REV']);
    });
});
