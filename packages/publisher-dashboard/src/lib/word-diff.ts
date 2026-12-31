export interface Part {
    type: 'same' | 'removed' | 'added';
    text: string;
}

/** Comparing takes this many steps at most. Longer texts are shown as replaced completely. */
const MAX_STEPS = 1_000_000;

/** Also finds the words of languages that don't put spaces between them. */
const SEGMENTER = new Intl.Segmenter(undefined, { granularity: 'word' });
const wordsOf = (text: string) =>
    Array.from(SEGMENTER.segment(text), (s) => s.segment);

/** Finds which words of a text were replaced. */
export function diffWords(before: string, after: string): Part[] {
    const a = wordsOf(before);
    const b = wordsOf(after);
    if (a.length * b.length > MAX_STEPS) {
        return merge([
            { type: 'removed', text: before },
            { type: 'added', text: after },
        ]);
    }
    // How many words the rest of both texts have in common, from each pair of positions.
    const width = b.length + 1;
    const common = new Uint32Array((a.length + 1) * width);
    const at = (i: number, j: number) => common[i * width + j] ?? 0;
    for (let i = a.length - 1; i >= 0; i -= 1) {
        for (let j = b.length - 1; j >= 0; j -= 1) {
            common[i * width + j] =
                a[i] === b[j]
                    ? at(i + 1, j + 1) + 1
                    : Math.max(at(i + 1, j), at(i, j + 1));
        }
    }
    const parts: Part[] = [];
    let i = 0;
    let j = 0;
    while (i < a.length || j < b.length) {
        const [old = '', current = ''] = [a[i], b[j]];
        if (i < a.length && j < b.length && old === current) {
            parts.push({ type: 'same', text: old });
            i += 1;
            j += 1;
        } else if (
            j >= b.length ||
            (i < a.length && at(i + 1, j) >= at(i, j + 1))
        ) {
            parts.push({ type: 'removed', text: old });
            i += 1;
        } else {
            parts.push({ type: 'added', text: current });
            j += 1;
        }
    }
    return merge(parts);
}

/** Puts words that were replaced one after the other together, because that's easier to read. */
function merge(parts: Part[]): Part[] {
    const merged: Part[] = [];
    let removed = '';
    let added = '';
    const flush = () => {
        if (removed) {
            merged.push({ type: 'removed', text: removed });
        }
        if (added) {
            merged.push({ type: 'added', text: added });
        }
        removed = '';
        added = '';
    };
    parts.forEach(({ type, text }, i) => {
        if (type === 'removed') {
            removed += text;
        } else if (type === 'added') {
            added += text;
        } else if (
            removed &&
            added &&
            text.trim() === '' &&
            parts[i + 1] &&
            parts[i + 1]?.type !== 'same'
        ) {
            // A space between two replaced words.
            removed += text;
            added += text;
        } else {
            flush();
            const last = merged.at(-1);
            if (last?.type === 'same') {
                last.text += text;
            } else {
                merged.push({ type, text });
            }
        }
    });
    flush();
    return merged;
}
