import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';
import {
    ApiTranslationSummary,
    compareOpenBibleEntry,
    estimateBooksFromScope,
    fetchOpenBibleCatalog,
    getBooksFromDownload,
    getOpenBibleListingUrl,
    isSameLanguage,
    normalizeName,
    OPEN_BIBLE_HISTORY_FILE,
    OPEN_BIBLE_REPORT_FILE,
    OPEN_BIBLE_USER_AGENT,
    OpenBibleBlockedError,
    OpenBibleEntry,
    parseOpenBibleListingPage,
    parseRscRows,
    scanOpenBible,
} from './open-bible.js';

const FIXTURE = path.resolve(
    __dirname,
    'test-fixtures',
    'open-bible-listing.html'
);

const encoder = new TextEncoder();

async function createZip(files: Record<string, string>): Promise<Uint8Array> {
    const writer = new Uint8ArrayWriter();
    const zip = new ZipWriter(writer);
    for (const [file, content] of Object.entries(files)) {
        await zip.add(file, new Uint8ArrayReader(encoder.encode(content)));
    }
    await zip.close();
    return await writer.getData();
}

function entry(overrides: Partial<OpenBibleEntry> = {}): OpenBibleEntry {
    return {
        slug: 'akurumi-nt',
        language: 'Kurama',
        name: 'Akurumi NT',
        provider: 'The Seed Company',
        description: 'Kurama: Akurumi NT Portion (New Testament)',
        scope: 'NEW TESTAMENT',
        country: 'NIGERIA',
        licenses: [{ type: 'CC_BY_SA' }],
        downloads: [
            {
                type: 'text',
                format: 'USFM',
                url: 'https://api.open.bible/artifactContent/usfm-1',
            },
        ],
        ...overrides,
    };
}

function apiTranslation(
    overrides: Partial<ApiTranslationSummary> = {}
): ApiTranslationSummary {
    return {
        id: 'krh_itd',
        name: 'Akurumi NT',
        englishName: 'Kurama: Akurumi NT Portion (New Testament)',
        language: 'krh',
        languageEnglishName: 'Kurama',
        numberOfBooks: 7,
        ...overrides,
    };
}

function listingHtml(
    rows: string[],
    pagination = { currentPage: 0, totalPages: 1, totalItems: 1 }
): string {
    const payload =
        [
            ...rows,
            `ff:["$","$L42",null,${JSON.stringify({ ...pagination, itemsPerPage: 20 })}]`,
        ].join('\n') + '\n';
    return `<html><body><script>self.__next_f.push([1,${JSON.stringify(payload)}])</script></body></html>`;
}

function cardRow(id: string, e: OpenBibleEntry): string {
    const card = [
        '$',
        'div',
        e.slug,
        {
            className: 'rounded-xl border bg-card',
            children: [
                [
                    '$',
                    '$L2b',
                    null,
                    { downloads: e.downloads, projectSlug: e.slug },
                ],
                [
                    '$',
                    'span',
                    null,
                    {
                        className: 'rounded-full bg-green-700',
                        children: e.scope,
                    },
                ],
                [
                    '$',
                    '$L5',
                    null,
                    {
                        href: `/bibles/${e.slug}`,
                        children: [
                            [
                                '$',
                                'h3',
                                null,
                                { children: [e.language, ': ', e.name] },
                            ],
                        ],
                    },
                ],
            ],
        },
    ];
    return `${id}:${JSON.stringify(card)}`;
}

describe('parseRscRows()', () => {
    it('should parse JSON rows and skip imports', () => {
        const rows = parseRscRows('1:I[123,[],""]\n2:["$","div",null,{}]\n');
        expect(rows.has('1')).toBe(false);
        expect(rows.get('2')).toEqual(['$', 'div', null, {}]);
    });

    it('should parse text rows by their byte length', () => {
        const text = 'héllo\nworld';
        const length = Buffer.byteLength(text).toString(16);
        const rows = parseRscRows(`a:T${length},${text}b:"next"\n`);
        expect(rows.get('a')).toBe(text);
        expect(rows.get('b')).toBe('next');
    });
});

