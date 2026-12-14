import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
    TextReader,
    Uint8ArrayWriter,
    ZipWriter,
    configure,
} from '@zip.js/zip.js';
import {
    createIbtMetadata,
    fetchIbtTranslations,
    findIbtEpubUrl,
    findIbtTranslations,
    getIbtPageUrl,
    IBT_ATTRIBUTION,
    IBT_MARKER_FILE,
    IBT_TRANSLATIONS,
    IbtTranslation,
    selectIbtTranslations,
} from './ibt.js';

configure({ useWebWorkers: false });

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

async function createEpub(license = true): Promise<Uint8Array> {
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
            `<html><body><p>${license ? '© IBT; https://creativecommons.org/licenses/by-nc-nd/4.0/deed.ru' : '© IBT'}</p></body></html>`
        )
    );
    await zip.add(
        'b.xhtml',
        new TextReader(`<html><body>
<div class="xsl-toc-entry" title="toclevel-2"><small><i>Ибтидо</i></small></div>
<h1 id="Gen.1" class="xsl-toc-entry1" title="toclevel-3">1–БОБ</h1>
<p><span id="Gen.1.1"></span><sup class="xsl-verse-number">1</sup>Худо азалда осмон билан ерни яратди.</p>
<div class="xsl-toc-entry" title="toclevel-2"><small><i>Чиқиш</i></small></div>
<h1 id="Exod.1" class="xsl-toc-entry1" title="toclevel-3">1–БОБ</h1>
<p><span id="Exod.1.1"></span><sup class="xsl-verse-number">1</sup>Яъқуб билан бирга.</p>
</body></html>`)
    );
    await zip.close();
    return await writer.getData();
}

function mockFetch(pages: Record<string, string | Uint8Array>) {
    const requested: string[] = [];
    const fetch = async (url: string) => {
        requested.push(url);
        const body = pages[url];
        if (body === undefined) {
            return new Response('Not found', { status: 404 });
        }
        return new Response(body as any, { status: 200 });
    };
    return { fetch, requested };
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

    it('should skip translations that were already downloaded', async () => {
        const pages = {
            [getIbtPageUrl(translation)]: ebookPage,
            [EPUB_URL]: await createEpub(),
        };
        const out = path.join(dir, 'ibt');
        await fetchIbtTranslations(out, {
            catalog: [translation],
            fetch: mockFetch(pages).fetch,
        });
        const second = mockFetch(pages);
        expect(
            await fetchIbtTranslations(out, {
                catalog: [translation],
                fetch: second.fetch,
            })
        ).toEqual([]);
        expect(second.requested).toEqual([]);
    });

    it('should fail when the page has no EPUB', async () => {
        const { fetch } = mockFetch({
            [getIbtPageUrl(translation)]: '<a href="x.pdf">PDF</a>',
        });
        await expect(
            fetchIbtTranslations(path.join(dir, 'ibt'), {
                catalog: [translation],
                fetch,
            })
        ).rejects.toThrow('Failed to download 1 IBT translation(s): uzn_ibtc.');
        expect(existsSync(path.join(dir, 'ibt', 'uzn_ibtc'))).toBe(false);
    });
});
