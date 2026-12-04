import { parsePlaylistId } from './content-import';
import {
    buildChapterRecord,
    linkMediaKind,
    normalizeContentUrl,
    paginateChapterRecord,
    sliceReferenceByChapter,
    type ContentItem,
} from './content-library';

function item(overrides: Partial<ContentItem> = {}): ContentItem {
    return {
        id: 'item_1',
        url: 'https://example.org/sermon',
        status: 'published',
        title: 'A sermon',
        description: 'About it.',
        categoryIds: [],
        references: [
            { book: 'JHN', chapter: 3, source: 'owner', confidence: 1 },
        ],
        createdAt: 1,
        updatedAt: 1,
        ...overrides,
    };
}

describe('sliceReferenceByChapter()', () => {
    it('splits a range across chapters', () => {
        expect(
            sliceReferenceByChapter({
                book: 'ACT',
                chapter: 1,
                verse: 24,
                endChapter: 3,
                endVerse: 2,
            })
        ).toEqual([
            { book: 'ACT', chapter: 1, verses: [24, 25, 26] },
            { book: 'ACT', chapter: 2, verses: [] },
            { book: 'ACT', chapter: 3, verses: [1, 2] },
        ]);
    });
});

describe('buildChapterRecord()', () => {
    it('builds what readers see, from published items only', () => {
        const record = buildChapterRecord(
            [
                item({
                    id: 'b',
                    title: 'Later',
                    references: [
                        {
                            book: 'JHN',
                            chapter: 3,
                            verse: 16,
                            endVerse: 17,
                            source: 'owner',
                            confidence: 1,
                        },
                    ],
                }),
                item({ id: 'a', title: 'Whole chapter', author: 'Pastor Sam' }),
                item({ id: 'c', status: 'draft' }),
                item({
                    id: 'd',
                    url: 'https://youtu.be/abc123',
                    references: [
                        {
                            book: 'JHN',
                            chapter: 4,
                            source: 'owner',
                            confidence: 1,
                        },
                    ],
                }),
            ],
            'JHN',
            3,
            99,
            'Grace Church'
        );
        expect(record).toEqual({
            schemaVersion: 1,
            book: 'JHN',
            chapter: 3,
            updatedAt: 99,
            entries: [
                expect.objectContaining({
                    itemId: 'a',
                    author: 'Pastor Sam',
                    verses: [],
                    reference: { book: 'JHN', chapter: 3 },
                    mediaKind: 'link',
                }),
                expect.objectContaining({
                    itemId: 'b',
                    author: 'Grace Church',
                    verses: [16, 17],
                    reference: {
                        book: 'JHN',
                        chapter: 3,
                        verse: 16,
                        endVerse: 17,
                    },
                }),
            ],
        });
    });

    it('is null when nothing is published there', () => {
        expect(buildChapterRecord([item()], 'JHN', 4, 1)).toBeNull();
    });

    it('splits a big chapter into pages', () => {
        const record = buildChapterRecord(
            Array.from({ length: 10 }, (_, i) =>
                item({ id: `i${i}`, description: 'x'.repeat(250) })
            ),
            'JHN',
            3,
            1
        )!;
        const pages = paginateChapterRecord(record, 1500);
        expect(pages.length).toBeGreaterThan(1);
        expect(pages.flatMap((p) => p.entries)).toEqual(record.entries);
    });
});

describe('normalizeContentUrl()', () => {
    it('gives every form of a link one key', () => {
        expect(normalizeContentUrl('https://youtu.be/abc?si=x')).toBe(
            'youtube:abc'
        );
        expect(
            normalizeContentUrl('https://www.youtube.com/watch?v=abc&list=PL1')
        ).toBe('youtube:abc');
        expect(
            normalizeContentUrl('http://www.example.org/a/?utm_source=x#top')
        ).toBe('example.org/a');
        expect(normalizeContentUrl('ftp://example.org')).toBeNull();
        expect(normalizeContentUrl('not a link')).toBeNull();
    });
});

describe('linkMediaKind()', () => {
    it('knows videos from pages', () => {
        expect(linkMediaKind('https://www.youtube.com/watch?v=abc')).toBe(
            'embed'
        );
        expect(linkMediaKind('https://vimeo.com/12345')).toBe('embed');
        expect(linkMediaKind('https://cdn.example.org/a.mp4')).toBe('video');
        expect(linkMediaKind('https://www.youtube.com/@church')).toBe('link');
        expect(linkMediaKind('https://example.org/sermon')).toBe('link');
    });
});

describe('parsePlaylistId()', () => {
    it('reads playlist links and ids', () => {
        expect(
            parsePlaylistId(
                'https://www.youtube.com/playlist?list=PLabcdefghij12'
            )
        ).toBe('PLabcdefghij12');
        expect(
            parsePlaylistId(
                'youtube.com/watch?v=abc&list=PLabcdefghij12&index=2'
            )
        ).toBe('PLabcdefghij12');
        expect(parsePlaylistId('PLabcdefghij12')).toBe('PLabcdefghij12');
        expect(
            parsePlaylistId('https://example.org/?list=PLabcdefghij12')
        ).toBeNull();
        expect(
            parsePlaylistId('https://www.youtube.com/watch?v=abc')
        ).toBeNull();
    });
});
