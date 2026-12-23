/**
 * The format of the search index files. An index holds documents, which are pieces of text with
 * an optional Bible reference: the verses of a translation, or the passages of commentaries.
 * Every collection of documents has these objects:
 *
 * - `v{FORMAT_VERSION}/{kind}/{id}/manifest.json` names the current build.
 * - `v{FORMAT_VERSION}/{kind}/{id}/{build}/core.bin` (gzip) holds the vocabulary and the columns
 *   that documents are filtered and ranked by. It is loaded once and kept in memory.
 * - `.../postings.bin` holds the documents and positions of every term. Only the ranges of the
 *   searched terms are read.
 * - `.../documents.bin` holds the documents in separately compressed chunks. Only the chunks of
 *   the returned documents are read.
 *
 * The build is a hash of the content, so those objects never change after they are uploaded.
 * All numbers are little-endian.
 */
export const FORMAT_VERSION = 3;

/**
 * The value of a column for documents that don't have one, like the verse of an introduction.
 */
export const NONE = 0xffff;

export interface Collection {
    kind: 'translations' | 'commentaries';

    /**
     * The ID of the translation, or the language of the commentaries.
     */
    id: string;
}

export interface Manifest {
    build: string;
    documents: number;
    terms: number;
}

/**
 * What a document comes from: a translation or a commentary.
 */
export interface Source {
    id: string;
    name: string;
    language: string;
    textDirection: string;
    licenseUrl?: string;
}

/**
 * What is stored for a document, besides its reference. Fields other than the text are returned
 * with the results, but aren't searched.
 */
export interface StoredDocument {
    text: string;
    [field: string]: unknown;
}

export interface CoreHeader {
    collection: Collection;
    sources: Source[];
    books: { id: string; name: string }[];
    documentCount: number;
    documentsPerChunk: number;
    averageLength: number;

    /**
     * The language that the words were stemmed in, if they were (see stem.ts).
     */
    stemming?: string;
    termCount: number;
    chunkCount: number;
}

export interface CoreArrays {
    /** Where each term starts in termBytes, plus the end of the last one. */
    termOffsets: Uint32Array;
    /** Where the postings of each term start in postings.bin, plus the end of the last one. */
    postingOffsets: Uint32Array;
    /** The number of documents that have each term. */
    termDocuments: Uint32Array;
    /** Where each chunk starts in documents.bin, plus the end of the last one. */
    chunkOffsets: Uint32Array;
    /** The entry that each document is part of. Only the best document of an entry is returned. */
    entries: Uint32Array;
    /** The index of each document's source and book, its chapter and verse, and its token count. */
    sourceIndexes: Uint16Array;
    bookIndexes: Uint16Array;
    chapters: Uint16Array;
    verses: Uint16Array;
    lengths: Uint16Array;
    /** The UTF-8 bytes of every term, sorted by byte order. */
    termBytes: Uint8Array;
}

export type Core = CoreHeader & CoreArrays;

/**
 * The term that combines all the words with the given stem. It starts with a character that can't
 * be in a word, so it is never confused with one.
 */
export function stemTerm(stem: string): string {
    return `\u0001${stem}`;
}

export type IndexFileName = 'core.bin' | 'postings.bin' | 'documents.bin';

function collectionKey({ kind, id }: Collection): string {
    return `v${FORMAT_VERSION}/${kind}/${id}`;
}

export function manifestKey(collection: Collection): string {
    return `${collectionKey(collection)}/manifest.json`;
}

export function buildKey(
    collection: Collection,
    build: string,
    file: IndexFileName
): string {
    return `${collectionKey(collection)}/${build}/${file}`;
}

export function encodeCore(header: CoreHeader, arrays: CoreArrays): Uint8Array {
    // Pad the header so the arrays after it are aligned.
    const json = new TextEncoder().encode(JSON.stringify(header));
    const padded = new Uint8Array(Math.ceil(json.length / 4) * 4).fill(0x20);
    padded.set(json);

    const parts: ArrayBufferView[] = [
        new Uint32Array([padded.length]),
        padded,
        arrays.termOffsets,
        arrays.postingOffsets,
        arrays.termDocuments,
        arrays.chunkOffsets,
        arrays.entries,
        arrays.sourceIndexes,
        arrays.bookIndexes,
        arrays.chapters,
        arrays.verses,
        arrays.lengths,
        arrays.termBytes,
    ];
    const output = new Uint8Array(
        parts.reduce((total, part) => total + part.byteLength, 0)
    );
    let offset = 0;
    for (const part of parts) {
        output.set(
            new Uint8Array(part.buffer, part.byteOffset, part.byteLength),
            offset
        );
        offset += part.byteLength;
    }
    return output;
}

/**
 * Reads core.bin. The arrays are views of the buffer, so nothing is copied or parsed per term.
 */
export function decodeCore(buffer: ArrayBuffer): Core {
    const headerLength = new Uint32Array(buffer, 0, 1)[0];
    const header: CoreHeader = JSON.parse(
        new TextDecoder().decode(new Uint8Array(buffer, 4, headerLength))
    );
    let offset = 4 + headerLength;
    const u32 = (length: number) => {
        const array = new Uint32Array(buffer, offset, length);
        offset += array.byteLength;
        return array;
    };
    const u16 = (length: number) => {
        const array = new Uint16Array(buffer, offset, length);
        offset += array.byteLength;
        return array;
    };
    // The properties are read in the order that encodeCore() writes them.
    return {
        ...header,
        termOffsets: u32(header.termCount + 1),
        postingOffsets: u32(header.termCount + 1),
        termDocuments: u32(header.termCount),
        chunkOffsets: u32(header.chunkCount + 1),
        entries: u32(header.documentCount),
        sourceIndexes: u16(header.documentCount),
        bookIndexes: u16(header.documentCount),
        chapters: u16(header.documentCount),
        verses: u16(header.documentCount),
        lengths: u16(header.documentCount),
        termBytes: new Uint8Array(buffer, offset),
    };
}
