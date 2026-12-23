import { staleAssets } from './staleAssets';

const NOW = Date.parse('2026-12-23T00:00:00Z');

function asset(name: string, daysAgo: number, minutesLater = 0) {
    return {
        Key: `docs/assets/${name}`,
        LastModified: new Date(
            NOW - daysAgo * 86_400_000 + minutesLater * 60_000
        ).toISOString(),
    };
}

function stale(objects: ReturnType<typeof asset>[], current: string[] = []) {
    return staleAssets(
        objects,
        new Set(current.map((name) => `docs/assets/${name}`)),
        NOW
    ).map((key) => key.replace('docs/assets/', ''));
}

describe('staleAssets', () => {
    it('should keep builds that were replaced recently', () => {
        expect(
            stale([asset('a.js', 20), asset('b.js', 1), asset('c.js', 0)])
        ).toEqual([]);
    });

    it('should pick builds that were replaced more than 30 days ago', () => {
        expect(
            stale([asset('a.js', 60), asset('b.js', 40), asset('c.js', 0)])
        ).toEqual(['a.js']);
    });

    it('should keep an old build that was live until this deploy', () => {
        expect(stale([asset('a.js', 90), asset('b.js', 0)])).toEqual([]);
    });

    it('should keep an old build that was replaced shortly before this deploy', () => {
        expect(
            stale([asset('a.js', 90), asset('b.js', 1), asset('c.js', 0)])
        ).toEqual([]);
    });

    it('should not split up a build whose upload took a while', () => {
        expect(
            stale([
                asset('a.js', 60),
                asset('b1.js', 40),
                asset('b2.js', 40, 10),
                asset('c.js', 0),
            ])
        ).toEqual(['a.js']);
    });

    it('should never pick a bundle of the current build', () => {
        expect(stale([asset('a.js', 60), asset('b.js', 40)], ['a.js'])).toEqual(
            []
        );
    });

    it('should handle an empty bucket', () => {
        expect(stale([])).toEqual([]);
    });
});
