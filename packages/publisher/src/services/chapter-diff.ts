import type {
    ChapterData,
    ChapterFootnote,
} from '@helloao/tools/generation/common-types.js';
import type {
    DatasetCommentaryBook,
    DatasetDatasetBook,
} from '@helloao/tools/generation/dataset.js';
import { simplifyVerseContent } from '@helloao/tools/generation/simple.js';
import type { z } from 'zod';
import type { BookDiffSchema } from '../api-schemas.js';

export type ChapterDiff = z.infer<typeof BookDiffSchema>['chapters'][number];
type Difference = ChapterDiff['differences'][number];
type DifferenceType = Difference['type'];

/** Something in a chapter that can be different, as people read it. */
interface Item {
    /** The verse that it's in, or in front of. Null after the last verse. */
    verse: number | null;
    text: string;
    /** What isn't in the text, such as which words are poetry. */
    format: string;
}
/** Both translations and commentaries can be compared like this. */
export interface ComparableBook {
    id: string;
    chapters: {
        chapter: ChapterData & { introduction?: string | undefined };
        thisChapterAudioLinks: Record<string, string>;
        thisChapterAudioTimings: Record<string, number[]>;
    }[];
}

/** The details are only for texts of authors (see text-diff.ts). */
type TextType = Exclude<DifferenceType, 'audio' | 'details'>;
type Items = Record<TextType, Item[]>;

/** Finds what is different in each chapter of a book. */
export function diffChapters(
    before: ComparableBook,
    after: ComparableBook
): ChapterDiff[] {
    const old = chaptersOf(before);
    const current = chaptersOf(after);
    const numbers = [...new Set([...old.keys(), ...current.keys()])].sort(
        (a, b) => a - b
    );
    return numbers.flatMap((number): ChapterDiff[] => {
        const [a, aAudio] = old.get(number) ?? [];
        const [b, bAudio] = current.get(number) ?? [];
        if (!a || !b) {
            return [
                { number, change: b ? 'added' : 'removed', differences: [] },
            ];
        }
        const differences = [
            ...(JSON.stringify(a) === JSON.stringify(b)
                ? []
                : diffChapter(a, b)),
            ...diffAudio(aAudio, bAudio),
        ];
        return differences.length === 0
            ? []
            : [{ number, change: 'changed', differences }];
    });
}

type Chapter = ComparableBook['chapters'][number];
type Readers = Map<string, { text: string; content: string }>;

const chaptersOf = (book: ComparableBook) =>
    new Map(
        book.chapters.map((c) => [
            c.chapter.number,
            [c.chapter, readersOf(c)] as const,
        ])
    );

/** Describes the audio of a chapter, such as "hays (audio, timings)". */
export function readersOf({
    thisChapterAudioLinks: links,
    thisChapterAudioTimings: timings,
}: Chapter): Readers {
    return new Map(
        [...new Set([...Object.keys(links), ...Object.keys(timings)])]
            .sort()
            .map((reader) => {
                const parts = [
                    links[reader] && 'audio',
                    timings[reader] && 'timings',
                ].filter(Boolean);
                return [
                    reader,
                    {
                        text: `${reader} (${parts.join(', ')})`,
                        content: JSON.stringify([
                            links[reader],
                            timings[reader],
                        ]),
                    },
                ];
            })
    );
}

function diffAudio(
    before: Readers = new Map(),
    after: Readers = new Map()
): Difference[] {
    return [...new Set([...before.keys(), ...after.keys()])].flatMap(
        (reader): Difference[] => {
            const a = before.get(reader);
            const b = after.get(reader);
            return a?.content === b?.content
                ? []
                : [
                      {
                          type: 'audio',
                          verse: null,
                          change: a && b ? 'changed' : b ? 'added' : 'removed',
                          before: a?.text ?? null,
                          after: b?.text ?? null,
                      },
                  ];
        }
    );
}

const isReformattedText = ({ type, after }: Difference) =>
    type === 'formatting' && after !== null;

function diffChapter(
    before: Chapter['chapter'],
    after: Chapter['chapter']
): Difference[] {
    const old = itemsOf(before);
    const current = itemsOf(after);
    const all = (Object.keys(current) as TextType[]).flatMap((type) =>
        diffItems(type, old[type], current[type])
    );
    // One entry says enough about a verse, so the paragraph in front of it doesn't need its own.
    const shown = new Set(
        all
            .filter((d) => d.type === 'verse' || isReformattedText(d))
            .map((d) => d.verse)
    );
    const differences = all
        .filter(
            (d) =>
                d.type !== 'formatting' ||
                isReformattedText(d) ||
                !shown.has(d.verse)
        )
        .sort((a, b) => placeOf(a) - placeOf(b) || 0);
    return differences.length > 0
        ? differences
        : // Such as a footnote that is at another word of the same verse.
          [
              {
                  type: 'formatting',
                  verse: null,
                  change: 'changed',
                  before: null,
                  after: null,
              },
          ];
}

