import { osisBookMap } from '../generation/theographic.js';
import type { License } from '../generation/common-types.js';
import { ccLicenseFromUrl } from './licenses.js';

/**
 * Reads and converts EPUB Bibles that were made with osis-converters (https://github.com/JohnAustinDev/osis-converters),
 * the tool that the Institute for Bible Translation (and others) use to turn their OSIS texts into ebooks.
 *
 * These EPUBs keep the OSIS references of the text: each verse starts with an empty element whose ID is
 * the OSIS reference of the verse (like `<span id="Gen.1.1">`, `<span id="_1Chr.1.1">` or `<span id="v_Gen.1.1">`),
 * and footnotes and cross references are EPUB notes (`<a epub:type="noteref">`) that link to a `<div>` with the note text.
 * Their class names are mostly renamed by calibre (like `calibre14`), so the converter does not rely on them,
 * except for the prefixes that osis-converters gives its own classes (like `xsl-verse-number` and `osis-l`).
 */

/**
 * The text files of an EPUB, by their path in the zip.
 * A map has all of them in memory, but they can also be decompressed whenever they are needed.
 */
export type EpubFiles = Pick<Map<string, string>, 'get' | 'has' | 'keys'>;

/**
 * The contents of an EPUB file.
 */
export interface Epub {
    /**
     * The text files in the EPUB (XHTML, HTML, OPF, NCX, XML), by their path in the zip.
     */
    files: EpubFiles;

    /**
     * The paths of the content documents, in reading order.
     */
    spine: string[];

    /**
     * The path of the NCX table of contents, if the EPUB has one.
     */
    toc?: string | null;

    /**
     * The Dublin Core metadata of the EPUB.
     */
    metadata: EpubMetadata;
}

/**
 * The Dublin Core metadata of an EPUB.
 */
export interface EpubMetadata {
    title: string | null;
    language: string | null;
    publisher: string | null;
    creator: string | null;
    isbn: string | null;
}

/**
 * Matches the files of an EPUB that have to be read. The others are images, fonts, and style sheets.
 */
export const EPUB_TEXT_FILE = /\.(x?html?|opf|ncx|xml)$/i;

/** Joins paths of files in a zip, and resolves the `..` in them. */
function joinPaths(...paths: string[]): string {
    const parts: string[] = [];
    for (const part of paths.join('/').split('/')) {
        if (part === '..') {
            parts.pop();
        } else if (part && part !== '.') {
            parts.push(part);
        }
    }
    return parts.join('/');
}

const dirname = (path: string) => path.split('/').slice(0, -1).join('/');

/**
 * Finds the reading order and metadata of an EPUB from its text files.
 * @param files The text files of the EPUB, by their path in the zip.
 * @param domParser The parser for XML and HTML, such as the one of the browser or of linkedom.
 */
export function readEpubFiles(files: EpubFiles, domParser: DOMParser): Epub {
    const parseXml = (xml: string) =>
        domParser.parseFromString(xml, 'text/xml');
    const container = files.get('META-INF/container.xml');
    let opfPath =
        container &&
        parseXml(container)
            .getElementsByTagName('rootfile')[0]
            ?.getAttribute('full-path');
    if (!opfPath) {
        opfPath = [...files.keys()].find((f) =>
            f.toLowerCase().endsWith('.opf')
        );
    }
    const opf = opfPath ? files.get(opfPath) : undefined;
    if (!opfPath || opf === undefined) {
        throw new Error('The EPUB has no package (.opf) file.');
    }
    const dir = dirname(opfPath);
    const resolve = (href: string) => joinPaths(dir, decodeURIComponent(href));
    const doc = parseXml(opf);
    const items = new Map<string, { href: string; type: string }>();
    for (const item of Array.from(doc.getElementsByTagName('item'))) {
        const id = item.getAttribute('id');
        const href = item.getAttribute('href');
        if (id && href) {
            items.set(id, {
                href: resolve(href),
                type: item.getAttribute('media-type') ?? '',
            });
        }
    }
    const spine: string[] = [];
    for (const ref of Array.from(doc.getElementsByTagName('itemref'))) {
        const item = items.get(ref.getAttribute('idref') ?? '');
        if (item && files.has(item.href)) {
            spine.push(item.href);
        }
    }
    const spineElement = doc.getElementsByTagName('spine')[0];
    const tocItem = items.get(spineElement?.getAttribute('toc') ?? '');
    const toc =
        tocItem?.href ??
        [...items.values()].find((i) => i.type === 'application/x-dtbncx+xml')
            ?.href ??
        null;

    const text = (tag: string) =>
        doc.getElementsByTagName(tag)[0]?.textContent?.trim() || null;
    const isbn =
        Array.from(doc.getElementsByTagName('dc:identifier'))
            .find((e) => /isbn/i.test(e.getAttribute('opf:scheme') ?? ''))
            ?.textContent?.trim() || null;

    return {
        files,
        spine,
        toc: toc && files.has(toc) ? toc : null,
        metadata: {
            title: text('dc:title'),
            language: text('dc:language'),
            publisher: text('dc:publisher'),
            creator: text('dc:creator'),
            isbn,
        },
    };
}

