import {
    ChapterData,
    ChapterFootnote,
    ChapterHebrewSubtitle,
    ChapterVerse,
    ChapterWord,
    CommentaryChapterData,
    SimpleChapterContent,
    SimpleChapterData,
    SimpleChapterHebrewSubtitle,
    SimpleChapterVerse,
    SimpleChapterWord,
    SimpleCommentaryChapterData,
    SimpleInlineHeading,
    SimplePoemRange,
    SimpleTextRange,
    SimpleVerseFootnote,
    SimpleVerseParagraph,
    TranslationBookChapterWords,
    SimpleTranslationBookChapterWords,
} from './common-types.js';

/**
 * The types of content that can be contained in a verse or Hebrew Subtitle.
 */
type VerseContent =
    | ChapterVerse['content'][number]
    | ChapterHebrewSubtitle['content'][number];

/**
 * The result of flattening the content of a verse into a single string.
 */
export interface SimplifiedVerseContent {
    /**
     * The text of the verse.
     */
    text: string;

    /**
     * The footnotes that occur in the verse.
     */
    footnotes: SimpleVerseFootnote[];

    /**
     * The headings that occur in the middle of the verse.
     */
    headings: SimpleInlineHeading[];

    /**
     * The paragraphs that start in the middle of the verse.
     */
    paragraphs: SimpleVerseParagraph[];

    /**
     * The ranges of text that represent the Words of Jesus.
     */
    wordsOfJesus: SimpleTextRange[];

    /**
     * The ranges of text that represent lines of poetry.
     */
    poem: SimplePoemRange[];

    /**
     * The word-level annotations for the verse, with their offsets remapped onto the text.
     */
    words: SimpleChapterWord[];
}

/**
 * Flattens the content of a verse into a single string, recording the positions of the
 * footnotes, headings, and formatting that occur in it.
 *
 * The rules used to build the text are:
 * - Lines of poetry and line breaks start a new line.
 * - Strings and formatted text are separated with a single space when one is needed to keep
 *   the surrounding words apart, whether they are directly adjacent or have a footnote or
 *   heading marker between them. The USFM and USX parsers trim every item, so the spacing
 *   has to be restored here. See `needsSpaceBetween()`.
 * - Directly adjacent text is appended as-is when the verse still has whitespace at the
 *   edges of its items (e.g. from the Lockman parser), because the spacing that it needs is
 *   already there, and text without any was joined deliberately.
 *
 * All of the recorded offsets are measured in UTF-16 code units, which is what
 * `String.prototype.slice()` and `String.prototype.length` use.
 *
 * Word-level annotations are anchored to a range of characters in a single item of the
 * content array. Since the simplified format replaces that array with a single string,
 * their offsets are remapped onto the text that is built here.
 *
 * @param content The content of the verse.
 * @param footnotes The footnotes for the chapter, keyed by note ID.
 * @param usedFootnotes A set that the IDs of the referenced footnotes are added to.
 * @param words The word-level annotations for the verse.
 */
