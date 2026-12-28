import {
    NONE,
    buildKey,
    stemTerm,
    type Core,
    type Source,
    type StoredDocument,
} from './format.js';
import {
    decodePostings,
    getPositions,
    mergePostings,
    type Postings,
} from './postings.js';
import {
    findHighlights,
    stemClauses,
    type Clause,
    type QueryTerm,
} from './query.js';
import { getStemmer, type Stemmer } from './stem.js';

/**
 * Where the index files are read from. R2 in the Worker, and memory in the tests.
 */
export interface IndexStorage {
    get(key: string): Promise<ArrayBuffer | null>;
    getRange(key: string, offset: number, length: number): Promise<ArrayBuffer>;
}

export interface SearchOptions {
    clauses: Clause[];
    /** The indexes of the sources to search, or undefined for all of them. */
    sources?: Set<number>;
    /** The index of the book to search, or undefined for all books. */
    book?: number;
    chapter?: number;
    limit: number;
    offset: number;
    maxPostingsBytes?: number;
}

export interface SearchResult {
    source: Source;
    book?: { id: string; name: string };
    chapter?: number;
    verse?: number;
    document: StoredDocument;
    /** The ranges of the document's text that match, in UTF-16 code units. */
    highlights: [start: number, end: number][];
    score: number;
}

export interface SearchResults {
    /** The number of entries that match. */
    total: number;
    /** The words that were left out of the search because they are too common. */
    ignored: string[];
    results: SearchResult[];
}

/**
 * The query matches so much of the index that searching for it would take too long.
 */
export class QueryTooBroadError extends Error {}

// The usual parameters of the BM25 ranking function.
const K1 = 1.2;
const B = 0.75;

/**
 * How much the score is multiplied by when the clauses appear next to each other, in order.
 */
const EXACT_ORDER_BOOST = 2;

/**
 * How much the score of a word or phrase is multiplied by when it appears exactly as it was typed,
 * instead of in another form.
 */
const EXACT_FORM_BOOST = 1.5;
const MAX_EXACT_FORM_SHARE = 0.9;

/**
 * Scores are rounded to 1 / SCORE_PRECISION, and there are at most DOCUMENT_RANGE documents.
 * Both have to fit in the 53 bits of a number.
 */
const SCORE_PRECISION = 1000;
const DOCUMENT_RANGE = 2 ** 32;

/**
 * Words that are in more than this share of the documents, and that have more bytes of postings
 * than this, are ignored when the query has other words. No word has that many in a Bible, but
 * words like "the" do in a collection of commentaries.
 */
const COMMON_WORD_SHARE = 1 / 2;
const COMMON_WORD_BYTES = 256 * 1024;

/**
 * How many bytes of postings a query can read by default. It limits the time and memory that a query takes.
 */
const MAX_POSTINGS_BYTES = 12 * 1024 * 1024;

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
 * The terms in the vocabulary that match a query term. They are contiguous, because the
 * vocabulary is sorted.
 */
interface TermRange {
    first: number;
    end: number;
    /** The number of bytes of postings. */
    bytes: number;
    /**
     * How many documents have the terms. Documents that have several of them are counted several
     * times.
     */
    documents: number;
}

function findTermRange(
    core: Core,
    { term, prefix, stem }: QueryTerm,
    stemmer: Stemmer | null
): TermRange {
    if (stem !== undefined) {
        const range = findTermRange(
            core,
            { term: stemTerm(stem), prefix: false, offset: 0 },
            null
        );
        // A stem that only stands for itself isn't in the vocabulary, but the word is.
        if (range.first < range.end || stemmer?.(stem) !== stem) {
            return range;
        }
        term = stem;
    }

    const bytes = new TextEncoder().encode(term);
    const first = findTerm(core, bytes, false);
    let end: number;
    if (prefix) {
        end = findTerm(core, bytes, true);
    } else {
        const start = core.termOffsets[first];
        const isMatch =
            first < core.termCount &&
            core.termOffsets[first + 1] - start === bytes.length &&
            bytes.every((b, i) => core.termBytes[start + i] === b);
        end = isMatch ? first + 1 : first;
    }
    return {
        first,
        end,
        bytes: core.postingOffsets[end] - core.postingOffsets[first],
        documents: core.termDocuments
            .subarray(first, end)
            .reduce((a, b) => a + b, 0),
    };
}

function termKey({ term, prefix, stem }: QueryTerm): string {
    if (prefix) {
        return `${term}*`;
    }
    return stem === undefined ? term : stemTerm(stem);
}

/**
 * Separates the clauses that are too common to be worth searching for.
 */
