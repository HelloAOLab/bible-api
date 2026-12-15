import {
    mkdir,
    mkdtemp,
    readFile,
    readdir,
    rm,
    writeFile,
} from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
    TextReader,
    Uint8ArrayWriter,
    ZipWriter,
    configure,
} from '@zip.js/zip.js';
import { log } from '@helloao/tools';
import {
    convertOsisEpubFile,
    createIbtMarker,
    createIbtMetadata,
    fetchIbtTranslations,
    parseIbtMarker,
    findIbtEpubUrl,
    findIbtTranslations,
    getIbtPageUrl,
    IBT_ATTRIBUTION,
    IBT_EPUB_FILE,
    IBT_MARKER_FILE,
    IBT_TRANSLATIONS,
    IBT_RULES_URL,
    IbtTranslation,
    logOsisEpubConversion,
    selectIbtTranslations,
    sourceIbtTranslations,
    writeOsisEpubTranslation,
} from './ibt.js';
import type { OsisEpubConversion } from './osis-epub.js';

configure({ useWebWorkers: false });

const silentLogger: log.Logger = { log() {}, warn() {}, error() {} };
beforeEach(() => log.setLogger(silentLogger));
afterEach(() => log.setLogger(log.consoleLogger));

const translation: IbtTranslation = {
    page: 'uzbek/the-entire-bible/ebook/cyrillic',
    id: 'uzn_ibtc',
    language: 'uzn',
    englishName: 'Uzbek Bible, Cyrillic (IBT)',
    licenseStatus: 'cc-by-nc-nd',
    includeByDefault: true,
};

const ebookPage = `<!doctype html><html><body>
<a href="/sites/default/files/ebm/ebook/11f92957/uzn_cyrillic_Gen-Rev.azw3">AZW3</a>
<a href="/sites/default/files/ebm/ebook/67aa5c1f/uzn_cyrillic_Gen-Rev.pdf">PDF</a>
<a href="/sites/default/files/ebm/ebook/e16d18fc/uzn_cyrillic_Gen-Rev.epub">EPUB</a>
</body></html>`;

const EPUB_URL =
    'https://ibtrussia.org/sites/default/files/ebm/ebook/e16d18fc/uzn_cyrillic_Gen-Rev.epub';

const BOOKS = `<div class="xsl-toc-entry" title="toclevel-2"><small><i>Ибтидо</i></small></div>
<h1 id="Gen.1" class="xsl-toc-entry1" title="toclevel-3">1–БОБ</h1>
<p><span id="Gen.1.1"></span><sup class="xsl-verse-number">1</sup>Худо азалда осмон билан ерни яратди.</p>
<div class="xsl-toc-entry" title="toclevel-2"><small><i>Чиқиш</i></small></div>
<h1 id="Exod.1" class="xsl-toc-entry1" title="toclevel-3">1–БОБ</h1>
<p><span id="Exod.1.1"></span><sup class="xsl-verse-number">1</sup>Яъқуб билан бирга.</p>`;

/**
 * Creates an EPUB with a copyright page and the given books.
 * @param license true for the CC BY-NC-ND 4.0 license, false for none, or the text of the copyright page.
 * @param books The body of the document with the books.
 */
async function createEpub(
    license: boolean | string = true,
    books = BOOKS
): Promise<Uint8Array> {
    const writer = new Uint8ArrayWriter();
    const zip = new ZipWriter(writer);
    await zip.add(
        'META-INF/container.xml',
        new TextReader(
            '<container><rootfiles><rootfile full-path="content.opf"/></rootfiles></container>'
        )
    );
    await zip.add(
        'content.opf',
        new TextReader(`<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Муқаддас Китоб</dc:title></metadata>
<manifest><item id="a" href="a.xhtml"/><item id="b" href="b.xhtml"/></manifest><spine><itemref idref="a"/><itemref idref="b"/></spine></package>`)
    );
    await zip.add(
        'a.xhtml',
        new TextReader(
            `<html><body><p>${typeof license === 'string' ? license : license ? '© IBT; https://creativecommons.org/licenses/by-nc-nd/4.0/deed.ru' : '© IBT'}</p></body></html>`
        )
    );
    await zip.add(
        'b.xhtml',
        new TextReader(`<html><body>
${books}
</body></html>`)
    );
    await zip.close();
    return await writer.getData();
}

/**
 * A file that the mock server sends with HTTP validators, answering conditional requests like Apache does.
 */
interface MockFile {
    body: string | Uint8Array;
    etag?: string;
    lastModified?: string;
}

function mockFetch(pages: Record<string, string | Uint8Array | MockFile>) {
    const requested: string[] = [];
    const requests: { url: string; headers: Record<string, string> }[] = [];
    const fetch = async (url: string, init?: RequestInit) => {
        requested.push(url);
        const headers = (init?.headers ?? {}) as Record<string, string>;
        requests.push({ url, headers });
        const page = pages[url];
        if (page === undefined) {
            return new Response('Not found', { status: 404 });
        }
        const file: MockFile =
            typeof page === 'string' || page instanceof Uint8Array
                ? { body: page }
                : page;
        const responseHeaders: Record<string, string> = {};
        if (file.etag) responseHeaders['ETag'] = file.etag;
        if (file.lastModified)
            responseHeaders['Last-Modified'] = file.lastModified;
        const ifNoneMatch = headers['If-None-Match'];
        const notModified =
            ifNoneMatch !== undefined
                ? ifNoneMatch === file.etag
                : headers['If-Modified-Since'] !== undefined &&
                  headers['If-Modified-Since'] === file.lastModified;
        if (notModified) {
            return new Response(null, {
                status: 304,
                headers: responseHeaders,
            });
        }
        return new Response(file.body as any, {
            status: 200,
            headers: responseHeaders,
        });
    };
    return { fetch, requested, requests };
}

describe('IBT_TRANSLATIONS', () => {
    it('should have unique IDs and pages', () => {
        const ids = IBT_TRANSLATIONS.map((t) => t.id);
        const pages = IBT_TRANSLATIONS.map((t) => t.page);
        expect(new Set(ids).size).toBe(ids.length);
        expect(new Set(pages).size).toBe(pages.length);
    });

    it('should use ISO 639-3 language codes', () => {
        for (const t of IBT_TRANSLATIONS) {
            expect(t.language).toMatch(/^[a-z]{3}$/);
            expect(t.id.startsWith(`${t.language}_ibt`)).toBe(true);
        }
    });

    it('should only include texts whose EPUB states the CC BY-NC-ND license by default', () => {
        for (const t of IBT_TRANSLATIONS.filter((t) => t.includeByDefault)) {
            expect(t.licenseStatus).toBe('cc-by-nc-nd');
        }
    });
});

describe('findIbtEpubUrl()', () => {
    it('should find the EPUB link', () => {
        expect(findIbtEpubUrl(ebookPage, getIbtPageUrl(translation))).toBe(
            EPUB_URL
        );
    });

    it('should return null when the page has no EPUB', () => {
        expect(
            findIbtEpubUrl(
                '<a href="x.pdf">PDF</a>',
                getIbtPageUrl(translation)
            )
        ).toBeNull();
    });
});

