// Converts USFM to USX, so that both formats go through the same parser (see usx-parser.ts).
//
// It follows BibleMultiConverter's USFM importer and USX3 exporter, which is what translations used to be converted with.
// It isn't a general converter: text that the API has no place for, such as introductions, is left out.
// `usfm-to-usx.spec.ts` compares the two.

/** Paragraphs that contain the text of verses. */
const TEXT_PARAGRAPHS = new Set(
    (
        'p p1 p2 m po pmo pm pmc pmr pi pi1 pi2 pi3 pi4 mi nb cls lh li li1 li2 li3 li4 lim lim1 lim2 lim3 lim4 lf ' +
        'pc pr ph ph1 ph2 ph3 ph4 lit q q1 q2 q3 q4 qr qc qm qm1 qm2 qm3 qm4 d'
    ).split(' ')
);

/** Paragraphs that aren't verse text, but that the USX parser reads. */
const OTHER_PARAGRAPHS = new Set('h toc3 mt1 mt2 mt3 s s1 s2 s3 s4'.split(' '));

/**
 * Paragraphs whose text is left out: other headings, introductions, references, remarks and tables of contents.
 * The USX parser would add some of them to a verse that goes on after them.
 */
const HIDDEN_PARAGRAPHS = new Set(
    (
        'id usfm ide sts rem h1 h2 h3 toc1 toc2 toca1 toca2 toca3 ' +
        'imt imt1 imt2 imt3 imt4 is is1 is2 is3 is4 is5 is6 is7 is8 iot imte imte1 imte2 imte3 imte4 ' +
        'ip im ipi imi ipq imq ipr iq iq1 iq2 iq3 iq4 ili ili1 ili2 ili3 ili4 io io1 io2 io3 io4 iex ib ie ' +
        'mt4 mte mte1 mte2 mte3 mte4 ms ms1 ms2 ms3 ms4 ms5 mr s5 sr r qd sp qa sd sd1 sd2 sd3 sd4 cl cp cd'
    ).split(' ')
);

/** Marks that end with `\...*`, or when the next one starts. */
const CHARACTER_STYLES = new Set(
    (
        'ior iqt rq qs qac litl lik liv liv1 liv2 liv3 liv4 liv5 ' +
        'fr fq fqa fk fl fp fw fv ft fm efm fdc xo xop xk xq xt xta xot xnt xdc ' +
        'add bk dc k nd ord pn png addpn qt sig sls tl wj em bd it bdit no sc sup ndx pro rb jmp w wg wh wa ' +
        'cat ca va vp ref fig'
    ).split(' ')
);

const NOTE_STYLES = new Set(['f', 'fe', 'ef', 'x', 'ex']);

/** What comes after a "|" in these is always an attribute. In the others, it has to have a name. */
const DEFAULT_ATTRIBUTES = new Set('w wg wh wa rb jmp xt ref'.split(' '));

/** The attributes that the USX parser reads. */
const WORD_ATTRIBUTES = new Set([
    'strong',
    'lemma',
    'x-morph',
    'srcloc',
    'x-occurrence',
    'x-occurrences',
]);

/** Styles whose text is left out: references of footnotes, categories, other numbers of verses, and captions of pictures. */
const HIDDEN_STYLES = new Set(['fr', 'cat', 'ca', 'va', 'vp', 'fig']);

const TABLE_CELL = /^t[hc][cr]?\d+(-\d+)?$/;
const MILESTONE = /^(z.*|ts?(-[se])?|qt\d?-[se]|.*-[se])$/;

/** Paratext treats all of these as a space, even ones that don't break lines. `~` is for those. */
const WHITESPACE = '\\p{Cc}\\p{Z}';
const SPACES = new RegExp(`[${WHITESPACE}]+`, 'gu');
const LEADING_SPACES = new RegExp(`^[${WHITESPACE}]+`, 'u');
const MARKER = new RegExp(`\\\\([^\\\\*${WHITESPACE}]*)(\\*?)`, 'gu');

/** Such as "1", "1-3", "2a" and "4,6". Anything else after it is text. */
const VERSE_NUMBER = /^(\d+)[a-z]?(?:[-–,]\u200f?\d+[a-z]?)*(?![\p{L}\p{N}])/u;
const DIRECTION_MARKS = /[\u200e\u200f\u202a-\u202e]/g;