function ignoreCommonWords(
    core: Core,
    clauses: Clause[],
    ranges: Map<string, TermRange>
): { used: Clause[]; ignored: string[] } {
    const isCommon = ({ terms }: Clause) => {
        if (terms.length > 1 || terms[0].prefix) {
            return false;
        }
        const { bytes, documents } = ranges.get(termKey(terms[0]))!;
        return (
            bytes > COMMON_WORD_BYTES &&
            documents > core.documentCount * COMMON_WORD_SHARE
        );
    };
    const used = clauses.filter((c) => !isCommon(c));
    if (used.length === 0) {
        // Every word is common, so search for the least common one.
        const bytes = (c: Clause) => ranges.get(termKey(c.terms[0]))!.bytes;
        used.push(clauses.reduce((a, b) => (bytes(b) < bytes(a) ? b : a)));
    }
    return {
        used,
        ignored: [
            ...new Set(
                clauses
                    .filter((c) => !used.includes(c))
                    .map((c) => c.terms[0].term)
            ),
        ],
    };
}

function decodeRange(
    core: Core,
    { first, end }: TermRange,
    bytes: Uint8Array,
    only: Uint32Array | undefined
): Postings {
    const start = core.postingOffsets[first];
    const all: Postings[] = [];
    for (let term = first; term < end; term++) {
        all.push(
            decodePostings(
                bytes.subarray(
                    core.postingOffsets[term] - start,
                    core.postingOffsets[term + 1] - start
                ),
                core.termDocuments[term],
                only
            )
        );
    }
    return mergePostings(all);
}

/**
 * Finds the positions in a document where the clause starts.
 */
function findClause(
    { terms }: Clause,
    postings: Postings[],
    document: number
): Uint32Array | null {
    const positions: Uint32Array[] = [];
    for (const p of postings) {
        const found = getPositions(p, document);
        if (!found) {
            return null;
        }
        positions.push(found);
    }
    const [first, ...rest] = positions;
    if (rest.length === 0) {
        return first;
    }
    const base = terms[0].offset;
    const starts = first.filter((position) =>
        rest.every((other, i) =>
            other.includes(position - base + terms[i + 1].offset)
        )
    );
    return starts.length > 0 ? starts : null;
}

/**
 * Reads the given documents, and returns them keyed by their index.
 */
async function readDocuments(
    storage: IndexStorage,
    core: Core,
    build: string,
    documents: number[]
): Promise<Map<number, StoredDocument>> {
    const chunkOf = (d: number) => Math.floor(d / core.documentsPerChunk);
    const chunks = new Map<number, StoredDocument[]>();
    await Promise.all(
        [...new Set(documents.map(chunkOf))].map(async (chunk) => {
            const start = core.chunkOffsets[chunk];
            const data = await storage.getRange(
                buildKey(core.collection, build, 'documents.bin'),
                start,
                core.chunkOffsets[chunk + 1] - start
            );
            chunks.set(
                chunk,
                JSON.parse(new TextDecoder().decode(await gunzip(data)))
            );
        })
    );
    return new Map(
        documents.map((d) => [
            d,
            chunks.get(chunkOf(d))![d % core.documentsPerChunk],
        ])
    );
}