describe('findIbtTranslations()', () => {
    it('should find translations by ID, page or URL', () => {
        expect(
            findIbtTranslations([
                'uzn_ibtc',
                'uzbek/the-entire-bible/ebook',
                'https://ibtrussia.org/uzbek/the-entire-bible/ebook/cyrillic?language_content_entity=und',
            ]).map((t) => t.id)
        ).toEqual(['uzn_ibtc', 'uzn_ibtl']);
    });

    it('should throw for unknown translations', () => {
        expect(() => findIbtTranslations(['xyz'])).toThrow(
            'Unknown IBT translation "xyz"'
        );
    });
});

describe('selectIbtTranslations()', () => {
    it('should default to the translations that are included by default', () => {
        expect(selectIbtTranslations({})).toEqual(
            IBT_TRANSLATIONS.filter((t) => t.includeByDefault)
        );
        expect(selectIbtTranslations({ all: true })).toEqual(IBT_TRANSLATIONS);
        expect(
            selectIbtTranslations({ translations: ['kaz_ibtc'] }).map(
                (t) => t.id
            )
        ).toEqual(['kaz_ibtc']);
    });
});

describe('createIbtMetadata()', () => {
    it('should use the CC BY-NC-ND license with the attribution that IBT requires', () => {
        expect(createIbtMetadata(translation)).toEqual({
            id: 'uzn_ibtc',
            name: 'Uzbek Bible, Cyrillic (IBT)',
            englishName: 'Uzbek Bible, Cyrillic (IBT)',
            shortName: 'UZN_IBTC',
            language: 'uzn',
            direction: 'ltr',
            website:
                'https://ibtrussia.org/uzbek/the-entire-bible/ebook/cyrillic',
            licenseUrl: 'https://creativecommons.org/licenses/by-nc-nd/4.0/',
            licenseNotice: `${IBT_ATTRIBUTION}. Downloaded from https://ibtrussia.org/uzbek/the-entire-bible/ebook/cyrillic.`,
            license: {
                attribution: 'required',
                commercialUse: 'not-allowed',
                derivatives: 'not-allowed',
                copyleft: false,
                publicDomain: false,
            },
        });
    });

    it('should not give copyrighted texts a license', () => {
        const kazakh = IBT_TRANSLATIONS.find((t) => t.id === 'kaz_ibtc')!;
        const metadata = createIbtMetadata(kazakh);
        expect(metadata.license).toBeNull();
        expect(metadata.licenseUrl).toBe('https://ibtrussia.org/rules');
        expect(metadata.licenseNotice).toContain('All rights reserved.');
    });
});

describe('fetchIbtTranslations()', () => {
    let dir: string;

    beforeEach(async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'ibt-'));
    });

    afterEach(async () => {
        await rm(dir, { recursive: true, force: true });
    });

    it('should download the EPUB from the ebook page and write USX files', async () => {
        const { fetch } = mockFetch({
            [getIbtPageUrl(translation)]: ebookPage,
            [EPUB_URL]: await createEpub(),
        });
        const out = path.join(dir, 'ibt');
        const downloaded = await fetchIbtTranslations(out, {
            translations: ['uzn_ibtc'],
            catalog: [translation],
            fetch,
        });
        expect(downloaded).toEqual(['uzn_ibtc']);
        const translationDir = path.join(out, 'uzn_ibtc');
        expect((await readdir(translationDir)).sort()).toEqual([
            'exo.usx',
            'gen.usx',
            IBT_MARKER_FILE,
            'metadata.json',
            IBT_EPUB_FILE,
        ]);
        expect(existsSync(`${translationDir}.partial`)).toBe(false);
        const metadata = JSON.parse(
            await readFile(path.join(translationDir, 'metadata.json'), 'utf-8')
        );
        expect(metadata.name).toBe('Муқаддас Китоб');
        expect(metadata.license.commercialUse).toBe('not-allowed');
        const gen = await readFile(
            path.join(translationDir, 'gen.usx'),
            'utf-8'
        );
        expect(gen).toContain('<para style="h">Ибтидо</para>');
        expect(gen).toContain(
            '<verse number="1" style="v" sid="GEN 1:1" />Худо азалда осмон билан ерни яратди.'
        );
        expect(
            await readFile(path.join(translationDir, IBT_MARKER_FILE), 'utf-8')
        ).toContain(`Source: ${EPUB_URL}`);
    });

    it('should leave translations that have not changed as they are', async () => {
        const pages = {
            [getIbtPageUrl(translation)]: ebookPage,
            [EPUB_URL]: await createEpub(),
        };
        const out = path.join(dir, 'ibt');
        await fetchIbtTranslations(out, {
            catalog: [translation],
            fetch: mockFetch(pages).fetch,
        });
        // A file that a rewrite would remove
        await writeFile(path.join(out, 'uzn_ibtc', 'kept.txt'), 'kept');
        const second = mockFetch(pages);
        expect(
            await fetchIbtTranslations(out, {
                catalog: [translation],
                fetch: second.fetch,
            })
        ).toEqual([]);
        // The EPUB is downloaded to find out whether it changed
        expect(second.requested).toEqual([
            getIbtPageUrl(translation),
            EPUB_URL,
        ]);
        expect(existsSync(path.join(out, 'uzn_ibtc', 'kept.txt'))).toBe(true);
    });

    it('should fail when the page has no EPUB', async () => {
        const { fetch } = mockFetch({
            [getIbtPageUrl(translation)]: '<a href="x.pdf">PDF</a>',
        });
        const { error } = await captureFailure(() =>
            fetchIbtTranslations(path.join(dir, 'ibt'), {
                catalog: [translation],
                fetch,
            })
        );
        expect(error?.message).toBe(
            'Failed to download 1 IBT translation(s): uzn_ibtc.'
        );
        expect(existsSync(path.join(dir, 'ibt', 'uzn_ibtc'))).toBe(false);
    });
});

/**
 * Captures what is logged while the given function runs.
 */
async function captureLogs<T>(fn: () => Promise<T>): Promise<{
    result: T;
    logs: string[];
    warnings: string[];
    errors: string[];
}> {
    const logs: string[] = [];
    const warnings: string[] = [];
    const errors: string[] = [];
    const previous = log.getLogger();
    log.setLogger({
        log: (m: any) => logs.push(String(m)),
        warn: (m: string) => warnings.push(m),
        error: (m: string) => errors.push(m),
    });
    try {
        return { result: await fn(), logs, warnings, errors };
    } finally {
        log.setLogger(previous);
    }
}

/**
 * Like {@link captureLogs}, but for functions that throw.
 */
async function captureFailure(fn: () => Promise<unknown>) {
    let error: unknown = null;
    const captured = await captureLogs(async () => {
        try {
            await fn();
        } catch (err) {
            error = err;
        }
    });
    return { ...captured, error: error as Error | null };
}

