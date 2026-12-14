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
