/**
 * Author texts: texts that aren't aligned to the Bible's books and chapters (sermons, talks, essays, series),
 * grouped by the author that owns them.
 *
 * This module turns a texts source (already read into memory) into dataset authors, and dataset authors
 * into the API files. See openspec/changes/add-author-texts for the design.
 */
import { z } from 'zod';
import {
    ApiAuthorTexts,
    Author,
    AuthorCredit,
    AuthorTextContent,
    AuthorTextInfo,
    AuthorTextLocation,
    AuthorTextPart,
    AuthorTextPartAudio,
    AuthorTextPartAudioTimings,
    AuthorTextWordTiming,
    LicenseSchema,
} from './common-types.js';
import type {
    DatasetAuthor,
    DatasetAuthorText,
    DatasetAuthorTextPart,
    DatasetAuthorTextPartAudio,
} from './dataset.js';

/**
 * The pattern that author IDs, text IDs and audio IDs must match.
 */
export const AUTHOR_TEXT_ID_PATTERN = /^[a-z0-9][a-z0-9_-]*$/;

/**
 * The origin that audio hosted by the Free Use Bible API is served from.
 */
export const AUTHOR_TEXT_AUDIO_ORIGIN = 'https://audio.bible.helloao.org';

/**
 * ISO 639-3 codes of languages that are written from right to left.
 * Used for the default text direction of a text. A text can set its direction explicitly.
 */
const RTL_LANGUAGES = new Set([
    'ara',
    'arb',
    'arz',
    'apc',
    'ary',
    'acm',
    'heb',
    'hbo',
    'fas',
    'pes',
    'prs',
    'urd',
    'pus',
    'pbt',
    'snd',
    'uig',
    'yid',
    'ckb',
    'div',
    'syr',
    'arc',
    'skr',
    'bal',
]);

/**
 * Gets the default text direction for the given language.
 * @param language The ISO 639-3 code of the language.
 */
export function getDefaultTextDirection(language: string): 'ltr' | 'rtl' {
    return RTL_LANGUAGES.has(language) ? 'rtl' : 'ltr';
}

/**
 * Converts plain text into text content.
 *
 * - The text is normalized to Unicode NFC, and line endings to `\n`.
 * - Trailing whitespace on each line is removed.
 * - One or more blank lines end a paragraph.
 * - A single line break inside a paragraph becomes `{ lineBreak: true }`.
 *
 * Returns an empty array when the text has no content.
 * @param text The plain text.
 */
export function plainTextToContent(text: string): AuthorTextContent[] {
    const lines = text
        .normalize('NFC')
        .replace(/^\uFEFF/, '')
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((line) => line.replace(/\s+$/u, ''));

    const content: AuthorTextContent[] = [];
    let current: AuthorTextContent | null = null;
    for (let line of lines) {
        if (line === '') {
            current = null;
            continue;
        }
        if (!current) {
            current = { type: 'paragraph', content: [line] };
            content.push(current);
        } else {
            current.content.push({ lineBreak: true }, line);
        }
    }
    return content;
}

/**
 * Gets the text of the given item of a block's content, or null if the item has no text.
 */
function getItemText(item: unknown): string | null {
    if (typeof item === 'string') {
        return item;
    }
    if (
        item &&
        typeof item === 'object' &&
        typeof (item as { text?: unknown }).text === 'string'
    ) {
        return (item as { text: string }).text;
    }
    return null;
}

/**
 * Gets the text items of the given content, in order.
 */
function getTextItems(
    content: AuthorTextContent[]
): { block: number; item: number; text: string }[] {
    const items: { block: number; item: number; text: string }[] = [];
    content.forEach((block, blockIndex) => {
        const inline = (block as { content?: unknown[] }).content;
        if (!Array.isArray(inline)) {
            return;
        }
        inline.forEach((item, itemIndex) => {
            const text = getItemText(item);
            if (text !== null) {
                items.push({ block: blockIndex, item: itemIndex, text });
            }
        });
    });
    return items;
}

/**
 * Characters of scripts that don't put spaces between words.
 * A timed word in these scripts can start or end next to other letters, for example a single Chinese character.
 */
const UNSPACED_SCRIPT =
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]/u;
const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;
const EDGE_PUNCTUATION = /^[\p{P}\p{S}\s]+|[\p{P}\p{S}\s]+$/gu;

/**
 * Determines whether a match that ends (or starts) with `edge` can sit next to `neighbor` in the text.
 */
function isBoundary(neighbor: string | undefined, edge: string): boolean {
    if (neighbor === undefined || !WORD_CHAR.test(neighbor)) {
        return true;
    }
    return UNSPACED_SCRIPT.test(neighbor) || UNSPACED_SCRIPT.test(edge);
}

/**
 * Gets the character before the given index, as a whole code point.
 */
function charBefore(text: string, index: number): string | undefined {
    if (index <= 0) {
        return undefined;
    }
    return String.fromCodePoint(
        text.codePointAt(
            index >= 2 &&
                /[\uDC00-\uDFFF]/.test(text[index - 1]) &&
                /[\uD800-\uDBFF]/.test(text[index - 2])
                ? index - 2
                : index - 1
        )!
    );
}

/**
 * Gets the character at the given index, as a whole code point.
 */
function charAt(text: string, index: number): string | undefined {
    if (index >= text.length) {
        return undefined;
    }
    return String.fromCodePoint(text.codePointAt(index)!);
}

