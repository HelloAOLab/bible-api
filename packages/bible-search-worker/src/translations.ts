import { IndexBuilder, type BuiltIndex } from './build.js';
import { getContentText, type ContentPart } from './content-text.js';
import type { Source } from './format.js';

/**
 * The parts of `/api/{translation}/complete.json` that are indexed.
 */
export interface CompleteTranslation {
    translation: Source;
    books: {
        id: string;
        name: string;
        chapters: {
            chapter: {
                number: number;
                content: { type: string; number?: number; content?: unknown }[];
            };
        }[];
    }[];
}

/**
 * Builds the index of a translation. Every verse is a document.
 */
export function buildTranslationIndex(input: CompleteTranslation): BuiltIndex {
    const { id, name, language, textDirection, licenseUrl } = input.translation;
    const builder = new IndexBuilder(
        { kind: 'translations', id },
        128,
        language
    );
    builder.addSource({ id, name, language, textDirection, licenseUrl });
    for (const book of input.books) {
        for (const { chapter } of book.chapters) {
            for (const item of chapter.content) {
                if (item.type !== 'verse') {
                    continue;
                }
                const text = getContentText(item.content as ContentPart[]);
                if (text) {
                    builder.addEntry(
                        { book, chapter: chapter.number, verse: item.number },
                        [{ text }]
                    );
                }
            }
        }
    }
    return builder.finish();
}
