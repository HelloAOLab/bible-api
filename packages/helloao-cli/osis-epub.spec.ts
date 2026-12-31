import {
    TextReader,
    Uint8ArrayWriter,
    ZipWriter,
    configure,
} from '@zip.js/zip.js';
import { DOMParser, Element, Node } from 'linkedom';
import { USXParser } from '@helloao/tools/parser/usx-parser.js';
import { convertOsisEpub, readEpub, readEpubFiles } from './osis-epub.js';

configure({ useWebWorkers: false });

const page = (body: string) => `<?xml version='1.0' encoding='utf-8'?>
<html xmlns="http://www.w3.org/1999/xhtml">
  <head><meta name="generator" content="OSIS"/><title>t</title></head>
  <body class="calibre"><div class="calibre1">
${body}
</div></body>
</html>`;

const opf = (items: string[]) => `<?xml version='1.0' encoding='utf-8'?>
<package xmlns="http://www.idpf.org/2007/opf" version="2.0" unique-identifier="uuid_id">
  <metadata xmlns:opf="http://www.idpf.org/2007/opf" xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:language>uz</dc:language>
    <dc:title>Муқаддас Китоб</dc:title>
    <dc:publisher>IBT</dc:publisher>
    <dc:identifier opf:scheme="ISBN">9785939432139</dc:identifier>
  </metadata>
  <manifest>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
${items.map((f, i) => `    <item id="item${i}" href="${f}" media-type="application/xhtml+xml"/>`).join('\n')}
  </manifest>
  <spine toc="ncx">
${items.map((_, i) => `    <itemref idref="item${i}"/>`).join('\n')}
  </spine>
</package>`;

/**
 * Creates the files of an EPUB with the given content documents, in reading order.
 */
function epubFiles(docs: [string, string][]): Map<string, string> {
    const files = new Map<string, string>();
    files.set(
        'META-INF/container.xml',
        `<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`
    );
    files.set('content.opf', opf(docs.map(([name]) => name)));
    files.set('toc.ncx', '<ncx></ncx>');
    for (const [name, body] of docs) {
        files.set(name, page(body));
    }
    return files;
}

const noteref = (file: string, id: string, caller: string) =>
    `<sup class="calibre12"><a xmlns:epub="http://www.idpf.org/2007/ops" href="${file}#${id}" id="textsym.${id}" epub:type="noteref" class="osis-note2">${caller}</a></sup>`;

const intro = `<div class="xsl-toc-entry" title="toclevel-1"><small><i>Эски Аҳд</i></small></div>
<p class="osis-p1">Эски Аҳд ҳақида.</p>`;

const genesis = `<div id="gen_toc" class="xsl-toc-entry" title="toclevel-2"><small class="calibre2"><i class="calibre3">Ибтидо</i></small></div>
<h1 class="calibre4">Ибтидо</h1>
<div class="xsl-inline-toc"><ol><li><a href="#Gen.1">1</a></li></ol></div>
<div id="intro_toc" class="xsl-toc-entry" title="toclevel-3"><small><i>Кириш</i></small></div>
<h1 class="osis-title">Кириш</h1>
<p class="osis-p1">Ибтидо китоби <a href="./DICT/k1.xhtml#x" class="osis-reference">Тавротнинг</a> биринчи китобидир.</p>
<h1 id="Gen.1" class="xsl-toc-entry1" title="toclevel-3">1–БОБ</h1>
<div class="osis-div">
<h1 class="calibre4">Дунё яратилишининг тарихи</h1>
<p class="osis-p1"><span class="xsl-chapter-number">1</span><span id="Gen.1.1" class="calibre14"></span><sup class="xsl-verse-number">1</sup><a href="./DICT/k2.xhtml#y" class="osis-reference">Худо</a> азалда осмон билан ерни яратди${noteref('notes.xhtml', 'Gen.1.1_33_note.n1', '*')}${noteref('notes.xhtml', 'Gen.1.1_33_crossReference.r1', '+')}.
<span id="Gen.1.2" class="calibre14"></span><sup class="xsl-verse-number">2</sup>Ер шаклсиз эди.
<br class="osis-lb"/></p>
<p class="osis-p3"><span id="Gen.1.3" class="calibre14"></span><span id="Gen.1.4" class="calibre14"></span><sup class="xsl-verse-number">3-4</sup>Шундай қилиб,
<br class="osis-lb"/></p>
<div class="osis-lg">
<div class="osis-l">Худо Ўз суратидай қилиб яратди инсон зотини,</div>
<div class="osis-l">Эркагу аёл қилиб яратди уларни.</div>
</div>
<h1 class="calibre4">Адан боғи</h1>
<p class="osis-p1">давоми.</p>
</div>
<h1 id="Gen.2" class="xsl-toc-entry1" title="toclevel-3">2–БОБ</h1>
<div class="osis-div">
<h1 class="calibre4">Еттинчи кун</h1>
<p class="osis-p1"><span class="xsl-chapter-number">2</span><span id="Gen.2.1" class="calibre14"></span><sup class="xsl-verse-number">1</sup>Осмон ва ер яратилди.</p>
</div>`;

const notes = `<div class="xsl-footnote-section">
<div xmlns:epub="http://www.idpf.org/2007/ops" id="Gen.1.1_33_note.n1" class="xsl-footnote" epub:type="footnote"><a href="gen.xhtml#textsym.Gen.1.1_33_note.n1" class="osis-note2">*</a> <a href="gen.xhtml#Gen.1.1" class="osis-reference">1:1</a> <span class="osis-catchword">Худо азалда</span> — бу оят <a href="./DICT/k3.xhtml#z" class="osis-reference">кириш</a> қисмидир.</div>
<div xmlns:epub="http://www.idpf.org/2007/ops" id="Gen.1.1_33_crossReference.r1" class="xsl-footnote" epub:type="footnote"><a href="gen.xhtml#textsym.Gen.1.1_33_crossReference.r1" class="osis-note3">+</a> <a href="gen.xhtml#Gen.1.1" class="osis-reference">1:1</a> <a href="john.xhtml#John.1.1" class="osis-reference">Юҳн 1:1</a></div>
</div>`;

