import {
    VERSES_PER_CHUNK,
    buildKey,
    decodePostings,
    type Core,
    type Postings,
} from './format.js';
import { findHighlights, type Clause, type QueryTerm } from './query.js';

/**
 * Where the index files are read from. R2 in the Worker, and memory in the tests.
 */
export interface IndexStorage {
    get(key: string): Promise<ArrayBuffer | null>;
    getRange(key: string, offset: number, length: number): Promise<ArrayBuffer>;
}

export interface SearchOptions {
    clauses: Clause[];
    /** The index of the book in `core.books` to search, or undefined for all books. */
    book?: number;
    limit: number;
    offset: number;
}

export interface SearchResult {
    book: string;
    bookName: string;
    chapter: number;
    verse: number;
    text: string;
    /** The ranges of `text` that match, in UTF-16 code units. */
    highlights: [start: number, end: number][];
    score: number;
}

export async function gunzip(data: ArrayBuffer): Promise<ArrayBuffer> {
    const stream = new Blob([data])
        .stream()
        .pipeThrough(new DecompressionStream('gzip'));
    return await new Response(stream).arrayBuffer();
}

/**
 * Finds the first term that doesn't sort before the given bytes.
 * When `afterPrefix` is set, terms that start with the bytes sort before them.
 */
function findTerm(core: Core, bytes: Uint8Array, afterPrefix: boolean): number {
    let low = 0;
    let high = core.termCount;
    while (low < high) {
        const middle = (low + high) >>> 1;
        const start = core.termOffsets[middle];
        const length = core.termOffsets[middle + 1] - start;
        let difference = 0;
        for (let i = 0; i < bytes.length && difference === 0; i++) {
            difference = i < length ? core.termBytes[start + i] - bytes[i] : -1;
        }
        if (difference < 0 || (difference === 0 && afterPrefix)) {
            low = middle + 1;
        } else {
            high = middle;
        }
    }
    return low;
}

/**
 * Finds the range of terms that match the query term. Terms are sorted, so it is contiguous.
 */
function findTermRange(core: Core, { term, prefix }: QueryTerm) {
    const bytes = new TextEncoder().encode(term);
    const first = findTerm(core, bytes, false);
    if (prefix) {
        return { first, end: findTerm(core, bytes, true) };
    }
    const isMatch =
        first < core.termCount &&
        core.termOffsets[first + 1] - core.termOffsets[first] ===
            bytes.length &&
        bytes.every(
            (b, i) => core.termBytes[core.termOffsets[first] + i] === b
        );
    return { first, end: isMatch ? first + 1 : first };
}

/**
 * Finds the positions in a verse where the clause starts.
 */
function findClause(
    clause: Clause,
    postings: Postings[],
    verse: number
): number[] {
    const [first, ...rest] = postings.map((p) => p.get(verse));
    if (!first || rest.some((p) => !p)) {
        return [];
    }
    if (rest.length === 0) {
        return first;
    }
    const base = clause.terms[0].offset;
    return first.filter((position) =>
        rest.every((positions, i) =>
            positions!.includes(position - base + clause.terms[i + 1].offset)
        )
    );
}

// The usual parameters of the BM25 ranking function.
const K1 = 1.2;
const B = 0.75;

/**
 * How much the score is multiplied by when the clauses appear next to each other, in order.
 */
const EXACT_ORDER_BOOST = 2;

