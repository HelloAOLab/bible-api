import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import {
    VERSES_PER_CHUNK,
    buildKey,
    encodeCore,
    encodePostings,
    manifestKey,
    type Manifest,
    type Postings,
} from './format.js';
import { tokenize } from './tokenize.js';
import { getVerseText, type VerseContent } from './verse-text.js';

/**
 * The parts of `/api/{translation}/complete.json` that are indexed.
 */
export interface CompleteTranslation {
    translation: {
        id: string;
        name: string;
        language: string;
        textDirection: string;
    };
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

export interface IndexFile {
    key: string;
    data: Uint8Array;
}

/**
 * Builds the search index of a translation.
 * The manifest is last, so that uploading the files in order never publishes an incomplete build.
 */
export function buildIndex(input: CompleteTranslation): {
    manifest: Manifest;
    files: IndexFile[];
} {
    const { id, name, language, textDirection } = input.translation;
    const texts: string[] = [];
    const verseBooks: number[] = [];
    const verseChapters: number[] = [];
    const verseNumbers: number[] = [];
    const verseLengths: number[] = [];
    const index = new Map<string, Postings>();

    input.books.forEach((book, bookIndex) => {
        for (const { chapter } of book.chapters) {
            for (const item of chapter.content) {
                if (item.type !== 'verse') {
                    continue;
                }
                const text = getVerseText(item.content as VerseContent[]);
                if (!text) {
                    continue;
                }
                const verse = texts.length;
                const tokens = tokenize(text);
                texts.push(text);
                verseBooks.push(bookIndex);
                verseChapters.push(chapter.number);
                verseNumbers.push(item.number!);
                verseLengths.push(tokens.length);

                for (const { term, position } of tokens) {
                    let postings = index.get(term);
                    if (!postings) {
                        index.set(term, (postings = new Map()));
                    }
                    const positions = postings.get(verse);
                    if (positions) {
                        positions.push(position);
                    } else {
                        postings.set(verse, [position]);
                    }
                }
            }
        }
    });

    const terms = [...index]
        .map(([term, postings]) => ({ bytes: Buffer.from(term), postings }))
        .sort((a, b) => Buffer.compare(a.bytes, b.bytes));
    const termOffsets = [0];
    const postingOffsets = [0];
    const postingBytes: number[] = [];
    for (const { bytes, postings } of terms) {
        encodePostings(postings, postingBytes);
        termOffsets.push(termOffsets.at(-1)! + bytes.length);
        postingOffsets.push(postingBytes.length);
    }

    const chunks: Uint8Array[] = [];
    const chunkOffsets = [0];
    for (let i = 0; i < texts.length; i += VERSES_PER_CHUNK) {
        const chunk = gzipSync(
            JSON.stringify(texts.slice(i, i + VERSES_PER_CHUNK)),
            { level: 9 }
        );
        chunks.push(chunk);
        chunkOffsets.push(chunkOffsets.at(-1)! + chunk.length);
    }

    const core = gzipSync(
        encodeCore(
            {
                translation: { id, name, language, textDirection },
                books: input.books.map((b) => ({ id: b.id, name: b.name })),
                verseCount: texts.length,
                termCount: terms.length,
                chunkCount: chunks.length,
            },
            {
                termBytes: Buffer.concat(terms.map((t) => t.bytes)),
                termOffsets: Uint32Array.from(termOffsets),
                postingOffsets: Uint32Array.from(postingOffsets),
                chunkOffsets: Uint32Array.from(chunkOffsets),
                verseBooks: Uint16Array.from(verseBooks),
                verseChapters: Uint16Array.from(verseChapters),
                verseNumbers: Uint16Array.from(verseNumbers),
                verseLengths: Uint16Array.from(verseLengths),
            }
        ),
        { level: 9 }
    );
    const postings = Uint8Array.from(postingBytes);
    const verses = Buffer.concat(chunks);

    const build = createHash('sha256')
        .update(core)
        .update(postings)
        .update(verses)
        .digest('hex')
        .slice(0, 16);
    const manifest: Manifest = {
        build,
        language,
        verses: texts.length,
        terms: terms.length,
    };
    return {
        manifest,
        files: [
            { key: buildKey(id, build, 'core.bin'), data: core },
            { key: buildKey(id, build, 'postings.bin'), data: postings },
            { key: buildKey(id, build, 'verses.bin'), data: verses },
            {
                key: manifestKey(id),
                data: Buffer.from(JSON.stringify(manifest)),
            },
        ],
    };
}
