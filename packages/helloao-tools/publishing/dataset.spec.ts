import { createHash } from 'node:crypto';
import type {
    DatasetDataset,
    DatasetOutput,
    DatasetTranslation,
} from '../generation/dataset.js';
import {
    hashCommentaryChapter,
    prepareDatasetForPublishing,
} from './dataset.js';

function chapter(number: number, text: string) {
    return {
        chapter: {
            number,
            content: [{ type: 'verse' as const, number: 1, content: [text] }],
            footnotes: [],
        },
        thisChapterAudioLinks: {},
        thisChapterAudioTimings: {},
    };
}

function translation(
    overrides: Partial<DatasetTranslation> = {}
): DatasetTranslation {
    return {
        id: 'test',
        name: 'Test',
        website: 'https://example.com',
        licenseUrl: 'https://example.com/license',
        shortName: 'T',
        englishName: 'Test',
        language: 'eng',
        textDirection: 'ltr',
        books: [
            {
                id: 'GEN',
                name: 'Genesis',
                commonName: 'Genesis',
                title: null,
                order: 1,
                chapters: [chapter(1, 'one'), chapter(2, 'two')],
            },
            {
                id: 'EXO',
                name: 'Exodus',
                commonName: 'Exodus',
                title: 'Exodus',
                order: 2,
                chapters: [chapter(1, 'three')],
            },
        ],
        ...overrides,
    };
}

function prepare(t: DatasetTranslation): DatasetTranslation {
    return prepareDatasetForPublishing({ translations: [t], commentaries: [] })
        .translations[0]!;
}

