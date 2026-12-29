import type {
    ChapterData,
    ChapterFootnote,
} from '@helloao/tools/generation/common-types.js';
import type { DatasetTranslationBook } from '@helloao/tools/generation/dataset.js';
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
/** The details are only for texts of authors (see text-diff.ts). */
type TextType = Exclude<DifferenceType, 'audio' | 'details'>;
type Items = Record<TextType, Item[]>;

/** Finds what is different in each chapter of a book. */
export function diffChapters(
    before: DatasetTranslationBook,
    after: DatasetTranslationBook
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

type Chapter = DatasetTranslationBook['chapters'][number];
type Readers = Map<string, { text: string; content: string }>;

const chaptersOf = (book: DatasetTranslationBook) =>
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

function diffChapter(before: ChapterData, after: ChapterData): Difference[] {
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
        .sort((a, b) => (a.verse ?? Infinity) - (b.verse ?? Infinity) || 0);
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

function itemsOf({ content, footnotes }: ChapterData): Items {
    const items: Items = {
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
