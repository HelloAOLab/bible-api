import { tokenize, type Token } from './tokenize.js';

export interface QueryTerm {
    term: string;

    /**
     * Whether every term that starts with this one matches.
     */
    prefix: boolean;

    /**
     * The position of the term relative to the start of the clause.
     */
    offset: number;
}

/**
 * Terms that have to appear next to each other.
 */
export interface Clause {
    terms: QueryTerm[];

    /**
     * The position of the clause in the query, counting every token before it.
     */
    position: number;
}

/**
 * Parses a search query. Every whitespace-separated part has to match, in any order.
 * A part that has multiple tokens (like "God's", or a Chinese phrase) and text in quotes are
 * phrases. A part that ends with * matches the start of words.
 */
export function parseQuery(query: string): Clause[] {
    const clauses: Clause[] = [];
    let position = 0;
    for (const match of query.matchAll(/["“”„«»]([^"“”„«»]*)["“”„«»]|\S+/gu)) {
        const text = match[1] ?? match[0];
        const tokens = tokenize(text);
        if (tokens.length === 0) {
            continue;
        }
        const wildcard = match[1] === undefined && /\*$/.test(text);
        const terms: QueryTerm[] = [];
        tokens.forEach((token, i) => {
            const isEnd = i === tokens.length - 1;
            if (token.kind !== 'last') {
                terms.push({
                    term: token.term,
                    prefix: wildcard && isEnd,
                    offset: token.position,
                });
            } else if (tokens[i - 1]?.kind !== 'pair') {
                // A single character of an unspaced script. It is always the start of a token
                // in the index, either of a pair or on its own.
                terms.push({
                    term: token.term,
                    prefix: true,
                    offset: token.position,
                });
            }
            // Otherwise, the character is already covered by the pair before it.
        });
        clauses.push({ terms, position });
        position += tokens.length;
    }
    return clauses;
}

/**
 * Finds the ranges of the text that match the clauses, in UTF-16 code units.
 */
export function findHighlights(
    text: string,
    clauses: Clause[]
): [start: number, end: number][] {
    const tokens = tokenize(text);
    const matches = (token: Token | undefined, term: QueryTerm) =>
        !!token &&
        (term.prefix
            ? token.term.startsWith(term.term)
            : token.term === term.term);

    const ranges: [number, number][] = [];
    for (let i = 0; i < tokens.length; i++) {
        for (const { terms } of clauses) {
            if (!terms.every((t) => matches(tokens[i + t.offset], t))) {
                continue;
            }
            for (const t of terms) {
                const token = tokens[i + t.offset];
                // A single character matches a pair by its first character.
                ranges.push([
                    token.start,
                    t.prefix ? token.firstEnd : token.end,
                ]);
            }
        }
    }

    ranges.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const merged: [number, number][] = [];
    for (const range of ranges) {
        const last = merged.at(-1);
        if (last && range[0] <= last[1]) {
            last[1] = Math.max(last[1], range[1]);
        } else {
            merged.push([...range]);
        }
    }
    return merged;
}