const psalms = `<div class="xsl-toc-entry" title="toclevel-2"><small><i>Забур</i></small></div>
<h1 id="Ps.3" class="xsl-toc-entry2" title="toclevel-3">3–САНО</h1>
<h1 class="osis-title4"><span class="xsl-chapter-number3">3</span><span id="Ps.3.1" class="calibre14"></span><sup class="xsl-verse-number">1</sup>Довуднинг саноси.</h1>
<div class="osis-lg">
<div class="osis-l"><span id="Ps.3.2" class="calibre14"></span><sup class="xsl-verse-number">2</sup>Эй Эгам!</div>
</div>`;

const copyright = `<h4 class="osis-title2">Creative Commons: BY-NC-ND 4.0</h4>
<p class="osis-p">© Институт перевода Библии; Информацию о лицензии этого издания можно найти здесь: https://creativecommons.org/licenses/by-nc-nd/4.0/deed.ru</p>`;

function parseUsx(usx: string) {
    globalThis.DOMParser = DOMParser as any;
    globalThis.Element = Element as any;
    globalThis.Node = Node as any;
    return new USXParser(new DOMParser() as any).parse(usx);
}

describe('readEpubFiles()', () => {
    it('should read the spine and metadata from the package file', () => {
        const epub = readEpubFiles(
            epubFiles([
                ['b.xhtml', '<p>b</p>'],
                ['a.xhtml', '<p>a</p>'],
            ])
        );
        expect(epub.spine).toEqual(['b.xhtml', 'a.xhtml']);
        expect(epub.toc).toBe('toc.ncx');
        expect(epub.metadata).toEqual({
            title: 'Муқаддас Китоб',
            language: 'uz',
            publisher: 'IBT',
            creator: null,
            isbn: '9785939432139',
        });
    });

    it('should resolve paths relative to the package file', () => {
        const files = epubFiles([]);
        files.set(
            'META-INF/container.xml',
            `<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>`
        );
        files.set('OEBPS/content.opf', opf(['text/a%20b.xhtml']));
        files.set('OEBPS/text/a b.xhtml', page('<p>a</p>'));
        expect(readEpubFiles(files).spine).toEqual(['OEBPS/text/a b.xhtml']);
    });
});

describe('readEpub()', () => {
    it('should read an EPUB zip', async () => {
        const writer = new Uint8ArrayWriter();
        const zip = new ZipWriter(writer);
        for (const [name, content] of epubFiles([['gen.xhtml', genesis]])) {
            await zip.add(name, new TextReader(content));
        }
        await zip.add('cover.jpg', new TextReader('not text'));
        await zip.close();
        const epub = await readEpub(await writer.getData());
        expect(epub.spine).toEqual(['gen.xhtml']);
        expect(epub.files.has('cover.jpg')).toBe(false);
        expect(convertOsisEpub(epub).books.map((b) => b.bookId)).toEqual([
            'GEN',
        ]);
    });
});