export function simplifyVerseContent(
    content: readonly VerseContent[],
    footnotes: Map<number, ChapterFootnote> = new Map(),
    usedFootnotes: Set<number> = new Set(),
    words: readonly ChapterWord[] = []
): SimplifiedVerseContent {
    let text = '';
    const verseFootnotes: SimpleVerseFootnote[] = [];
    const headings: SimpleInlineHeading[] = [];
    const paragraphs: SimpleVerseParagraph[] = [];
    const wordsOfJesus: SimpleTextRange[] = [];
    const poem: SimplePoemRange[] = [];
    const verseWords: SimpleChapterWord[] = [];

    const wordsByContentIndex = new Map<number, ChapterWord[]>();
    for (let word of words) {
        let arr = wordsByContentIndex.get(word.contentIndex);
        if (!arr) {
            arr = [];
            wordsByContentIndex.set(word.contentIndex, arr);
        }
        arr.push(word);
    }

    const mapOffsets = (f: (offset: number) => number) => {
        for (const marker of [...verseFootnotes, ...headings, ...paragraphs]) {
            marker.offset = f(marker.offset);
        }
        for (const range of [...wordsOfJesus, ...poem, ...verseWords]) {
            range.start = f(range.start);
            range.end = f(range.end);
        }
    };

    /**
     * Removes the given number of characters from the end of the text and moves any
     * offsets that pointed into the removed region back to the new end of the text.
     */
    const truncateTo = (length: number) => {
        if (length >= text.length) {
            return;
        }
        text = text.slice(0, length);
        mapOffsets((offset) => Math.min(offset, length));
    };

    /**
     * Moves the annotations for the content item at the given index onto the text that
     * the item was appended to.
     */
    const addWordsForContent = (
        contentIndex: number,
        contentStart: number,
        contentLength: number
    ) => {
        const contentWords = wordsByContentIndex.get(contentIndex);
        if (!contentWords) {
            return;
        }

        for (let { contentIndex: _index, ...word } of contentWords) {
            verseWords.push({
                ...word,
                start: contentStart + Math.min(word.start, contentLength),
                end: contentStart + Math.min(word.end, contentLength),
            });
        }
    };

    /**
     * Starts a new line, first removing any spaces that were left at the end of the
     * current one.
     */
    const startNewLine = () => {
        truncateTo(text.replace(/[^\S\n]+$/, '').length);
        text += '\n';
    };

    const keepsWhitespace = hasInnerWhitespace(content);
    let followsMarker = false;

    /**
     * Adds a space to the end of the text if one is needed to keep it apart from the text
     * that is about to be appended. Must be called before any offsets for that text are
     * recorded.
     */
    const separateFrom = (next: string) => {
        if (next.length <= 0) {
            return;
        }
        if (
            (followsMarker || !keepsWhitespace) &&
            needsSpaceBetween(text, next)
        ) {
            text += ' ';
        }
        followsMarker = false;
    };

    for (let i = 0; i < content.length; i++) {
        const part = content[i];

        if (typeof part === 'string') {
            separateFrom(part);
            addWordsForContent(i, text.length, part.length);
            text += part;
            continue;
        }

        if ('text' in part) {
            if (
                typeof part.poem === 'number' &&
                text.length > 0 &&
                !text.endsWith('\n')
            ) {
                startNewLine();
            }

            separateFrom(part.text);
            const start = text.length;
            addWordsForContent(i, start, part.text.length);
            text += part.text;
            const end = text.length;

            if (end > start) {
                if (part.wordsOfJesus) {
                    wordsOfJesus.push({ start, end });
                }
                if (typeof part.poem === 'number') {
                    poem.push({ start, end, level: part.poem });
                }
            }
        } else if ('lineBreak' in part) {
            if (text.length > 0 && !text.endsWith('\n')) {
                startNewLine();
            }
            if (part.paragraph) {
                paragraphs.push({ offset: text.length, style: part.paragraph });
            }
        } else if ('noteId' in part) {
            const footnote = footnotes.get(part.noteId);
            if (footnote) {
                usedFootnotes.add(part.noteId);
                verseFootnotes.push({
                    noteId: footnote.noteId,
                    offset: text.length,
                    text: footnote.text,
                    caller: footnote.caller,
                });
            }
            followsMarker = true;
        } else if ('heading' in part) {
            headings.push({
                offset: text.length,
                text: part.heading,
            });
            followsMarker = true;
        }
    }

    // Trim the whitespace that line breaks and separators can leave behind.
    truncateTo(text.replace(/\s+$/, '').length);

    const leading = text.length - text.replace(/^\s+/, '').length;
    if (leading > 0) {
        text = text.slice(leading);
        mapOffsets((offset) => Math.max(0, offset - leading));
    }

    return {
        text,
        footnotes: verseFootnotes,
        headings,
        paragraphs,
        wordsOfJesus: mergeAdjacentRanges(wordsOfJesus, text),
        poem: poem.filter((range) => range.start < range.end),
        words: verseWords.filter((word) => word.start < word.end),
    };
}

/**
 * Determines whether any of the text in the given content starts or ends with whitespace,
 * not counting the start of the first item and the end of the last one.
 * @param content The content to check.
 */
