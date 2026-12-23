/**
 * The format of the search index files. Every translation has these objects:
 *
 * - `v{FORMAT_VERSION}/{translation}/manifest.json` names the current build.
 * - `v{FORMAT_VERSION}/{translation}/{build}/core.bin` (gzip) holds the vocabulary and the verse
 *   references. It is loaded once and kept in memory.
 * - `.../postings.bin` holds the verses and positions of every term. Only the ranges of the
 *   searched terms are read.
 * - `.../verses.bin` holds the verse text in separately compressed chunks. Only the chunks of the
 *   returned verses are read.
 *
 * The build is a hash of the content, so those objects never change after they are uploaded.
 * All numbers are little-endian.
 */
export const FORMAT_VERSION = 1;

export const VERSES_PER_CHUNK = 128;

export interface Manifest {
    build: string;
    language: string;
    verses: number;
    terms: number;
}

export interface CoreHeader {
    translation: {
        id: string;
        name: string;
        language: string;
        textDirection: string;
    };
    books: { id: string; name: string }[];
    verseCount: number;
    termCount: number;
    chunkCount: number;
}

export interface Core extends CoreHeader {
    /** The UTF-8 bytes of every term, sorted by byte order. */
    termBytes: Uint8Array;
    /** Where each term starts in termBytes, plus the end of the last one. */
    termOffsets: Uint32Array;
    /** Where the postings of each term start in postings.bin, plus the end of the last one. */
    postingOffsets: Uint32Array;
    /** Where each chunk starts in verses.bin, plus the end of the last one. */
    chunkOffsets: Uint32Array;
    /** The index of the book in `books`, the chapter, verse, and number of tokens of each verse. */
    verseBooks: Uint16Array;
    verseChapters: Uint16Array;
    verseNumbers: Uint16Array;
    verseLengths: Uint16Array;
}

export type CoreArrays = Omit<Core, keyof CoreHeader>;

export function manifestKey(translation: string): string {
    return `v${FORMAT_VERSION}/${translation}/manifest.json`;
}

export function buildKey(
    translation: string,
    build: string,
    file: 'core.bin' | 'postings.bin' | 'verses.bin'
): string {
    return `v${FORMAT_VERSION}/${translation}/${build}/${file}`;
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
        arrays.chunkOffsets,
        arrays.verseBooks,
        arrays.verseChapters,
        arrays.verseNumbers,
        arrays.verseLengths,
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
    return {
        ...header,
        termOffsets: u32(header.termCount + 1),
        postingOffsets: u32(header.termCount + 1),
        chunkOffsets: u32(header.chunkCount + 1),
        verseBooks: u16(header.verseCount),
        verseChapters: u16(header.verseCount),
        verseNumbers: u16(header.verseCount),
        verseLengths: u16(header.verseCount),
        termBytes: new Uint8Array(buffer, offset),
    };
}

/**
 * Maps the index of a verse to the positions of a term in it, in ascending order.
 */
export type Postings = Map<number, number[]>;

/**
 * Appends the postings of a term: for each verse, the distance from the previous verse, the number
 * of positions, and the distance of each position from the previous one, as varints.
 */
export function encodePostings(postings: Postings, output: number[]): void {
    const write = (value: number) => {
        while (value > 0x7f) {
            output.push((value & 0x7f) | 0x80);
            value >>>= 7;
        }
        output.push(value);
    };
    let previousVerse = 0;
    for (const [verse, positions] of postings) {
        write(verse - previousVerse);
        write(positions.length);
        let previousPosition = 0;
        for (const position of positions) {
            write(position - previousPosition);
            previousPosition = position;
        }
        previousVerse = verse;
    }
}

/**
 * Reads the postings of one term from the given range, and adds them to the given map.
 */
export function decodePostings(
    bytes: Uint8Array,
    start: number,
    end: number,
    into: Postings
): void {
    let offset = start;
    const read = () => {
        let value = 0;
        let shift = 0;
        let byte: number;
        do {
            byte = bytes[offset++];
            value |= (byte & 0x7f) << shift;
            shift += 7;
        } while (byte & 0x80);
        return value;
    };
    let verse = 0;
    while (offset < end) {
        verse += read();
        const count = read();
        const positions: number[] = [];
        let position = 0;
        for (let i = 0; i < count; i++) {
            position += read();
            positions.push(position);
        }
        const existing = into.get(verse);
        into.set(
            verse,
            existing
                ? [...existing, ...positions].sort((a, b) => a - b)
                : positions
        );
    }
}