describe('parseOpenBibleListingPage()', () => {
    it('should parse the translations and pagination of a saved listing page', async () => {
        const page = parseOpenBibleListingPage(
            await readFile(FIXTURE, 'utf-8')
        );

        expect(page.currentPage).toBe(0);
        expect(page.totalPages).toBe(51);
        expect(page.totalItems).toBe(1014);
        expect(page.entries).toHaveLength(20);

        const akurumi = page.entries.find((e) => e.slug === 'akurumi-nt');
        expect(akurumi).toEqual({
            slug: 'akurumi-nt',
            language: 'Kurama',
            name: 'Akurumi NT',
            provider: 'The Seed Company',
            description: 'Kurama: Akurumi NT Portion (New Testament)',
            scope: 'NEW TESTAMENT',
            country: 'NIGERIA',
            licenses: [
                {
                    type: 'CC_BY_SA',
                    url: 'http://creativecommons.org/licenses/by-sa/4.0',
                },
            ],
            downloads: [
                {
                    type: 'text',
                    format: 'USX',
                    url: 'https://api.open.bible/artifactContent/209e9f7e-98cd-4482-944c-30ab40e50292',
                },
                {
                    type: 'text',
                    format: 'USFM',
                    url: 'https://api.open.bible/artifactContent/1313213a-a6de-4e21-ac07-125b715c37d3',
                },
                {
                    type: 'text',
                    format: 'RTF',
                    url: 'https://api.open.bible/artifactContent/ab417585-ca7e-411b-a6e8-665e70c3e21e',
                },
            ],
        });
    });

    it('should resolve cards whose contents are in other rows', async () => {
        const page = parseOpenBibleListingPage(
            await readFile(FIXTURE, 'utf-8')
        );
        const greek = page.entries.find((e) =>
            e.slug.startsWith('1904-patriarchal-greek')
        );
        expect(greek).toMatchObject({
            language: 'Greek, Ancient',
            name: '1904 Patriarchal Greek New Testament (with 20 corrections from later editions)',
            scope: 'NEW TESTAMENT',
            country: 'GREECE',
        });
    });

    it('should keep slugs with non-ASCII characters', async () => {
        const page = parseOpenBibleListingPage(
            await readFile(FIXTURE, 'utf-8')
        );
        expect(page.entries.map((e) => e.slug)).toContain(
            'mak-osɨrisira-akaman-aghuuŋ-ko-iesusɨm-mbɨsevisir-gumasi'
        );
    });
});

describe('getOpenBibleListingUrl()', () => {
    it('should leave the page parameter out of the first page', () => {
        expect(getOpenBibleListingUrl(0)).toBe('https://open.bible/bibles');
        expect(getOpenBibleListingUrl(3, 'https://example.com/')).toBe(
            'https://example.com/bibles?page=3'
        );
    });
});

describe('fetchOpenBibleCatalog()', () => {
    const originalFetch = global.fetch;
    afterEach(() => {
        global.fetch = originalFetch;
    });

    it('should fetch every page of the listing', async () => {
        const pages = [
            listingHtml([cardRow('1', entry({ slug: 'a' }))], {
                currentPage: 0,
                totalPages: 2,
                totalItems: 2,
            }),
            listingHtml([cardRow('1', entry({ slug: 'b' }))], {
                currentPage: 1,
                totalPages: 2,
                totalItems: 2,
            }),
        ];
        const urls: string[] = [];
        global.fetch = jest.fn(async (url: string) => {
            urls.push(url);
            const index = url.endsWith('?page=1') ? 1 : 0;
            return {
                ok: true,
                status: 200,
                text: async () => pages[index],
            };
        }) as any;

        const catalog = await fetchOpenBibleCatalog();
        expect(urls).toEqual([
            'https://open.bible/bibles',
            'https://open.bible/bibles?page=1',
        ]);
        expect(catalog.map((e) => e.slug)).toEqual(['a', 'b']);
    });

    it('should identify itself with its User-Agent', async () => {
        const headers: Record<string, string>[] = [];
        global.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
            headers.push(init?.headers as Record<string, string>);
            return {
                ok: true,
                status: 200,
                text: async () =>
                    listingHtml([cardRow('1', entry({ slug: 'a' }))]),
            };
        }) as any;

        await fetchOpenBibleCatalog();
        expect(headers).toEqual([
            { 'User-Agent': OPEN_BIBLE_USER_AGENT, Accept: 'text/html' },
        ]);
        expect(OPEN_BIBLE_USER_AGENT).toMatch(
            /^helloao-bible-api-scanner\/\S+ \(\+https:\/\/bible\.helloao\.org\/docs\/\)$/
        );

        headers.length = 0;
        await fetchOpenBibleCatalog({ userAgent: 'my-scanner/2.0' });
        expect(headers[0]['User-Agent']).toBe('my-scanner/2.0');
    });

    it('should explain how to work around a Cloudflare block', async () => {
        global.fetch = jest.fn(async () => ({
            ok: false,
            status: 403,
            statusText: 'Forbidden',
        })) as any;
        await expect(fetchOpenBibleCatalog()).rejects.toThrow(
            OpenBibleBlockedError
        );
    });

    it('should read saved pages from a directory', async () => {
        const dir = await mkdtemp(path.join(tmpdir(), 'open-bible-pages-'));
        try {
            await writeFile(
                path.join(dir, 'page-1.html'),
                await readFile(FIXTURE, 'utf-8')
            );
            const catalog = await fetchOpenBibleCatalog({
                openBiblePagesDir: dir,
            });
            expect(catalog).toHaveLength(20);
        } finally {
            await rm(dir, { recursive: true, force: true });
        }
    });
});