describe('IBT_TRANSLATIONS details', () => {
    it('should have an English name that names the publisher', () => {
        for (const t of IBT_TRANSLATIONS) {
            expect(t.englishName).toMatch(/\(IBT\)$/);
        }
    });

    it('should name the copyright holder of copyrighted texts', () => {
        for (const t of IBT_TRANSLATIONS) {
            if (t.licenseStatus === 'copyrighted') {
                expect(t.copyright).toBeTruthy();
                expect(t.includeByDefault).toBeFalsy();
            }
        }
    });

    it('should use pages on ibtrussia.org without a leading or trailing slash', () => {
        for (const t of IBT_TRANSLATIONS) {
            expect(t.page).toMatch(/^[a-z0-9-]+(\/[a-z0-9-]+)*$/);
            expect(t.page).toContain('/ebook');
            expect(getIbtPageUrl(t)).toBe(`https://ibtrussia.org/${t.page}`);
        }
    });

    it('should include the Uzbek Bible in both scripts by default', () => {
        const defaults = selectIbtTranslations({}).map((t) => t.id);
        expect(defaults).toContain('uzn_ibtc');
        expect(defaults).toContain('uzn_ibtl');
        expect(defaults).not.toContain('kaz_ibtc');
    });
});

describe('findIbtEpubUrl() details', () => {
    const pageUrl = 'https://ibtrussia.org/uzbek/the-entire-bible/ebook';

    it('should resolve relative links', () => {
        expect(findIbtEpubUrl('<a href="files/a.epub">E</a>', pageUrl)).toBe(
            'https://ibtrussia.org/uzbek/the-entire-bible/files/a.epub'
        );
    });

    it('should keep absolute links', () => {
        expect(
            findIbtEpubUrl(
                '<a href="https://cdn.example.org/a.epub">E</a>',
                pageUrl
            )
        ).toBe('https://cdn.example.org/a.epub');
    });

    it('should find links with a query string and upper case extension', () => {
        expect(findIbtEpubUrl('<a href="/f/A.EPUB?v=2">E</a>', pageUrl)).toBe(
            'https://ibtrussia.org/f/A.EPUB?v=2'
        );
    });

    it('should not take links that only mention epub', () => {
        expect(
            findIbtEpubUrl(
                '<a href="/epub-help">Help</a><a href="/a.epub.zip">Z</a>',
                pageUrl
            )
        ).toBeNull();
    });

    it('should take the first EPUB link', () => {
        expect(
            findIbtEpubUrl(
                '<a href="/a.epub">A</a><a href="/b.epub">B</a>',
                pageUrl
            )
        ).toBe('https://ibtrussia.org/a.epub');
    });
});

describe('findIbtTranslations() details', () => {
    it('should accept pages with a trailing slash and URLs with www', () => {
        expect(
            findIbtTranslations([
                'uzbek/the-entire-bible/ebook/',
                'https://www.ibtrussia.org/tuvan/the-entire-bible/2025/ebook#top',
            ]).map((t) => t.id)
        ).toEqual(['uzn_ibtl', 'tyv_ibtc']);
    });

    it('should not return a translation twice', () => {
        expect(
            findIbtTranslations([
                'uzn_ibtc',
                'uzbek/the-entire-bible/ebook/cyrillic',
            ]).map((t) => t.id)
        ).toEqual(['uzn_ibtc']);
    });

    it('should look translations up in the given catalog', () => {
        expect(findIbtTranslations(['uzn_ibtc'], [translation])).toEqual([
            translation,
        ]);
        expect(() => findIbtTranslations(['uzn_ibtl'], [translation])).toThrow(
            'Unknown IBT translation "uzn_ibtl"'
        );
    });

    it('should select translations from the given catalog', () => {
        const other: IbtTranslation = {
            ...translation,
            id: 'xyz_ibtc',
            page: 'x/ebook',
            includeByDefault: false,
        };
        expect(
            selectIbtTranslations({ catalog: [translation, other] })
        ).toEqual([translation]);
        expect(
            selectIbtTranslations({ catalog: [translation, other], all: true })
        ).toEqual([translation, other]);
        expect(
            selectIbtTranslations({
                catalog: [translation, other],
                translations: [],
            })
        ).toEqual([translation]);
    });
});

describe('createIbtMetadata() details', () => {
    const epub = {
        files: new Map(),
        spine: [],
        metadata: {
            title: 'Муқаддас Китоб',
            language: 'uz',
            publisher: null,
            creator: null,
            isbn: null,
        },
    };
    const conversion = (licenseUrl: string | null): OsisEpubConversion => ({
        books: [],
        licenseUrl,
        license: licenseUrl
            ? {
                  attribution: 'required',
                  commercialUse: 'allowed',
                  derivatives: 'allowed',
                  copyleft: true,
                  publicDomain: false,
              }
            : null,
        warnings: [],
    });

    it("should use the EPUB's title as the name", () => {
        expect(createIbtMetadata(translation, epub).name).toBe(
            'Муқаддас Китоб'
        );
    });

    it('should prefer the name and short name in the catalog', () => {
        const metadata = createIbtMetadata(
            {
                ...translation,
                name: 'Ўзбек',
                shortName: 'UZB',
                direction: 'rtl',
            },
            epub
        );
        expect(metadata.name).toBe('Ўзбек');
        expect(metadata.shortName).toBe('UZB');
        expect(metadata.direction).toBe('rtl');
    });

    it('should use the license that the EPUB states when it differs', () => {
        const metadata = createIbtMetadata(
            translation,
            epub,
            conversion('https://creativecommons.org/licenses/by-sa/4.0/')
        );
        expect(metadata.licenseUrl).toBe(
            'https://creativecommons.org/licenses/by-sa/4.0/'
        );
        expect(metadata.license?.copyleft).toBe(true);
        expect(metadata.licenseNotice).toBe(
            '© Institute for Bible Translation, Russia/CIS. License CC BY-SA 4.0: https://creativecommons.org/licenses/by-sa/4.0/. Downloaded from https://ibtrussia.org/uzbek/the-entire-bible/ebook/cyrillic.'
        );
    });

    it('should name public domain dedications CC0', () => {
        expect(
            createIbtMetadata(
                translation,
                epub,
                conversion('https://creativecommons.org/publicdomain/zero/1.0/')
            ).licenseNotice
        ).toContain('License CC0 1.0');
    });

    it("should use IBT's terms of use when the EPUB states no license", () => {
        const metadata = createIbtMetadata(
            { ...translation, licenseStatus: 'ibt-terms' },
            epub,
            conversion(null)
        );
        expect(metadata.licenseUrl).toBe(
            'https://creativecommons.org/licenses/by-nc-nd/4.0/'
        );
        expect(metadata.license?.derivatives).toBe('not-allowed');
        expect(metadata.licenseNotice).toContain(IBT_ATTRIBUTION);
    });

    it('should not give copyrighted texts a license, even when the EPUB states one', () => {
        const metadata = createIbtMetadata(
            {
                ...translation,
                licenseStatus: 'copyrighted',
                copyright: '© Someone.',
            },
            epub,
            conversion('https://creativecommons.org/licenses/by-sa/4.0/')
        );
        expect(metadata.license).toBeNull();
        expect(metadata.licenseUrl).toBe(IBT_RULES_URL);
        expect(metadata.licenseNotice).toBe(
            '© Someone. Downloaded from the Institute for Bible Translation (https://ibtrussia.org/uzbek/the-entire-bible/ebook/cyrillic).'
        );
    });

    it('should say a copyrighted text is copyrighted when the catalog has no statement', () => {
        expect(
            createIbtMetadata({ ...translation, licenseStatus: 'copyrighted' })
                .licenseNotice
        ).toMatch(/^This text is copyrighted\./);
    });
});