/**
 * A book that was converted from an osis-converters EPUB.
 */
export interface OsisEpubBook {
    /**
     * The USFM ID of the book (like `GEN`).
     */
    bookId: string;

    /**
     * The OSIS ID of the book (like `Gen`).
     */
    osisId: string;

    /**
     * The name of the book, from the EPUB's table of contents.
     */
    name: string | null;

    /**
     * The book in USX 3.0.
     */
    usx: string;

    /**
     * The number of chapters in the book.
     */
    chapters: number;

    /**
     * The number of verses in the book. Combined verses (like `17-18`) count as one.
     */
    verses: number;

    /**
     * The verses that were combined with the verses after them (like `GEN 1:17-18`).
     */
    combinedVerses: string[];

    /**
     * The verses that have no text.
     */
    emptyVerses: string[];
}

/**
 * The result of converting an osis-converters EPUB.
 */
export interface OsisEpubConversion {
    /**
     * The books of the Bible text, in the order of the EPUB.
     */
    books: OsisEpubBook[];

    /**
     * The URL of the Creative Commons license that the EPUB states, if any.
     */
    licenseUrl: string | null;

    /**
     * The terms of that Creative Commons license.
     */
    license: License | null;

    /**
     * Problems that were found in the text.
     */
    warnings: string[];
}

/**
 * Matches the ID of the element that starts a verse: an OSIS reference, which osis-converters may prefix with `_`
 * (when it starts with a digit) or `v_` (in older builds).
 */
const VERSE_ID = /^(?:v_|_)?([1-4]?[A-Z][A-Za-z]+)\.(\d+)\.(\d+)$/;

const BLOCK_ELEMENTS = new Set([
    'P',
    'DIV',
    'H1',
    'H2',
    'H3',
    'H4',
    'H5',
    'H6',
    'UL',
    'OL',
    'LI',
    'TABLE',
    'BLOCKQUOTE',
    'SECTION',
    'ARTICLE',
    'ASIDE',
    'BODY',
    'CENTER',
]);

const SKIPPED_ELEMENTS = new Set([
    'HEAD',
    'SCRIPT',
    'STYLE',
    'IMG',
    'svg',
    'SVG',
    'ASIDE',
    'NAV',
]);

const HEADING = /^H[1-6]$/;

interface VerseRef {
    osisBook: string;
    chapter: number;
    verse: number;
}

function verseRef(element: Element): VerseRef | null {
    const id = element.getAttribute('id');
    const match = id ? VERSE_ID.exec(id) : null;
    if (!match || !osisBookMap.has(match[1])) {
        return null;
    }
    return {
        osisBook: match[1],
        chapter: parseInt(match[2], 10),
        verse: parseInt(match[3], 10),
    };
}

function classes(element: Element): string[] {
    return (element.getAttribute('class') ?? '').split(/\s+/).filter(Boolean);
}

function hasClass(element: Element, prefix: RegExp): boolean {
    return classes(element).some((c) => prefix.test(c));
}

