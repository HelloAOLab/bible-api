import type {
    DatasetAuthorText,
    DatasetAuthorTextPart,
} from '@helloao/tools/generation/dataset.js';
import type { ChapterDiff } from './chapter-diff.js';

type Difference = ChapterDiff['differences'][number];

// Compares two versions of an author's text. Its parts are reported as chapters, and its paragraphs as verses. Paragraphs
// have no numbers in the text, so they are matched first. Otherwise, all of them would change after a new one.

/** More would take too long. Then paragraphs are compared in order. */
const MAX_COMPARISONS = 4_000_000;

interface Paragraph {
    number: number;
    text: string;
}
interface Pair {
    before: Paragraph | null;
    after: Paragraph | null;
}

const paragraphsOf = ({ content }: DatasetAuthorTextPart): Paragraph[] =>
    (content ?? []).map((block, i) => ({
        number: i + 1,
        text: block.content
            .map((c) => (typeof c === 'string' ? c : '\n'))
            .join(''),
    }));

/** Finds the paragraphs that are different, along with what they were before. */
export function diffParagraphs(
    before: readonly Paragraph[],
    after: readonly Paragraph[]
): Pair[] {
    let start = 0;
    while (
        start < Math.min(before.length, after.length) &&
        before[start]?.text === after[start]?.text
    ) {
        start++;
    }
    let end = 0;
    while (
        end < Math.min(before.length, after.length) - start &&
        before.at(-1 - end)?.text === after.at(-1 - end)?.text
    ) {
        end++;
    }
    const a = before.slice(start, before.length - end);
    const b = after.slice(start, after.length - end);
    const pairs: Pair[] = [];
    // Between two paragraphs that stay, the ones that are gone and the ones that are new belong together.
    const flush = (
        old: readonly Paragraph[],
        current: readonly Paragraph[]
    ) => {
        for (let i = 0; i < Math.max(old.length, current.length); i++) {
            pairs.push({ before: old[i] ?? null, after: current[i] ?? null });
        }
    };
    let i = 0;
    let j = 0;
    for (const [x, y] of findCommon(a, b)) {
        flush(a.slice(i, x), b.slice(j, y));
        i = x + 1;
        j = y + 1;
    }
    flush(a.slice(i), b.slice(j));
    return pairs;
}

/** The longest list of paragraphs that are in both, in the same order. */
function findCommon(
    a: readonly Paragraph[],
    b: readonly Paragraph[]
): [number, number][] {
    const common: [number, number][] = [];
    if (a.length * b.length > MAX_COMPARISONS) {
        a.forEach(({ text }, i) => {
            if (b[i]?.text === text) {
                common.push([i, i]);
            }
        });
        return common;
    }
    const width = b.length + 1;
    const lengths = new Uint32Array((a.length + 1) * width);
    const at = (i: number, j: number) => lengths[i * width + j] ?? 0;
    for (let i = a.length - 1; i >= 0; i--) {
        for (let j = b.length - 1; j >= 0; j--) {
            lengths[i * width + j] =
                a[i]?.text === b[j]?.text
                    ? at(i + 1, j + 1) + 1
                    : Math.max(at(i + 1, j), at(i, j + 1));
        }
    }
    for (let i = 0, j = 0; i < a.length && j < b.length;) {
        if (a[i]?.text === b[j]?.text) {
            common.push([i++, j++]);
        } else if (at(i + 1, j) >= at(i, j + 1)) {
            i++;
        } else {
            j++;
        }
    }
    return common;
}

/** Everything about a part that isn't in its paragraphs or its audio. */
function describePart({
    title,
    date,
    location,
    authors,
}: DatasetAuthorTextPart) {
    const place = location && [
        location.name,
        location.locality,
        location.region,
        location.country,
    ];
    return {
        title: title ?? null,
        details:
            [
                date,
                place?.filter(Boolean).join(', '),
                authors
                    .map(({ id, role }) => (role ? `${id} (${role})` : id))
                    .join(', '),
            ]
                .filter(Boolean)
                .join(' · ') || null,
        // Such as coordinates, which nobody reads.
        content: JSON.stringify([date, location, authors]),
    };
}