/** What a verse is, apart from its footnotes and headings, which are compared on their own. */
export function describeVerse(
    content: Extract<
        ChapterData['content'][number],
        { type: 'verse' }
    >['content']
): Pick<Item, 'text' | 'format'> {
    const { text, wordsOfJesus, poem, paragraphs } =
        simplifyVerseContent(content);
    return { text, format: JSON.stringify([wordsOfJesus, poem, paragraphs]) };
}

/** Introductions come first, and what isn't in front of a verse comes last. */
const placeOf = ({ type, verse }: Difference) =>
    type === 'introduction' ? 0 : (verse ?? Infinity);

function itemsOf({
    content,
    footnotes,
    introduction,
}: Chapter['chapter']): Items {
    const items: Items = {
        introduction: introduction
            ? [{ verse: null, text: introduction, format: '' }]
            : [],
        subtitle: [],
        heading: [],
        verse: [],
        formatting: [],
        footnote: [],
    };
    const notes = new Map(footnotes.map((note) => [note.noteId, note]));
    const addNote = (verse: number | null, note: ChapterFootnote) => {
        items.footnote.push({
            verse,
            text: note.text,
            format: note.caller ?? '',
        });
        notes.delete(note.noteId);
    };
    // Headings and line breaks belong to the verse that comes after them.
    let verse: number | null = null;
    for (const part of content.toReversed()) {
        switch (part.type) {
            case 'verse': {
                verse = part.number;
                items.verse.push({ verse, ...describeVerse(part.content) });
                const inside = simplifyVerseContent(part.content, notes);
                for (const { text } of inside.headings.toReversed()) {
                    items.heading.push({ verse, text, format: 'inside' });
                }
                for (const { noteId } of inside.footnotes.toReversed()) {
                    const note = notes.get(noteId);
                    if (note) {
                        addNote(verse, note);
                    }
                }
                break;
            }
            case 'heading':
                items.heading.push({
                    verse,
                    text: part.content.join(' '),
                    format: '',
                });
                break;
            case 'hebrew_subtitle':
                items.subtitle.push({
                    verse,
                    ...describeVerse(part.content),
                });
                break;
            case 'line_break':
                items.formatting.push({
                    verse,
                    text: '',
                    format: part.paragraph ?? '',
                });
                break;
        }
    }
    for (const list of Object.values(items)) {
        list.reverse();
    }
    // The ones that aren't in the text of a verse, such as in a subtitle.
    for (const note of notes.values()) {
        addNote(note.reference?.verse ?? null, note);
    }
    return items;
}

function diffItems(
    type: TextType,
    before: Item[],
    after: Item[]
): Difference[] {
    // Items of the same verse are paired in order, after the ones that are the same are left out.
    const [old, current] = withoutCommon(before, after);
    const byVerse = Map.groupBy(old, (i) => i.verse);
    const differences: Difference[] = [];
    const add = (a: Item | undefined, b: Item | undefined) => {
        const verse = (b ?? a)?.verse ?? null;
        if (type === 'formatting' || (a && b && a.text === b.text)) {
            // The text is there once, to say what it's about.
            const text = b?.text || null;
            differences.push({
                type: 'formatting',
                verse,
                change: 'changed',
                before: text,
                after: text,
            });
        } else {
            differences.push({
                type,
                verse,
                change: a && b ? 'changed' : b ? 'added' : 'removed',
                before: a?.text ?? null,
                after: b?.text ?? null,
            });
        }
    };
    for (const item of current) {
        add(byVerse.get(item.verse)?.shift(), item);
    }
    for (const item of [...byVerse.values()].flat()) {
        add(item, undefined);
    }
    return type === 'formatting'
        ? differences.filter(
              (d, i) => differences.findIndex((e) => e.verse === d.verse) === i
          )
        : differences;
}

function withoutCommon(before: Item[], after: Item[]): [Item[], Item[]] {
    const keyOf = (item: Item) =>
        JSON.stringify([item.verse, item.text, item.format]);
    const remove = (items: Item[], others: Item[]) => {
        const left = new Map<string, number>();
        for (const key of others.map(keyOf)) {
            left.set(key, (left.get(key) ?? 0) + 1);
        }
        return items.filter((item) => {
            const n = left.get(keyOf(item)) ?? 0;
            left.set(keyOf(item), n - 1);
            return n <= 0;
        });
    };
    return [remove(before, after), remove(after, before)];
}