describe('convertOsisEpub()', () => {
    const convert = (...docs: [string, string][]) =>
        convertOsisEpub(readEpubFiles(epubFiles(docs)));

    it('should find notes that are in another document, however many there are', () => {
        const chapters = Array.from({ length: 12 }, (_, i) => i + 1);
        const { books, warnings } = convert(
            ...chapters.map((c): [string, string] => [
                `GEN${c}.xhtml`,
                `<div title="toclevel-3">${c}</div><p><span id="Gen.${c}.1"></span>Text ${c}${noteref('notes.xhtml', `n${c}`, '*')}</p>`,
            ]),
            [
                'notes.xhtml',
                chapters
                    .map(
                        (c) =>
                            `<div epub:type="footnote" id="n${c}">Note ${c}</div>`
                    )
                    .join(''),
            ]
        );
        expect(warnings).toEqual([]);
        expect(books).toHaveLength(1);
        for (const c of chapters) {
            expect(books[0].usx).toMatch(
                new RegExp(
                    `sid="GEN ${c}:1" />Text ${c}<note[^>]*><char[^>]*>Note ${c}</char></note>`
                )
            );
        }
    });

    it('should convert the books into USX', () => {
        const result = convert(
            ['intro.xhtml', intro],
            ['gen.xhtml', genesis],
            ['notes.xhtml', notes]
        );
        expect(result.warnings).toEqual([]);
        expect(result.books).toHaveLength(1);
        const [book] = result.books;
        expect(book).toMatchObject({
            bookId: 'GEN',
            osisId: 'Gen',
            name: 'Ибтидо',
            chapters: 2,
            verses: 4,
            combinedVerses: ['GEN 1:3-4'],
            emptyVerses: [],
        });
        expect(book.usx).toMatchSnapshot();
    });

    it('should leave out introductions and the text of notes', () => {
        const { usx } = convert(
            ['intro.xhtml', intro],
            ['gen.xhtml', genesis],
            ['notes.xhtml', notes]
        ).books[0];
        expect(usx).not.toContain('Эски Аҳд');
        expect(usx).not.toContain('Кириш');
        expect(usx).not.toContain('биринчи китобидир');
        expect(usx).not.toContain('1–БОБ');
        expect(usx).not.toContain('textsym');
    });

    it('should put headings before a chapter after its chapter marker', () => {
        const { usx } = convert(['gen.xhtml', genesis]).books[0];
        expect(usx).toContain(
            '<chapter number="1" style="c" sid="GEN 1" />\n  <para style="s1">Дунё яратилишининг тарихи</para>'
        );
        expect(usx).toContain(
            '<chapter number="2" style="c" sid="GEN 2" />\n  <para style="s1">Еттинчи кун</para>'
        );
    });

    it('should convert footnotes and cross references', () => {
        const { usx } = convert(['gen.xhtml', genesis], ['notes.xhtml', notes])
            .books[0];
        expect(usx).toContain(
            'яратди<note caller="+" style="f"><char style="fr">1:1 </char><char style="fq">Худо азалда</char><char style="ft"> — бу оят кириш қисмидир.</char></note><note caller="+" style="x"><char style="xo">1:1 </char><char style="xt">Юҳн 1:1</char></note>.'
        );
    });

    it('should warn about notes that cannot be found', () => {
        const result = convert(['gen.xhtml', genesis]);
        expect(result.warnings).toEqual([
            'The note notes.xhtml#Gen.1.1_33_note.n1 in gen.xhtml was not found.',
            'The note notes.xhtml#Gen.1.1_33_crossReference.r1 in gen.xhtml was not found.',
        ]);
    });

    it('should continue a verse across headings and paragraphs', () => {
        const { usx } = convert(['gen.xhtml', genesis]).books[0];
        expect(usx).toContain(
            '<para style="q1">Эркагу аёл қилиб яратди уларни.</para>\n  <para style="s1">Адан боғи</para>\n  <para style="p">давоми.<verse eid="GEN 1:3-4" /></para>'
        );
    });

    it('should turn headings with verses into d paragraphs', () => {
        const { usx } = convert(['ps.xhtml', psalms]).books[0];
        expect(usx).toContain(
            '<para style="d"><verse number="1" style="v" sid="PSA 3:1" />Довуднинг саноси.<verse eid="PSA 3:1" /></para>'
        );
        expect(usx).toContain(
            '<para style="q1"><verse number="2" style="v" sid="PSA 3:2" />Эй Эгам!<verse eid="PSA 3:2" /></para>'
        );
    });

    it('should read older builds that prefix verse IDs with v_ and have no chapter IDs', () => {
        const old = genesis
            .replace(/id="Gen\.(\d+)"/g, 'id="d3e$1"')
            .replace(/id="Gen\.(\d+\.\d+)"/g, 'id="v_Gen.$1"');
        const result = convert(['gen.xhtml', old], ['notes.xhtml', notes]);
        expect(result.books[0].usx).toBe(
            convert(['gen.xhtml', genesis], ['notes.xhtml', notes]).books[0].usx
        );
    });

    it('should read verse IDs that start with an underscore', () => {
        const book = genesis
            .replace(/Gen\./g, '_1Chr.')
            .replace(/Ибтидо/g, '1 Солномалар');
        const [result] = convert(['1chr.xhtml', book]).books;
        expect(result.bookId).toBe('1CH');
        expect(result.name).toBe('1 Солномалар');
        expect(result.usx).toContain('sid="1CH 1:1"');
    });

    it('should split books', () => {
        const result = convert(['gen.xhtml', genesis], ['ps.xhtml', psalms]);
        expect(result.books.map((b) => [b.bookId, b.name])).toEqual([
            ['GEN', 'Ибтидо'],
            ['PSA', 'Забур'],
        ]);
        // The Psalms' table of contents entry ends Genesis.
        expect(result.books[0].usx).not.toContain('Забур');
    });

    it('should find the Creative Commons license', () => {
        const result = convert(
            ['copyright.xhtml', copyright],
            ['gen.xhtml', genesis]
        );
        expect(result.licenseUrl).toBe(
            'https://creativecommons.org/licenses/by-nc-nd/4.0/'
        );
        expect(result.license).toEqual({
            attribution: 'required',
            commercialUse: 'not-allowed',
            derivatives: 'not-allowed',
            copyleft: false,
            publicDomain: false,
        });
        expect(convert(['gen.xhtml', genesis]).license).toBeNull();
    });

    it('should produce USX that the USX parser reads', () => {
        const { usx } = convert(['gen.xhtml', genesis], ['notes.xhtml', notes])
            .books[0];
        const tree = parseUsx(usx);
        expect(tree.id).toBe('GEN');
        const chapters = tree.content.filter(
            (c: any) => c.type === 'chapter'
        ) as any[];
        expect(chapters.map((c) => c.number)).toEqual([1, 2]);
        const verses = chapters[0].content.filter(
            (c: any) => c.type === 'verse'
        );
        expect(verses.map((v: any) => v.number)).toEqual([1, 2, 3]);
        expect(chapters[0].footnotes).toHaveLength(1);
        expect(chapters[0].footnotes[0].text).toBe(
            'Худо азалда — бу оят кириш қисмидир.'
        );
        expect(
            chapters[0].content.filter((c: any) => c.type === 'heading')
        ).toEqual([
            { type: 'heading', content: ['Дунё яратилишининг тарихи'] },
        ]);
        // A heading in the middle of a verse stays in the verse.
        expect(verses[2].content).toContainEqual({ heading: 'Адан боғи' });
    });
});

/**
 * Creates the body of a document with one book: a book-level table of contents entry,
 * a chapter-level one for each chapter, and the given content after the first chapter entry.
 */
const book = (name: string, osis: string, body: string) =>
    `<div class="xsl-toc-entry" title="toclevel-2"><small><i>${name}</i></small></div>
<h1 id="${osis}.1" class="xsl-toc-entry1" title="toclevel-3">1</h1>
${body}`;

const verse = (osis: string, label?: string) => {
    const n = osis.split('.').at(-1);
    return `<span id="${osis}"></span><sup class="xsl-verse-number">${label ?? n}</sup>`;
};