function describeAudio({ audio, timings }: DatasetAuthorTextPart) {
    return new Map(
        [...new Set([...Object.keys(audio), ...Object.keys(timings)])]
            .sort()
            .map((name) => {
                const parts = [
                    audio[name] && 'audio',
                    timings[name] && 'timings',
                ].filter(Boolean);
                return [
                    name,
                    {
                        text: `${name} (${parts.join(', ')})`,
                        content: JSON.stringify([audio[name], timings[name]]),
                    },
                ];
            })
    );
}

const changeOf = (before: unknown, after: unknown): Difference['change'] =>
    before === null ? 'added' : after === null ? 'removed' : 'changed';

function diffPart(
    before: DatasetAuthorTextPart,
    after: DatasetAuthorTextPart
): Difference[] {
    const [a, b] = [describePart(before), describePart(after)];
    const [oldAudio, newAudio] = [describeAudio(before), describeAudio(after)];
    return [
        ...(a.title === b.title
            ? []
            : [
                  {
                      type: 'heading' as const,
                      verse: null,
                      change: changeOf(a.title, b.title),
                      before: a.title,
                      after: b.title,
                  },
              ]),
        ...(a.content === b.content
            ? []
            : [
                  {
                      type: 'details' as const,
                      verse: null,
                      change: changeOf(a.details, b.details),
                      before: a.details,
                      after: b.details,
                  },
              ]),
        ...diffParagraphs(paragraphsOf(before), paragraphsOf(after)).map(
            (pair) => ({
                type: 'verse' as const,
                verse: (pair.after ?? pair.before)?.number ?? null,
                change: changeOf(pair.before, pair.after),
                before: pair.before?.text ?? null,
                after: pair.after?.text ?? null,
            })
        ),
        ...[...new Set([...oldAudio.keys(), ...newAudio.keys()])].flatMap(
            (name): Difference[] => {
                const old = oldAudio.get(name) ?? null;
                const current = newAudio.get(name) ?? null;
                return old?.content === current?.content
                    ? []
                    : [
                          {
                              type: 'audio',
                              verse: null,
                              change: changeOf(old, current),
                              before: old?.text ?? null,
                              after: current?.text ?? null,
                          },
                      ];
            }
        ),
    ];
}

/** Finds what is different in each part of a text. */
export function diffParts(
    before: DatasetAuthorText,
    after: DatasetAuthorText
): ChapterDiff[] {
    const old = new Map(before.parts.map((p) => [p.number, p]));
    const current = new Map(after.parts.map((p) => [p.number, p]));
    return [...new Set([...old.keys(), ...current.keys()])]
        .sort((a, b) => a - b)
        .flatMap((number): ChapterDiff[] => {
            const a = old.get(number);
            const b = current.get(number);
            if (!a || !b) {
                const change = b ? 'added' : 'removed';
                return [{ number, change, differences: [] }];
            }
            const differences = diffPart(a, b);
            return differences.length > 0
                ? [{ number, change: 'changed', differences }]
                : [];
        });
}

/** Counts the parts and paragraphs that are different. */
export function countDifferences(
    before: DatasetAuthorText,
    after: DatasetAuthorText
) {
    const chapters = { added: 0, changed: 0, removed: 0 };
    const verses = { added: 0, changed: 0, removed: 0 };
    const changedVerses: string[] = [];
    for (const part of diffParts(before, after)) {
        chapters[part.change] += 1;
        if (part.change !== 'changed') {
            const { parts } = part.change === 'added' ? after : before;
            const own = parts.find((p) => p.number === part.number);
            verses[part.change] += own?.content?.length ?? 0;
        }
        for (const { type, verse, change } of part.differences) {
            if (type === 'verse') {
                verses[change] += 1;
                changedVerses.push(`${after.id} ${part.number}:${verse}`);
            }
        }
    }
    return { chapters, verses, changedVerses };
}
