import { expect, it } from 'vitest';
import { findLanguages, getLanguage, labelOf } from '../src/lib/languages.js';

const find = (text: string) => findLanguages(text, 50).map((l) => l.code);

it.each([
    ['English', 'eng'],
    ['  english ', 'eng'],
    ['eng', 'eng'],
    ['Deutsch', 'deu'],
    ['espanol', 'spa'],
    ['português', 'por'],
    ['हिन्दी', 'hin'],
    ['grc', 'grc'],
])('finds %j first', (text, code) => {
    expect(find(text)[0]).toBe(code);
});

it('finds every language with the same name, and parts of names', () => {
    expect(find('العربية')).toEqual(expect.arrayContaining(['ara', 'arb']));
    expect(find('greek')).toContain('grc');
    expect(find('there is no such language')).toEqual([]);
    expect(find('und')).not.toContain('und');
    expect(find('')).toHaveLength(50);
});

it('keeps codes that are not in the list', () => {
    expect(labelOf(getLanguage('hin'))).toBe('Hindi (hin)');
    expect(labelOf(getLanguage('zh-Hant'))).toBe('zh-Hant');
});