describe('fetchIbtTranslations() details', () => {
    let dir: string;
    const other: IbtTranslation = {
        page: 'tuvan/the-entire-bible/2025/ebook',
        id: 'tyv_ibtc',
        language: 'tyv',
        englishName: 'Tuvan Bible 2025 (IBT)',
        licenseStatus: 'cc-by-nc-nd',
        includeByDefault: true,
    };
    const OTHER_EPUB_URL = 'https://ibtrussia.org/files/tyv.epub';

    beforeEach(async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'ibt-'));
    });

    afterEach(async () => {
        await rm(dir, { recursive: true, force: true });
    });

    const pagesFor = async (epub?: Uint8Array) => ({
        [getIbtPageUrl(translation)]: ebookPage,
        [EPUB_URL]: epub ?? (await createEpub()),
    });

    it('should download translations again with overwrite', async () => {
        const pages = await pagesFor();
        const out = path.join(dir, 'ibt');
        await captureLogs(() =>
            fetchIbtTranslations(out, {
                catalog: [translation],
                fetch: mockFetch(pages).fetch,
            })
        );
        await writeFile(path.join(out, 'uzn_ibtc', 'stale.usx'), 'old');
        const second = mockFetch(pages);
        const { result } = await captureLogs(() =>
            fetchIbtTranslations(out, {
                catalog: [translation],
                fetch: second.fetch,
                overwrite: true,
            })
        );
        expect(result).toEqual(['uzn_ibtc']);
        expect(second.requested).toEqual([
            getIbtPageUrl(translation),
            EPUB_URL,
        ]);
        // The old directory is replaced, not merged.
        expect(existsSync(path.join(out, 'uzn_ibtc', 'stale.usx'))).toBe(false);
    });

    it('should download translations whose directory has no marker file', async () => {
        const out = path.join(dir, 'ibt');
        await mkdir(path.join(out, 'uzn_ibtc'), { recursive: true });
        await writeFile(path.join(out, 'uzn_ibtc', 'metadata.json'), '{}');
        const { result } = await captureLogs(async () =>
            fetchIbtTranslations(out, {
                catalog: [translation],
                fetch: mockFetch(await pagesFor()).fetch,
            })
        );
        expect(result).toEqual(['uzn_ibtc']);
        expect(existsSync(path.join(out, 'uzn_ibtc', IBT_MARKER_FILE))).toBe(
            true
        );
    });

    it('should log what was converted', async () => {
        const { logs, warnings, errors } = await captureLogs(async () =>
            fetchIbtTranslations(path.join(dir, 'ibt'), {
                catalog: [translation],
                fetch: mockFetch(await pagesFor()).fetch,
            })
        );
        expect(logs).toContain('Fetching 1 IBT translation(s).');
        expect(logs).toContain(`Checking uzn_ibtc at ${EPUB_URL}`);
        expect(logs).toContain('uzn_ibtc: 2 books, 2 chapters, 2 verses');
        expect(warnings).toEqual([]);
        expect(errors).toEqual([]);
    });

    it('should warn about copyrighted texts but still download them', async () => {
        const copyrighted: IbtTranslation = {
            ...translation,
            licenseStatus: 'copyrighted',
            copyright: '© Someone.',
        };
        const out = path.join(dir, 'ibt');
        const { result, warnings } = await captureLogs(async () =>
            fetchIbtTranslations(out, {
                catalog: [copyrighted],
                fetch: mockFetch(await pagesFor(await createEpub(false))).fetch,
            })
        );
        expect(result).toEqual(['uzn_ibtc']);
        expect(warnings).toEqual([
            'uzn_ibtc: this text is copyrighted by someone other than IBT (© Someone.). Do not publish it without permission.',
        ]);
        const metadata = JSON.parse(
            await readFile(path.join(out, 'uzn_ibtc', 'metadata.json'), 'utf-8')
        );
        expect(metadata.license).toBeNull();
    });

    it("should warn when the EPUB no longer states its license and use IBT's terms", async () => {
        const out = path.join(dir, 'ibt');
        const { warnings } = await captureLogs(async () =>
            fetchIbtTranslations(out, {
                catalog: [translation],
                fetch: mockFetch(await pagesFor(await createEpub(false))).fetch,
            })
        );
        expect(warnings).toEqual([
            "uzn_ibtc: the EPUB no longer states a license, so IBT's terms of use (https://ibtrussia.org/rules) are used for its license.",
        ]);
        const metadata = JSON.parse(
            await readFile(path.join(out, 'uzn_ibtc', 'metadata.json'), 'utf-8')
        );
        expect(metadata.licenseUrl).toBe(
            'https://creativecommons.org/licenses/by-nc-nd/4.0/'
        );
    });

    it('should not warn about texts under the terms of use that state no license', async () => {
        const { warnings } = await captureLogs(async () =>
            fetchIbtTranslations(path.join(dir, 'ibt'), {
                catalog: [{ ...translation, licenseStatus: 'ibt-terms' }],
                fetch: mockFetch(await pagesFor(await createEpub(false))).fetch,
            })
        );
        expect(warnings).toEqual([]);
    });

    it('should warn when the EPUB states a different license and use it', async () => {
        const out = path.join(dir, 'ibt');
        const { warnings } = await captureLogs(async () =>
            fetchIbtTranslations(out, {
                catalog: [translation],
                fetch: mockFetch(
                    await pagesFor(
                        await createEpub(
                            '© IBT; https://creativecommons.org/licenses/by-sa/4.0/'
                        )
                    )
                ).fetch,
            })
        );
        expect(warnings).toEqual([
            'uzn_ibtc: the EPUB states the license https://creativecommons.org/licenses/by-sa/4.0/, which is used instead of CC BY-NC-ND 4.0.',
        ]);
        const metadata = JSON.parse(
            await readFile(path.join(out, 'uzn_ibtc', 'metadata.json'), 'utf-8')
        );
        expect(metadata.license.copyleft).toBe(true);
    });

    it('should fail when the ebook page cannot be downloaded', async () => {
        const { error, errors } = await captureFailure(() =>
            fetchIbtTranslations(path.join(dir, 'ibt'), {
                catalog: [translation],
                fetch: mockFetch({}).fetch,
            })
        );
        expect(error?.message).toBe(
            'Failed to download 1 IBT translation(s): uzn_ibtc.'
        );
        expect(errors).toEqual([
            `Failed to download uzn_ibtc: Failed to download ${getIbtPageUrl(translation)}: 404 `,
        ]);
    });

    it('should fail when the EPUB cannot be downloaded', async () => {
        const { error, errors } = await captureFailure(() =>
            fetchIbtTranslations(path.join(dir, 'ibt'), {
                catalog: [translation],
                fetch: mockFetch({ [getIbtPageUrl(translation)]: ebookPage })
                    .fetch,
            })
        );
        expect(error).not.toBeNull();
        expect(errors[0]).toContain(`Failed to download ${EPUB_URL}: 404`);
    });

    it('should fail when the download is not an EPUB', async () => {
        const { error, errors } = await captureFailure(() =>
            fetchIbtTranslations(path.join(dir, 'ibt'), {
                catalog: [translation],
                fetch: mockFetch({
                    [getIbtPageUrl(translation)]: ebookPage,
                    [EPUB_URL]: '<html>Not found</html>',
                }).fetch,
            })
        );
        expect(error).not.toBeNull();
        expect(errors).toHaveLength(1);
    });

    it('should fail when the EPUB has no books', async () => {
        const { error, errors } = await captureFailure(async () =>
            fetchIbtTranslations(path.join(dir, 'ibt'), {
                catalog: [translation],
                fetch: mockFetch(
                    await pagesFor(await createEpub(true, '<p>Кириш.</p>'))
                ).fetch,
            })
        );
        expect(error).not.toBeNull();
        expect(errors).toEqual([
            `Failed to download uzn_ibtc: No books were found in ${EPUB_URL}`,
        ]);
        expect(existsSync(path.join(dir, 'ibt', 'uzn_ibtc'))).toBe(false);
    });

    it('should keep the translation that was there when a new download fails', async () => {
        const out = path.join(dir, 'ibt');
        await mkdir(path.join(out, 'uzn_ibtc'), { recursive: true });
        await writeFile(path.join(out, 'uzn_ibtc', 'gen.usx'), 'old');
        await captureFailure(() =>
            fetchIbtTranslations(out, {
                catalog: [translation],
                fetch: mockFetch({}).fetch,
                overwrite: true,
            })
        );
        expect(
            await readFile(path.join(out, 'uzn_ibtc', 'gen.usx'), 'utf-8')
        ).toBe('old');
    });

    it('should continue with the other translations when one fails', async () => {
        const pages = {
            [getIbtPageUrl(other)]: `<a href="${OTHER_EPUB_URL}">EPUB</a>`,
            [OTHER_EPUB_URL]: await createEpub(),
        };
        const { error } = await captureFailure(() =>
            fetchIbtTranslations(path.join(dir, 'ibt'), {
                catalog: [translation, other],
                fetch: mockFetch(pages).fetch,
            })
        );
        expect(error?.message).toBe(
            'Failed to download 1 IBT translation(s): uzn_ibtc.'
        );
        expect(
            existsSync(path.join(dir, 'ibt', 'tyv_ibtc', IBT_MARKER_FILE))
        ).toBe(true);
    });

    it('should throw for unknown translations before downloading anything', async () => {
        await expect(
            fetchIbtTranslations(path.join(dir, 'ibt'), {
                translations: ['nope'],
            })
        ).rejects.toThrow('Unknown IBT translation "nope"');
    });
});