const IMPLIED_QUOTES = /\[([’”'"\u2009\u200a\u202f ]+)\]/g;
const CHAPTER_END =
    /(?:\s|\\\+?[a-z]+\d*\*|\\(?:p|m|nb|b|q\d*|pi\d*|mi|li\d*|pmo)(?![a-z0-9*]))*(?:\\c\s|$)/y;

/**
 * Replaces the bracketed groups of closing quotation marks (e.g. `[’’]` or `[”]`) at the end of chapters, along with the
 * spaces before them. The Berean Standard Bible has them where a speech goes on in the next chapter, to show where the
 * quotation would close. Readers see them as stray brackets.
 *
 * Only whitespace, closing character markers (e.g. `\wj*`) and paragraph markers without text (e.g. `\p`) may come
 * between a group and the next chapter or the end of the file.
 */
export function replaceImpliedQuotes(
    usfm: string,
    replacement: (match: string) => string
): string {
    let result = '';
    let copied = 0;
    for (const match of usfm.matchAll(IMPLIED_QUOTES)) {
        const [group, quotes = ''] = match;
        const end = match.index + group.length;
        CHAPTER_END.lastIndex = end;
        if (!/[’”'"]/.test(quotes) || !CHAPTER_END.test(usfm)) {
            continue;
        }
        let start = match.index;
        while (start > copied && ' \t\u00a0'.includes(usfm.charAt(start - 1))) {
            start -= 1;
        }
        result +=
            usfm.slice(copied, start) + replacement(usfm.slice(start, end));
        copied = end;
    }
    return result + usfm.slice(copied);
}

/**
 * Converts a USFM file to USX.
 * @param usfm The contents of the file.
 * @returns The USX, or null if the file doesn't say which book it is.
 * @throws If a chapter or verse has no number, or a verse has no chapter. The message starts with "(line, column, marker)".
 */
export function usfmToUsx(usfm: string): string | null {
    return new Converter(
        // With the same length, so that errors have the right position.
        replaceImpliedQuotes(usfm, (match) => ' '.repeat(match.length))
    ).convert();
}

/** Far more than real files need. They keep damaged files from using up the time and memory. */
const MAX_VERSE_NUMBER = 999;
const MAX_STYLES = 40;

/** An open character style or note. */
interface Style {
    /** The marker, with the "+" of nested ones. */
    marker: string;
    /** Where its start tag is in the output, so that attributes can be added once they are known. */
    index: number;
    kind: 'char' | 'note' | 'hidden';
}

class Converter {
    private readonly _out: string[] = [];
    private _book: string | null = null;
    private _chapter: number | null = null;
    private _styles: Style[] = [];

    /** The style of the open paragraph, "cell" inside of a table, or null if there is none. */
    private _paragraph: string | null = null;
    private _inTable = false;
    /** Whether text is left out, because of the paragraph or section that it's in. */
    private _hidden = true;
    private _inSidebar = false;

    private _verse: string | null = null;
    /** Where the open verse ends in the output: after its last text. Headings that follow aren't part of it. */
    private _verseEnd = 0;
    /** Where the text starts that comes before the first verse of the chapter. */
    private _looseText: number | null = null;
    private _hasVerses = false;

    constructor(private readonly _input: string) {}

    convert(): string | null {
        const markers = [...this._input.matchAll(MARKER)];
        for (const [i, match] of markers.entries()) {
            const [source, name = '', star] = match;
            const { index } = match;
            const next = markers[i + 1];
            let text = this._input.slice(index + source.length, next?.index);
            const marker = name.toLowerCase();
            if (star) {
                this._closeStyle(marker);
            } else {
                // The space after a marker isn't part of the text.
                text = text.replace(LEADING_SPACES, '');
                if (next?.[1] === '' && next[2] && MILESTONE.test(marker)) {
                    // The attributes of a milestone, such as \qt-s |who="Jesus"\*.
                    text = '';
                } else {
                    text = this._open(marker, text, index);
                }
            }
            text = this._readAttributes(text, next);
            if (endsText(next)) {
                text = text.trimEnd();
            }
            this._addText(text);
        }
        this._endChapter();
        if (!this._book) {
            return null;
        }
        return (
            `<?xml version="1.0" encoding="utf-8"?>\n<usx version="3.0"><book code="${escapeXml(this._book)}" style="id"/>` +
            `${this._out.join('')}</usx>`
        );
    }

    /** Handles a marker that starts something. Returns the text that comes after it. */
    private _open(marker: string, text: string, index: number): string {
        // Some files have no space between the marker and the number.
        if (/^[cv]\d/.test(marker)) {
            return this._open(
                marker.charAt(0),
                `${marker.slice(1)} ${text}`,
                index
            );
        }
        const style = marker.replace(/^\+/, '');
        if (this._inSidebar && marker !== 'esbe' && marker !== 'c') {
            // Sidebars have study notes.
        } else if (marker === 'c') {
            return this._openChapter(text, index);
        } else if (marker === 'v') {
            return this._openVerse(text, index);
        } else if (marker === 'id') {
            this._book ??=
                /^[\p{L}\p{N}]*/u.exec(text)![0].toUpperCase() || null;
            this._openParagraph('id');
        } else if (
            TEXT_PARAGRAPHS.has(marker) ||
            OTHER_PARAGRAPHS.has(marker) ||
            HIDDEN_PARAGRAPHS.has(marker) ||
            marker === 'b'
        ) {
            this._openParagraph(marker);
        } else if (marker === 'mt') {
            this._openParagraph('mt1');
        } else if (marker === 'pb') {
            this._openParagraph('nb');
        } else if (marker === 'tr') {
            this._openRow();
        } else if (TABLE_CELL.test(marker) && this._inTable) {
            this._openCell(marker);
        } else if (marker === 'esb') {
            this._closeParagraph();
            this._inSidebar = true;
            this._hidden = true;
        } else if (marker === 'esbe') {
            this._inSidebar = false;
        } else if (marker === 'periph') {
            this._endChapter();
            this._hidden = true;
        } else if (NOTE_STYLES.has(style)) {
            return this._openNote(style, text, index);
        } else if (CHARACTER_STYLES.has(style)) {
            this._openStyle(marker, style, index);
        }
        // The text after unknown markers is kept, because it could be scripture.
        return text;
    }

    private _openChapter(text: string, index: number): string {
        this._endChapter();
        this._inSidebar = false;
        const number = /^\d+/.exec(text)?.[0];
        if (!number) {
            this._fail(
                index,
                'c',
                'The first word token after a chapter marker must be parsable to an integer!'
            );
        }
        this._chapter = parseInt(number, 10);
        this._hidden = false;
        this._looseText = null;
        this._hasVerses = false;
        this._out.push(
            `<chapter number="${this._chapter}" style="c" sid="${this._location()}"/>`
        );
        return text.slice(number.length);
    }

    private _openVerse(text: string, index: number): string {
        if (this._chapter === null) {
            this._fail(
                index,
                'v',
                'Cannot parse a verse without chapter information!'
            );
        }
        this._closeStyles();
        this._endVerse();
        // Arabic Bibles have direction marks in combined numbers.
        const word = /^\S*/.exec(text)![0];
        const cleaned = word.replace(DIRECTION_MARKS, '');
        const match = VERSE_NUMBER.exec(cleaned);
        if (!match) {
            this._fail(
                index,
                'v',
                'The first word token after a verse marker must be parsable to an integer!'
            );
        }
        const number = parseInt(match[0], 10);
        if (number > MAX_VERSE_NUMBER) {
            this._fail(index, 'v', `"${number}" is not a verse number!`);
        }
        if (number === 2 && !this._hasVerses && this._looseText !== null) {
            // Some files forget the marker of the first verse. Its text would be lost.
            this._verse = '1';
            this._out[this._looseText] =
                `<verse number="1" style="v" sid="${this._location()}"/>` +
                this._out[this._looseText];
            this._endVerse();
        }
        this._hasVerses = true;
        // Headings end with their line, so the verse isn't part of one.
        this._ensureTextParagraph();
        this._verse = match[0];
        this._out.push(
            `<verse number="${this._verse}" style="v" sid="${this._location()}"/>`
        );
        this._verseEnd = this._out.length;
        return (
            cleaned.slice(match[0].length) + text.slice(word.length)
        ).replace(LEADING_SPACES, '');
    }

    /** Ends the open verse where its text ended, which can be a few headings ago. */
    private _endVerse() {
        if (this._verse !== null) {
            this._out[this._verseEnd - 1] +=
                `<verse eid="${this._location()}"/>`;
            this._verse = null;
        }
    }

    private _endChapter() {
        this._closeParagraph();
        this._endVerse();
        if (this._chapter !== null) {
            this._out.push(`<chapter eid="${this._location()}"/>`);
            this._chapter = null;
        }
        this._hidden = true;
    }

    private _location(): string {
        const verse = this._verse === null ? '' : `:${this._verse}`;
        return escapeXml(`${this._book ?? ''} ${this._chapter}${verse}`);
    }

    private _openParagraph(style: string) {
        this._closeParagraph();
        // Even if the text is left out, the parser checks which paragraph comes before another.
        this._out.push(`<para style="${style}">`);
        this._paragraph = style;
        this._hidden = HIDDEN_PARAGRAPHS.has(style);
    }

    private _ensureTextParagraph() {
        if (this._paragraph === null) {
            this._openParagraph('p');
        } else if (
            this._paragraph !== 'cell' &&
            !TEXT_PARAGRAPHS.has(this._paragraph)
        ) {
            this._openParagraph('nb');
        }
    }

    private _closeParagraph() {
        this._closeStyles();
        if (this._paragraph !== null) {
            // The parser needs the line break to keep the words of two paragraphs apart.
            this._out.push(
                this._paragraph === 'cell' ? '</cell></row>' : '</para>\n'
            );
            this._paragraph = null;
        }
        if (this._inTable) {
            this._out.push('</table>\n');
            this._inTable = false;
        }
        this._hidden = this._chapter === null || this._inSidebar;
    }

    private _openRow() {
        this._closeParagraph();
        this._out.push('<table><row style="tr"><cell style="tc1">');
        this._inTable = true;
        this._paragraph = 'cell';
    }

    private _openCell(style: string) {
        this._closeStyles();
        // Otherwise the parser would join the words of both cells.
        this._out.push(` </cell><cell style="${style}">`);
    }

    private _openNote(style: string, text: string, index: number): string {
        if (this._isTextHidden()) {
            return text;
        }
        // Notes can be inside of a style, such as the words of Jesus, but not inside of another note.
        if (this._styles.some((s) => s.kind === 'note')) {
            this._closeStyles((s) => s.kind === 'note');
            this._closeLastStyle();
        }
        this._checkDepth(style, index);
        const caller = /^\S*/.exec(text)![0];
        this._ensureVersePlace();
        this._out.push(`<note caller="${escapeXml(caller)}" style="${style}">`);
        this._styles.push({
            marker: style,
            index: this._out.length - 1,
            kind: 'note',
        });
        // The parser removes one reference from the start of the text. The one in the file (\fr) can be missing or have
        // another format, and then the parser would keep a part of it, or remove a time such as "9:00".
        const verse = parseInt(this._verse ?? '0', 10);
        this._out.push(
            `<char style="fr">${this._chapter ?? 0}:${verse} </char>`
        );
        return text.slice(caller.length).replace(LEADING_SPACES, '');
    }

    private _openStyle(marker: string, style: string, index: number) {
        if (!marker.startsWith('+')) {
            // Only nested styles can be inside of another one.
            this._closeStyles((s) => s.kind === 'note');
        }
        this._checkDepth(marker, index);
        if (HIDDEN_STYLES.has(style)) {
            this._styles.push({ marker, index: -1, kind: 'hidden' });
            return;
        }
        if (this._isTextHidden()) {
            return;
        }
        this._ensureVersePlace();
        this._out.push(`<char style="${style}">`);
        this._styles.push({
            marker,
            index: this._out.length - 1,
            kind: 'char',
        });
    }

    private _checkDepth(marker: string, index: number) {
        if (this._styles.length >= MAX_STYLES) {
            this._fail(index, marker, 'Too many markers are not closed!');
        }
    }

    private _closeStyle(marker: string) {
        if (this._styles.some((s) => s.marker === marker)) {
            this._closeStyles((s) => s.marker === marker);
            this._closeLastStyle();
        }
    }

    /** Closes styles until the given one is reached, or all of them. */
    private _closeStyles(isLast: (style: Style) => boolean = () => false) {
        while (this._styles.length > 0 && !isLast(this._styles.at(-1)!)) {
            this._closeLastStyle();
        }
    }

    private _closeLastStyle() {
        const style = this._styles.pop();
        if (style && style.kind !== 'hidden') {
            this._out.push(style.kind === 'note' ? '</note>' : '</char>');
            // The verse may only end after the last style that it has text in.
            if (this._verseEnd > style.index) {
                this._verseEnd = this._out.length;
            }
        }
    }

    /** Removes the attributes at the end of a style, such as \w word|strong="H1"\w*, and adds the ones that are needed. */
    private _readAttributes(
        text: string,
        next: RegExpExecArray | undefined
    ): string {
        const bar = text.lastIndexOf('|');
        const style = this._styles.at(-1);
        if (bar < 0 || !style || style.kind === 'note') {
            return text;
        }
        // The attributes come last, so a nested style can't follow.
        if (!next || (next[1]?.startsWith('+') && !next[2])) {
            return text;
        }
        const name = style.marker.replace(/^\+/, '');
        const source = text.slice(bar + 1).replace(SPACES, ' ');
        if (
            !DEFAULT_ATTRIBUTES.has(name) &&
            !/^ ?[a-z][\w-]* ?=/i.test(source)
        ) {
            return text;
        }
        if (name === 'w' && style.kind === 'char') {
            const attributes = new Map<string, string>();
            if (!source.includes('=')) {
                attributes.set('lemma', source.trim());
            }
            for (const [, key = '', value = ''] of source.matchAll(
                /(?<![\w-])([a-z][\w-]*) ?= ?"([^"]*)"/gi
            )) {
                attributes.set(key.toLowerCase(), value.trim());
            }
            let tag = '<char style="w"';
            for (const [key, value] of attributes) {
                if (value && WORD_ATTRIBUTES.has(key)) {
                    tag += ` ${key}="${escapeXml(value)}"`;
                }
            }
            this._out[style.index] = `${tag}>`;
        }
        return text.slice(0, bar).trimEnd();
    }

    private _isTextHidden() {
        return (
            this._hidden ||
            this._styles.some((style) => style.kind === 'hidden')
        );
    }

    /** Text after a blank line is a paragraph of its own. */
    private _ensureVersePlace() {
        if (this._paragraph === null || this._paragraph === 'b') {
            this._ensureTextParagraph();
        }
    }

    private _addText(source: string) {
        if (!source || this._isTextHidden()) {
            return;
        }
        const text = source
            .replace(SPACES, ' ')
            .replaceAll('~', '\u00a0')
            // A place where a line may be broken.
            .replaceAll(' // ', ' ');
        if (text === ' ') {
            if (this._paragraph !== null && this._paragraph !== 'b') {
                this._out.push(text);
            }
            return;
        }
        this._ensureVersePlace();
        this._out.push(escapeXml(text));
        if (
            this._paragraph === 'cell' ||
            TEXT_PARAGRAPHS.has(this._paragraph!)
        ) {
            // The text of a "d" paragraph is the title of a psalm.
            if (!this._hasVerses && this._paragraph !== 'd') {
                this._looseText ??=
                    this._styles.find((s) => s.kind !== 'hidden')?.index ??
                    this._out.length - 1;
            }
            this._verseEnd = this._out.length;
        }
    }

    private _fail(index: number, marker: string, message: string): never {
        const lines = this._input.slice(0, index).split('\n');
        throw new Error(
            `(${lines.length}, ${lines.at(-1)!.length + 1}, \\${marker}) ${message}`
        );
    }
}

/** Whether the space before the marker only separates it from the text. */
function endsText(next: RegExpExecArray | undefined): boolean {
    if (!next) {
        return true;
    }
    const marker = (next[1] ?? '').toLowerCase();
    return next[2]
        ? NOTE_STYLES.has(marker)
        : TEXT_PARAGRAPHS.has(marker) ||
              OTHER_PARAGRAPHS.has(marker) ||
              HIDDEN_PARAGRAPHS.has(marker) ||
              /^([cvb]|mt|tr)$/.test(marker);
}

function escapeXml(text: string): string {
    return (
        text
            // These can't be in XML.
            .replace(/[\p{Cc}\p{Cs}\ufffe\uffff]/gu, '')
            .replaceAll('&', '&amp;')
            .replaceAll('<', '&lt;')
            .replaceAll('>', '&gt;')
            .replaceAll('"', '&quot;')
    );
}