function escapeRegExp(str: string): string {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Counts the words in the given text, the same way for every caller.
 * Each character of an unspaced script counts as a word.
 */
function findWords(text: string): { start: number; end: number }[] {
    const words: { start: number; end: number }[] = [];
    const regex =
        /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\p{Script=Tibetan}]|[\p{L}\p{N}\p{M}]+(?:['’][\p{L}\p{N}\p{M}]+)*/gu;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text))) {
        words.push({ start: match.index, end: match.index + match[0].length });
    }
    return words;
}

/**
 * A word in an aligner's output, timed in seconds.
 */
export interface AlignerWord {
    text: string;
    start: number;
    end: number;
}

/**
 * The result of matching word timings against a part's content.
 */
export interface WordTimingsResult {
    /**
     * The timed words, in order.
     */
    words: AuthorTextWordTiming[];

    /**
     * The number of words in the content.
     */
    totalWords: number;

    /**
     * The number of words in the content that have no timing.
     */
    untimedWords: number;
}

const AlignerWordsSourceSchema = z.object({
    words: z.array(
        z
            .object({
                text: z.string(),
                start: z.number(),
                end: z.number(),
            })
            .passthrough()
    ),
});

const PositionedWordsSourceSchema = z.object({
    words: z.array(
        z
            .object({
                block: z.number().int().nonnegative(),
                item: z.number().int().nonnegative(),
                start: z.number().int().nonnegative(),
                end: z.number().int().nonnegative(),
                startTime: z.number(),
                endTime: z.number(),
            })
            .strict()
    ),
});

/**
 * Converts a word timings source into word timings for the given content.
 *
 * The source is either an aligner's word list (`{ words: [{ text, start, end }] }`, where start and end are seconds),
 * which is matched against the text, or a list of words that are already positioned
 * (`{ words: [{ block, item, start, end, startTime, endTime }] }`).
 *
 * Matching finds each word at the next place it occurs in the text, searching forward from the previous match.
 * It is case-insensitive and ignores punctuation at either end of the word. Text that it skips stays untimed.
 *
 * Throws an error that describes the problem when the timings can't be matched or are invalid.
 * @param content The content of the part.
 * @param source The parsed timings source.
 */
export function resolveWordTimings(
    content: AuthorTextContent[],
    source: unknown
): WordTimingsResult {
    const items = getTextItems(content);
    let words: AuthorTextWordTiming[];

    const sourceWords = (source as { words?: unknown } | null)?.words;
    const isPositioned =
        Array.isArray(sourceWords) &&
        sourceWords.length > 0 &&
        sourceWords.every(
            (w) => w !== null && typeof w === 'object' && 'startTime' in w
        );

    if (isPositioned) {
        const positioned = PositionedWordsSourceSchema.safeParse(source);
        if (!positioned.success) {
            throw new Error(
                'Positioned words must be { "block", "item", "start", "end", "startTime", "endTime" }, with whole-number positions.'
            );
        }
        words = positioned.data.words.map((w) => ({ ...w }));
        for (let w of words) {
            const item = items.find(
                (i) => i.block === w.block && i.item === w.item
            );
            if (!item) {
                throw new Error(
                    `The word at block ${w.block}, item ${w.item} (${w.startTime}s) does not point at text in the part.`
                );
            }
            if (w.end <= w.start || w.end > item.text.length) {
                throw new Error(
                    `The word at block ${w.block}, item ${w.item}, characters ${w.start}-${w.end} (${w.startTime}s) is outside of the text.`
                );
            }
            const word = item.text.slice(w.start, w.end);
            if (/^[\p{P}\s]|[\p{P}\s]$/u.test(word)) {
                throw new Error(
                    `The word at block ${w.block}, item ${w.item}, characters ${w.start}-${w.end} (${w.startTime}s) is "${word}", which starts or ends with whitespace or punctuation.`
                );
            }
        }
    } else {
        const parsed = AlignerWordsSourceSchema.safeParse(source);
        if (!parsed.success) {
            throw new Error(
                'Expected { "words": [{ "text", "start", "end" }] } (seconds), or { "words": [{ "block", "item", "start", "end", "startTime", "endTime" }] }.'
            );
        }
        words = matchAlignerWords(items, parsed.data.words);
    }

    validateWordTimings(words);

    let totalWords = 0;
    let untimedWords = 0;
    for (let item of items) {
        const timed = words.filter(
            (w) => w.block === item.block && w.item === item.item
        );
        for (let word of findWords(item.text)) {
            totalWords++;
            if (!timed.some((t) => t.start < word.end && t.end > word.start)) {
                untimedWords++;
            }
        }
    }

    return { words, totalWords, untimedWords };
}

/**
 * Matches the words from an aligner against the text items.
 */
function matchAlignerWords(
    items: { block: number; item: number; text: string }[],
    alignerWords: AlignerWord[]
): AuthorTextWordTiming[] {
    const words: AuthorTextWordTiming[] = [];
    let itemIndex = 0;
    let offset = 0;

    for (let alignerWord of alignerWords) {
        const word = alignerWord.text
            .normalize('NFC')
            .replace(EDGE_PUNCTUATION, '');
        if (word === '') {
            // Punctuation on its own isn't a word.
            continue;
        }

        const regex = new RegExp(escapeRegExp(word), 'giu');
        const first = charAt(word, 0)!;
        const last = charBefore(word, word.length)!;
        let found: AuthorTextWordTiming | null = null;

        for (let i = itemIndex; i < items.length && !found; i++) {
            const item = items[i];
            regex.lastIndex = i === itemIndex ? offset : 0;
            let match: RegExpExecArray | null;
            while ((match = regex.exec(item.text))) {
                const start = match.index;
                const end = start + match[0].length;
                if (
                    isBoundary(charBefore(item.text, start), first) &&
                    isBoundary(charAt(item.text, end), last)
                ) {
                    found = {
                        block: item.block,
                        item: item.item,
                        start,
                        end,
                        startTime: alignerWord.start,
                        endTime: alignerWord.end,
                    };
                    itemIndex = i;
                    offset = end;
                    break;
                }
                // Keep searching after the start of this match.
                regex.lastIndex = start + 1;
            }
        }

        if (!found) {
            throw new Error(
                `Could not find the word "${alignerWord.text}" (${alignerWord.start}s) in the text after the previous word.`
            );
        }
        words.push(found);
    }

    return words;
}

/**
 * Checks that the given word timings are in order, don't overlap, and have valid times.
 */
function validateWordTimings(words: AuthorTextWordTiming[]) {
    for (let i = 0; i < words.length; i++) {
        const w = words[i];
        if (
            !Number.isFinite(w.startTime) ||
            !Number.isFinite(w.endTime) ||
            w.startTime < 0
        ) {
            throw new Error(
                `The word at block ${w.block}, item ${w.item}, characters ${w.start}-${w.end} has an invalid time.`
            );
        }
        if (w.endTime < w.startTime) {
            throw new Error(
                `The word at ${w.startTime}s ends (${w.endTime}s) before it starts.`
            );
        }
        if (i > 0) {
            const p = words[i - 1];
            const inOrder =
                p.block < w.block ||
                (p.block === w.block &&
                    (p.item < w.item ||
                        (p.item === w.item && p.end <= w.start)));
            if (!inOrder) {
                throw new Error(
                    `The word at ${w.startTime}s is before or overlaps the previous word in the text.`
                );
            }
            if (w.startTime < p.startTime) {
                throw new Error(
                    `The word at ${w.startTime}s starts before the previous word (${p.startTime}s).`
                );
            }
        }
    }
}

/**
 * Gets the start time of the first timed word in each block of the content.
 * @param numberOfBlocks The number of blocks in the content.
 * @param words The timed words.
 */
export function getBlockStartTimes(
    numberOfBlocks: number,
    words: AuthorTextWordTiming[]
): (number | null)[] {
    const blocks: (number | null)[] = new Array(numberOfBlocks).fill(null);
    for (let word of words) {
        if (blocks[word.block] === null) {
            blocks[word.block] = word.startTime;
        }
    }
    return blocks;
}

/**
 * Determines whether the given string is a valid date for a text:
 * `YYYY`, `YYYY-MM`, `YYYY-MM-DD`, or a date-time with a UTC offset.
 * Returns an error message, or null if the date is valid.
 * @param date The date.
 */
export function validateAuthorTextDate(date: string): string | null {
    let match = /^(\d{4})(?:-(\d{2})(?:-(\d{2})(T.*)?)?)?$/.exec(date);
    if (!match) {
        return `"${date}" is not an ISO 8601 date. Use YYYY, YYYY-MM, YYYY-MM-DD, or a date-time with a UTC offset.`;
    }
    const [, year, month, day, time] = match;
    if (month !== undefined) {
        const m = Number(month);
        if (m < 1 || m > 12) {
            return `"${date}" has an invalid month.`;
        }
    }
    if (day !== undefined) {
        const d = new Date(Date.UTC(Number(year), Number(month) - 1, 1));
        d.setUTCDate(Number(day));
        if (
            Number(day) < 1 ||
            d.getUTCMonth() !== Number(month) - 1 ||
            d.getUTCDate() !== Number(day)
        ) {
            return `"${date}" has an invalid day.`;
        }
    }
    if (time !== undefined) {
        const t =
            /^T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/.exec(
                time
            );
        if (!t) {
            return `"${date}" has an invalid time.`;
        }
        if (Number(t[1]) > 23 || Number(t[2]) > 59 || Number(t[3] ?? 0) > 59) {
            return `"${date}" has an invalid time.`;
        }
        if (!t[4]) {
            return `"${date}" needs a UTC offset (for example "-05:00" or "Z"), so the local time is kept.`;
        }
    }
    return null;
}

/**
 * The ISO 3166-1 alpha-2 country codes.
 */
const COUNTRY_CODES = new Set(
    (
        'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ ' +
        'CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR ' +
        'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP ' +
        'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT ' +
        'MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW ' +
        'SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ ' +
        'UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW'
    ).split(' ')
);

/**
 * Determines whether the given code is an ISO 3166-1 alpha-2 country code.
 */
export function isCountryCode(code: string): boolean {
    return COUNTRY_CODES.has(code);
}

const AuthorTextIdSchema = z
    .string()
    .regex(AUTHOR_TEXT_ID_PATTERN, 'must match ^[a-z0-9][a-z0-9_-]*$');

const LocationSourceSchema = z
    .object({
        name: z.string().min(1),
        locality: z.string().optional(),
        region: z.string().optional(),
        country: z
            .string()
            .refine(isCountryCode, 'must be an ISO 3166-1 alpha-2 code')
            .optional(),
        latitude: z.number().min(-90).max(90).optional(),
        longitude: z.number().min(-180).max(180).optional(),
    })
    .strict();

const DateSourceSchema = z.string().superRefine((date, ctx) => {
    const error = validateAuthorTextDate(date);
    if (error) {
        ctx.addIssue({ code: 'custom', message: error });
    }
});

const CreditSourceSchema = z
    .object({
        id: AuthorTextIdSchema,
        role: z.string().min(1).optional(),
    })
    .strict();

const AudioSourceBaseSchema = {
    language: z.string().optional(),
    isTranscriptSource: z.boolean().optional(),
    durations: z.record(z.string(), z.number().nonnegative()).optional(),
};

const AudioSourceSchema = z.discriminatedUnion('type', [
    z
        .object({
            type: z.literal('free-use-bible-api'),
            parts: z.array(z.number().int().positive()).optional(),
            ...AudioSourceBaseSchema,
        })
        .strict(),
    z
        .object({
            type: z.literal('url'),
            urls: z.record(z.string(), z.string().url()),
            ...AudioSourceBaseSchema,
        })
        .strict(),
]);

/**
 * The schema of an author.json file.
 */
export const AuthorSourceSchema = z
    .object({
        name: z.string().min(1),
        website: z.string().optional(),
        description: z.string().optional(),
        imageUrl: z.string().optional(),
    })
    .strict();

/**
 * The schema of a text.json file.
 */
export const AuthorTextSourceSchema = z
    .object({
        title: z.string().min(1),
        description: z.string().optional(),
        language: z.string(),
        additionalLanguages: z.array(z.string()).optional(),
        textDirection: z.enum(['ltr', 'rtl']).optional(),
        translationOf: z
            .object({ authorId: AuthorTextIdSchema, id: AuthorTextIdSchema })
            .strict()
            .optional(),
        licenseUrl: z.string(),
        licenseNotes: z.string().nullable().optional(),
        licenseNotice: z.string().nullable().optional(),
        license: LicenseSchema.nullable().optional(),
        date: DateSourceSchema.nullable().optional(),
        location: LocationSourceSchema.nullable().optional(),
        authors: z.array(CreditSourceSchema).min(1).optional(),
        audio: z.record(AuthorTextIdSchema, AudioSourceSchema).optional(),
        parts: z
            .record(
                z.string().regex(/^[1-9]\d*$/, 'must be a part number'),
                z
                    .object({
                        title: z.string().optional(),
                        date: DateSourceSchema.nullable().optional(),
                        location: LocationSourceSchema.nullable().optional(),
                        authors: z.array(CreditSourceSchema).min(1).optional(),
                    })
                    .strict()
            )
            .optional(),
    })
    .strict();

export type AuthorTextSourceMetadata = z.infer<typeof AuthorTextSourceSchema>;

/**
 * A texts source that has been read into memory.
 * The directory layout is:
 *
 * ```
 * {author}/author.json
 * {author}/{id}/text.json
 * {author}/{id}/{n}.txt
 * {author}/{id}/{n}.{audio}.timings.json
 * ```
 */
export interface AuthorTextsSource {
    authors: AuthorSourceDirectory[];
}

export interface AuthorSourceDirectory {
    /**
     * The ID of the author (the name of its directory).
     */
    id: string;

    /**
     * The path of the directory, used in error messages.
     */
    path: string;

    /**
     * The parsed author.json, or undefined if the file is missing.
     */
    metadata: unknown;

    texts: AuthorTextSourceDirectory[];
}

export interface AuthorTextSourceDirectory {
    /**
     * The ID of the text (the name of its directory).
     */
    id: string;

    /**
     * The path of the directory, used in error messages.
     */
    path: string;

    /**
     * The parsed text.json, or undefined if the file is missing.
     */
    metadata: unknown;

    /**
     * The plain text of each part, keyed by part number.
     */
    parts: Record<number, string>;

    /**
     * The parsed word timings of each part, keyed by part number and then audio ID.
     */
    timings: Record<number, Record<string, unknown>>;
}

export interface BuildAuthorTextsOptions {
    /**
     * Determines whether the given ISO 639-3 code is a known language.
     * Defaults to checking that the code is three lowercase letters.
     */
    isKnownLanguage?: (code: string) => boolean;
}

export interface BuildAuthorTextsResult {
    authors: DatasetAuthor[];

    /**
     * Warnings that don't stop the import, such as untimed words.
     */
    warnings: string[];
}

/**
 * An error that lists every problem that was found in a texts source.
 */
export class AuthorTextsSourceError extends Error {
    constructor(public readonly problems: string[]) {
        super(
            `The texts source has ${problems.length} problem${problems.length === 1 ? '' : 's'}:\n` +
                problems.map((p) => `  - ${p}`).join('\n')
        );
        this.name = 'AuthorTextsSourceError';
    }
}

function formatZodIssues(prefix: string, error: z.ZodError): string[] {
    return error.issues.map((issue) => {
        const field = issue.path.length > 0 ? issue.path.join('.') : '';
        return `${prefix}${field ? ` (${field})` : ''}: ${issue.message}`;
    });
}

/**
 * Builds the dataset authors from a texts source, checking everything that the design requires.
 * Throws an AuthorTextsSourceError that lists every problem when the source is invalid.
 * @param source The source.
 * @param options The options.
 */
export function buildAuthorTexts(
    source: AuthorTextsSource,
    options: BuildAuthorTextsOptions = {}
): BuildAuthorTextsResult {
    const isKnownLanguage =
        options.isKnownLanguage ?? ((code: string) => /^[a-z]{3}$/.test(code));
    const problems: string[] = [];
    const warnings: string[] = [];

    // Authors first, so that credits can be checked.
    const authorNames = new Map<string, string>();
    const authorMetadata = new Map<
        string,
        z.infer<typeof AuthorSourceSchema>
    >();
    for (let author of source.authors) {
        if (!AUTHOR_TEXT_ID_PATTERN.test(author.id)) {
            problems.push(
                `${author.path}: the author ID "${author.id}" must match ^[a-z0-9][a-z0-9_-]*$ (lowercase letters, digits, "-" and "_").`
            );
            continue;
        }
        if (author.metadata === undefined) {
            problems.push(`${author.path}/author.json: the file is missing.`);
            continue;
        }
        const parsed = AuthorSourceSchema.safeParse(author.metadata);
        if (!parsed.success) {
            problems.push(
                ...formatZodIssues(`${author.path}/author.json`, parsed.error)
            );
            continue;
        }
        authorNames.set(author.id, parsed.data.name);
        authorMetadata.set(author.id, parsed.data);
    }

    interface BuiltText {
        authorId: string;
        path: string;
        text: DatasetAuthorText;
    }
    const builtTexts: BuiltText[] = [];

    for (let author of source.authors) {
        if (!authorMetadata.has(author.id)) {
            continue;
        }
        for (let textSource of author.texts) {
            const built = buildText(
                author.id,
                textSource,
                authorNames,
                isKnownLanguage,
                problems,
                warnings
            );
            if (built) {
                builtTexts.push({
                    authorId: author.id,
                    path: textSource.path,
                    text: built,
                });
            }
        }
    }

    // Translations
    const textsByKey = new Map(
        builtTexts.map((t) => [`${t.authorId}/${t.text.id}`, t])
    );
    for (let built of builtTexts) {
        const link = built.text.translationOf;
        if (!link) {
            continue;
        }
        const original = textsByKey.get(`${link.authorId}/${link.id}`);
        if (!original) {
            problems.push(
                `${built.path}/text.json (translationOf): the text ${link.authorId}/${link.id} does not exist.`
            );
            continue;
        }
        if (original.text.translationOf) {
            problems.push(
                `${built.path}/text.json (translationOf): ${link.authorId}/${link.id} is itself a translation. Link to the original, ${original.text.translationOf.authorId}/${original.text.translationOf.id}.`
            );
            continue;
        }
        if (original.text.language === built.text.language) {
            problems.push(
                `${built.path}/text.json (translationOf): the translation has the same language (${built.text.language}) as ${link.authorId}/${link.id}.`
            );
            continue;
        }
        if (original.text.parts.length !== built.text.parts.length) {
            problems.push(
                `${built.path}: the translation has ${built.text.parts.length} parts, but ${link.authorId}/${link.id} has ${original.text.parts.length}. A translation must have the same number of parts as the original.`
            );
            continue;
        }
        original.text.translations.push({
            authorId: built.authorId,
            id: built.text.id,
            title: built.text.title,
            language: built.text.language,
        });
    }

    if (problems.length > 0) {
        throw new AuthorTextsSourceError(problems);
    }

    for (let built of builtTexts) {
        built.text.translations.sort(compareTranslations);
    }

    const authors: DatasetAuthor[] = [...authorMetadata.entries()]
        .sort(([a], [b]) => compareStrings(a, b))
        .map(([id, metadata]) => {
            const author: DatasetAuthor = {
                id,
                name: metadata.name,
                texts: builtTexts
                    .filter((t) => t.authorId === id)
                    .map((t) => t.text)
                    .sort(compareTexts),
                contributions: builtTexts
                    .filter(
                        (t) =>
                            t.authorId !== id &&
                            t.text.parts.some((p) =>
                                p.authors.some((a) => a.id === id)
                            )
                    )
                    .map((t) => ({
                        authorId: t.authorId,
                        id: t.text.id,
                        title: t.text.title,
                        date: t.text.date,
                    }))
                    .sort(compareTextSummaries),
            };
            if (metadata.website !== undefined) {
                author.website = metadata.website;
            }
            if (metadata.description !== undefined) {
                author.description = metadata.description;
            }
            if (metadata.imageUrl !== undefined) {
                author.imageUrl = metadata.imageUrl;
            }
            return author;
        });

    return { authors, warnings };
}

/**
 * Builds a single text from its source directory.
 * Adds problems to the list and returns null when the text is invalid.
 */
function buildText(
    authorId: string,
    source: AuthorTextSourceDirectory,
    authorNames: Map<string, string>,
    isKnownLanguage: (code: string) => boolean,
    problems: string[],
    warnings: string[]
): DatasetAuthorText | null {
    const start = problems.length;
    if (!AUTHOR_TEXT_ID_PATTERN.test(source.id)) {
        problems.push(
            `${source.path}: the text ID "${source.id}" must match ^[a-z0-9][a-z0-9_-]*$ (lowercase letters, digits, "-" and "_").`
        );
        return null;
    }
    if (source.metadata === undefined) {
        problems.push(`${source.path}/text.json: the file is missing.`);
        return null;
    }
    const parsed = AuthorTextSourceSchema.safeParse(source.metadata);
    if (!parsed.success) {
        problems.push(
            ...formatZodIssues(`${source.path}/text.json`, parsed.error)
        );
        return null;
    }
    const metadata = parsed.data;
    const file = `${source.path}/text.json`;

    // Languages
    if (!isKnownLanguage(metadata.language)) {
        problems.push(
            `${file} (language): "${metadata.language}" is not a known ISO 639-3 code.`
        );
    }
    const additionalLanguages = metadata.additionalLanguages ?? [];
    const seenLanguages = new Set<string>();
    for (let code of additionalLanguages) {
        if (!isKnownLanguage(code)) {
            problems.push(
                `${file} (additionalLanguages): "${code}" is not a known ISO 639-3 code.`
            );
        }
        if (code === metadata.language) {
            problems.push(
                `${file} (additionalLanguages): "${code}" is the primary language. List only the other languages.`
            );
        } else if (seenLanguages.has(code)) {
            problems.push(
                `${file} (additionalLanguages): "${code}" is listed more than once.`
            );
        }
        seenLanguages.add(code);
    }

    // Audio
    const audioParts = new Map<string, Map<number, string>>();
    let transcriptSources = 0;
    for (let [audioId, audio] of Object.entries(metadata.audio ?? {})) {
        if (audio.language !== undefined && !isKnownLanguage(audio.language)) {
            problems.push(
                `${file} (audio.${audioId}.language): "${audio.language}" is not a known ISO 639-3 code.`
            );
        }
        if (audio.isTranscriptSource) {
            transcriptSources++;
        }
        const urls = new Map<number, string>();
        if (audio.type === 'url') {
            for (let [key, url] of Object.entries(audio.urls)) {
                if (!/^[1-9]\d*$/.test(key)) {
                    problems.push(
                        `${file} (audio.${audioId}.urls.${key}): must be a part number.`
                    );
                    continue;
                }
                urls.set(Number(key), url);
            }
        } else {
            const numbers =
                audio.parts ??
                Object.keys(source.parts)
                    .map(Number)
                    .filter((n) => source.parts[n].trim() !== '');
            for (let n of numbers) {
                urls.set(
                    n,
                    hostedAuthorTextAudioUrl(authorId, source.id, n, audioId)
                );
            }
        }
        for (let key of Object.keys(audio.durations ?? {})) {
            if (!/^[1-9]\d*$/.test(key) || !urls.has(Number(key))) {
                problems.push(
                    `${file} (audio.${audioId}.durations.${key}): the audio has no part ${key}.`
                );
            }
        }
        audioParts.set(audioId, urls);
    }
    if (transcriptSources > 1) {
        problems.push(
            `${file} (audio): only one audio can be the transcript source (isTranscriptSource).`
        );
    }

    // Which parts exist
    const numbers = new Set<number>();
    for (let n of Object.keys(source.parts)) {
        numbers.add(Number(n));
    }
    for (let urls of audioParts.values()) {
        for (let n of urls.keys()) {
            numbers.add(n);
        }
    }
    for (let n of Object.keys(metadata.parts ?? {})) {
        if (!numbers.has(Number(n))) {
            problems.push(
                `${file} (parts.${n}): part ${n} has neither a ${n}.txt file nor audio.`
            );
        }
    }
    if (numbers.size === 0) {
        problems.push(
            `${source.path}: the text has no parts. Add a 1.txt file or audio for part 1.`
        );
        return null;
    }
    const numberOfParts = Math.max(...numbers);
    for (let n = 1; n <= numberOfParts; n++) {
        if (!numbers.has(n)) {
            problems.push(
                `${source.path}: part ${n} is missing. Parts must be numbered from 1 with no gaps, and each needs a ${n}.txt file or audio.`
            );
        }
    }

    const resolveCredits = (
        credits: z.infer<typeof CreditSourceSchema>[] | undefined,
        field: string
    ): AuthorCredit[] => {
        const list = credits ?? [{ id: authorId }];
        const seen = new Set<string>();
        const result: AuthorCredit[] = [];
        for (let credit of list) {
            const name = authorNames.get(credit.id);
            if (name === undefined) {
                problems.push(
                    `${file} (${field}): the author "${credit.id}" does not exist. Add ${credit.id}/author.json.`
                );
                continue;
            }
            if (seen.has(credit.id)) {
                problems.push(
                    `${file} (${field}): the author "${credit.id}" is credited more than once.`
                );
                continue;
            }
            seen.add(credit.id);
            const c: AuthorCredit = { id: credit.id, name };
            if (credit.role !== undefined) {
                c.role = credit.role;
            }
            result.push(c);
        }
        return result;
    };

    const textDate = metadata.date ?? null;
    const textLocation = (metadata.location ??
        null) as AuthorTextLocation | null;
    const parts: DatasetAuthorTextPart[] = [];

    for (let n = 1; n <= numberOfParts; n++) {
        if (!numbers.has(n)) {
            continue;
        }
        const partMetadata = metadata.parts?.[String(n)];
        const raw = source.parts[n];
        const content = raw === undefined ? [] : plainTextToContent(raw);

        const audio: Record<string, DatasetAuthorTextPartAudio> = {};
        for (let [audioId, urls] of audioParts) {
            const url = urls.get(n);
            if (url === undefined) {
                continue;
            }
            const audioSource = metadata.audio![audioId];
            const entry: DatasetAuthorTextPartAudio = { url };
            if (audioSource.language !== undefined) {
                entry.language = audioSource.language;
            }
            const duration = audioSource.durations?.[String(n)];
            if (duration !== undefined) {
                entry.durationSeconds = duration;
            }
            if (audioSource.isTranscriptSource && content.length > 0) {
                entry.isTranscriptSource = true;
            }
            audio[audioId] = entry;
        }

        if (content.length === 0 && Object.keys(audio).length === 0) {
            problems.push(
                `${source.path}/${n}.txt: part ${n} has no text and no audio.`
            );
            continue;
        }

        const timings: Record<string, AuthorTextWordTiming[]> = {};
        for (let [audioId, timingsSource] of Object.entries(
            source.timings[n] ?? {}
        )) {
            const timingsFile = `${source.path}/${n}.${audioId}.timings.json`;
            if (content.length === 0) {
                problems.push(
                    `${timingsFile}: part ${n} has no text, so there are no words to time.`
                );
                continue;
            }
            if (!audio[audioId]) {
                problems.push(
                    `${timingsFile}: part ${n} has no audio "${audioId}". Declare it under "audio" in text.json.`
                );
                continue;
            }
            try {
                const result = resolveWordTimings(content, timingsSource);
                timings[audioId] = result.words;
                if (result.untimedWords > 0) {
                    warnings.push(
                        `${timingsFile}: ${result.untimedWords} of ${result.totalWords} words have no timing.`
                    );
                }
            } catch (err) {
                problems.push(`${timingsFile}: ${(err as Error).message}`);
            }
        }

        const part: DatasetAuthorTextPart = {
            number: n,
            date:
                partMetadata?.date !== undefined ? partMetadata.date : textDate,
            location:
                partMetadata?.location !== undefined
                    ? (partMetadata.location as AuthorTextLocation | null)
                    : textLocation,
            authors: resolveCredits(
                partMetadata?.authors ?? metadata.authors,
                partMetadata?.authors ? `parts.${n}.authors` : 'authors'
            ),
            content: content.length > 0 ? content : null,
            audio,
            timings,
        };
        if (partMetadata?.title !== undefined) {
            part.title = partMetadata.title;
        }
        parts.push(part);
    }

    if (problems.length > start) {
        return null;
    }

    const text: DatasetAuthorText = {
        id: source.id,
        title: metadata.title,
        language: metadata.language,
        additionalLanguages,
        textDirection:
            metadata.textDirection ??
            getDefaultTextDirection(metadata.language),
        date: textDate,
        location: textLocation,
        translationOf: metadata.translationOf ?? null,
        translations: [],
        licenseUrl: metadata.licenseUrl,
        parts,
    };
    if (metadata.description !== undefined) {
        text.description = metadata.description;
    }
    if (metadata.licenseNotes !== undefined) {
        text.licenseNotes = metadata.licenseNotes;
    }
    if (metadata.licenseNotice !== undefined) {
        text.licenseNotice = metadata.licenseNotice;
    }
    if (metadata.license !== undefined) {
        text.license = metadata.license;
    }
    return text;
}

function compareStrings(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Sorts texts newest first, then the ones without a date by ID.
 */
export function compareTexts(
    a: { id: string; date: string | null; authorId?: string },
    b: { id: string; date: string | null; authorId?: string }
): number {
    if (a.date !== null && b.date !== null && a.date !== b.date) {
        return compareStrings(b.date, a.date);
    }
    if (a.date !== null && b.date === null) {
        return -1;
    }
    if (a.date === null && b.date !== null) {
        return 1;
    }
    return (
        compareStrings(a.authorId ?? '', b.authorId ?? '') ||
        compareStrings(a.id, b.id)
    );
}

function compareTextSummaries(
    a: { authorId: string; id: string; date: string | null },
    b: { authorId: string; id: string; date: string | null }
): number {
    return compareTexts(a, b);
}

function compareTranslations(
    a: { authorId: string; id: string; language: string },
    b: { authorId: string; id: string; language: string }
): number {
    return (
        compareStrings(a.language, b.language) ||
        compareStrings(a.authorId, b.authorId) ||
        compareStrings(a.id, b.id)
    );
}

/**
 * Gets the URL of a part's audio that is hosted by the Free Use Bible API.
 */
export function hostedAuthorTextAudioUrl(
    authorId: string,
    textId: string,
    partNumber: number,
    audioId: string
): string {
    return `${AUTHOR_TEXT_AUDIO_ORIGIN}/api/t/${authorId}/${textId}/${partNumber}/audio/${audioId}.mp3`;
}

/**
 * Gets the API link to the list of texts of an author.
 */
export function authorTextsApiLink(authorId: string, prefix: string = '') {
    return `${prefix}/api/t/${authorId}/texts.json`;
}

/**
 * Gets the API link to a part of a text.
 */
export function authorTextPartApiLink(
    authorId: string,
    textId: string,
    partNumber: number,
    prefix: string = ''
) {
    return `${prefix}/api/t/${authorId}/${textId}/${partNumber}.json`;
}

/**
 * Gets the API link to the word timings of a part of a text, for one audio.
 */
export function authorTextPartAudioTimingsApiLink(
    authorId: string,
    textId: string,
    partNumber: number,
    audioId: string,
    prefix: string = ''
) {
    return `${prefix}/api/t/${authorId}/${textId}/${partNumber}.${audioId}.audioTimings.json`;
}

/**
 * The API output for author texts.
 */
export interface AuthorTextsApiOutput {
    /**
     * The entries of /api/available_authors.json.
     */
    availableAuthors: Author[];

    /**
     * The /api/t/{author}/texts.json files.
     */
    authorTexts: ApiAuthorTexts[];

    /**
     * The /api/t/{author}/{id}/{partNumber}.json files.
     */
    authorTextParts: AuthorTextPart[];

    /**
     * The /api/t/{author}/{id}/{partNumber}.{audio}.audioTimings.json files.
     */
    authorTextPartAudioTimings: AuthorTextPartAudioTimings[];
}

/**
 * Generates the API output for the given authors.
 * Each author only needs its own data: contributions and translations are already listed on it.
 * @param authors The authors.
 * @param prefix The path prefix for the API links.
 */
export function generateAuthorTextsApi(
    authors: DatasetAuthor[],
    prefix: string = ''
): AuthorTextsApiOutput {
    const output: AuthorTextsApiOutput = {
        availableAuthors: [],
        authorTexts: [],
        authorTextParts: [],
        authorTextPartAudioTimings: [],
    };

    for (let author of authors) {
        const apiAuthor: Author = {
            id: author.id,
            name: author.name,
            numberOfTexts: author.texts.length,
            listOfTextsApiLink: authorTextsApiLink(author.id, prefix),
        };
        if (author.website !== undefined) apiAuthor.website = author.website;
        if (author.description !== undefined)
            apiAuthor.description = author.description;
        if (author.imageUrl !== undefined) apiAuthor.imageUrl = author.imageUrl;
        output.availableAuthors.push(apiAuthor);

        const authorTexts: ApiAuthorTexts = {
            author: apiAuthor,
            texts: [],
            contributions: author.contributions.map((c) => ({
                authorId: c.authorId,
                id: c.id,
                title: c.title,
                date: c.date,
                link: authorTextPartApiLink(c.authorId, c.id, 1, prefix),
            })),
        };
        output.authorTexts.push(authorTexts);

        for (let text of author.texts) {
            const info = getTextInfo(author.id, text, prefix);
            authorTexts.texts.push({
                ...info,
                parts: text.parts.map((p) => {
                    const summary: AuthorText['parts'][number] = {
                        number: p.number,
                        hasText: p.content !== null,
                        link: authorTextPartApiLink(
                            author.id,
                            text.id,
                            p.number,
                            prefix
                        ),
                    };
                    if (p.title !== undefined) {
                        summary.title = p.title;
                    }
                    return summary;
                }),
            });

            generatePartFiles(author.id, text, info, prefix, output);
        }
    }

    return output;
}

type AuthorText = ApiAuthorTexts['texts'][number];

function getTextInfo(
    authorId: string,
    text: DatasetAuthorText,
    prefix: string
): AuthorTextInfo {
    const authors: AuthorCredit[] = [];
    for (let part of text.parts) {
        for (let credit of part.authors) {
            if (!authors.some((a) => a.id === credit.id)) {
                authors.push({ ...credit });
            }
        }
    }

    const info: AuthorTextInfo = {
        authorId,
        id: text.id,
        title: text.title,
        language: text.language,
        additionalLanguages: [...text.additionalLanguages],
        textDirection: text.textDirection,
        date: text.date,
        location: text.location,
        authors,
        translationOf: text.translationOf
            ? {
                  authorId: text.translationOf.authorId,
                  id: text.translationOf.id,
                  link: authorTextPartApiLink(
                      text.translationOf.authorId,
                      text.translationOf.id,
                      1,
                      prefix
                  ),
              }
            : null,
        translations: text.translations.map((t) => ({
            authorId: t.authorId,
            id: t.id,
            title: t.title,
            language: t.language,
            link: authorTextPartApiLink(t.authorId, t.id, 1, prefix),
        })),
        licenseUrl: text.licenseUrl,
        numberOfParts: text.parts.length,
        firstPartApiLink: authorTextPartApiLink(authorId, text.id, 1, prefix),
        lastPartApiLink: authorTextPartApiLink(
            authorId,
            text.id,
            text.parts.length,
            prefix
        ),
    };
    if (text.description !== undefined) info.description = text.description;
    if (text.licenseNotes !== undefined) info.licenseNotes = text.licenseNotes;
    if (text.licenseNotice !== undefined)
        info.licenseNotice = text.licenseNotice;
    if (text.license !== undefined) info.license = text.license;
    return info;
}

function generatePartFiles(
    authorId: string,
    text: DatasetAuthorText,
    info: AuthorTextInfo,
    prefix: string,
    output: AuthorTextsApiOutput
) {
    const parts: AuthorTextPart[] = text.parts.map((part) => {
        const audioLinks: Record<string, string> = {};
        const audioInfo: Record<string, AuthorTextPartAudio> = {};
        for (let [audioId, { url, ...rest }] of Object.entries(part.audio)) {
            audioLinks[audioId] = url;
            audioInfo[audioId] = rest;
        }
        const timingsLinks: Record<string, string> = {};
        for (let audioId of Object.keys(part.timings)) {
            timingsLinks[audioId] = authorTextPartAudioTimingsApiLink(
                authorId,
                text.id,
                part.number,
                audioId,
                prefix
            );
        }

        const translationPartLinks: Record<string, string> = {};
        for (let t of text.translations) {
            translationPartLinks[`${t.authorId}/${t.id}`] =
                authorTextPartApiLink(t.authorId, t.id, part.number, prefix);
        }

        const apiPart: AuthorTextPart = {
            authorId,
            textId: text.id,
            number: part.number,
            text: info,
            authors: part.authors.map((a) => ({ ...a })),
            date: part.date,
            location: part.location,
            hasText: part.content !== null,
            content: part.content ?? [],
            thisPartLink: authorTextPartApiLink(
                authorId,
                text.id,
                part.number,
                prefix
            ),
            nextPartApiLink: null,
            previousPartApiLink: null,
            thisPartAudioLinks: audioLinks,
            thisPartAudioTimings: timingsLinks,
            thisPartAudio: audioInfo,
            nextPartAudioLinks: null,
            nextPartAudioTimings: null,
            previousPartAudioLinks: null,
            previousPartAudioTimings: null,
            translationOfPartLink: text.translationOf
                ? authorTextPartApiLink(
                      text.translationOf.authorId,
                      text.translationOf.id,
                      part.number,
                      prefix
                  )
                : null,
            translationPartLinks,
        };
        if (part.title !== undefined) {
            apiPart.title = part.title;
        }
        return apiPart;
    });

    for (let i = 0; i < parts.length; i++) {
        const current = parts[i];
        if (i > 0) {
            const previous = parts[i - 1];
            current.previousPartApiLink = previous.thisPartLink;
            current.previousPartAudioLinks = previous.thisPartAudioLinks;
            current.previousPartAudioTimings = previous.thisPartAudioTimings;
        }
        if (i < parts.length - 1) {
            const next = parts[i + 1];
            current.nextPartApiLink = next.thisPartLink;
            current.nextPartAudioLinks = next.thisPartAudioLinks;
            current.nextPartAudioTimings = next.thisPartAudioTimings;
        }
        output.authorTextParts.push(current);

        const part = text.parts[i];
        for (let [audioId, words] of Object.entries(part.timings)) {
            output.authorTextPartAudioTimings.push({
                authorId,
                textId: text.id,
                partNumber: part.number,
                audio: audioId,
                audioLink: part.audio[audioId].url,
                thisPartLink: current.thisPartLink,
                nextPartLink: current.nextPartApiLink,
                previousPartLink: current.previousPartApiLink,
                thisPartAudioTimingsLink: current.thisPartAudioTimings[audioId],
                words,
                blocks: getBlockStartTimes(current.content.length, words),
            });
        }
    }
}
