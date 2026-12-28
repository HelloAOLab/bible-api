/**
 * The documents that have a term, and where. Typed arrays are used because a common term can have
 * hundreds of thousands of positions, and a Worker only has 128 MB of memory.
 */
export interface Postings {
    /** The documents that have the term, in ascending order. */
    documents: Uint32Array;
    /** Where the positions of each document start in `positions`, plus the end of the last one. */
    offsets: Uint32Array;
    /** The positions of the term, in ascending order for each document. */
    positions: Uint32Array;
}

/**
 * Encodes the postings of a term, one document at a time and in ascending order: the distance from
 * the previous document, the number of positions, and the distance of each position from the
 * previous one, as varints.
 */
export class PostingsWriter {
    /** The number of documents that were added. */
    count = 0;
    private bytes = new Uint8Array(16);
    private length = 0;
    private previousDocument = 0;

    add(document: number, positions: number[]): void {
        this.write(document - this.previousDocument);
        this.write(positions.length);
        let previous = 0;
        for (const position of positions) {
            this.write(position - previous);
            previous = position;
        }
        this.previousDocument = document;
        this.count++;
    }

    finish(): Uint8Array {
        return this.bytes.subarray(0, this.length);
    }

    private write(value: number): void {
        if (this.length + 5 > this.bytes.length) {
            const bytes = new Uint8Array(this.bytes.length * 2);
            bytes.set(this.bytes);
            this.bytes = bytes;
        }
        while (value > 0x7f) {
            this.bytes[this.length++] = (value & 0x7f) | 0x80;
            value >>>= 7;
        }
        this.bytes[this.length++] = value;
    }
}

/**
 * Reads the postings of one term.
 * @param count The number of documents that have the term.
 * @param only The documents to keep, in ascending order. The rest are skipped, so finding a common
 * term in a few documents takes little memory.
 */
export function decodePostings(
    bytes: Uint8Array,
    count: number,
    only?: Uint32Array
): Postings {
    let offset = 0;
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

    const documents: number[] = [];
    const offsets: number[] = [0];
    const positions: number[] = [];
    let document = 0;
    let next = 0;
    for (let i = 0; i < count; i++) {
        document += read();
        let remaining = read();
        if (only) {
            while (next < only.length && only[next] < document) {
                next++;
            }
            if (next === only.length) {
                break;
            }
            if (only[next] !== document) {
                // The last byte of every number is the only one without the high bit.
                while (remaining > 0) {
                    if (bytes[offset++] < 0x80) {
                        remaining--;
                    }
                }
                continue;
            }
        }
        documents.push(document);
        let position = 0;
        for (; remaining > 0; remaining--) {
            position += read();
            positions.push(position);
        }
        offsets.push(positions.length);
    }
    return {
        documents: Uint32Array.from(documents),
        offsets: Uint32Array.from(offsets),
        positions: Uint32Array.from(positions),
    };
}

/**
 * Combines the postings of multiple terms, as if they were the same term.
 */
export function mergePostings(all: Postings[]): Postings {
    if (all.length === 1) {
        return all[0];
    }
    // Sort document and position pairs as single numbers, which is much faster than objects.
    const SHIFT = 2 ** 20;
    const pairs = new Float64Array(
        all.reduce((total, p) => total + p.offsets[p.documents.length], 0)
    );
    let written = 0;
    for (const { documents, offsets, positions } of all) {
        documents.forEach((document, i) => {
            for (let j = offsets[i]; j < offsets[i + 1]; j++) {
                pairs[written++] = document * SHIFT + positions[j];
            }
        });
    }
    pairs.sort();

    const documents: number[] = [];
    const offsets: number[] = [];
    const positions = new Uint32Array(pairs.length);
    pairs.forEach((pair, i) => {
        const document = Math.floor(pair / SHIFT);
        if (documents.at(-1) !== document) {
            documents.push(document);
            offsets.push(i);
        }
        positions[i] = pair % SHIFT;
    });
    offsets.push(pairs.length);
    return {
        documents: Uint32Array.from(documents),
        offsets: Uint32Array.from(offsets),
        positions,
    };
}

/**
 * Finds the positions of the term in the document, or null if it doesn't have the term.
 */
export function getPositions(
    { documents, offsets, positions }: Postings,
    document: number
): Uint32Array | null {
    let low = 0;
    let high = documents.length;
    while (low < high) {
        const middle = (low + high) >>> 1;
        if (documents[middle] < document) {
            low = middle + 1;
        } else {
            high = middle;
        }
    }
    return documents[low] === document
        ? positions.subarray(offsets[low], offsets[low + 1])
        : null;
}