function hasInnerWhitespace(content: readonly VerseContent[]): boolean {
    return content.some((part, i) => {
        const text =
            typeof part === 'string' ? part : 'text' in part ? part.text : '';
        return (
            (i > 0 && /^\s/.test(text)) ||
            (i < content.length - 1 && /\s$/.test(text))
        );
    });
}

/**
 * Letters from the scripts that are written without spaces between words.
 */
const UNSPACED_LETTER =
    '(?=\\p{L})[\\p{scx=Han}\\p{scx=Hiragana}\\p{scx=Katakana}\\p{scx=Bopomofo}' +
    '\\p{scx=Thai}\\p{scx=Lao}\\p{scx=Khmer}\\p{scx=Myanmar}\\p{scx=Tibetan}]';
const LAST_LETTER_IS_UNSPACED = new RegExp(`${UNSPACED_LETTER}\\P{L}*$`, 'u');
const FIRST_LETTER_IS_UNSPACED = new RegExp(`^\\P{L}*${UNSPACED_LETTER}`, 'u');

/**
 * Quotation marks that open a quotation in some languages and close it in others
 * (e.g. “ closes a quotation in German, and ” opens one in Swedish).
 */
const QUOTE = '["\'“”‘’«»‹›]';
const STARTS_WITH_QUOTE = new RegExp(`^${QUOTE}`);
const ENDS_WITH_QUOTE = new RegExp(`${QUOTE}$`);

/**
 * A quotation mark that has text directly after it opens a quotation, and one that has
 * whitespace, punctuation, or nothing after it closes one.
 */
const STARTS_WITH_OPENING_QUOTE = new RegExp(
    `^${QUOTE}+[\\p{Ps}¿¡]*[\\p{L}\\p{N}]`,
    'u'
);

/**
 * A quotation mark that has whitespace, an opening bracket, or nothing before it opens a
 * quotation. ” ’ » and › only do so after a comma or colon, since they can also have
 * whitespace before them when they close one (e.g. « Viens »). “ ‘ « and ‹ also do so after
 * a dash.
 */
const ENDS_WITH_OPENING_QUOTE = new RegExp(
    `(?:(?:^|\\p{Ps}|[,:]\\s+)${QUOTE}+|\\s["'“‘«‹]${QUOTE}*|\\p{Pd}[“‘«‹]+)$`,
    'u'
);

/**
 * Determines whether a space is needed between two pieces of text in order to keep the
 * words in them apart.
 *
 * Whether the source had a space there is not known, because the parsers trim it, so this
 * has to be inferred from the characters on both sides. No space is added:
 * - Next to whitespace that is already there.
 * - Before closing punctuation, or after opening punctuation.
 * - Next to a dash, unless the dash has a space on its other side.
 * - In scripts that don't separate words with spaces.
 *
 * A word that is split across both pieces can't be told apart from two separate words, so
 * it gets a space, except where the second piece can't be the start of a word.
 *
 * @param before The text that comes first.
 * @param after The text that comes second.
 */