const MAX_LENGTH = 2000;
/** How much of what is the same is left around a change. */
const CONTEXT = 200;

/**
 * Leaves only what is around a change. The notes on one verse can be longer than a whole book of the Bible, so nobody
 * would find a changed word in them.
 */
export function shorten(before: string, after: string): [string, string] {
    if (Math.max(before.length, after.length) <= MAX_LENGTH) {
        return [before, after];
    }
    const length = Math.min(before.length, after.length);
    let start = 0;
    while (start < length && before[start] === after[start]) {
        start++;
    }
    let end = 0;
    while (end < length - start && before.at(-1 - end) === after.at(-1 - end)) {
        end++;
    }
    const from = Math.max(0, start - CONTEXT);
    const cut = (text: string) => {
        const to = Math.min(
            text.length - Math.max(0, end - CONTEXT),
            from + MAX_LENGTH
        );
        return `${from > 0 ? '…' : ''}${text.slice(from, to)}${to < text.length ? '…' : ''}`;
    };
    return [cut(before), cut(after)];
}

/** Makes a book of a commentary comparable. */
export const toComparable = ({
    id,
    chapters,
}: DatasetCommentaryBook): ComparableBook => ({
    id,
    chapters: chapters.map(
        ({
            chapter,
            thisChapterAudioLinks = {},
            thisChapterAudioTimings = {},
        }) => ({
            chapter: { ...chapter, footnotes: [] },
            thisChapterAudioLinks,
            thisChapterAudioTimings,
        })
    ),
});

/** Compares two versions of a book of a commentary. */
export const diffCommentaryChapters = (
    before: DatasetCommentaryBook,
    after: DatasetCommentaryBook
): ChapterDiff[] =>
    shortenDifferences(diffChapters(toComparable(before), toComparable(after)));

const shortenDifferences = (chapters: ChapterDiff[]): ChapterDiff[] =>
    chapters.map((chapter) => ({
        ...chapter,
        differences: chapter.differences.map((difference) => {
            const [a, b] = shorten(
                difference.before ?? '',
                difference.after ?? ''
            );
            return {
                ...difference,
                before: difference.before === null ? null : a,
                after: difference.after === null ? null : b,
            };
        }),
    }));

type DatasetVerse =
    DatasetDatasetBook['chapters'][number]['chapter']['content'][number];

/** Makes a book of a dataset comparable. Every value is in the text, so that people see what is different. */
export function toComparableDataset({
    id,
    chapters,
}: DatasetDatasetBook): ComparableBook {
    return {
        id,
        chapters: chapters.map(({ chapter: { number, content } }) => {
            // More than one passage can start at a verse.
            const verses = Map.groupBy(content, (v) => v.verse);
            return {
                chapter: {
                    number,
                    content: [...verses].map(([verse, own]) => ({
                        type: 'verse' as const,
                        number: verse,
                        content: [own.map(describeDatasetVerse).join('; ')],
                    })),
                    footnotes: [],
                },
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
            };
        }),
    };
}

function describeDatasetVerse(verse: DatasetVerse): string {
    if ('references' in verse) {
        return verse.references.map(describeReference).join(', ');
    }
    if ('words' in verse) {
        return verse.words
            .map(({ text, ...details }) =>
                [text, `(${describeValues(details)})`].join(' ')
            )
            .join(', ');
    }
    const { categories, verse: number, ...details } = verse;
    return [categories.join(', '), describeValues(details)]
        .filter(Boolean)
        .join(' ');
}

const describeValues = (values: object) =>
    Object.entries(values)
        .filter(([, value]) => value !== null)
        .map(([key, value]) => `${key}: ${String(value)}`)
        .join(', ');

/** Such as "GEN 1:1-3 (score: 5)". */
function describeReference({
    book,
    chapter,
    verse,
    endChapter,
    endVerse,
    ...details
}: Extract<DatasetVerse, { references: unknown }>['references'][number]) {
    const end = [endChapter, endVerse].filter((n) => n !== undefined).join(':');
    return `${book} ${chapter}:${verse}${end ? `-${end}` : ''} (${describeValues(details)})`;
}

/** Compares two versions of a book of a dataset. */
export const diffDatasetChapters = (
    before: DatasetDatasetBook,
    after: DatasetDatasetBook
): ChapterDiff[] =>
    shortenDifferences(
        diffChapters(toComparableDataset(before), toComparableDataset(after))
    );
