import { expect, it } from 'vitest';
import { describeValue } from '../src/lib/dataset-values.js';
import { countEntities } from '../src/lib/words.js';

it.each([
    ['text', 'text'],
    [12, '12'],
    [{ book: 'GEN', chapter: 1, verse: 2 }, 'GEN 1:2'],
    [
        [
            { book: 'GEN', chapter: 1, verse: 2, endVerse: 4, score: 9 },
            { book: 'EXO', chapter: 3 },
        ],
        'GEN 1:2–4 (9), EXO 3',
    ],
    [
        [
            { id: 'a_1', type: 'people', name: 'Aaron', apiLink: '/a' },
            { id: 'b_1', type: 'people' },
        ],
        'Aaron, b_1',
    ],
    [
        { text: 'λόγος', parsing: null, strongs: 'G3056' },
        'text: λόγος; strongs: G3056',
    ],
    [['a'.repeat(80), 'b'], `${'a'.repeat(80)}\nb`],
])('describes %j', (value, text) => {
    expect(describeValue(value)).toBe(text);
});

it('counts entities', () => {
    expect(countEntities(1, 'people')).toBe('1 person');
    expect(countEntities(1200, 'lexicon')).toBe('1,200 words');
    expect(countEntities(1, 'categories')).toBe('1 category');
});
