import { expect, it } from 'vitest';
import { diffWords } from '../src/lib/word-diff.js';

const show = (before: string, after: string) =>
    diffWords(before, after)
        .map(({ type, text }) =>
            type === 'same'
                ? text
                : type === 'removed'
                  ? `[-${text}]`
                  : `[+${text}]`
        )
        .join('');

it.each([
    ['In the beginning', 'In the beginning', 'In the beginning'],
    ['the empty earth', 'the dark earth', 'the [-empty][+dark] earth'],
    ['It was good', 'It was very good', 'It was [+very ]good'],
    ['a big red cat', 'a small blue cat', 'a [-big red][+small blue] cat'],
    ['', 'New', '[+New]'],
    ['Old', '', '[-Old]'],
    ['It is.', 'It is!', 'It is[-.][+!]'],
])('compares %j with %j', (before, after, expected) => {
    expect(show(before, after)).toBe(expected);
});

it('keeps both texts complete', () => {
    const before = '起初，神创造天地。地是空虚混沌';
    const after = '太初，上帝创造天地。地是混沌';
    const parts = diffWords(before, after);
    const without = (type: string) =>
        parts.flatMap((p) => (p.type === type ? [] : p.text)).join('');
    expect(without('added')).toBe(before);
    expect(without('removed')).toBe(after);
    expect(parts.some((p) => p.type === 'same')).toBe(true);
});
