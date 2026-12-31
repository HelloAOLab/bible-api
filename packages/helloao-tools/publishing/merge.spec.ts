import {
    buildMergedFileContents,
    emptyLists,
    mergeFileContents,
    splitMergableFiles,
} from './merge.js';

const AVAILABLE = '/api/available_translations.json';
const COMMENTARIES = '/api/available_commentaries.json';

function fragment(id: string) {
    return { [AVAILABLE]: { translations: [{ id }] } };
}

describe('publishing/merge', () => {
    describe('mergeFileContents()', () => {
        it('should concatenate lists in the given order', () => {
            expect(
                mergeFileContents([
                    { translations: [{ id: 'a' }] },
                    { translations: [{ id: 'b' }, { id: 'c' }] },
                ])
            ).toEqual({
                translations: [{ id: 'a' }, { id: 'b' }, { id: 'c' }],
            });
        });

        it('should merge nested objects', () => {
            expect(
                mergeFileContents([
                    { a: { list: [1] }, b: 'x' },
                    { a: { list: [2] }, c: 'y' },
                ])
            ).toEqual({ a: { list: [1, 2] }, b: 'x', c: 'y' });
        });

        it('should not change its inputs', () => {
            const first = { translations: [{ id: 'a' }] };
            mergeFileContents([first, { translations: [{ id: 'b' }] }]);
            expect(first).toEqual({ translations: [{ id: 'a' }] });
        });

        it('should return an empty object for no contents', () => {
            expect(mergeFileContents([])).toEqual({});
        });
    });

    describe('emptyLists()', () => {
        it('should empty every list and keep everything else', () => {
            expect(
                emptyLists({
                    translations: [{ id: 'a' }],
                    nested: { x: [1], y: 2 },
                })
            ).toEqual({ translations: [], nested: { x: [], y: 2 } });
        });
    });

    describe('splitMergableFiles()', () => {
        it('should separate the item files from the mergable fragments', () => {
            const files = [
                { path: '/api/a/books.json', content: { books: [] } },
                {
                    path: AVAILABLE,
                    content: { translations: [{ id: 'a' }] },
                    mergable: true,
                },
                {
                    path: '/api/a/GEN/1.json',
                    content: { chapter: 1 },
                    mergable: false,
                },
            ];
            const result = splitMergableFiles(files);
            expect(result.files.map((f) => f.path)).toEqual([
                '/api/a/books.json',
                '/api/a/GEN/1.json',
            ]);
            expect(result.merged).toEqual({
                [AVAILABLE]: { translations: [{ id: 'a' }] },
            });
        });
    });

    describe('buildMergedFileContents()', () => {
        it('should merge the fragments of present items in the given order, sorted by path', () => {
            const result = buildMergedFileContents([
                { merged: fragment('b'), present: true },
                {
                    merged: {
                        ...fragment('a'),
                        [COMMENTARIES]: { commentaries: [{ id: 'c' }] },
                    },
                    present: true,
                },
            ]);
            expect(result).toEqual([
                {
                    path: COMMENTARIES,
                    content: { commentaries: [{ id: 'c' }] },
                },
                {
                    path: AVAILABLE,
                    content: { translations: [{ id: 'b' }, { id: 'a' }] },
                },
            ]);
        });

        it('should leave out removed items', () => {
            const result = buildMergedFileContents([
                { merged: fragment('a'), present: true },
                { merged: fragment('b'), present: false },
            ]);
            expect(result).toEqual([
                { path: AVAILABLE, content: { translations: [{ id: 'a' }] } },
            ]);
        });

        it('should empty the files that only removed items contributed to', () => {
            const result = buildMergedFileContents([
                { merged: fragment('a'), present: true },
                {
                    merged: { [COMMENTARIES]: { commentaries: [{ id: 'c' }] } },
                    present: false,
                },
            ]);
            expect(result).toEqual([
                { path: COMMENTARIES, content: { commentaries: [] } },
                { path: AVAILABLE, content: { translations: [{ id: 'a' }] } },
            ]);
        });

        it('should return nothing when there are no items', () => {
            expect(buildMergedFileContents([])).toEqual([]);
        });
    });
});