describe('names and languages', () => {
    it('should normalize names', () => {
        expect(normalizeName('Biblica® Open New Arabic Version™ 2012')).toBe(
            'open new arabic version 2012'
        );
        expect(normalizeName('Apurinã')).toBe('apurina');
    });

    it('should match language names in any order', () => {
        expect(isSameLanguage('Greek, Ancient', 'Ancient Greek')).toBe(true);
        expect(isSameLanguage('Arabic, Standard', 'Arabic')).toBe(true);
        expect(isSameLanguage('Arabic', 'Tunisian Arabic')).toBe(false);
        expect(isSameLanguage('', '')).toBe(false);
    });

    it('should estimate books from the scope', () => {
        expect(estimateBooksFromScope('BIBLE')).toBe(66);
        expect(estimateBooksFromScope('NEW TESTAMENT')).toBe(27);
        expect(estimateBooksFromScope('PORTIONS')).toBeUndefined();
    });
});

describe('compareOpenBibleEntry()', () => {
    it('should find translations in languages that are not in the API', () => {
        expect(
            compareOpenBibleEntry(entry({ language: 'Acholi' }), [
                apiTranslation(),
            ])
        ).toMatchObject({ status: 'new', openBibleBooks: 27, estimated: true });
    });

    it('should find translations that do not match any translation in their language', () => {
        expect(
            compareOpenBibleEntry(
                entry({ name: 'Something Else', description: undefined }),
                [apiTranslation()]
            )
        ).toMatchObject({
            status: 'new-in-language',
            sameLanguage: ['krh_itd'],
        });
    });

    it('should match by the description and flag a larger scope', () => {
        expect(
            compareOpenBibleEntry(entry({ name: 'Other name' }), [
                apiTranslation({ name: 'Akurumi' }),
            ])
        ).toMatchObject({
            status: 'possibly-expanded',
            apiTranslationId: 'krh_itd',
            apiBooks: 7,
            openBibleBooks: 27,
        });
    });

    it('should match names that only differ by generic words', () => {
        expect(
            compareOpenBibleEntry(
                entry({
                    slug: 'abureni',
                    language: 'Abureni',
                    name: 'Abureni',
                    description: 'Abureni: Abureni NT Portions (New Testament)',
                }),
                [
                    apiTranslation({
                        id: 'mgj_lis',
                        name: 'Abureni NT',
                        englishName: 'Abureni NT',
                        languageEnglishName: 'Abureni',
                        numberOfBooks: 13,
                    }),
                ]
            )
        ).toMatchObject({
            status: 'possibly-expanded',
            apiTranslationId: 'mgj_lis',
        });
    });

    it('should use counted books instead of the scope', () => {
        expect(
            compareOpenBibleEntry(entry(), [apiTranslation()], ['MAT', 'MRK'])
        ).toMatchObject({ status: 'covered', openBibleBooks: 2 });
    });

    it('should find the books that the API does not have', () => {
        expect(
            compareOpenBibleEntry(
                entry(),
                [apiTranslation({ numberOfBooks: 2 })],
                ['MAT', 'MRK', 'LUK'],
                ['MAT', 'MRK']
            )
        ).toMatchObject({ status: 'expanded', extraBooks: ['LUK'] });
    });

    it('should ignore translations without text files', () => {
        expect(
            compareOpenBibleEntry(
                entry({
                    downloads: [
                        { type: 'audio', format: 'MP3', url: 'https://x' },
                    ],
                }),
                []
            ).status
        ).toBe('not-text');
    });
});