export async function search(
    storage: IndexStorage,
    core: Core,
    build: string,
    { clauses, book, limit, offset }: SearchOptions
): Promise<{ total: number; results: SearchResult[] }> {
    const { id } = core.translation;

    const ranges = new Map<string, { first: number; end: number }>();
    const keyOf = (t: QueryTerm) => (t.prefix ? `${t.term}*` : t.term);
    for (const term of clauses.flatMap((c) => c.terms)) {
        const range = findTermRange(core, term);
        if (range.first === range.end) {
            // Every term has to match, so there is nothing to read.
            return { total: 0, results: [] };
        }
        ranges.set(keyOf(term), range);
    }

    const postings = new Map<string, Postings>();
    await Promise.all(
        [...ranges].map(async ([key, { first, end }]) => {
            const start = core.postingOffsets[first];
            const bytes = new Uint8Array(
                await storage.getRange(
                    buildKey(id, build, 'postings.bin'),
                    start,
                    core.postingOffsets[end] - start
                )
            );
            const decoded: Postings = new Map();
            for (let term = first; term < end; term++) {
                decodePostings(
                    bytes,
                    core.postingOffsets[term] - start,
                    core.postingOffsets[term + 1] - start,
                    decoded
                );
            }
            postings.set(key, decoded);
        })
    );

    const clausePostings = clauses.map((clause) =>
        clause.terms.map((term) => postings.get(keyOf(term))!)
    );
    const rarest = clausePostings
        .flat()
        .reduce((a, b) => (b.size < a.size ? b : a));

    const candidates: { verse: number; starts: number[][] }[] = [];
    for (const verse of rarest.keys()) {
        if (book !== undefined && core.verseBooks[verse] !== book) {
            continue;
        }
        const starts: number[][] = [];
        for (let i = 0; i < clauses.length; i++) {
            const found = findClause(clauses[i], clausePostings[i], verse);
            if (found.length === 0) {
                break;
            }
            starts.push(found);
        }
        if (starts.length === clauses.length) {
            candidates.push({ verse, starts });
        }
    }
    // The number of verses with the rarest term of a clause approximates how common the clause is.
    const clauseCounts = clausePostings.map((terms) =>
        Math.min(...terms.map((p) => p.size))
    );

    const averageLength =
        core.verseLengths.reduce((a, b) => a + b, 0) / core.verseCount;
    const scored = candidates.map(({ verse, starts }) => {
        const lengthFactor =
            1 - B + (B * core.verseLengths[verse]) / averageLength;
        let score = 0;
        starts.forEach((found, i) => {
            const idf = Math.log(
                1 +
                    (core.verseCount - clauseCounts[i] + 0.5) /
                        (clauseCounts[i] + 0.5)
            );
            score +=
                (idf * found.length * (K1 + 1)) /
                (found.length + K1 * lengthFactor);
        });
        if (clauses.length > 1) {
            const inOrder = starts[0].some((position) => {
                let next = position;
                return starts.every((found, i) => {
                    const isNext = found.includes(next);
                    next += clauses[i].span;
                    return isNext;
                });
            });
            if (inOrder) {
                score *= EXACT_ORDER_BOOST;
            }
        }
        return { verse, score };
    });
    scored.sort((a, b) => b.score - a.score || a.verse - b.verse);

    const page = scored.slice(offset, offset + limit);
    const chunks = new Map<number, string[]>();
    await Promise.all(
        [
            ...new Set(page.map((r) => Math.floor(r.verse / VERSES_PER_CHUNK))),
        ].map(async (chunk) => {
            const start = core.chunkOffsets[chunk];
            const data = await storage.getRange(
                buildKey(id, build, 'verses.bin'),
                start,
                core.chunkOffsets[chunk + 1] - start
            );
            chunks.set(
                chunk,
                JSON.parse(new TextDecoder().decode(await gunzip(data)))
            );
        })
    );

    return {
        total: scored.length,
        results: page.map(({ verse, score }) => {
            const { id: bookId, name } = core.books[core.verseBooks[verse]];
            const text = chunks.get(Math.floor(verse / VERSES_PER_CHUNK))![
                verse % VERSES_PER_CHUNK
            ];
            return {
                book: bookId,
                bookName: name,
                chapter: core.verseChapters[verse],
                verse: core.verseNumbers[verse],
                text,
                highlights: findHighlights(text, clauses),
                score: Math.round(score * 1000) / 1000,
            };
        }),
    };
}