describe('prepareDatasetForPublishing()', () => {
    it('should give the same result for any order of fields, books, chapters and readers', () => {
        const base = translation();
        base.books[0]!.chapters[0]!.thisChapterAudioLinks = {
            a: 'https://a',
            b: 'https://b',
        };
        const shuffled = Object.fromEntries(
            Object.entries(structuredClone(base)).reverse()
        ) as unknown as DatasetTranslation;
        shuffled.books.reverse();
        const genesis = shuffled.books[1]!;
        genesis.chapters.reverse();
        genesis.chapters[1]!.thisChapterAudioLinks = {
            b: 'https://b',
            a: 'https://a',
        };

        expect(JSON.stringify(prepare(shuffled))).toBe(
            JSON.stringify(prepare(base))
        );
    });

    it('should drop undocumented fields and ignore hashes from the input', () => {
        const input = translation();
        const dirty = {
            ...structuredClone(input),
            sha256: 'wrong',
            extra: true,
        };
        Object.assign(dirty.books[0]!, {
            translationId: 'test',
            sha256: 'wrong',
        });

        expect(prepare(dirty)).toEqual(prepare(input));
        expect(prepare(dirty)).not.toHaveProperty('extra');
        expect(prepare(dirty).books[0]).not.toHaveProperty('translationId');
    });

    it('should not change the input', () => {
        const input = translation();
        input.books.reverse();
        const copy = structuredClone(input);
        prepare(input);
        expect(input).toEqual(copy);
    });

    it('should only change the hashes of what contains the change', () => {
        const before = prepare(translation());
        const input = translation();
        input.books[0]!.chapters[1] = chapter(2, 'changed');
        const after = prepare(input);

        expect(after.sha256).not.toBe(before.sha256);
        expect(after.books[0]!.sha256).not.toBe(before.books[0]!.sha256);
        expect(after.books[1]!.sha256).toBe(before.books[1]!.sha256);
    });

    it.each([
        ['name', { name: 'Other' }],
        ['licenseNotice', { licenseNotice: 'Notice' }],
        [
            'license',
            {
                license: {
                    attribution: 'required',
                    commercialUse: 'allowed',
                    derivatives: 'allowed',
                    copyleft: false,
                    publicDomain: false,
                },
            },
        ],
    ] as [string, Partial<DatasetTranslation>][])(
        'should include the %s in the hash of the translation',
        (_, overrides) => {
            expect(prepare(translation(overrides)).sha256).not.toBe(
                prepare(translation()).sha256
            );
        }
    );

    it('should include audio timings and words in the hashes', () => {
        const base = prepare(translation()).sha256;
        const timings = translation();
        timings.books[0]!.chapters[0]!.thisChapterAudioTimings = { a: [0, 1] };
        const words = translation();
        words.books[0]!.chapters[0]!.thisChapterWords = {
            1: [],
        } as any;
        expect(prepare(timings).sha256).not.toBe(base);
        expect(prepare(words).sha256).not.toBe(base);
    });

    it('should give the same hashes with a native hash function', () => {
        const dataset: DatasetOutput = {
            // Includes a lone surrogate, which both have to encode the same way.
            translations: [translation({ name: 'בְּרֵאשִׁ֖ית 😀 \ud800' })],
            commentaries: [],
        };
        expect(
            prepareDatasetForPublishing(dataset, (text) =>
                createHash('sha256').update(text).digest('hex')
            )
        ).toEqual(prepareDatasetForPublishing(dataset));
    });

    it('should sort the references and entities of datasets', () => {
        const dataset: DatasetDataset = {
            id: 'refs',
            name: 'Refs',
            website: 'https://example.com',
            licenseUrl: 'https://example.com/license',
            englishName: 'Refs',
            language: 'eng',
            textDirection: 'ltr',
            books: [
                {
                    id: 'GEN',
                    order: 1,
                    chapters: [
                        {
                            chapter: {
                                number: 1,
                                content: [
                                    {
                                        verse: 1,
                                        references: [
                                            {
                                                book: 'EXO',
                                                chapter: 1,
                                                verse: 1,
                                                score: 1,
                                            },
                                            {
                                                book: 'JHN',
                                                chapter: 1,
                                                verse: 1,
                                                score: 9,
                                            },
                                        ],
                                    },
                                ],
                            },
                        },
                    ],
                },
            ],
            people: [{ id: 'b' }, { id: 'a' }] as any,
            places: [],
        };
        const [result] = prepareDatasetForPublishing({
            translations: [],
            commentaries: [],
            datasets: [dataset],
        }).datasets!;
        const verse = result!.books[0]!.chapters[0]!.chapter.content[0] as any;
        expect(verse.references.map((r: any) => r.score)).toEqual([9, 1]);
        expect(result!.people!.map((p) => p.id)).toEqual(['a', 'b']);
        expect(result).not.toHaveProperty('places');
        expect(result!.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(result!.books[0]!.sha256).toMatch(/^[0-9a-f]{64}$/);
    });
});

describe('authors', () => {
    it('should stay the way that they are', () => {
        const authors = [{ id: 'jdoe' }];
        expect(
            prepareDatasetForPublishing({
                translations: [],
                commentaries: [],
                authors,
            })
        ).toEqual({ translations: [], commentaries: [], authors });
    });
});

describe('hashCommentaryChapter()', () => {
    const chapter = { number: 1, introduction: 'Intro', json: '{}' };

    it('should not depend on audio unless there is some', () => {
        // The hash that chapters had before they could have audio.
        const before = createHash('sha256')
            .update('"test"\n"GEN"\n1\n"Intro"\n"{}"\n')
            .digest('hex');
        expect(hashCommentaryChapter('test', 'GEN', chapter)).toBe(before);
        expect(
            hashCommentaryChapter('test', 'GEN', {
                ...chapter,
                audioUrls: [],
                audioTimings: [],
            })
        ).toBe(before);
        expect(
            new Set([
                before,
                hashCommentaryChapter('test', 'GEN', {
                    ...chapter,
                    audioUrls: [['hays', 'https://a']],
                }),
                hashCommentaryChapter('test', 'GEN', {
                    ...chapter,
                    audioTimings: [['hays', '[1]']],
                }),
            ]).size
        ).toBe(3);
    });
});

describe('the audio of commentaries', () => {
    const prepareChapter = (audio: object) =>
        prepareDatasetForPublishing({
            translations: [],
            commentaries: [
                {
                    id: 'test',
                    name: 'Test',
                    website: 'https://example.com',
                    licenseUrl: 'https://example.com/license',
                    englishName: 'Test',
                    language: 'eng',
                    textDirection: 'ltr',
                    profiles: [],
                    books: [
                        {
                            id: 'GEN',
                            name: 'Genesis',
                            commonName: 'Genesis',
                            order: 1,
                            chapters: [
                                {
                                    chapter: { number: 1, content: [] },
                                    ...audio,
                                },
                            ],
                        },
                    ],
                },
            ],
        }).commentaries[0]!;

    it('should be left out if there is none', () => {
        const none = prepareChapter({});
        expect(none.books[0]!.chapters[0]).toEqual({
            chapter: { number: 1, content: [] },
        });
        expect(
            prepareChapter({
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
            })
        ).toEqual(none);
    });

    it('should be sorted by reader', () => {
        const sorted = prepareChapter({
            thisChapterAudioLinks: { a: 'https://a', b: 'https://b' },
        });
        expect(
            JSON.stringify(
                prepareChapter({
                    thisChapterAudioLinks: { b: 'https://b', a: 'https://a' },
                })
            )
        ).toBe(JSON.stringify(sorted));
        expect(sorted.sha256).not.toBe(prepareChapter({}).sha256);
    });
});