/** Gets the body of the USX (the lines after the book header). */
const usxBody = (usx: string) =>
    usx
        .split('\n')
        .filter((l) => /^\s+<(chapter|para style="(?!h|toc|mt))/.test(l))
        .map((l) => l.trim());

describe('readEpubFiles() edge cases', () => {
    it('should find the package file without a container.xml', () => {
        const files = epubFiles([['a.xhtml', '<p>a</p>']]);
        files.delete('META-INF/container.xml');
        expect(readEpubFiles(files).spine).toEqual(['a.xhtml']);
    });

    it('should throw when there is no package file', () => {
        expect(() => readEpubFiles(new Map([['a.xhtml', '<p/>']]))).toThrow(
            'The EPUB has no package (.opf) file.'
        );
    });

    it('should skip spine items that are missing from the EPUB', () => {
        const files = epubFiles([
            ['a.xhtml', '<p>a</p>'],
            ['b.xhtml', '<p>b</p>'],
        ]);
        files.delete('b.xhtml');
        expect(readEpubFiles(files).spine).toEqual(['a.xhtml']);
    });

    it('should find the NCX by its media type when the spine has no toc attribute', () => {
        const files = epubFiles([['a.xhtml', '<p>a</p>']]);
        files.set(
            'content.opf',
            files.get('content.opf')!.replace('<spine toc="ncx">', '<spine>')
        );
        expect(readEpubFiles(files).toc).toBe('toc.ncx');
    });

    it('should have no NCX when the EPUB has none', () => {
        const files = epubFiles([['a.xhtml', '<p>a</p>']]);
        files.delete('toc.ncx');
        expect(readEpubFiles(files).toc).toBeNull();
    });

    it('should have null metadata for fields that are missing', () => {
        const files = epubFiles([]);
        files.set(
            'content.opf',
            '<package><metadata></metadata><manifest></manifest><spine></spine></package>'
        );
        expect(readEpubFiles(files).metadata).toEqual({
            title: null,
            language: null,
            publisher: null,
            creator: null,
            isbn: null,
        });
    });
});

describe('convertOsisEpub() edge cases', () => {
    const convert = (...docs: [string, string][]) =>
        convertOsisEpub(readEpubFiles(epubFiles(docs)));
    const convertBook = (body: string, name = 'Рут', osis = 'Ruth') =>
        convert(['book.xhtml', book(name, osis, body)]);

    it('should return no books for an EPUB without verses', () => {
        const result = convert(['intro.xhtml', intro]);
        expect(result.books).toEqual([]);
        expect(result.warnings).toEqual([]);
        expect(result.license).toBeNull();
    });

    it('should skip spine items that are not HTML', () => {
        const files = epubFiles([
            [
                'a.xhtml',
                book('Рут', 'Ruth', `<p>${verse('Ruth.1.1')}Матн.</p>`),
            ],
        ]);
        files.set('cover.svg', '<svg><text id="Ruth.1.2">x</text></svg>');
        files.set('content.opf', opf(['a.xhtml', 'cover.svg']));
        const result = convertOsisEpub(readEpubFiles(files));
        expect(result.books[0].verses).toBe(1);
    });

    it('should ignore books that are not in the OSIS book list', () => {
        const result = convert(
            [
                'tob.xhtml',
                book('Товит', 'Tob', `<p>${verse('Tob.1.1')}Матн.</p>`),
            ],
            [
                'ruth.xhtml',
                book('Рут', 'Ruth', `<p>${verse('Ruth.1.1')}Матн.</p>`),
            ]
        );
        expect(result.books.map((b) => b.bookId)).toEqual(['RUT']);
        expect(result.books[0].usx).not.toContain('Товит');
    });

    it('should use the book-level table of contents entry for the name', () => {
        const [result] = convertBook(`<p>${verse('Ruth.1.1')}Матн.</p>`).books;
        expect(result.name).toBe('Рут');
        expect(result.usx).toContain('<para style="h">Рут</para>');
        expect(result.usx).toContain('<para style="toc1">Рут</para>');
        expect(result.usx).toContain('<para style="mt1">Рут</para>');
    });

    it('should leave out the book header when there is no table of contents', () => {
        const [result] = convert([
            'a.xhtml',
            `<p>${verse('Ruth.1.1')}Матн.</p>`,
        ]).books;
        expect(result.name).toBeNull();
        expect(result.usx).not.toContain('style="h"');
        expect(usxBody(result.usx)).toEqual([
            '<chapter number="1" style="c" sid="RUT 1" />',
            '<para style="p"><verse number="1" style="v" sid="RUT 1:1" />Матн.<verse eid="RUT 1:1" /></para>',
            '<chapter eid="RUT 1" />',
        ]);
    });

    it('should escape XML characters', () => {
        const [result] = convertBook(
            `<p>${verse('Ruth.1.1')}A &amp; B &lt;C&gt; "D"</p>`,
            'R&amp;R'
        ).books;
        expect(result.name).toBe('R&R');
        expect(result.usx).toContain('<para style="h">R&amp;R</para>');
        expect(result.usx).toContain('A &amp; B &lt;C&gt; &quot;D&quot;');
    });

    it('should collapse whitespace and turn line breaks into spaces', () => {
        const [result] = convertBook(
            `<p>${verse('Ruth.1.1')}Бир
            икки<br class="osis-lb"/>уч   тўрт</p>`
        ).books;
        expect(result.usx).toContain(
            '<verse number="1" style="v" sid="RUT 1:1" />Бир икки уч тўрт<verse eid="RUT 1:1" />'
        );
    });

    it('should turn text after a line group into an m paragraph', () => {
        const [result] = convertBook(`<div class="osis-div">
<p>${verse('Ruth.1.1')}Шундай деди:</p>
<div class="osis-lg"><div class="osis-l">Бир сатр,</div></div>
давоми.
</div>`).books;
        expect(usxBody(result.usx)).toEqual([
            '<chapter number="1" style="c" sid="RUT 1" />',
            '<para style="p"><verse number="1" style="v" sid="RUT 1:1" />Шундай деди:</para>',
            '<para style="q1">Бир сатр,</para>',
            '<para style="m">давоми.<verse eid="RUT 1:1" /></para>',
            '<chapter eid="RUT 1" />',
        ]);
    });

    it('should continue a paragraph that a line group interrupts as an m paragraph', () => {
        // HTML parsers close a <p> when a <div> starts inside it, so the text after the line group is outside the <p>.
        const [result] = convertBook(
            `<p>${verse('Ruth.1.1')}Олдин<div class="osis-lg"><div class="osis-l">сатр</div></div>кейин.</p>`
        ).books;
        expect(usxBody(result.usx)).toEqual([
            '<chapter number="1" style="c" sid="RUT 1" />',
            '<para style="p"><verse number="1" style="v" sid="RUT 1:1" />Олдин</para>',
            '<para style="q1">сатр</para>',
            '<para style="m">кейин.<verse eid="RUT 1:1" /></para>',
            '<chapter eid="RUT 1" />',
        ]);
    });

    it('should split a paragraph around a block that is nested inside it', () => {
        const [result] = convertBook(
            `<div class="osis-l">${verse('Ruth.1.1')}Олдин<div class="osis-lg"><div class="osis-l">ичида</div></div>кейин.</div>`
        ).books;
        expect(usxBody(result.usx)).toEqual([
            '<chapter number="1" style="c" sid="RUT 1" />',
            '<para style="q1"><verse number="1" style="v" sid="RUT 1:1" />Олдин</para>',
            '<para style="q1">ичида</para>',
            '<para style="q1">кейин.<verse eid="RUT 1:1" /></para>',
            '<chapter eid="RUT 1" />',
        ]);
    });

    it('should make h2 and smaller headings s2', () => {
        const [result] = convertBook(
            `<h2 class="osis-title6">Қиз:</h2><h3>Кичик</h3><p>${verse('Ruth.1.1')}Матн.</p>`
        ).books;
        expect(usxBody(result.usx).slice(1, 3)).toEqual([
            '<para style="s2">Қиз:</para>',
            '<para style="s2">Кичик</para>',
        ]);
    });

    it('should leave notes out of section headings', () => {
        const [result] = convert(
            [
                'book.xhtml',
                book(
                    'Рут',
                    'Ruth',
                    `<h2>Қиз${noteref('notes.xhtml', 'Ruth.1.1_33_note.n1', '*')}:</h2><p>${verse('Ruth.1.1')}Матн.</p>`
                ),
            ],
            [
                'notes.xhtml',
                `<div id="Ruth.1.1_33_note.n1" class="xsl-footnote" epub:type="footnote"><a href="book.xhtml#textsym.Ruth.1.1_33_note.n1">*</a> Изоҳ.</div>`,
            ]
        ).books;
        expect(result.usx).toContain('<para style="s2">Қиз:</para>');
        expect(result.usx).not.toContain('Изоҳ');
    });

    it('should ignore empty headings', () => {
        const [result] = convertBook(
            `<h1>  </h1><p>${verse('Ruth.1.1')}Матн.</p>`
        ).books;
        expect(result.usx).not.toContain('style="s1"');
    });

    it('should keep headings after the last verse of a book in the book', () => {
        const result = convert(
            [
                'ruth.xhtml',
                book(
                    'Рут',
                    'Ruth',
                    `<p>${verse('Ruth.1.1')}Матн.</p><h1 class="osis-title4">Обуна.</h1>`
                ),
            ],
            [
                '1sam.xhtml',
                book('1 Шоҳлар', '1Sam', `<p>${verse('1Sam.1.1')}Матн.</p>`),
            ]
        );
        expect(usxBody(result.books[0].usx)).toEqual([
            '<chapter number="1" style="c" sid="RUT 1" />',
            '<para style="p"><verse number="1" style="v" sid="RUT 1:1" />Матн.<verse eid="RUT 1:1" /></para>',
            '<para style="s1">Обуна.</para>',
            '<chapter eid="RUT 1" />',
        ]);
        expect(result.books[1].usx).not.toContain('Обуна');
    });

    it('should leave out material after the books, like a glossary', () => {
        const result = convert(
            [
                'ruth.xhtml',
                book('Рут', 'Ruth', `<p>${verse('Ruth.1.1')}Матн.</p>`),
            ],
            [
                'glossary.xhtml',
                `<div class="xsl-toc-entry" title="toclevel-1"><small><i>Луғат</i></small></div>
<h1>Абба</h1><p>Отажон.</p>`,
            ]
        );
        expect(result.books).toHaveLength(1);
        expect(result.books[0].usx).not.toContain('Луғат');
        expect(result.books[0].usx).not.toContain('Абба');
        expect(result.books[0].usx).not.toContain('Отажон');
    });

    it('should leave out images and the inline table of contents', () => {
        const [result] =
            convertBook(`<div class="xsl-inline-toc"><a href="#Ruth.1">1</a></div>
<p>${verse('Ruth.1.1')}Матн.<img src="map.jpg" alt="Харита"/></p>`).books;
        expect(result.usx).not.toMatch(/Харита|map\.jpg|"#Ruth/);
        expect(result.usx).toContain('Матн.');
    });

    it('should leave out footnote sections in the middle of a book', () => {
        const [result] = convertBook(`<p>${verse('Ruth.1.1')}Бир.</p>
<div class="xsl-footnote-section"><div class="xsl-footnote" id="x">Изоҳ матни.</div></div>
<aside epub:type="footnote"><p>Бошқа изоҳ.</p></aside>
<p>${verse('Ruth.1.2')}Икки.</p>`).books;
        expect(result.usx).not.toMatch(/Изоҳ матни|Бошқа изоҳ/);
        expect(result.verses).toBe(2);
    });

    it('should combine verse ranges of more than two verses', () => {
        const [result] = convertBook(
            `<p>${verse('Ruth.1.1')}Бир. <span id="Ruth.1.2"></span> <span id="Ruth.1.3"></span><span id="Ruth.1.4"></span><sup class="xsl-verse-number">2-4</sup>Икки-тўрт.</p>`
        ).books;
        expect(result.combinedVerses).toEqual(['RUT 1:2-4']);
        expect(result.verses).toBe(2);
        expect(result.usx).toContain(
            '<verse number="2-4" style="v" sid="RUT 1:2-4" />Икки-тўрт.<verse eid="RUT 1:2-4" />'
        );
    });

    it('should not combine verses that are not consecutive', () => {
        const [result] = convertBook(
            `<p><span id="Ruth.1.1"></span><span id="Ruth.1.3"></span><sup class="xsl-verse-number">3</sup>Уч.</p>`
        ).books;
        expect(result.combinedVerses).toEqual([]);
        expect(result.emptyVerses).toEqual(['RUT 1:1']);
        expect(result.usx).toContain(
            '<verse number="1" style="v" sid="RUT 1:1" /><verse eid="RUT 1:1" /> <verse number="3" style="v" sid="RUT 1:3" />Уч.'
        );
    });

    it('should not combine verses across chapters', () => {
        const [result] = convertBook(
            `<p><span id="Ruth.1.22"></span><span id="Ruth.2.1"></span><sup class="xsl-verse-number">1</sup>Матн.</p>`
        ).books;
        expect(result.combinedVerses).toEqual([]);
        expect(result.emptyVerses).toEqual(['RUT 1:22']);
        expect(result.chapters).toBe(2);
    });

    it('should report verses without text', () => {
        const [result] = convertBook(
            `<p>${verse('Ruth.1.1')}Бир.</p><p>${verse('Ruth.1.2')}</p><p>${verse('Ruth.1.3')}Уч.</p>`
        ).books;
        expect(result.emptyVerses).toEqual(['RUT 1:2']);
    });

    it('should read text inside the verse element', () => {
        const [result] = convertBook(
            `<p><span id="Ruth.1.1">Ичида.</span></p>`
        ).books;
        expect(result.usx).toContain(
            '<verse number="1" style="v" sid="RUT 1:1" />Ичида.<verse eid="RUT 1:1" />'
        );
        expect(result.emptyVerses).toEqual([]);
    });

    it('should split a paragraph when a chapter starts in the middle of it', () => {
        const [result] = convertBook(
            `<p>${verse('Ruth.1.22')}Охири. ${verse('Ruth.2.1')}Боши.</p>`
        ).books;
        expect(usxBody(result.usx)).toEqual([
            '<chapter number="1" style="c" sid="RUT 1" />',
            '<para style="p"><verse number="22" style="v" sid="RUT 1:22" />Охири.<verse eid="RUT 1:22" /></para>',
            '<chapter eid="RUT 1" />',
            '<chapter number="2" style="c" sid="RUT 2" />',
            '<para style="p"><verse number="1" style="v" sid="RUT 2:1" />Боши.<verse eid="RUT 2:1" /></para>',
            '<chapter eid="RUT 2" />',
        ]);
    });

    it('should put a verse end that starts a paragraph at the end of the paragraph before it', () => {
        const [result] = convertBook(
            `<p>${verse('Ruth.1.1')}Бир.</p><p> </p><p>${verse('Ruth.1.2')}Икки.</p>`
        ).books;
        expect(usxBody(result.usx)).toEqual([
            '<chapter number="1" style="c" sid="RUT 1" />',
            '<para style="p"><verse number="1" style="v" sid="RUT 1:1" />Бир.<verse eid="RUT 1:1" /></para>',
            '<para style="p"><verse number="2" style="v" sid="RUT 1:2" />Икки.<verse eid="RUT 1:2" /></para>',
            '<chapter eid="RUT 1" />',
        ]);
    });

    it('should warn about chapters that go backwards', () => {
        const result = convertBook(
            `<p>${verse('Ruth.2.1')}Икки.</p><p>${verse('Ruth.1.1')}Бир.</p>`
        );
        expect(result.warnings).toEqual(['RUT 1:1 comes after chapter 2.']);
    });

    it('should warn about verses that appear more than once', () => {
        const result = convertBook(
            `<p>${verse('Ruth.1.1')}Бир.</p><p>${verse('Ruth.1.1')}Яна.</p>`
        );
        expect(result.warnings).toEqual(['RUT 1:1 appears more than once.']);
    });

    it('should warn about books that appear more than once', () => {
        const result = convert(
            ['a.xhtml', book('Рут', 'Ruth', `<p>${verse('Ruth.1.1')}Бир.</p>`)],
            [
                'b.xhtml',
                book('Ҳикмат', 'Prov', `<p>${verse('Prov.1.1')}Бир.</p>`),
            ],
            ['c.xhtml', book('Рут', 'Ruth', `<p>${verse('Ruth.2.1')}Икки.</p>`)]
        );
        expect(result.warnings).toEqual(['RUT appears more than once.']);
        expect(result.books.map((b) => b.bookId)).toEqual([
            'RUT',
            'PRO',
            'RUT',
        ]);
    });

    it('should find the chapter level of the table of contents in a New Testament', () => {
        // Without an Old Testament, books can be at level 1 and chapters at level 2.
        const result = convert([
            'nt.xhtml',
            `<div class="xsl-toc-entry" title="toclevel-1"><small><i>Матто</i></small></div>
<h1 class="xsl-toc-entry1" title="toclevel-2">1</h1>
<p>${verse('Matt.1.1')}Бир.</p>
<h1 class="xsl-toc-entry1" title="toclevel-2">2</h1>
<h1>Сарлавҳа</h1>
<p>${verse('Matt.2.1')}Икки.</p>
<div class="xsl-toc-entry" title="toclevel-1"><small><i>Марк</i></small></div>
<p>Марк ҳақида кириш.</p>
<h1 class="xsl-toc-entry1" title="toclevel-2">1</h1>
<p>${verse('Mark.1.1')}Бир.</p>`,
        ]);
        expect(result.books.map((b) => [b.bookId, b.name, b.chapters])).toEqual(
            [
                ['MAT', 'Матто', 2],
                ['MRK', 'Марк', 1],
            ]
        );
        expect(result.books[0].usx).toContain(
            '<chapter number="2" style="c" sid="MAT 2" />\n  <para style="s1">Сарлавҳа</para>'
        );
        expect(result.books[0].usx).not.toContain('кириш');
        expect(result.books[1].usx).not.toContain('кириш');
    });

    describe('notes', () => {
        const withNote = (noteBody: string, href = 'notes.xhtml#n1') =>
            convert(
                [
                    'book.xhtml',
                    book(
                        'Рут',
                        'Ruth',
                        `<p>${verse('Ruth.1.1')}Матн<sup><a epub:type="noteref" href="${href}" id="textsym.n1">*</a></sup>.</p>`
                    ),
                ],
                [
                    'notes.xhtml',
                    `<div id="n1" class="xsl-footnote" epub:type="footnote">${noteBody}</div>
<div id="Ruth.1.1_33_crossReference.r1" class="xsl-footnote" epub:type="footnote"><a href="book.xhtml#textsym.x">+</a> <a href="book.xhtml#Ruth.1.1">1:1</a> <a href="gen.xhtml#Gen.1.1">Ибт 1:1</a>; <a href="gen.xhtml#Gen.2.1">2:1</a></div>`,
                ]
            );

        it('should convert a footnote without a reference or catchword', () => {
            const { books } = withNote(
                '<a href="book.xhtml#textsym.n1">*</a> Оддий изоҳ.'
            );
            expect(books[0].usx).toContain(
                'Матн<note caller="+" style="f"><char style="ft">Оддий изоҳ.</char></note>.'
            );
        });

        it('should keep footnote text that comes between catchwords', () => {
            const { books } = withNote(
                '<a href="book.xhtml#textsym.n1">*</a> <a href="book.xhtml#Ruth.1.1">1:1</a> <span class="osis-catchword">бир</span> — бу <i>ва</i> <span class="osis-catchword">икки</span> — у.'
            );
            expect(books[0].usx).toContain(
                '<note caller="+" style="f"><char style="fr">1:1 </char><char style="fq">бир</char><char style="ft"> — бу ва </char><char style="fq">икки</char><char style="ft"> — у.</char></note>'
            );
        });

        it('should not take a reference that comes after the note text', () => {
            const { books } = withNote(
                '<a href="book.xhtml#textsym.n1">*</a> Қаранг <a href="book.xhtml#Ruth.1.5">1:5</a>.'
            );
            expect(books[0].usx).toContain(
                '<note caller="+" style="f"><char style="ft">Қаранг 1:5.</char></note>'
            );
        });

        it('should convert cross references with several references', () => {
            const { books } = withNote(
                'x',
                'notes.xhtml#Ruth.1.1_33_crossReference.r1'
            );
            expect(books[0].usx).toContain(
                '<note caller="+" style="x"><char style="xo">1:1 </char><char style="xt">Ибт 1:1; 2:1</char></note>'
            );
        });

        it('should find notes in the same document', () => {
            const result = convertBook(
                `<p>${verse('Ruth.1.1')}Матн<a epub:type="noteref" href="#n1">*</a>.</p>
<div id="n1" class="xsl-footnote" epub:type="footnote">Шу ерда.</div>`
            );
            expect(result.warnings).toEqual([]);
            expect(result.books[0].usx).toContain(
                '<char style="ft">Шу ерда.</char>'
            );
            expect(usxBody(result.books[0].usx)).toHaveLength(3);
        });

        it('should find notes in other folders', () => {
            const result = convert(
                [
                    'text/book.xhtml',
                    book(
                        'Рут',
                        'Ruth',
                        `<p>${verse('Ruth.1.1')}Матн<a epub:type="noteref" href="../notes/n.xhtml#n1">*</a>.</p>`
                    ),
                ],
                [
                    'notes/n.xhtml',
                    '<div id="n1" epub:type="footnote">Бошқа папкада.</div>',
                ]
            );
            expect(result.warnings).toEqual([]);
            expect(result.books[0].usx).toContain('Бошқа папкада.');
        });

        it('should recognize note references by their textsym ID', () => {
            const result = convertBook(
                `<p>${verse('Ruth.1.1')}Матн<a href="#n1" id="textsym.n1" class="osis-note">*</a>.</p>
<div id="n1" class="xsl-footnote">Эски шакл.</div>`
            );
            expect(result.books[0].usx).toContain(
                '<char style="ft">Эски шакл.</char>'
            );
        });

        it('should drop notes without text or a target', () => {
            const result = convertBook(
                `<p>${verse('Ruth.1.1')}Матн<a epub:type="noteref" href="nowhere">*</a><a epub:type="noteref" href="#empty">*</a>.</p>
<div id="empty" epub:type="footnote"><a href="book.xhtml#textsym.empty">*</a> </div>`
            );
            expect(result.books[0].usx).not.toContain('<note');
            expect(result.books[0].usx).toContain('Матн.<verse eid');
        });
    });

    describe('license', () => {
        const withCopyright = (html: string) =>
            convert(
                ['copyright.xhtml', html],
                [
                    'ruth.xhtml',
                    book('Рут', 'Ruth', `<p>${verse('Ruth.1.1')}Матн.</p>`),
                ]
            );

        it('should find the license in a link', () => {
            const result = withCopyright(
                '<p><a href="http://creativecommons.org/licenses/by-sa/4.0">CC</a></p>'
            );
            expect(result.licenseUrl).toBe(
                'https://creativecommons.org/licenses/by-sa/4.0/'
            );
            expect(result.license).toMatchObject({
                commercialUse: 'allowed',
                derivatives: 'allowed',
                copyleft: true,
            });
        });

        it('should find public domain dedications', () => {
            const result = withCopyright(
                '<p>https://creativecommons.org/publicdomain/zero/1.0/</p>'
            );
            expect(result.licenseUrl).toBe(
                'https://creativecommons.org/publicdomain/zero/1.0/'
            );
            expect(result.license?.publicDomain).toBe(true);
        });

        it('should ignore Creative Commons URLs that are not licenses', () => {
            const result = withCopyright(
                '<p>https://creativecommons.org/licenses/unknown/4.0/ and https://creativecommons.org/about/</p>'
            );
            expect(result.licenseUrl).toBeNull();
            expect(result.license).toBeNull();
        });

        it('should not read the license into the Bible text', () => {
            const result = withCopyright(
                '<p>https://creativecommons.org/licenses/by-nc-nd/4.0/</p>'
            );
            expect(result.books[0].usx).not.toContain('creativecommons');
        });
    });
});

describe('convertOsisEpub() markup outside paragraphs', () => {
    const convertBook = (body: string) =>
        convertOsisEpub(
            readEpubFiles(
                epubFiles([['book.xhtml', book('Рут', 'Ruth', body)]])
            )
        ).books[0];

    it('should ignore HTML comments', () => {
        const result = convertOsisEpub(
            readEpubFiles(
                epubFiles([
                    [
                        'book.xhtml',
                        book(
                            'Рут',
                            'Ruth',
                            `<!-- бошланиш --><p>${verse('Ruth.1.1')}Бир<!-- изоҳ --> икки<a epub:type="noteref" href="#n1">*</a>.</p><!-- охир -->
<div id="n1" epub:type="footnote"><!-- ичида -->Изоҳ.</div>`
                        ),
                    ],
                ])
            )
        ).books[0];
        expect(result.usx).not.toMatch(/бошланиш|ичида|охир|<!--/);
        expect(result.usx).toContain(
            'Бир икки<note caller="+" style="f"><char style="ft">Изоҳ.</char></note>.'
        );
    });

    it('should put verses that are directly inside a container into an m paragraph', () => {
        const result = convertBook(
            `<div class="osis-div">${verse('Ruth.1.1')}Бир. <i>Икки.</i></div>`
        );
        expect(usxBody(result.usx)).toEqual([
            '<chapter number="1" style="c" sid="RUT 1" />',
            '<para style="m"><verse number="1" style="v" sid="RUT 1:1" />Бир. Икки.<verse eid="RUT 1:1" /></para>',
            '<chapter eid="RUT 1" />',
        ]);
    });

    it('should not start a paragraph for empty inline elements between paragraphs', () => {
        const result = convertBook(
            `<p>${verse('Ruth.1.1')}Бир.</p><a id="anchor"></a> <span></span><p>${verse('Ruth.1.2')}Икки.</p>`
        );
        expect(usxBody(result.usx)).toEqual([
            '<chapter number="1" style="c" sid="RUT 1" />',
            '<para style="p"><verse number="1" style="v" sid="RUT 1:1" />Бир.<verse eid="RUT 1:1" /></para>',
            '<para style="p"><verse number="2" style="v" sid="RUT 1:2" />Икки.<verse eid="RUT 1:2" /></para>',
            '<chapter eid="RUT 1" />',
        ]);
    });

    it('should keep the spaces between inline elements of a paragraph', () => {
        const result = convertBook(
            `<p>${verse('Ruth.1.1')}<a class="osis-reference" href="d.xhtml#a">Бир</a> <span>икки</span></p>`
        );
        expect(result.usx).toContain('/>Бир икки<verse eid');
    });

    describe('tables', () => {
        it('should turn each table row into an mi paragraph', () => {
            const result = convertBook(
                `<p>${verse('Ruth.1.1')}Рўйхат:</p>
<table><tr><th>Уруғ</th><th>Сони</th></tr><tr><td>Леви</td><td>2 750</td></tr></table>`
            );
            expect(usxBody(result.usx)).toEqual([
                '<chapter number="1" style="c" sid="RUT 1" />',
                '<para style="p"><verse number="1" style="v" sid="RUT 1:1" />Рўйхат:</para>',
                '<para style="mi">Уруғ — Сони</para>',
                '<para style="mi">Леви — 2 750<verse eid="RUT 1:1" /></para>',
                '<chapter eid="RUT 1" />',
            ]);
        });

        it('should skip empty cells and rows', () => {
            const result = convertBook(
                `<p>${verse('Ruth.1.1')}Бир.</p>
<table><tbody><tr><td> </td><td>Леви</td><td></td><td>2 750</td></tr><tr><td></td></tr></tbody></table>`
            );
            expect(result.usx).toContain(
                '<para style="mi">Леви — 2 750<verse eid="RUT 1:1" /></para>'
            );
            expect(result.usx).not.toContain('<para style="mi"></para>');
            expect(result.usx).not.toMatch(/— —|^— |— <verse/);
        });

        it('should keep verses that are inside table cells', () => {
            const result = convertBook(
                `<table><tr><td>${verse('Ruth.1.1')}Бир.</td><td>Икки.</td></tr><tr><td>${verse('Ruth.1.2')}Уч.</td></tr></table>`
            );
            expect(result.verses).toBe(2);
            expect(result.emptyVerses).toEqual([]);
            expect(usxBody(result.usx)).toEqual([
                '<chapter number="1" style="c" sid="RUT 1" />',
                '<para style="mi"><verse number="1" style="v" sid="RUT 1:1" />Бир. — Икки.<verse eid="RUT 1:1" /></para>',
                '<para style="mi"><verse number="2" style="v" sid="RUT 1:2" />Уч.<verse eid="RUT 1:2" /></para>',
                '<chapter eid="RUT 1" />',
            ]);
        });

        it('should keep a combined verse whose text is a table', () => {
            const result = convertBook(
                `<p><span id="Ruth.1.1"></span><span id="Ruth.1.2"></span><sup>1-2</sup></p>
<table><tr><td>Леви</td><td>2 750</td></tr></table>
<p>${verse('Ruth.1.3')}Уч.</p>`
            );
            expect(result.combinedVerses).toEqual(['RUT 1:1-2']);
            expect(result.emptyVerses).toEqual([]);
            expect(result.usx).toContain(
                '<para style="mi">Леви — 2 750<verse eid="RUT 1:1-2" /></para>'
            );
        });

        it('should continue the verse after the table', () => {
            const result = convertBook(
                `<p>${verse('Ruth.1.1')}Олдин.</p><table><tr><td>Жадвал</td></tr></table><p>Кейин.</p>`
            );
            expect(usxBody(result.usx)).toEqual([
                '<chapter number="1" style="c" sid="RUT 1" />',
                '<para style="p"><verse number="1" style="v" sid="RUT 1:1" />Олдин.</para>',
                '<para style="mi">Жадвал</para>',
                '<para style="p">Кейин.<verse eid="RUT 1:1" /></para>',
                '<chapter eid="RUT 1" />',
            ]);
        });
    });

    it('should keep adjacent verse spans directly inside a container', () => {
        const result = convertBook(
            `<div class="osis-div">${verse('Ruth.1.1')}Бир. ${verse('Ruth.1.2')}Икки.</div>`
        );
        expect(result.verses).toBe(2);
        expect(usxBody(result.usx)).toEqual([
            '<chapter number="1" style="c" sid="RUT 1" />',
            '<para style="m"><verse number="1" style="v" sid="RUT 1:1" />Бир.<verse eid="RUT 1:1" /> <verse number="2" style="v" sid="RUT 1:2" />Икки.<verse eid="RUT 1:2" /></para>',
            '<chapter eid="RUT 1" />',
        ]);
    });

    it('should not lose text between a container and a following paragraph', () => {
        const result = convertBook(
            `<div>${verse('Ruth.1.1')}Бир.<p>Ичида.</p>Охир.</div>`
        );
        expect(result.usx).toMatch(/Бир\.[\s\S]*Ичида\.[\s\S]*Охир\./);
        expect(result.emptyVerses).toEqual([]);
    });
});