function needsSpaceBetween(before: string, after: string): boolean {
    if (!before || !after || /\s$/.test(before) || /^\s/.test(after)) {
        return false;
    }

    // Invisible formatting characters (e.g. right-to-left marks) don't affect spacing.
    before = before.replace(/\p{Cf}+$/u, '');
    after = after.replace(/^\p{Cf}+/u, '');

    if (/[\u0F0D-\u0F12]$/.test(before)) {
        // Tibetan doesn't use spaces between words, but does after a shad (།).
        return true;
    }
    if (
        LAST_LETTER_IS_UNSPACED.test(before) ||
        FIRST_LETTER_IS_UNSPACED.test(after)
    ) {
        return false;
    }

    // Opening punctuation at the end of the first piece.
    if (/[\p{Ps}¿¡]$/u.test(before) || ENDS_WITH_OPENING_QUOTE.test(before)) {
        return false;
    }

    // Combining marks can't start a word, and neither can the end of a contraction or
    // possessive (e.g. ’s) that directly follows one.
    if (
        /^\p{M}/u.test(after) ||
        (/[\p{L}\p{N}“”‘’"']$/u.test(before) &&
            /^['’](?:s|t|d|m|ll|re|ve)(?!\p{L})/iu.test(after))
    ) {
        return false;
    }

    if (/^\p{Pd}/u.test(after)) {
        return /^\p{Pd}+\s/u.test(after);
    }
    if (/\p{Pd}$/u.test(before)) {
        return /\s\p{Pd}+$/u.test(before);
    }

    if (STARTS_WITH_QUOTE.test(after)) {
        if (STARTS_WITH_OPENING_QUOTE.test(after)) {
            return true;
        }
        if (/^[«‹]\s/.test(after)) {
            // French puts a space after « when it opens a quotation.
            return true;
        }
        // A quotation mark on its own has nothing after it to go by. “ ‘ « and ‹ open a
        // quotation, unless they follow a „ that is still open, or the end of a question,
        // exclamation, or other quotation.
        return (
            /^[“‘«‹]+$/.test(after) &&
            !/„[^“]*$/.test(before) &&
            !/[!?]$/.test(before) &&
            !ENDS_WITH_QUOTE.test(before)
        );
    }

    // Closing brackets, and punctuation such as commas and periods. The excluded
    // characters are in the same category, but come before the word they apply to.
    return !/^(?![¿¡&@#*†‡§¶])[\p{Pe}\p{Po}]/u.test(after);
}

/**
 * Merges the ranges that are only separated by whitespace into single ranges.
 * @param ranges The ranges to merge. Must be sorted by their start offset.
 * @param text The text that the ranges point into.
 */
function mergeAdjacentRanges(
    ranges: SimpleTextRange[],
    text: string
): SimpleTextRange[] {
    const merged: SimpleTextRange[] = [];
    for (let range of ranges) {
        if (range.start >= range.end) {
            continue;
        }
        const previous = merged[merged.length - 1];
        if (
            previous &&
            range.start >= previous.end &&
            !/\S/.test(text.slice(previous.end, range.start))
        ) {
            previous.end = range.end;
        } else {
            merged.push(range);
        }
    }
    return merged;
}

/**
 * Converts the given verse into its simplified representation.
 * @param verse The verse to convert.
 * @param footnotes The footnotes for the chapter, keyed by note ID.
 * @param usedFootnotes A set that the IDs of the referenced footnotes are added to.
 * @param words The word-level annotations for the verse.
 * @param remappedWords An array that the remapped word-level annotations are added to.
 */
export function simplifyVerse(
    verse: ChapterVerse,
    footnotes?: Map<number, ChapterFootnote>,
    usedFootnotes?: Set<number>,
    words?: readonly ChapterWord[],
    remappedWords?: SimpleChapterWord[]
): SimpleChapterVerse {
    const simplified = simplifyVerseContent(
        verse.content,
        footnotes,
        usedFootnotes,
        words
    );

    if (remappedWords) {
        remappedWords.push(...simplified.words);
    }

    return {
        type: 'verse',
        number: verse.number,
        ...omitEmptyProperties(simplified),
    };
}

/**
 * Converts the given Hebrew Subtitle into its simplified representation.
 * @param subtitle The subtitle to convert.
 * @param footnotes The footnotes for the chapter, keyed by note ID.
 * @param usedFootnotes A set that the IDs of the referenced footnotes are added to.
 */
export function simplifyHebrewSubtitle(
    subtitle: ChapterHebrewSubtitle,
    footnotes?: Map<number, ChapterFootnote>,
    usedFootnotes?: Set<number>
): SimpleChapterHebrewSubtitle {
    const simplified = simplifyVerseContent(
        subtitle.content,
        footnotes,
        usedFootnotes
    );

    return {
        type: 'hebrew_subtitle',
        ...omitEmptyProperties(simplified),
    };
}

/**
 * Omits the optional properties of the given simplified content when they are empty.
 * @param content The content to omit the empty properties from.
 */
function omitEmptyProperties(content: SimplifiedVerseContent) {
    return {
        text: content.text,
        footnotes: content.footnotes,
        ...(content.headings.length > 0 ? { headings: content.headings } : {}),
        ...(content.paragraphs.length > 0
            ? { paragraphs: content.paragraphs }
            : {}),
        ...(content.wordsOfJesus.length > 0
            ? { wordsOfJesus: content.wordsOfJesus }
            : {}),
        ...(content.poem.length > 0 ? { poem: content.poem } : {}),
    };
}

/**
 * The result of converting a chapter into the simplified chapter format.
 */
export interface SimplifiedChapter {
    /**
     * The simplified chapter.
     */
    chapter: SimpleChapterData;

    /**
     * The word-level annotations for the chapter, with their offsets remapped onto the
     * text of each simplified verse. Empty if the chapter has no annotations.
     */
    words: SimpleTranslationBookChapterWords;
}

/**
 * Converts the given chapter into the simplified chapter format.
 *
 * In the simplified format, the content of each verse is a single string instead of a list
 * of formatted content, and the footnotes are available on the verse that they occur in,
 * along with the offset that they occur at.
 *
 * The word-level annotations are returned separately, since they are published in their
 * own file. They are converted here because their offsets have to be remapped onto the
 * text that is built for each verse.
 *
 * @param chapter The chapter to convert.
 * @param words The word-level annotations for the chapter, keyed by verse number.
 */
export function simplifyChapter(
    chapter: ChapterData,
    words?: TranslationBookChapterWords
): SimplifiedChapter {
    const footnotes = new Map<number, ChapterFootnote>();
    for (let footnote of chapter.footnotes) {
        footnotes.set(footnote.noteId, footnote);
    }

    const usedFootnotes = new Set<number>();
    const content: SimpleChapterContent[] = [];
    const versesByNumber = new Map<number, SimpleChapterVerse>();
    const simpleWords: SimpleTranslationBookChapterWords = {};

    for (let c of chapter.content) {
        if (c.type === 'verse') {
            const verseWords = words?.[String(c.number)];
            const remappedWords: SimpleChapterWord[] = [];
            const verse = simplifyVerse(
                c,
                footnotes,
                usedFootnotes,
                verseWords,
                remappedWords
            );
            if (remappedWords.length > 0) {
                simpleWords[String(c.number)] = remappedWords;
            }
            versesByNumber.set(verse.number, verse);
            content.push(verse);
        } else if (c.type === 'hebrew_subtitle') {
            content.push(simplifyHebrewSubtitle(c, footnotes, usedFootnotes));
        } else if (c.type === 'heading') {
            content.push({
                type: 'heading',
                text: c.content.join(' '),
            });
        } else if (c.type === 'line_break') {
            content.push({
                type: 'line_break',
                ...(c.paragraph ? { paragraph: c.paragraph } : {}),
            });
        }
    }

    // Footnotes that aren't referenced by any verse content, but that do reference a
    // verse, get attached to the end of that verse.
    const unreferencedFootnotes: ChapterFootnote[] = [];
    for (let footnote of chapter.footnotes) {
        if (usedFootnotes.has(footnote.noteId)) {
            continue;
        }

        const verse = footnote.reference
            ? versesByNumber.get(footnote.reference.verse)
            : undefined;

        if (verse) {
            verse.footnotes.push({
                noteId: footnote.noteId,
                offset: verse.text.length,
                text: footnote.text,
                caller: footnote.caller,
            });
        } else {
            unreferencedFootnotes.push(footnote);
        }
    }

    return {
        chapter: {
            number: chapter.number,
            content,
            footnotes: unreferencedFootnotes,
        },
        words: simpleWords,
    };
}

/**
 * Converts the given commentary chapter into the simplified chapter format.
 * @param chapter The chapter to convert.
 */
export function simplifyCommentaryChapter(
    chapter: CommentaryChapterData
): SimpleCommentaryChapterData {
    return {
        number: chapter.number,
        ...(chapter.introduction !== undefined
            ? { introduction: chapter.introduction }
            : {}),
        content: chapter.content.map((verse) => simplifyVerse(verse)),
    };
}
