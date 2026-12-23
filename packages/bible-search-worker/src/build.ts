import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import {
    NONE,
    buildKey,
    encodeCore,
    manifestKey,
    stemTerm,
    type Collection,
    type Manifest,
    type Source,
    type StoredDocument,
} from './format.js';
import { PostingsWriter } from './postings.js';
import { getStemmer, type Stemmer } from './stem.js';
import { tokenize } from './tokenize.js';

export interface IndexFile {
    key: string;
    data: Uint8Array;
}

export interface BuiltIndex {
    manifest: Manifest;

    /**
     * The manifest is last, so that uploading the files in order never publishes an incomplete
     * build.
     */
    files: IndexFile[];
}

/**
 * Where an entry belongs in the Bible. The parts that don't apply are left out: an introduction
 * to a chapter has no verse, and an article can have no reference at all.
 */
export interface EntryReference {
    book?: { id: string; name: string };
    chapter?: number;
    verse?: number;
}

/**
 * Builds a search index out of any kind of text.
 */
export class IndexBuilder {
    private readonly sources: Source[] = [];
    private readonly books: { id: string; name: string }[] = [];
    private readonly postings = new Map<string, PostingsWriter>();
    private readonly chunks: Uint8Array[] = [];
    private chunk: StoredDocument[] = [];
    private entryCount = 0;
    private readonly stemmer: Stemmer | null;
    /** The stem of every word. */
    private readonly stems = new Map<string, string>();

    private readonly entries: number[] = [];
    private readonly sourceIndexes: number[] = [];
    private readonly bookIndexes: number[] = [];
    private readonly chapters: number[] = [];
    private readonly verses: number[] = [];
    private readonly lengths: number[] = [];

    /**
     * @param stemming The language to stem words in. Without it, or if the language isn't
     * supported, only exact words are found.
     */
    constructor(
        private readonly collection: Collection,
        private readonly documentsPerChunk: number,
        private readonly stemming?: string
    ) {
        this.stemmer = getStemmer(stemming);
    }

    /**
     * Starts a new source. The entries that are added after it belong to it.
     */
    addSource(source: Source): void {
        this.sources.push(source);
    }

    /**
     * Adds a piece of content that is returned as one result.
     * @param reference Where it belongs in the Bible.
     * @param documents The parts that are searched and ranked separately.
     */
    addEntry(reference: EntryReference, documents: StoredDocument[]): void {
        const { book, chapter = NONE, verse = NONE } = reference;
        let bookIndex = NONE;
        if (book) {
            bookIndex = this.books.findIndex((b) => b.id === book.id);
            if (bookIndex < 0) {
                bookIndex =
                    this.books.push({ id: book.id, name: book.name }) - 1;
            }
        }

        for (const document of documents) {
            const index = this.entries.length;
            const tokens = tokenize(document.text);
            if (tokens.length >= NONE) {
                throw new Error('The document is too long. Split it up first.');
            }
            this.entries.push(this.entryCount);
            this.sourceIndexes.push(this.sources.length - 1);
            this.bookIndexes.push(bookIndex);
            this.chapters.push(chapter);
            this.verses.push(verse);
            this.lengths.push(tokens.length);

            const terms = new Map<string, number[]>();
            const add = (term: string, position: number) => {
                const positions = terms.get(term);
                if (positions) {
                    positions.push(position);
                } else {
                    terms.set(term, [position]);
                }
            };
            for (const { term, position } of tokens) {
                add(term, position);
                if (this.stemmer) {
                    let stem = this.stems.get(term);
                    if (stem === undefined) {
                        this.stems.set(term, (stem = this.stemmer(term)));
                    }
                    add(stemTerm(stem), position);
                }
            }
            for (const [term, positions] of terms) {
                let writer = this.postings.get(term);
                if (!writer) {
                    this.postings.set(term, (writer = new PostingsWriter()));
                }
                writer.add(index, positions);
            }

            this.chunk.push(document);
            if (this.chunk.length === this.documentsPerChunk) {
                this.endChunk();
            }
        }
        this.entryCount++;
    }

    finish(): BuiltIndex {
        this.endChunk();
        this.removeRedundantStems();
        const terms = [...this.postings]
            .map(([term, writer]) => ({
                bytes: Buffer.from(term),
                postings: writer.finish(),
                count: writer.count,
            }))
            .sort((a, b) => Buffer.compare(a.bytes, b.bytes));
        const documentCount = this.entries.length;

        const core = gzipSync(
            encodeCore(
                {
                    collection: this.collection,
                    sources: this.sources,
                    books: this.books,
                    documentCount,
                    documentsPerChunk: this.documentsPerChunk,
                    averageLength:
                        this.lengths.reduce((a, b) => a + b, 0) /
                        (documentCount || 1),
                    stemming: this.stemmer ? this.stemming : undefined,
                    termCount: terms.length,
                    chunkCount: this.chunks.length,
                },
                {
                    termOffsets: getOffsets(terms.map((t) => t.bytes)),
                    postingOffsets: getOffsets(terms.map((t) => t.postings)),
                    termDocuments: Uint32Array.from(terms, (t) => t.count),
                    chunkOffsets: getOffsets(this.chunks),
                    entries: Uint32Array.from(this.entries),
                    sourceIndexes: Uint16Array.from(this.sourceIndexes),
                    bookIndexes: Uint16Array.from(this.bookIndexes),
                    chapters: Uint16Array.from(this.chapters),
                    verses: Uint16Array.from(this.verses),
                    lengths: Uint16Array.from(this.lengths),
                    termBytes: Buffer.concat(terms.map((t) => t.bytes)),
                }
            ),
            { level: 9 }
        );
        const postings = Buffer.concat(terms.map((t) => t.postings));
        const documents = Buffer.concat(this.chunks);

        const build = createHash('sha256')
            .update(core)
            .update(postings)
            .update(documents)
            .digest('hex')
            .slice(0, 16);
        const manifest: Manifest = {
            build,
            documents: documentCount,
            terms: terms.length,
        };
        const key = this.collection;
        return {
            manifest,
            files: [
                { key: buildKey(key, build, 'core.bin'), data: core },
                { key: buildKey(key, build, 'postings.bin'), data: postings },
                { key: buildKey(key, build, 'documents.bin'), data: documents },
                {
                    key: manifestKey(key),
                    data: Buffer.from(JSON.stringify(manifest)),
                },
            ],
        };
    }

    /**
     * Removes the stems that only stand for themselves, because the word itself has the same
     * postings.
     */
    private removeRedundantStems(): void {
        const words = new Map<string, number>();
        for (const stem of this.stems.values()) {
            words.set(stem, (words.get(stem) ?? 0) + 1);
        }
        for (const [stem, count] of words) {
            if (count === 1 && this.stems.get(stem) === stem) {
                this.postings.delete(stemTerm(stem));
            }
        }
    }

    private endChunk(): void {
        if (this.chunk.length > 0) {
            this.chunks.push(
                gzipSync(JSON.stringify(this.chunk), { level: 9 })
            );
            this.chunk = [];
        }
    }
}

/**
 * Where each part starts once they are concatenated, plus the end of the last one.
 */
function getOffsets(parts: Uint8Array[]): Uint32Array {
    const offsets = new Uint32Array(parts.length + 1);
    parts.forEach((part, i) => {
        offsets[i + 1] = offsets[i] + part.length;
    });
    return offsets;
}