/** Gets the level of a table of contents entry (`title="toclevel-2"`), or null if the element isn't one. */
function tocLevel(element: Element): number | null {
    const match = /^toclevel-(\d+)$/.exec(element.getAttribute('title') ?? '');
    if (match) {
        return parseInt(match[1], 10);
    }
    return hasClass(element, /^xsl-toc-entry/) ? 0 : null;
}

function isNoteRef(element: Element): boolean {
    return (
        element.nodeName === 'A' &&
        (/noteref/.test(element.getAttribute('epub:type') ?? '') ||
            (element.getAttribute('id') ?? '').startsWith('textsym.'))
    );
}

/** Whether the element holds the text of a note, a table of contents or another thing that isn't part of the Bible text. */
function isSkipped(element: Element): boolean {
    if (SKIPPED_ELEMENTS.has(element.nodeName)) {
        return true;
    }
    if (/footnote/.test(element.getAttribute('epub:type') ?? '')) {
        return true;
    }
    return hasClass(
        element,
        /^(xsl-footnote|xsl-inline-toc|xsl-chapter-number|xsl-verse-number|xsl-fnote)/
    );
}

function escapeXml(text: string): string {
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function collapse(text: string): string {
    return text.replace(/\s+/g, ' ');
}

/**
 * The text of an element, without the text of its notes.
 */
function plainText(node: Node): string {
    if (node.nodeType === 3) {
        return node.textContent ?? '';
    }
    if (node.nodeType !== 1) {
        return '';
    }
    const element = node as Element;
    if (isNoteRef(element) || isSkipped(element)) {
        return '';
    }
    let text = '';
    for (const child of Array.from(element.childNodes)) {
        text += plainText(child);
    }
    return text;
}

interface Para {
    style: string;
    parts: string[];
    hasContent: boolean;
}

type BookItem =
    | { type: 'chapter'; number: number }
    | { type: 'para'; para: Para };

interface BookBuilder {
    osisId: string;
    bookId: string;
    name: string | null;
    items: BookItem[];
    chapters: Set<number>;
    verses: number;
    seenVerses: Set<string>;
    combinedVerses: string[];
    emptyVerses: string[];
}

interface OpenVerse {
    sid: string;
    para: Para;
    hasText: boolean;
}

/**
 * Converts an EPUB Bible that was made with osis-converters into USX 3.0.
 *
 * Only the Bible text is kept: introductions, glossaries, tables of contents and other material outside of the books are left out.
 * Section headings become `s1` (or `s2` for smaller headings) paragraphs, poetry lines become `q1` paragraphs,
 * headings that hold verse text (like Psalm titles) become `d` paragraphs, and verses that the translation combines
 * (like `<sup>17-18</sup>`) become verse ranges (`<verse number="17-18">`).
 * Footnotes become `f` notes and cross references become `x` notes.
 *
 * Parsed documents take many times the memory of their files, so only a few of them are kept at once.
 * @param epub The EPUB, as read by {@link readEpubFiles}.
 * @param domParser The parser for XML and HTML, such as the one of the browser or of linkedom.
 */
export function convertOsisEpub(
    epub: Epub,
    domParser: DOMParser
): OsisEpubConversion {
    return new OsisEpubConverter(epub, domParser).convert();
}

/** A document, and its elements by their ID. If an ID is used more than once, the last one counts. */
interface ParsedDocument {
    doc: Document;
    elementsById: Map<string, Element>;
}

/** The number of parsed documents that are kept. Most notes are in the document that refers to them, or in one after it. */
const MAX_DOCUMENTS = 4;

class OsisEpubConverter {
    private readonly epub: Epub;
    private readonly domParser: DOMParser;
    /** The paths of the documents, in reading order. */
    private readonly docPaths: string[];
    /** The documents that were used last. The latest is at the end. */
    private readonly docs = new Map<string, ParsedDocument>();
    private readonly warnings: string[] = [];
    private readonly books: OsisEpubBook[] = [];

    /** The level of the table of contents entries that start chapters. */
    private chapterTocLevel = Infinity;
    /** The name of the last book-level table of contents entry. */
    private bookTocName: string | null = null;

    private book: BookBuilder | null = null;
    private chapter = 0;
    /** Whether the text that is being read belongs to a book, rather than to an introduction or other material. */
    private inBook = false;
    /** Headings that were read since the last text, which belong to the next chapter if one starts before more text is read. */
    private pendingHeadings: Para[] = [];
    /** The paragraph that is being read. It is only added to the book once it has content. */
    private para: Para | null = null;
    private paraAdded = false;
    private openVerse: OpenVerse | null = null;
    private lastTextPara: Para | null = null;
    private docPath = '';

    constructor(epub: Epub, domParser: DOMParser) {
        this.epub = epub;
        this.domParser = domParser;
        this.docPaths = epub.spine.filter((p) => /\.x?html?$/i.test(p));
    }

    convert(): OsisEpubConversion {
        const license = this.readStructure();

        for (const docPath of this.docPaths) {
            this.docPath = docPath;
            const { doc } = this.getDocument(docPath);
            if (doc.body) {
                this.walkBlock(doc.body);
            }
            this.endPara();
        }
        this.finishBook();

        return {
            books: this.books,
            licenseUrl: license?.url ?? null,
            license: license?.license ?? null,
            warnings: this.warnings,
        };
    }

    /** Gets a document of the spine. */
    private getDocument(docPath: string): ParsedDocument {
        const parsed = this.docs.get(docPath) ?? this.parseDocument(docPath);
        this.docs.delete(docPath);
        this.docs.set(docPath, parsed);
        for (const oldest of this.docs.keys()) {
            if (this.docs.size <= MAX_DOCUMENTS) {
                break;
            }
            this.docs.delete(oldest);
        }
        return parsed;
    }

    private parseDocument(docPath: string): ParsedDocument {
        const doc = this.domParser.parseFromString(
            this.epub.files.get(docPath) ?? '',
            'text/html'
        );
        const elementsById = new Map<string, Element>();
        for (const element of Array.from(doc.querySelectorAll('[id]'))) {
            elementsById.set(element.getAttribute('id') ?? '', element);
        }
        return { doc, elementsById };
    }

    /**
     * Finds the level of the table of contents entries that come right before the first verse of a chapter,
     * and the license that the EPUB states.
     */
    private readStructure(): { url: string; license: License } | null {
        let license: { url: string; license: License } | null = null;
        const counts = new Map<number, number>();
        let lastLevel: number | null = null;
        let last: VerseRef | null = null;
        for (const docPath of this.docPaths) {
            const { doc } = this.getDocument(docPath);
            license ??= this.findLicense(doc);
            const elements = doc.querySelectorAll('[id], [title]');
            for (const element of Array.from(elements)) {
                const level = tocLevel(element);
                if (level !== null) {
                    lastLevel = level;
                    continue;
                }
                const ref = verseRef(element);
                if (!ref) {
                    continue;
                }
                if (
                    lastLevel !== null &&
                    (!last ||
                        last.osisBook !== ref.osisBook ||
                        last.chapter !== ref.chapter)
                ) {
                    counts.set(lastLevel, (counts.get(lastLevel) ?? 0) + 1);
                }
                lastLevel = null;
                last = ref;
            }
        }
        let best = Infinity;
        let bestCount = 0;
        for (const [level, count] of counts) {
            if (count > bestCount) {
                best = level;
                bestCount = count;
            }
        }
        this.chapterTocLevel = best;
        return license;
    }

    private walkBlock(element: Element) {
        // Text and inline elements directly inside a container (like the text after a group of poetry lines)
        // are read together as one paragraph, so that combined verses and notes in them are found.
        let run: Node[] = [];
        const flush = () => {
            if (run.length > 0) {
                this.readInlineRun(run);
                run = [];
            }
        };
        for (const child of Array.from(element.childNodes)) {
            if (child.nodeType === 3) {
                run.push(child);
                continue;
            }
            if (child.nodeType !== 1) {
                continue;
            }
            const el = child as Element;
            const level = tocLevel(el);
            if (level !== null) {
                flush();
                this.endPara();
                this.readTocEntry(el, level);
                continue;
            }
            if (isSkipped(el)) {
                continue;
            }
            if (!BLOCK_ELEMENTS.has(el.nodeName)) {
                run.push(el);
                continue;
            }
            flush();
            this.readBlockElement(el);
        }
        flush();
    }

    /**
     * Reads text and inline elements that are directly inside a container.
     * They continue the paragraph that is being read, or start an `m` paragraph if they have text or verses.
     */
    private readInlineRun(nodes: Node[]) {
        if (!this.para) {
            const hasContent = nodes.some((node) =>
                node.nodeType === 3
                    ? !!(node.textContent ?? '').trim()
                    : !!plainText(node).trim() || this.hasVerse(node as Element)
            );
            if (!hasContent) {
                return;
            }
            this.startPara('m');
        }
        this.walkInlineNodes(nodes);
    }

    /**
     * Reads a block element: a heading, a paragraph, a poetry line, or a container of other blocks.
     */
    private readBlockElement(el: Element) {
        this.endPara();
        if (el.nodeName === 'TABLE') {
            this.readTable(el);
        } else if (HEADING.test(el.nodeName)) {
            this.readHeading(el);
        } else if (el.nodeName === 'P') {
            this.startPara('p');
            this.walkInline(el);
            this.endPara();
        } else if (hasClass(el, /^osis-l\d*$/)) {
            this.startPara('q1');
            this.walkInline(el);
            this.endPara();
        } else {
            this.walkBlock(el);
            this.endPara();
        }
    }

    /**
     * Reads a table (like the census lists in Numbers, which can hold verses) as one `mi` paragraph per row,
     * with the cells separated by dashes, since the API has no tables.
     */
    private readTable(table: Element) {
        for (const row of Array.from(table.querySelectorAll('tr'))) {
            this.startPara('mi');
            let first = true;
            for (const cell of Array.from(row.children)) {
                if (cell.nodeName !== 'TD' && cell.nodeName !== 'TH') {
                    continue;
                }
                if (!plainText(cell).trim() && !this.hasVerse(cell)) {
                    continue;
                }
                if (!first) {
                    this.addText(' — ');
                }
                first = false;
                this.walkInline(cell);
            }
            this.endPara();
        }
    }

    private hasVerse(element: Element): boolean {
        if (verseRef(element)) {
            return true;
        }
        return Array.from(element.querySelectorAll('[id]')).some(
            (e) => verseRef(e) !== null
        );
    }

    private readTocEntry(element: Element, level: number) {
        this.flushPendingHeadings();
        if (level < this.chapterTocLevel) {
            // A book (or a group of books, or other material) starts here.
            this.inBook = false;
            this.bookTocName = collapse(plainText(element)).trim() || null;
        }
    }

    private readHeading(element: Element) {
        if (this.hasVerse(element)) {
            // Headings with verse text are canonical, like the titles of the Psalms.
            this.startPara('d');
            this.walkInline(element);
            this.endPara();
            return;
        }
        const text = collapse(plainText(element)).trim();
        if (!text) {
            return;
        }
        const style = element.nodeName === 'H1' ? 's1' : 's2';
        this.pendingHeadings.push({
            style,
            parts: [escapeXml(text)],
            hasContent: true,
        });
    }

    private flushPendingHeadings() {
        if (this.inBook && this.book) {
            for (const heading of this.pendingHeadings) {
                this.book.items.push({ type: 'para', para: heading });
            }
        }
        this.pendingHeadings = [];
    }

    private startPara(style: string) {
        this.endPara();
        this.para = { style, parts: [], hasContent: false };
        this.paraAdded = false;
    }

    private endPara() {
        this.para = null;
        this.paraAdded = false;
    }

    /**
     * Adds the current paragraph to the book, if it hasn't been added yet.
     * Returns false if the text isn't part of a book.
     */
    private materialize(): boolean {
        if (!this.inBook || !this.book || !this.para) {
            return false;
        }
        if (!this.paraAdded) {
            this.flushPendingHeadings();
            this.book.items.push({ type: 'para', para: this.para });
            this.paraAdded = true;
        }
        return true;
    }

    private addText(text: string) {
        if (!this.para) {
            return;
        }
        if (!text.trim()) {
            if (this.paraAdded) {
                this.para.parts.push(' ');
            }
            return;
        }
        if (!this.materialize()) {
            if (!this.inBook) {
                // Introductions and other material outside of the books end the headings that came before them.
                this.pendingHeadings = [];
            }
            return;
        }
        this.para.parts.push(escapeXml(text));
        this.para.hasContent = true;
        if (this.openVerse) {
            this.openVerse.hasText = true;
        }
        this.lastTextPara = this.para;
    }

    private addNote(xml: string) {
        if (!this.para || !this.materialize()) {
            return;
        }
        this.para.parts.push(xml);
        this.para.hasContent = true;
        this.lastTextPara = this.para;
    }

    private walkInline(element: Element) {
        this.walkInlineNodes(Array.from(element.childNodes));
    }

    private walkInlineNodes(children: Node[]) {
        for (let i = 0; i < children.length; i++) {
            const child = children[i];
            if (child.nodeType === 3) {
                this.addText(child.textContent ?? '');
                continue;
            }
            if (child.nodeType !== 1) {
                continue;
            }
            const el = child as Element;
            const ref = verseRef(el);
            if (ref) {
                // Verses that a translation combines are written as empty verse elements
                // followed by the verse that holds the text (like `<span id="Gen.1.17"/><span id="Gen.1.18"/><sup>17-18</sup>`).
                const refs = [ref];
                let j = i + 1;
                for (; j < children.length; j++) {
                    const next = children[j];
                    if (
                        next.nodeType === 3 &&
                        !(next.textContent ?? '').trim()
                    ) {
                        continue;
                    }
                    const nextRef =
                        next.nodeType === 1 ? verseRef(next as Element) : null;
                    const last = refs[refs.length - 1];
                    if (
                        nextRef &&
                        nextRef.osisBook === last.osisBook &&
                        nextRef.chapter === last.chapter &&
                        nextRef.verse === last.verse + 1 &&
                        !plainText(next).trim()
                    ) {
                        refs.push(nextRef);
                        continue;
                    }
                    break;
                }
                i = j - 1;
                this.startVerse(refs);
                // The verse element is normally empty, but walk it in case it holds the text.
                this.walkInline(el);
                continue;
            }
            if (isNoteRef(el)) {
                const note = this.createNote(el);
                if (note) {
                    this.addNote(note);
                }
                continue;
            }
            if (tocLevel(el) !== null || isSkipped(el)) {
                continue;
            }
            if (el.nodeName === 'BR') {
                this.addText(' ');
                continue;
            }
            if (BLOCK_ELEMENTS.has(el.nodeName)) {
                // A block inside a paragraph (like a line group inside a poetry line): read it as its own paragraph,
                // then continue the paragraph after it.
                const style = this.para?.style ?? 'p';
                this.readBlockElement(el);
                this.startPara(style === 'd' ? 'm' : style);
                continue;
            }
            this.walkInline(el);
        }
    }

    private startVerse(refs: VerseRef[]) {
        const first = refs[0];
        const last = refs[refs.length - 1];
        const bookId = osisBookMap.get(first.osisBook)!;

        if (!this.book || this.book.osisId !== first.osisBook) {
            this.startBook(first.osisBook, bookId);
        }
        this.inBook = true;

        const book = this.book!;
        if (first.chapter !== this.chapter) {
            if (first.chapter < this.chapter) {
                this.warnings.push(
                    `${bookId} ${first.chapter}:${first.verse} comes after chapter ${this.chapter}.`
                );
            }
            this.closeVerse();
            // The paragraph that is being read continues after the chapter marker.
            const para = this.para;
            if (para && this.paraAdded) {
                this.para = { style: para.style, parts: [], hasContent: false };
                this.paraAdded = false;
            }
            this.chapter = first.chapter;
            book.chapters.add(first.chapter);
            book.items.push({ type: 'chapter', number: first.chapter });
        } else {
            this.closeVerse();
        }

        if (!this.para) {
            this.startPara('p');
        }
        this.materialize();

        const number =
            refs.length > 1 ? `${first.verse}-${last.verse}` : `${first.verse}`;
        const sid = `${bookId} ${first.chapter}:${number}`;
        for (const ref of refs) {
            const key = `${ref.chapter}:${ref.verse}`;
            if (book.seenVerses.has(key)) {
                this.warnings.push(`${bookId} ${key} appears more than once.`);
            }
            book.seenVerses.add(key);
        }
        if (refs.length > 1) {
            book.combinedVerses.push(sid);
        }
        book.verses++;
        this.para!.parts.push(
            ` <verse number="${number}" style="v" sid="${sid}" />`
        );
        this.para!.hasContent = true;
        this.openVerse = { sid, para: this.para!, hasText: false };
        this.lastTextPara = this.para;
    }

    private closeVerse() {
        const verse = this.openVerse;
        if (!verse) {
            return;
        }
        if (!verse.hasText) {
            this.book?.emptyVerses.push(verse.sid);
        }
        const para = this.lastTextPara ?? verse.para;
        para.parts.push(`<verse eid="${verse.sid}" />`);
        this.openVerse = null;
    }

    private startBook(osisId: string, bookId: string) {
        this.finishBook();
        if (this.books.some((b) => b.osisId === osisId)) {
            this.warnings.push(`${bookId} appears more than once.`);
        }
        this.book = {
            osisId,
            bookId,
            name: this.bookTocName,
            items: [],
            chapters: new Set(),
            verses: 0,
            seenVerses: new Set(),
            combinedVerses: [],
            emptyVerses: [],
        };
        this.bookTocName = null;
        this.chapter = 0;
        this.lastTextPara = null;
    }

    private finishBook() {
        if (!this.book) {
            return;
        }
        this.closeVerse();
        // Headings after the last verse of a book (like the subscript of Habakkuk) stay in the book.
        const inBook = this.inBook;
        this.inBook = true;
        this.flushPendingHeadings();
        this.inBook = inBook;
        // Until then, the pieces of its text can keep whole documents in memory.
        this.books.push(this.createBook(this.book));
        this.book = null;
    }

    /**
     * Converts a note reference into a USX note.
     */
    private createNote(ref: Element): string | null {
        const href = ref.getAttribute('href') ?? '';
        const hash = href.indexOf('#');
        if (hash < 0) {
            return null;
        }
        const file = href.slice(0, hash);
        const id = decodeURIComponent(href.slice(hash + 1));
        const target = file
            ? joinPaths(dirname(this.docPath), decodeURIComponent(file))
            : this.docPath;
        const body = this.docPaths.includes(target)
            ? this.getDocument(target).elementsById.get(id)
            : undefined;
        if (!body) {
            this.warnings.push(
                `The note ${href} in ${this.docPath} was not found.`
            );
            return null;
        }
        const isCrossReference = /crossReference/i.test(id);
        const style = isCrossReference ? 'x' : 'f';
        const textStyle = isCrossReference ? 'xt' : 'ft';

        let reference = '';
        const parts: { style: string; text: string }[] = [];
        const add = (s: string, text: string) => {
            const last = parts[parts.length - 1];
            if (last && last.style === s) {
                last.text += text;
            } else {
                parts.push({ style: s, text });
            }
        };
        const walk = (node: Node, top: boolean) => {
            if (node.nodeType === 3) {
                add(textStyle, node.textContent ?? '');
                return;
            }
            if (node.nodeType !== 1) {
                return;
            }
            const el = node as Element;
            if (
                el.nodeName === 'A' &&
                /#textsym\./.test(el.getAttribute('href') ?? '')
            ) {
                // The link back to the note's caller.
                return;
            }
            const text = collapse(plainText(el)).trim();
            if (
                top &&
                !reference &&
                parts.every((p) => !p.text.trim()) &&
                el.nodeName === 'A' &&
                /^\d+[:.,]\d+([-–]\d+)?$/.test(text)
            ) {
                reference = text;
                return;
            }
            if (!isCrossReference && hasClass(el, /^osis-catchword/)) {
                add('fq', plainText(el));
                return;
            }
            for (const child of Array.from(el.childNodes)) {
                walk(child, false);
            }
        };
        for (const child of Array.from(body.childNodes)) {
            walk(child, true);
        }

        let xml = '';
        if (reference) {
            xml += `<char style="${isCrossReference ? 'xo' : 'fr'}">${escapeXml(reference)} </char>`;
        }
        let first = true;
        for (const part of parts) {
            let text = collapse(part.text);
            if (first) {
                text = text.trimStart();
            }
            if (!text) {
                continue;
            }
            first = false;
            xml += `<char style="${part.style}">${escapeXml(text)}</char>`;
        }
        xml = xml.replace(/\s+(<\/char>)$/, '$1');
        if (!parts.some((p) => p.text.trim())) {
            return null;
        }
        return `<note caller="+" style="${style}">${xml}</note>`;
    }

    private createBook(book: BookBuilder): OsisEpubBook {
        const lines = [
            '<?xml version="1.0" encoding="utf-8"?>',
            '<usx version="3.0">',
            `  <book code="${book.bookId}" style="id" />`,
        ];
        if (book.name) {
            const name = escapeXml(book.name);
            for (const style of ['h', 'toc1', 'toc2', 'mt1']) {
                lines.push(`  <para style="${style}">${name}</para>`);
            }
        }
        let chapter: number | null = null;
        const closeChapter = () => {
            if (chapter !== null) {
                lines.push(`  <chapter eid="${book.bookId} ${chapter}" />`);
            }
        };
        for (const item of book.items) {
            if (item.type === 'chapter') {
                closeChapter();
                chapter = item.number;
                lines.push(
                    `  <chapter number="${chapter}" style="c" sid="${book.bookId} ${chapter}" />`
                );
                continue;
            }
            if (chapter === null) {
                continue;
            }
            const { para } = item;
            const xml = para.parts
                .join('')
                .replace(/\s+/g, ' ')
                .replace(/\s+(<verse eid="[^"]*" \/>)/g, '$1')
                .trim();
            if (!xml || /^(<verse eid="[^"]*" \/>\s*)+$/.test(xml)) {
                // A paragraph that only ends a verse: move the end marker to the paragraph before it.
                if (xml) {
                    const previous = lines.length - 1;
                    if (lines[previous].endsWith('</para>')) {
                        lines[previous] = lines[previous].replace(
                            /<\/para>$/,
                            `${xml}</para>`
                        );
                    }
                }
                continue;
            }
            lines.push(`  <para style="${para.style}">${xml}</para>`);
        }
        closeChapter();
        lines.push('</usx>');
        return {
            bookId: book.bookId,
            osisId: book.osisId,
            name: book.name,
            usx: lines.join('\n') + '\n',
            chapters: book.chapters.size,
            verses: book.verses,
            combinedVerses: book.combinedVerses,
            emptyVerses: book.emptyVerses,
        };
    }

    /**
     * Finds the Creative Commons license that a document states (usually the copyright page).
     */
    private findLicense(
        doc: Document
    ): { url: string; license: License } | null {
        if (!doc.body) {
            return null;
        }
        const pattern =
            /https?:\/\/(?:www\.)?creativecommons\.org\/(?:licenses|publicdomain)\/[a-z-]+\/[0-9.]+\/?/i;
        const links = Array.from(doc.querySelectorAll('a[href]'))
            .map((a) => a.getAttribute('href') ?? '')
            .filter((href) => pattern.test(href));
        const text = doc.body.textContent ?? '';
        const match = links[0]?.match(pattern) ?? text.match(pattern);
        const license = match && ccLicenseFromUrl(match[0]);
        if (!license) {
            return null;
        }
        const url = match[0].replace(/^http:/, 'https:').replace(/\/?$/, '/');
        return { url, license };
    }
}