describe('writeOsisEpubTranslation()', () => {
    let dir: string;

    beforeEach(async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'ibt-write-'));
    });

    afterEach(async () => {
        await rm(dir, { recursive: true, force: true });
    });

    const conversion: OsisEpubConversion = {
        books: [
            {
                bookId: '1CH',
                osisId: '1Chr',
                name: null,
                usx: '<usx/>',
                chapters: 1,
                verses: 1,
                combinedVerses: [],
                emptyVerses: [],
            },
        ],
        licenseUrl: null,
        license: null,
        warnings: [],
    };
    const metadata = {
        id: 'x',
        name: 'X',
        englishName: 'X',
        shortName: 'X',
        language: 'xxx',
        direction: 'ltr' as const,
        website: '',
        licenseUrl: '',
        licenseNotice: '',
    };

    it('should write one lower case USX file per book and the metadata', async () => {
        const out = path.join(dir, 'nested', 'x');
        await writeOsisEpubTranslation(out, conversion, { metadata });
        expect((await readdir(out)).sort()).toEqual([
            '1ch.usx',
            'metadata.json',
        ]);
        expect(await readFile(path.join(out, '1ch.usx'), 'utf-8')).toBe(
            '<usx/>'
        );
        expect(
            JSON.parse(await readFile(path.join(out, 'metadata.json'), 'utf-8'))
        ).toEqual(metadata);
        expect(existsSync(`${out}.partial`)).toBe(false);
    });

    it('should write the marker file', async () => {
        const out = path.join(dir, 'x');
        await writeOsisEpubTranslation(out, conversion, {
            metadata,
            marker: { name: 'm.txt', contents: 'Source: s\n' },
        });
        expect(await readFile(path.join(out, 'm.txt'), 'utf-8')).toBe(
            'Source: s\n'
        );
    });

    it('should replace the files that were there and a leftover partial directory', async () => {
        const out = path.join(dir, 'x');
        await mkdir(out);
        await writeFile(path.join(out, 'old.usx'), 'old');
        await mkdir(`${out}.partial`);
        await writeFile(path.join(`${out}.partial`, 'leftover.usx'), 'old');
        await writeOsisEpubTranslation(out, conversion, { metadata });
        expect((await readdir(out)).sort()).toEqual([
            '1ch.usx',
            'metadata.json',
        ]);
    });
});

describe('logOsisEpubConversion()', () => {
    const book = (extra: Partial<OsisEpubConversion['books'][0]> = {}) => ({
        bookId: 'GEN',
        osisId: 'Gen',
        name: null,
        usx: '',
        chapters: 2,
        verses: 10,
        combinedVerses: [],
        emptyVerses: [],
        ...extra,
    });

    it('should log the books, chapters, verses and combined verses', async () => {
        const { logs, warnings } = await captureLogs(async () =>
            logOsisEpubConversion('x', {
                books: [
                    book({ combinedVerses: ['GEN 1:1-2', 'GEN 1:3-4'] }),
                    book({ combinedVerses: ['GEN 2:1-2', 'GEN 2:3-4'] }),
                ],
                licenseUrl: null,
                license: null,
                warnings: [],
            })
        );
        expect(logs).toEqual([
            'x: 2 books, 4 chapters, 20 verses (4 of them combine verses, like GEN 1:1-2, GEN 1:3-4, GEN 2:1-2)',
        ]);
        expect(warnings).toEqual([]);
    });

    it('should warn about empty verses and limit how many are listed', async () => {
        const empty = Array.from({ length: 25 }, (_, i) => `GEN 1:${i + 1}`);
        const { warnings } = await captureLogs(async () =>
            logOsisEpubConversion('x', {
                books: [book({ emptyVerses: empty })],
                licenseUrl: null,
                license: null,
                warnings: [],
            })
        );
        expect(warnings).toEqual([
            `x: 25 verse(s) have no text: ${empty.slice(0, 20).join(', ')}, …`,
        ]);
    });

    it('should log at most 20 warnings', async () => {
        const list = Array.from({ length: 23 }, (_, i) => `w${i}`);
        const { warnings } = await captureLogs(async () =>
            logOsisEpubConversion('x', {
                books: [book()],
                licenseUrl: null,
                license: null,
                warnings: list,
            })
        );
        expect(warnings).toEqual([
            ...list.slice(0, 20).map((w) => `x: ${w}`),
            'x: 3 more warning(s).',
        ]);
    });
});