describe('getBooksFromDownload()', () => {
    it('should read the books of a zip of USFM and USX files', async () => {
        const zip = await createZip({
            'release/41MAT.usfm': '\\id MAT\n\\c 1\n',
            'release/00FRT.usfm': '\\id FRT front matter\n',
            'release/USX_1/GEN.usx':
                '<usx version="3.0"><book code="GEN" style="id"/></usx>',
            'release/metadata.xml': '<DBLMetadata/>',
        });
        expect(await getBooksFromDownload(zip)).toEqual(['GEN', 'MAT']);
    });

    it('should read the books of a single USFM file', async () => {
        expect(
            await getBooksFromDownload(
                encoder.encode('﻿\\id JHN\n\\c 1\n\\id ACT\n')
            )
        ).toEqual(['JHN', 'ACT']);
    });
});

describe('scanOpenBible()', () => {
    const originalFetch = global.fetch;
    let dir: string;
    let files: Record<string, Uint8Array>;

    beforeEach(async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'open-bible-'));
        files = {};
        global.fetch = jest.fn(async (url: string) => {
            if (url.endsWith('/books.json')) {
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        books: [{ id: 'MAT' }, { id: 'MRK' }],
                    }),
                };
            }
            const file = files[url];
            if (!file) {
                return { ok: false, status: 404, statusText: 'Not Found' };
            }
            return {
                ok: true,
                status: 200,
                arrayBuffer: async () => file.slice().buffer,
            };
        }) as any;
    });

    afterEach(async () => {
        global.fetch = originalFetch;
        await rm(dir, { recursive: true, force: true });
    });

    it('should track additions and changes between scans', async () => {
        const api = [apiTranslation({ numberOfBooks: 2 })];
        files['https://api.open.bible/artifactContent/usfm-1'] =
            await createZip({
                'MAT.usfm': '\\id MAT\n',
                'MRK.usfm': '\\id MRK\n',
            });

        const first = await scanOpenBible(dir, {
            catalog: [entry()],
            apiTranslations: api,
            date: new Date('2026-01-01T00:00:00Z'),
        });
        // The scope suggested more books, but the file only has the books the API already has
        expect(first.state.entries['akurumi-nt'].comparison).toMatchObject({
            status: 'covered',
            openBibleBooks: 2,
        });
        expect(first.changes.added.map((c) => c.slug)).toEqual(['akurumi-nt']);
        expect(await readdir(path.join(dir, 'downloads'))).toEqual([
            'akurumi-nt.usfm.zip',
        ]);

        // A new file with more books is uploaded, and a new translation is added
        files['https://api.open.bible/artifactContent/usfm-2'] =
            await createZip({
                'MAT.usfm': '\\id MAT\n',
                'MRK.usfm': '\\id MRK\n',
                'LUK.usfm': '\\id LUK\n',
            });
        files['https://api.open.bible/artifactContent/new'] =
            encoder.encode('\\id GEN\n');
        const second = await scanOpenBible(dir, {
            catalog: [
                entry({
                    downloads: [
                        {
                            type: 'text',
                            format: 'USFM',
                            url: 'https://api.open.bible/artifactContent/usfm-2',
                        },
                    ],
                }),
                entry({
                    slug: 'acoli',
                    language: 'Acholi',
                    name: 'Acoli Bible',
                    description: undefined,
                    scope: 'PORTIONS',
                    downloads: [
                        {
                            type: 'text',
                            format: 'USFM',
                            url: 'https://api.open.bible/artifactContent/new',
                        },
                    ],
                }),
            ],
            apiTranslations: api,
            date: new Date('2026-02-01T00:00:00Z'),
        });

        expect(second.changes.added.map((c) => c.slug)).toEqual(['acoli']);
        expect(second.changes.changed.map((c) => c.slug)).toEqual([
            'akurumi-nt',
        ]);
        expect(
            second.changes.newCandidates.map((c) => [c.slug, c.status])
        ).toEqual([
            ['akurumi-nt', 'expanded'],
            ['acoli', 'new'],
        ]);
        expect(second.state.entries['akurumi-nt']).toMatchObject({
            firstSeenDate: '2026-01-01T00:00:00.000Z',
            lastChangedDate: '2026-02-01T00:00:00.000Z',
            books: ['MAT', 'MRK', 'LUK'],
            comparison: { status: 'expanded', extraBooks: ['LUK'] },
        });
        expect(second.state.entries['acoli'].comparison).toMatchObject({
            status: 'new',
            openBibleBooks: 1,
        });

        // The translation is removed from open.bible
        const third = await scanOpenBible(dir, {
            catalog: [
                entry({
                    slug: 'acoli',
                    language: 'Acholi',
                    name: 'Acoli Bible',
                    description: undefined,
                    downloads: [
                        {
                            type: 'text',
                            format: 'USFM',
                            url: 'https://api.open.bible/artifactContent/new',
                        },
                    ],
                }),
            ],
            apiTranslations: api,
            date: new Date('2026-03-01T00:00:00Z'),
        });
        expect(third.changes.removed.map((c) => c.slug)).toEqual([
            'akurumi-nt',
        ]);
        expect(third.state.entries['akurumi-nt'].removedDate).toBe(
            '2026-03-01T00:00:00.000Z'
        );

        const history = (
            await readFile(path.join(dir, OPEN_BIBLE_HISTORY_FILE), 'utf-8')
        )
            .trim()
            .split('\n')
            .map((line) => JSON.parse(line));
        expect(history.map((h) => h.date)).toEqual([
            '2026-01-01T00:00:00.000Z',
            '2026-02-01T00:00:00.000Z',
            '2026-03-01T00:00:00.000Z',
        ]);

        const report = await readFile(
            path.join(dir, OPEN_BIBLE_REPORT_FILE),
            'utf-8'
        );
        expect(report).toContain('## Not in the API (1)');
        expect(report).toContain(
            '[Acoli Bible](https://open.bible/bibles/acoli)'
        );
    });

    it('should not download files again when they have not changed', async () => {
        files['https://api.open.bible/artifactContent/usfm-1'] =
            encoder.encode('\\id MAT\n');
        const options = {
            catalog: [entry({ language: 'Acholi' })],
            apiTranslations: [],
        };
        await scanOpenBible(dir, options);
        (global.fetch as jest.Mock).mockClear();
        await scanOpenBible(dir, options);
        expect(global.fetch).not.toHaveBeenCalled();
    });

    it('should send the User-Agent with file downloads', async () => {
        files['https://api.open.bible/artifactContent/usfm-1'] =
            encoder.encode('\\id MAT\n');
        await scanOpenBible(dir, {
            catalog: [entry({ language: 'Acholi' })],
            apiTranslations: [],
            userAgent: 'my-scanner/2.0',
        });
        expect(global.fetch).toHaveBeenCalledWith(
            'https://api.open.bible/artifactContent/usfm-1',
            { headers: { 'User-Agent': 'my-scanner/2.0' } }
        );
    });

    it('should keep going when a file cannot be downloaded', async () => {
        const result = await scanOpenBible(dir, {
            catalog: [entry({ language: 'Acholi' })],
            apiTranslations: [],
        });
        expect(result.state.entries['akurumi-nt']).toMatchObject({
            downloadError: expect.stringContaining('404'),
            comparison: { status: 'new', estimated: true },
        });

        // The next scan tries again
        files['https://api.open.bible/artifactContent/usfm-1'] =
            encoder.encode('\\id MAT\n');
        const retried = await scanOpenBible(dir, {
            catalog: [entry({ language: 'Acholi' })],
            apiTranslations: [],
        });
        expect(retried.state.entries['akurumi-nt']).toMatchObject({
            books: ['MAT'],
            comparison: { status: 'new', openBibleBooks: 1 },
        });
        expect(
            retried.state.entries['akurumi-nt'].downloadError
        ).toBeUndefined();
    });
});
