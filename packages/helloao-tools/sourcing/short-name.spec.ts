import { createEBibleMetadata } from './ebible.js';
import { createFetchBibleMetadata } from './fetch-bible.js';
import { getShortNameFromId } from './short-name.js';

describe('getShortNameFromId()', () => {
    it.each([
        ['eng_web', 'WEB'],
        ['spa_rv-1909', 'RV1909'],
        ['nld_', 'NLD'],
        ['AAB', 'AAB'],
    ])('should make a short name from %s', (id, expected) => {
        expect(getShortNameFromId(id)).toBe(expected);
    });

    it('should be used for eBible translations', () => {
        const metadata = createEBibleMetadata(
            {
                id: 'nld',
                translationId: 'nld_',
                title: 'De Heilige Schrift 1917',
                shortTitle: 'Dutch Bible 1917',
                languageCode: 'nld',
            },
            null
        );
        expect(metadata.shortName).toBe('NLD');
    });

    it('should be used for fetch.bible translations without an abbreviation', () => {
        const metadata = createFetchBibleMetadata({
            source: {
                id: 'nld_x',
                translationId: 'nld_',
                name: 'Test',
                languageCode: 'nld',
                abbreviation: ' ',
            } as Parameters<typeof createFetchBibleMetadata>[0]['source'],
            item: {} as Parameters<typeof createFetchBibleMetadata>[0]['item'],
        });
        expect(metadata.shortName).toBe('NLD');
    });
});