describe('convertOsisEpubFile()', () => {
    let dir: string;
    let file: string;

    beforeEach(async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'ibt-convert-'));
        file = path.join(dir, 'bible.epub');
        await writeFile(file, await createEpub());
    });

    afterEach(async () => {
        await rm(dir, { recursive: true, force: true });
    });

    it("should use the catalog's metadata for translations in the catalog", async () => {
        const { result } = await captureLogs(() =>
            convertOsisEpubFile(file, path.join(dir, 'out'), { id: 'uzn_ibtc' })
        );
        expect(result.dir).toBe(path.join(dir, 'out', 'uzn_ibtc'));
        expect(result.metadata).toMatchObject({
            id: 'uzn_ibtc',
            name: 'Муқаддас Китоб',
            englishName: 'Uzbek Bible, Cyrillic (IBT)',
            language: 'uzn',
            website:
                'https://ibtrussia.org/uzbek/the-entire-bible/ebook/cyrillic',
        });
        expect(
            await readFile(path.join(result.dir, IBT_MARKER_FILE), 'utf-8')
        ).toMatch(
            new RegExp(
                `^Source: ${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\nPage: https://ibtrussia\\.org/uzbek/the-entire-bible/ebook/cyrillic\nSHA-256: [0-9a-f]{64}\nOutput SHA-256: [0-9a-f]{64}\n$`
            )
        );
        expect((await readdir(result.dir)).sort()).toEqual([
            'exo.usx',
            'gen.usx',
            IBT_MARKER_FILE,
            'metadata.json',
        ]);
    });

    it('should let options override the catalog', async () => {
        const { result } = await captureLogs(() =>
            convertOsisEpubFile(file, dir, {
                id: 'uzn_ibtc',
                name: 'Ном',
                englishName: 'Name',
                shortName: 'N',
                language: 'uzb',
                website: 'https://example.org',
                direction: 'rtl',
            })
        );
        expect(result.metadata).toMatchObject({
            name: 'Ном',
            englishName: 'Name',
            shortName: 'N',
            language: 'uzb',
            website: 'https://example.org',
            direction: 'rtl',
        });
    });

    it('should create metadata for translations that are not in the catalog', async () => {
        const { result, warnings } = await captureLogs(() =>
            convertOsisEpubFile(file, dir, { id: 'abc_x', language: 'abc' })
        );
        expect(result.metadata).toEqual({
            id: 'abc_x',
            name: 'Муқаддас Китоб',
            englishName: 'Муқаддас Китоб',
            shortName: 'ABC_X',
            language: 'abc',
            direction: 'ltr',
            website: '',
            licenseUrl: 'https://creativecommons.org/licenses/by-nc-nd/4.0/',
            licenseNotice:
                'Licensed under CC BY-NC-ND 4.0: https://creativecommons.org/licenses/by-nc-nd/4.0/.',
            license: {
                attribution: 'required',
                commercialUse: 'not-allowed',
                derivatives: 'not-allowed',
                copyleft: false,
                publicDomain: false,
            },
        });
        expect(warnings).toEqual([]);
        expect(existsSync(path.join(dir, 'abc_x', IBT_MARKER_FILE))).toBe(
            false
        );
    });

    it('should warn when a translation that is not in the catalog states no license', async () => {
        await writeFile(file, await createEpub(false));
        const { result, warnings } = await captureLogs(() =>
            convertOsisEpubFile(file, dir, {
                id: 'abc_x',
                language: 'abc',
                name: 'Ном',
            })
        );
        expect(result.metadata).toMatchObject({
            name: 'Ном',
            englishName: 'Ном',
            licenseUrl: '',
            licenseNotice: '',
            license: null,
        });
        expect(warnings).toEqual([
            'abc_x: the EPUB states no license. Check the license of the text and fill in metadata.json before publishing it.',
        ]);
    });

    it('should require the language of translations that are not in the catalog', async () => {
        await expect(
            convertOsisEpubFile(file, dir, { id: 'abc_x' })
        ).rejects.toThrow(
            'The language of abc_x must be given, since it is not in the IBT catalog.'
        );
    });

    it('should reject invalid directions', async () => {
        await expect(
            convertOsisEpubFile(file, dir, {
                id: 'abc_x',
                language: 'abc',
                direction: 'up',
            })
        ).rejects.toThrow('The direction must be ltr or rtl, not "up".');
    });

    it('should fail when the EPUB has no books', async () => {
        await writeFile(file, await createEpub(true, '<p>Кириш.</p>'));
        await expect(
            captureLogs(() =>
                convertOsisEpubFile(file, dir, { id: 'abc_x', language: 'abc' })
            )
        ).rejects.toThrow(`No books were found in ${file}`);
        expect(existsSync(path.join(dir, 'abc_x'))).toBe(false);
    });

    it('should look the ID up in the given catalog', async () => {
        const { result } = await captureLogs(() =>
            convertOsisEpubFile(file, dir, {
                id: 'uzn_ibtc',
                language: 'uzn',
                catalog: [],
            })
        );
        expect(result.metadata.englishName).toBe('Муқаддас Китоб');
    });
});