export async function search(
    storage: IndexStorage,
    core: Core,
    build: string,
    {
        clauses: allClauses,
        sources,
        book,
        chapter,
        limit,
        offset,
        maxPostingsBytes = MAX_POSTINGS_BYTES,
    }: SearchOptions
): Promise<SearchResults> {
    const stemmer = getStemmer(core.stemming);
    const queryClauses = stemmer
        ? stemClauses(allClauses, stemmer)
        : allClauses;
    const ranges = new Map<string, TermRange>();
    for (const term of queryClauses.flatMap((c) => c.terms)) {
        const range = findTermRange(core, term, stemmer);
        if (range.first === range.end) {
            // Every term has to match, so there is nothing to read.
            return { total: 0, ignored: [], results: [] };
        }
        ranges.set(termKey(term), range);
    }

    const { used: clauses, ignored } = ignoreCommonWords(
        core,
        queryClauses,
        ranges
    );
    // The rarest terms are first.
    const keys = [
        ...new Set(clauses.flatMap((c) => c.terms.map(termKey))),
    ].sort((a, b) => ranges.get(a)!.documents - ranges.get(b)!.documents);

    // The words as they were typed. They don't have to match, but they rank higher.
    const exactRanges = new Map<string, TermRange>();
    for (const { term, stem } of clauses.flatMap((c) => c.terms)) {
        if (stem === undefined) {
            continue;
        }
        const range = findTermRange(
            core,
            { term, prefix: false, offset: 0 },
            null
        );
        const all = ranges.get(stemTerm(stem))!.documents;
        // If it is nearly the only form, ranking it higher isn't worth reading it separately.
        if (range.documents < all * MAX_EXACT_FORM_SHARE) {
            exactRanges.set(term, range);
        }
    }

    const allRanges = [
        ...keys.map((k) => ranges.get(k)!),
        ...exactRanges.values(),
    ];
    if (
        allRanges.reduce((total, { bytes }) => total + bytes, 0) >
        maxPostingsBytes
    ) {
        throw new QueryTooBroadError();
    }
    const encoded = await Promise.all(
        allRanges.map(async ({ first, bytes }) =>
            bytes === 0
                ? new Uint8Array()
                : new Uint8Array(
                      await storage.getRange(
                          buildKey(core.collection, build, 'postings.bin'),
                          core.postingOffsets[first],
                          bytes
                      )
                  )
        )
    );

    // Each term only has to be decoded for the documents that have all the rarer ones.
    const postings = new Map<string, Postings>();
    let candidates: Uint32Array | undefined;
    keys.forEach((key, i) => {
        const decoded = decodeRange(
            core,
            ranges.get(key)!,
            encoded[i],
            candidates
        );
        postings.set(key, decoded);
        candidates = decoded.documents;
        if (i === 0) {
            candidates = candidates.filter(
                (document) =>
                    (book === undefined ||
                        core.bookIndexes[document] === book) &&
                    (chapter === undefined ||
                        core.chapters[document] === chapter) &&
                    (!sources || sources.has(core.sourceIndexes[document]))
            );
        }
    });
    const exactPostings = new Map(
        [...exactRanges].map(([term, range], i) => [
            term,
            decodeRange(core, range, encoded[keys.length + i], candidates),
        ])
    );

    const clausePostings = clauses.map((clause) =>
        clause.terms.map((term) => postings.get(termKey(term))!)
    );
    const exactClausePostings = clauses.map(({ terms }) =>
        terms.some((t) => t.stem !== undefined)
            ? terms.map(
                  (t) => exactPostings.get(t.term) ?? postings.get(termKey(t))!
              )
            : null
    );
    // The number of documents with the rarest term of a clause approximates how common it is.
    const inverseFrequencies = clauses.map(({ terms }) => {
        const count = Math.min(
            core.documentCount,
            ...terms.map((t) => ranges.get(termKey(t))!.documents)
        );
        return Math.log(1 + (core.documentCount - count + 0.5) / (count + 0.5));
    });

    // Returns null if the document doesn't match.
    const score = (document: number): number | null => {
        const starts: Uint32Array[] = [];
        for (let i = 0; i < clauses.length; i++) {
            const found = findClause(clauses[i], clausePostings[i], document);
            if (!found) {
                return null;
            }
            starts.push(found);
        }

        const lengthFactor =
            1 - B + (B * core.lengths[document]) / core.averageLength;
        let total = 0;
        for (let i = 0; i < starts.length; i++) {
            const { length } = starts[i];
            const exact = exactClausePostings[i];
            const boost =
                exact && findClause(clauses[i], exact, document)
                    ? EXACT_FORM_BOOST
                    : 1;
            total +=
                (boost * inverseFrequencies[i] * length * (K1 + 1)) /
                (length + K1 * lengthFactor);
        }
        const isInOrder =
            clauses.length > 1 &&
            starts[0].some((position) =>
                starts.every((found, i) =>
                    found.includes(
                        position - clauses[0].position + clauses[i].position
                    )
                )
            );
        return isInOrder ? total * EXACT_ORDER_BOOST : total;
    };

    // Find the best document of each entry. The documents of an entry are next to each other.
    // Each one is a single number that sorts by its score and then by the order in the index,
    // because sorting objects is too slow when there are hundreds of thousands of them.
    const ranked = new Float64Array(candidates!.length);
    let total = 0;
    let previousEntry = -1;
    for (const document of candidates!) {
        const value = score(document);
        if (value === null) {
            continue;
        }
        const rounded = Math.round(value * SCORE_PRECISION);
        const rank = rounded * DOCUMENT_RANGE + (DOCUMENT_RANGE - 1 - document);
        const entry = core.entries[document];
        if (entry !== previousEntry) {
            ranked[total++] = rank;
            previousEntry = entry;
        } else if (rank > ranked[total - 1]) {
            ranked[total - 1] = rank;
        }
    }
    const page = [
        ...ranked
            .subarray(0, total)
            .sort()
            .reverse()
            .subarray(offset, offset + limit),
    ].map((rank) => ({
        document: DOCUMENT_RANGE - 1 - (rank % DOCUMENT_RANGE),
        score: Math.floor(rank / DOCUMENT_RANGE) / SCORE_PRECISION,
    }));
    const documents = await readDocuments(
        storage,
        core,
        build,
        page.map((r) => r.document)
    );

    const optional = (value: number) => (value === NONE ? undefined : value);
    return {
        total,
        ignored,
        results: page.map(({ document: index, score }) => {
            const document = documents.get(index)!;
            return {
                source: core.sources[core.sourceIndexes[index]],
                // There is no book at the index NONE.
                book: core.books[core.bookIndexes[index]],
                chapter: optional(core.chapters[index]),
                verse: optional(core.verses[index]),
                document,
                highlights: findHighlights(document.text, clauses, stemmer),
                score,
            };
        }),
    };
}
