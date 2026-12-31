import {
    createEBibleMetadata,
    parseEBibleCatalog,
} from '@helloao/tools/sourcing/ebible.js';
import {
    extractCcLicenseFromDetailsHtml,
    getEBibleLicense,
} from '@helloao/tools/sourcing/licenses.js';
import { describe, expect, it } from 'vitest';
import {
    findReasons,
    isSame,
    mergeFiles,
    mergeMetadata,
} from '../src/upstreams/merge.js';

describe('mergeFiles', () => {
    const base = { a: '1', b: '1', c: '1' };

    it('takes everything if there was nothing before', () => {
        expect(mergeFiles(null, {}, { a: '1' })).toEqual({
            taken: ['a'],
            removed: [],
            edited: false,
            conflict: false,
        });
    });

    it('replaces files of another form the first time', () => {
        expect(
            mergeFiles(null, { 'GEN.usx': '1' }, { 'GEN.usfm': '2' })
        ).toEqual({
            taken: ['GEN.usfm'],
            removed: ['GEN.usx'],
            edited: false,
            conflict: false,
        });
    });

    it('takes what the source has changed, added and removed', () => {
        expect(mergeFiles(base, base, { a: '2', b: '1', d: '1' })).toEqual({
            taken: ['a', 'd'],
            removed: ['c'],
            edited: false,
            conflict: false,
        });
    });

    it('keeps what was changed, added and removed here', () => {
        const current = { a: 'mine', b: '1', mine: '1' };
        expect(mergeFiles(base, current, { ...base, b: '2' })).toEqual({
            taken: ['b'],
            removed: [],
            edited: true,
            conflict: false,
        });
    });

    it('takes the one of the source if both have changed a file', () => {
        expect(
            mergeFiles(base, { ...base, a: 'mine' }, { ...base, a: '2' })
        ).toEqual({ taken: ['a'], removed: [], edited: false, conflict: true });
    });

    it('never deletes a file that was changed here', () => {
        expect(
            mergeFiles(base, { ...base, a: 'mine' }, { b: '1', c: '1' })
        ).toEqual({ taken: [], removed: [], edited: false, conflict: true });
    });

    it('sees no difference if both have made the same change', () => {
        const changed = { ...base, a: '2' };
        expect(mergeFiles(base, changed, changed)).toEqual({
            taken: [],
            removed: [],
            edited: false,
            conflict: false,
        });
    });

    it('replaces everything if it was uploaded here in another form', () => {
        expect(
            mergeFiles(
                { 'GEN.usfm': '1' },
                { 'GEN.usx': '1' },
                { 'GEN.usfm': '2' }
            )
        ).toMatchObject({
            taken: ['GEN.usfm'],
            removed: ['GEN.usx'],
            conflict: true,
        });
    });
});

describe('mergeMetadata', () => {
    const base = { id: 'a', name: 'Name', website: 'w', licenseUrl: 'l' };
    const merge = (
        current: object,
        upstream: object,
        from: object | null = base
    ) =>
        mergeMetadata(
            from as Record<string, unknown> | null,
            { ...base, ...current },
            { ...base, ...upstream }
        );

    it('takes changes of the source, and keeps the ones that were made here', () => {
        expect(merge({ name: 'Mine' }, { website: 'w2' })).toEqual({
            metadata: { ...base, name: 'Mine', website: 'w2' },
            licenseChanged: false,
        });
        expect(merge({ name: 'Mine' }, { name: 'Theirs' }).metadata.name).toBe(
            'Mine'
        );
    });

    it('always takes a new license, and says so', () => {
        expect(merge({ licenseUrl: 'mine' }, { licenseUrl: 'l2' })).toEqual({
            metadata: { ...base, licenseUrl: 'l2' },
            licenseChanged: true,
        });
        const licensed = { ...base, license: { copyleft: true } };
        const { metadata, licenseChanged } = mergeMetadata(
            licensed,
            licensed,
            base
        );
        expect(metadata).not.toHaveProperty('license');
        expect(licenseChanged).toBe(true);
    });

    it('keeps everything the first time, but says if the license is different', () => {
        expect(
            merge(
                { license: { copyleft: true } },
                { name: 'Theirs', license: { copyleft: false } },
                null
            )
        ).toEqual({
            metadata: { ...base, license: { copyleft: true } },
            licenseChanged: true,
        });
    });

    it('does not depend on the order of the keys', () => {
        expect(
            isSame({ a: 1, b: { c: 1, d: 2 } }, { b: { d: 2, c: 1 }, a: 1 })
        ).toBe(true);
    });
});

describe('findReasons', () => {
    const none = { added: 0, changed: 0, removed: 0 };
    const report = { verseCount: 31_000, warningCount: 2 };
    const reasonsFor = (
        diff: Partial<Parameters<typeof findReasons>[0]>,
        after: Partial<typeof report> = {}
    ) =>
        findReasons(
            { books: [], chapters: none, verses: none, ...diff },
            report,
            { ...report, ...after }
        );

    it('finds nothing in small corrections and new books', () => {
        expect(
            reasonsFor({ verses: { ...none, changed: 1500, removed: 10 } })
        ).toEqual([]);
        expect(reasonsFor({ chapters: { ...none, added: 50 } })).toEqual([]);
        expect(reasonsFor({}, { warningCount: 1 })).toEqual([]);
    });

    it('finds what is missing, big changes, and new problems', () => {
        expect(reasonsFor({ chapters: { ...none, removed: 1 } })).toEqual([
            'removed',
        ]);
        expect(reasonsFor({ verses: { ...none, removed: 11 } })).toEqual([
            'removed',
        ]);
        expect(reasonsFor({ verses: { ...none, changed: 1551 } })).toEqual([
            'many_changes',
        ]);
        expect(reasonsFor({}, { warningCount: 3 })).toEqual(['warnings']);
    });
});

describe('eBible', () => {
    const csv = [
        'languageCode,translationId,title,shortTitle,Redistributable,Copyright,FCBHID,textDirection',
        '"abc","abcXYZ","The, Title","Short","True","public domain","ABCXYZ","rtl"',
        '"abd","nofcbh","Title","Short","True","","","ltr"',
        '"eng","engwebp","World English Bible","World English Bible","False","","ENGWEB","ltr"',
        '',
    ].join('\r\n');

    it('reads the list', () => {
        const [first, second, ...rest] = parseEBibleCatalog(csv);
        expect(rest).toEqual([]);
        expect(first).toMatchObject({
            id: 'abcXYZ',
            translationId: 'abc_xyz',
            title: 'The, Title',
            redistributable: true,
        });
        expect(second?.redistributable).toBe(false);
        expect(first && createEBibleMetadata(first, null)).toEqual({
            id: 'abc_xyz',
            name: 'The, Title',
            englishName: 'Short',
            shortName: 'XYZ',
            language: 'abc',
            direction: 'rtl',
            website: 'https://ebible.org/Scriptures/details.php?id=abcXYZ',
            licenseUrl: 'https://ebible.org/Scriptures/details.php?id=abcXYZ',
        });
    });

    it('finds the license', () => {
        const page = `<!-- <a href="https://creativecommons.org/licenses/by/4.0/">no</a> -->
            <A class=x HREF='https://creativecommons.org/licenses/by-nd/4.0/'>`;
        expect(extractCcLicenseFromDetailsHtml(page)?.derivatives).toBe(
            'not-allowed'
        );
        expect(getEBibleLicense('Public Domain', '<p>')?.publicDomain).toBe(
            true
        );
        expect(getEBibleLicense('© Someone', '<p>')).toBeNull();
    });
});