describe('sourceIbtTranslations()', () => {
    let dir: string;
    let out: string;
    const other: IbtTranslation = {
        page: 'tuvan/the-entire-bible/2025/ebook',
        id: 'tyv_ibtc',
        language: 'tyv',
        englishName: 'Tuvan Bible 2025 (IBT)',
        licenseStatus: 'cc-by-nc-nd',
        includeByDefault: true,
    };
    const OTHER_EPUB_URL = 'https://ibtrussia.org/files/tyv.epub';

    beforeEach(async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'ibt-source-'));
        out = path.join(dir, 'ibt');
    });

    afterEach(async () => {
        await rm(dir, { recursive: true, force: true });
    });

    const marker = () =>
        readFile(path.join(out, 'uzn_ibtc', IBT_MARKER_FILE), 'utf-8');

    async function source(
        pages: Record<string, string | Uint8Array>,
        options: Parameters<typeof sourceIbtTranslations>[1] = {}
    ) {
        return await sourceIbtTranslations(out, {
            catalog: [translation],
            fetch: mockFetch(pages).fetch,
            ...options,
        });
    }

    it('should report new, unchanged, and failed translations', async () => {
        const pages = {
            [getIbtPageUrl(translation)]: ebookPage,
            [EPUB_URL]: await createEpub(),
            [getIbtPageUrl(other)]: '<a href="/files/tyv.epub">EPUB</a>',
        };
        const first = await source(pages, { catalog: [translation, other] });
        expect(first).toEqual({
            downloaded: ['uzn_ibtc'],
            unchanged: [],
            // A failed translation doesn't stop the others, and doesn't throw
            failed: ['tyv_ibtc'],
        });
        expect(existsSync(path.join(out, 'tyv_ibtc'))).toBe(false);

        const second = await source(
            { ...pages, [OTHER_EPUB_URL]: await createEpub() },
            { catalog: [translation, other] }
        );
        expect(second).toEqual({
            downloaded: ['tyv_ibtc'],
            unchanged: ['uzn_ibtc'],
            failed: [],
        });
    });

    it('should write the translation again when the EPUB changes', async () => {
        await source({
            [getIbtPageUrl(translation)]: ebookPage,
            [EPUB_URL]: await createEpub(),
        });
        const before = await marker();

        const result = await source({
            [getIbtPageUrl(translation)]: ebookPage,
            [EPUB_URL]: await createEpub(
                true,
                BOOKS.replace('яратди', 'яратган эди')
            ),
        });
        expect(result.downloaded).toEqual(['uzn_ibtc']);
        expect(await marker()).not.toBe(before);
        expect(
            await readFile(path.join(out, 'uzn_ibtc', 'gen.usx'), 'utf-8')
        ).toContain('яратган эди');
    });

    it('should write the translation again when IBT moves the EPUB', async () => {
        const epub = await createEpub();
        await source({
            [getIbtPageUrl(translation)]: ebookPage,
            [EPUB_URL]: epub,
        });
        const movedUrl = 'https://ibtrussia.org/files/new/uzn.epub';
        const result = await source({
            [getIbtPageUrl(translation)]:
                '<a href="/files/new/uzn.epub">EPUB</a>',
            [movedUrl]: epub,
        });
        expect(result.downloaded).toEqual(['uzn_ibtc']);
        expect(await marker()).toContain(`Source: ${movedUrl}\n`);
    });

    it('should write the translation again when its metadata changes', async () => {
        const pages = {
            [getIbtPageUrl(translation)]: ebookPage,
            [EPUB_URL]: await createEpub(),
        };
        await source(pages);
        const renamed = { ...translation, englishName: 'Uzbek Bible (IBT)' };
        const result = await source(pages, { catalog: [renamed] });
        expect(result.downloaded).toEqual(['uzn_ibtc']);
        expect(
            JSON.parse(
                await readFile(
                    path.join(out, 'uzn_ibtc', 'metadata.json'),
                    'utf-8'
                )
            ).englishName
        ).toBe('Uzbek Bible (IBT)');
    });

    it('should write the translation again when an older marker file is found', async () => {
        const pages = {
            [getIbtPageUrl(translation)]: ebookPage,
            [EPUB_URL]: await createEpub(),
        };
        await source(pages);
        // The marker that earlier versions wrote, without hashes
        await writeFile(
            path.join(out, 'uzn_ibtc', IBT_MARKER_FILE),
            `Source: ${EPUB_URL}\nPage: ${getIbtPageUrl(translation)}\n`
        );
        expect((await source(pages)).downloaded).toEqual(['uzn_ibtc']);
        expect(await marker()).toContain('Output SHA-256: ');
    });

    it('should write unchanged translations again with overwrite', async () => {
        const pages = {
            [getIbtPageUrl(translation)]: ebookPage,
            [EPUB_URL]: await createEpub(),
        };
        await source(pages);
        expect(await source(pages, { overwrite: true })).toEqual({
            downloaded: ['uzn_ibtc'],
            unchanged: [],
            failed: [],
        });
    });

    it('should log that an unchanged translation is up to date, without its conversion summary', async () => {
        const pages = {
            [getIbtPageUrl(translation)]: ebookPage,
            [EPUB_URL]: await createEpub(),
        };
        await source(pages);
        const { logs } = await captureLogs(() => source(pages));
        expect(logs).toContain('uzn_ibtc is up to date. Skipping.');
        expect(logs.some((l) => /books, \d+ chapters/.test(l))).toBe(false);
    });
});

describe('createIbtMarker()', () => {
    const conversion = (usx: string): OsisEpubConversion =>
        ({
            books: [
                {
                    bookId: 'GEN',
                    name: 'Ибтидо',
                    usx,
                    chapters: 1,
                    verses: 1,
                    combinedVerses: [],
                    emptyVerses: [],
                } as any,
            ],
            licenseUrl: null,
            license: null,
            warnings: [],
        }) as any;
    const metadata = createIbtMetadata(translation);
    const epub = new TextEncoder().encode('epub');

    it('should record the source, the page, and the hashes', () => {
        expect(
            createIbtMarker(
                'a.epub',
                'https://p',
                epub,
                conversion('x'),
                metadata
            )
        ).toMatch(
            /^Source: a\.epub\nPage: https:\/\/p\nSHA-256: [0-9a-f]{64}\nOutput SHA-256: [0-9a-f]{64}\n$/
        );
    });

    it('should change when the EPUB, the output, or the metadata changes', () => {
        const base = createIbtMarker('a', 'p', epub, conversion('x'), metadata);
        expect(createIbtMarker('a', 'p', epub, conversion('x'), metadata)).toBe(
            base
        );
        expect(
            createIbtMarker(
                'a',
                'p',
                new TextEncoder().encode('other'),
                conversion('x'),
                metadata
            )
        ).not.toBe(base);
        expect(
            createIbtMarker('a', 'p', epub, conversion('y'), metadata)
        ).not.toBe(base);
        expect(
            createIbtMarker('a', 'p', epub, conversion('x'), {
                ...metadata,
                name: 'Бошқа',
            })
        ).not.toBe(base);
    });
});

