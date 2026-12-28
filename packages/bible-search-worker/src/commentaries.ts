import { IndexBuilder, type BuiltIndex, type EntryReference } from './build.js';
import { getContentText, type ContentPart } from './content-text.js';
import type { Source } from './format.js';
import { splitPassages } from './passages.js';

/**
 * The parts of `/api/c/{commentary}/complete.json` that are indexed.
 */
export interface CompleteCommentary {
    commentary: Source;
    books: {
        id: string;
        name: string;
        introduction?: string;
        introductionSummary?: string;
        chapters: {
            chapter: {
                number: number;
                introduction?: string;
                content: { type: string; number?: number; content?: unknown }[];
            };
        }[];
    }[];
    profiles?: {
        id: string;
        subject: string;
        reference?: { book: string; chapter: number; verse: number } | null;
        content: ContentPart[];
    }[];
}

/**
 * The kind of commentary entry. It is stored in the `type` field of its documents.
 */
export type CommentaryEntryType =
    | 'verse'
    | 'chapter_introduction'
    | 'book_introduction'
    | 'profile';

/**
 * Builds one index of all the given commentaries, which should be in the same language.
 * They are loaded one at a time, because together they can take up gigabytes of memory.
 */
export async function buildCommentaryIndex(
    language: string,
    commentaries: AsyncIterable<CompleteCommentary>
): Promise<BuiltIndex> {
    const builder = new IndexBuilder(
        { kind: 'commentaries', id: language },
        32,
        language
    );
    for await (const input of commentaries) {
        addCommentary(builder, input);
    }
    return builder.finish();
}

function addCommentary(builder: IndexBuilder, input: CompleteCommentary): void {
    const { id, name, language, textDirection, licenseUrl } = input.commentary;
    builder.addSource({ id, name, language, textDirection, licenseUrl });

    const add = (
        type: CommentaryEntryType,
        reference: EntryReference,
        text: string | undefined,
        fields: Record<string, string> = {}
    ) => {
        const passages = splitPassages(text ?? '');
        if (passages.length > 0) {
            builder.addEntry(
                reference,
                passages.map((passage) => ({ text: passage, type, ...fields }))
            );
        }
    };

    for (const book of input.books) {
        add(
            'book_introduction',
            { book },
            [book.introductionSummary, book.introduction]
                .filter(Boolean)
                .join('\n\n')
        );
        for (const { chapter } of book.chapters) {
            add(
                'chapter_introduction',
                { book, chapter: chapter.number },
                chapter.introduction
            );
            for (const item of chapter.content) {
                if (item.type === 'verse') {
                    add(
                        'verse',
                        { book, chapter: chapter.number, verse: item.number },
                        getContentText(item.content as ContentPart[])
                    );
                }
            }
        }
    }

    for (const profile of input.profiles ?? []) {
        const { reference } = profile;
        const book = input.books.find((b) => b.id === reference?.book);
        add(
            'profile',
            book && reference
                ? { book, chapter: reference.chapter, verse: reference.verse }
                : {},
            getContentText(profile.content),
            { profile: profile.id, subject: profile.subject }
        );
    }
}
