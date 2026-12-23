/**
 * The range of lengths of a passage, in UTF-16 code units. The last one can be shorter.
 */
const MIN_LENGTH = 400;
const MAX_LENGTH = 1200;

/**
 * Splits text into passages that are short enough to rank well on their own.
 * They end at the end of a paragraph if possible, or else a sentence, or else a word.
 */
export function splitPassages(text: string): string[] {
    const passages: string[] = [];
    let start = 0;
    while (text.length - start > MAX_LENGTH) {
        const window = text.slice(start, start + MAX_LENGTH);
        const end =
            findLast(window, /\n/g) ??
            findLast(window, /[.!?…]["'”’)\]]*\s|[。！？][」』”’）]*/g) ??
            findLast(window, /\s/g) ??
            // Don't split a surrogate pair.
            (/[\ud800-\udbff]$/.test(window) ? MAX_LENGTH - 1 : MAX_LENGTH);
        passages.push(window.slice(0, end));
        start += end;
    }
    passages.push(text.slice(start));
    return passages.map((p) => p.trim()).filter((p) => p);
}

/**
 * Finds the end of the last match that isn't too close to the start.
 */
function findLast(text: string, pattern: RegExp): number | undefined {
    let end: number | undefined;
    for (const match of text.matchAll(pattern)) {
        end = match.index + match[0].length;
    }
    return end !== undefined && end >= MIN_LENGTH ? end : undefined;
}

export interface Snippet {
    text: string;
    highlights: [start: number, end: number][];
}

/**
 * Shortens text to the part that has the most highlights.
 */
export function getSnippet(
    text: string,
    highlights: [start: number, end: number][],
    maxLength: number
): Snippet {
    if (text.length <= maxLength) {
        return { text, highlights };
    }

    let first = 0;
    let last = 0;
    for (let i = 0; i < highlights.length; i++) {
        let j = i;
        while (
            j + 1 < highlights.length &&
            highlights[j + 1][1] - highlights[i][0] <= maxLength
        ) {
            j++;
        }
        if (j - i > last - first) {
            first = i;
            last = j;
        }
    }
    const matchStart = highlights[first]?.[0] ?? 0;
    const matchEnd = highlights[last]?.[1] ?? 0;

    // Center the matches, then move both ends inward to the closest spaces.
    const spare = Math.max(0, maxLength - (matchEnd - matchStart));
    let start = Math.max(0, matchStart - Math.floor(spare / 2));
    start = Math.min(start, text.length - maxLength);
    let end = start + maxLength;
    if (start > 0) {
        const space = text.slice(start - 1, matchStart).search(/\s/);
        start += space < 0 ? 0 : space;
    }
    if (end < text.length) {
        const space = /\s\S*$/.exec(text.slice(matchEnd, end + 1));
        end = space ? matchEnd + space.index : end;
    }

    const prefix = start > 0 ? '…' : '';
    return {
        text: prefix + text.slice(start, end) + (end < text.length ? '…' : ''),
        highlights: highlights
            .filter(([s, e]) => s >= start && e <= end)
            .map(([s, e]) => [
                s - start + prefix.length,
                e - start + prefix.length,
            ]),
    };
}