describe('sourceIbtTranslations() conditional requests', () => {
    let dir: string;
    let out: string;
    const ETAG = '"9956ce-64b4c4cff0c6a"';
    const LAST_MODIFIED = 'Sat, 21 Feb 2026 02:29:01 GMT';

    beforeEach(async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'ibt-etag-'));
        out = path.join(dir, 'ibt');
    });

    afterEach(async () => {
        await rm(dir, { recursive: true, force: true });
    });

    const pagesWith = async (
        file: Partial<MockFile> = {}
    ): Promise<Record<string, string | MockFile>> => ({
        [getIbtPageUrl(translation)]: ebookPage,
        [EPUB_URL]: {
            body: await createEpub(),
            etag: ETAG,
            lastModified: LAST_MODIFIED,
            ...file,
        },
    });

    async function run(
        pages: Record<string, string | Uint8Array | MockFile>,
        options: Parameters<typeof sourceIbtTranslations>[1] = {}
    ) {
        const mock = mockFetch(pages);
        const result = await sourceIbtTranslations(out, {
            catalog: [translation],
            fetch: mock.fetch,
            ...options,
        });
        const epubRequest = mock.requests.find((r) => r.url === EPUB_URL);
        return { result, epubRequest, mock };
    }

    const readMarker = async () =>
        parseIbtMarker(
            await readFile(path.join(out, 'uzn_ibtc', IBT_MARKER_FILE), 'utf-8')
        );

    it('should record the validators and keep a copy of the EPUB', async () => {
        const pages = await pagesWith();
        const { epubRequest } = await run(pages);
        // Nothing to compare with yet
        expect(epubRequest!.headers).toEqual({});
        expect(await readMarker()).toEqual({
            source: EPUB_URL,
            sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
            etag: ETAG,
            lastModified: LAST_MODIFIED,
        });
        expect(
            new Uint8Array(
                await readFile(path.join(out, 'uzn_ibtc', IBT_EPUB_FILE))
            )
        ).toEqual((pages[EPUB_URL] as MockFile).body);
    });

    it('should ask whether the EPUB changed, and use the copy when it has not', async () => {
        const pages = await pagesWith();
        await run(pages);
        // A file that a rewrite would remove
        await writeFile(path.join(out, 'uzn_ibtc', 'kept.txt'), 'kept');

        const { result, epubRequest } = await run(pages);
        expect(epubRequest!.headers).toEqual({
            'If-None-Match': ETAG,
            'If-Modified-Since': LAST_MODIFIED,
        });
        expect(result).toEqual({
            downloaded: [],
            unchanged: ['uzn_ibtc'],
            failed: [],
        });
        expect(existsSync(path.join(out, 'uzn_ibtc', 'kept.txt'))).toBe(true);
    });

    it('should convert the kept copy again when the metadata changes, without downloading it', async () => {
        const pages = await pagesWith();
        await run(pages);
        const renamed = { ...translation, englishName: 'Uzbek Bible (IBT)' };
        const { result, mock } = await run(pages, { catalog: [renamed] });
        expect(result.downloaded).toEqual(['uzn_ibtc']);
        expect(
            JSON.parse(
                await readFile(
                    path.join(out, 'uzn_ibtc', 'metadata.json'),
                    'utf-8'
                )
            ).englishName
        ).toBe('Uzbek Bible (IBT)');
        // The rewritten directory still has the EPUB and the validators for next time
        expect(existsSync(path.join(out, 'uzn_ibtc', IBT_EPUB_FILE))).toBe(
            true
        );
        expect((await readMarker()).etag).toBe(ETAG);
        // The 304 had no body, so the EPUB was not downloaded again
        expect(mock.requests.find((r) => r.url === EPUB_URL)!.headers).toEqual(
            expect.objectContaining({ 'If-None-Match': ETAG })
        );
    });

    it('should download the EPUB when it changed', async () => {
        await run(await pagesWith());
        const changed = await pagesWith({
            body: await createEpub(
                true,
                BOOKS.replace('яратди', 'яратган эди')
            ),
            etag: '"new"',
            lastModified: 'Sun, 01 Mar 2026 00:00:00 GMT',
        });
        const { result } = await run(changed);
        expect(result.downloaded).toEqual(['uzn_ibtc']);
        expect(
            await readFile(path.join(out, 'uzn_ibtc', 'gen.usx'), 'utf-8')
        ).toContain('яратган эди');
        expect(await readMarker()).toMatchObject({
            etag: '"new"',
            lastModified: 'Sun, 01 Mar 2026 00:00:00 GMT',
        });
    });

    it('should use Last-Modified when the server sends no ETag', async () => {
        const pages = await pagesWith({ etag: undefined });
        await run(pages);
        const { result, epubRequest } = await run(pages);
        expect(epubRequest!.headers).toEqual({
            'If-Modified-Since': LAST_MODIFIED,
        });
        expect(result.unchanged).toEqual(['uzn_ibtc']);
    });

    it('should not send a conditional request when the server sent no validators', async () => {
        const pages = await pagesWith({
            etag: undefined,
            lastModified: undefined,
        });
        await run(pages);
        const { result, epubRequest } = await run(pages);
        expect(epubRequest!.headers).toEqual({});
        expect(result.unchanged).toEqual(['uzn_ibtc']);
    });

    it('should download the EPUB again when the kept copy is missing or damaged', async () => {
        const pages = await pagesWith();
        await run(pages);

        await writeFile(path.join(out, 'uzn_ibtc', IBT_EPUB_FILE), 'damaged');
        let { epubRequest, result } = await run(pages);
        expect(epubRequest!.headers).toEqual({});
        // Downloading it again gives the same output, so only the copy needs fixing
        expect(result.downloaded).toEqual(['uzn_ibtc']);
        expect(existsSync(path.join(out, 'uzn_ibtc', IBT_EPUB_FILE))).toBe(
            true
        );

        await rm(path.join(out, 'uzn_ibtc', IBT_EPUB_FILE));
        ({ epubRequest } = await run(pages));
        expect(epubRequest!.headers).toEqual({});
    });

    it('should not send a conditional request when IBT links a different EPUB', async () => {
        await run(await pagesWith());
        const movedUrl = 'https://ibtrussia.org/files/new/uzn.epub';
        const { mock, result } = await run({
            [getIbtPageUrl(translation)]:
                '<a href="/files/new/uzn.epub">EPUB</a>',
            [movedUrl]: {
                body: await createEpub(),
                etag: ETAG,
                lastModified: LAST_MODIFIED,
            },
        });
        expect(mock.requests.find((r) => r.url === movedUrl)!.headers).toEqual(
            {}
        );
        expect(result.downloaded).toEqual(['uzn_ibtc']);
    });

    it('should not send a conditional request with overwrite', async () => {
        const pages = await pagesWith();
        await run(pages);
        const { epubRequest, result } = await run(pages, { overwrite: true });
        expect(epubRequest!.headers).toEqual({});
        expect(result.downloaded).toEqual(['uzn_ibtc']);
    });

    it('should fail when the server answers 304 to an unconditional request', async () => {
        const { result } = await run({
            [getIbtPageUrl(translation)]: ebookPage,
        });
        expect(result.failed).toEqual(['uzn_ibtc']);
        const odd = async (url: string) =>
            url === EPUB_URL
                ? new Response(null, { status: 304 })
                : new Response(ebookPage);
        const second = await sourceIbtTranslations(out, {
            catalog: [translation],
            fetch: odd,
        });
        expect(second.failed).toEqual(['uzn_ibtc']);
    });
});

describe('parseIbtMarker()', () => {
    it('should read the fields of a marker', () => {
        expect(
            parseIbtMarker(
                'Source: https://a/b.epub\nPage: https://a\nSHA-256: abc\nETag: "x-y"\nLast-Modified: Sat, 21 Feb 2026 02:29:01 GMT\nOutput SHA-256: def\n'
            )
        ).toEqual({
            source: 'https://a/b.epub',
            sha256: 'abc',
            etag: '"x-y"',
            lastModified: 'Sat, 21 Feb 2026 02:29:01 GMT',
        });
    });

    it('should leave out the fields that older markers do not have', () => {
        expect(parseIbtMarker('Source: x\nPage: y\n')).toEqual({
            source: 'x',
            sha256: undefined,
            etag: undefined,
            lastModified: undefined,
        });
    });
});
