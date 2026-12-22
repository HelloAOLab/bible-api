import {
    AuthorTextsSource,
    AuthorTextsSourceError,
    buildAuthorTexts,
    generateAuthorTextsApi,
    getBlockStartTimes,
    isCountryCode,
    plainTextToContent,
    resolveWordTimings,
    validateAuthorTextDate,
} from './texts.js';

const LICENSE = { licenseUrl: 'https://example.com/license' };

function author(
    id: string,
    name: string,
    texts: AuthorTextsSource['authors'][number]['texts'] = []
) {
    return { id, path: `texts/${id}`, metadata: { name }, texts };
}

function text(
    authorId: string,
    id: string,
    metadata: object,
    parts: Record<number, string> = {},
    timings: Record<number, Record<string, unknown>> = {}
) {
    return {
        id,
        path: `texts/${authorId}/${id}`,
        metadata: { ...LICENSE, ...metadata },
        parts,
        timings,
    };
}

function problemsOf(source: AuthorTextsSource): string[] {
    try {
        buildAuthorTexts(source);
    } catch (err) {
        if (err instanceof AuthorTextsSourceError) {
            return err.problems;
        }
        throw err;
    }
    return [];
}

describe('plainTextToContent()', () => {
    it('should split paragraphs on blank lines and keep single line breaks', () => {
        expect(
            plainTextToContent('Grace to you.\nAnd peace.\n\n\nLet us pray.\n')
        ).toEqual([
            {
                type: 'paragraph',
                content: ['Grace to you.', { lineBreak: true }, 'And peace.'],
            },
            { type: 'paragraph', content: ['Let us pray.'] },
        ]);
    });

    it('should normalize CRLF, whitespace-only lines and trailing whitespace', () => {
        expect(
            plainTextToContent('\r\n  \r\nOne  \r\n \t\r\nTwo\t\r\n')
        ).toEqual([
            { type: 'paragraph', content: ['One'] },
            { type: 'paragraph', content: ['Two'] },
        ]);
    });

    it('should keep spaces inside a line', () => {
        expect(plainTextToContent('a  b\tc')).toEqual([
            { type: 'paragraph', content: ['a  b\tc'] },
        ]);
    });

    it('should return no blocks for an empty text', () => {
        expect(plainTextToContent('')).toEqual([]);
        expect(plainTextToContent('\n \n')).toEqual([]);
    });

    it('should normalize to NFC', () => {
        const [block] = plainTextToContent('Cafe\u0301');
        expect(block.content).toEqual(['Caf\u00e9']);
    });
});

describe('resolveWordTimings()', () => {
    const content = plainTextToContent(
        'Grace to you.\nAnd peace.\n\nAmen, amen.'
    );

    it('should match aligner words to character ranges', () => {
        const result = resolveWordTimings(content, {
            words: [
                { text: 'grace', start: 0.12, end: 0.48 },
                { text: 'to', start: 0.48, end: 0.6 },
                { text: 'you.', start: 0.6, end: 0.95 },
                { text: 'And', start: 1, end: 1.2 },
                { text: 'peace', start: 1.2, end: 1.6 },
            ],
        });
        expect(result.words).toEqual([
            {
                block: 0,
                item: 0,
                start: 0,
                end: 5,
                startTime: 0.12,
                endTime: 0.48,
            },
            {
                block: 0,
                item: 0,
                start: 6,
                end: 8,
                startTime: 0.48,
                endTime: 0.6,
            },
            {
                block: 0,
                item: 0,
                start: 9,
                end: 12,
                startTime: 0.6,
                endTime: 0.95,
            },
            { block: 0, item: 2, start: 0, end: 3, startTime: 1, endTime: 1.2 },
            {
                block: 0,
                item: 2,
                start: 4,
                end: 9,
                startTime: 1.2,
                endTime: 1.6,
            },
        ]);
        expect(result.totalWords).toBe(7);
        expect(result.untimedWords).toBe(2);
    });

    it('should not match a word inside another word', () => {
        const c = plainTextToContent('today to');
        const result = resolveWordTimings(c, {
            words: [{ text: 'to', start: 1, end: 2 }],
        });
        expect(result.words[0]).toMatchObject({ start: 6, end: 8 });
    });

    it('should leave words that the aligner skipped untimed', () => {
        const result = resolveWordTimings(content, {
            words: [{ text: 'amen', start: 10, end: 10.5 }],
        });
        expect(result.words).toEqual([
            {
                block: 1,
                item: 0,
                start: 0,
                end: 4,
                startTime: 10,
                endTime: 10.5,
            },
        ]);
        const second = resolveWordTimings(content, {
            words: [
                { text: 'amen', start: 10, end: 10.5 },
                { text: 'amen', start: 11, end: 11.5 },
            ],
        });
        expect(second.words[1]).toMatchObject({ block: 1, start: 6, end: 10 });
    });

    it('should count the words that the aligner skipped', () => {
        const result = resolveWordTimings(
            plainTextToContent('Grace and peace.'),
            {
                words: [
                    { text: 'grace', start: 0.1, end: 0.4 },
                    { text: 'peace', start: 0.6, end: 1 },
                ],
            }
        );
        expect(result.words.map((w) => [w.start, w.end])).toEqual([
            [0, 5],
            [10, 15],
        ]);
        expect(result.totalWords).toBe(3);
        expect(result.untimedWords).toBe(1);
    });

    it('should time each character of text without spaces', () => {
        const c = plainTextToContent('恩惠平安');
        const result = resolveWordTimings(c, {
            words: ['恩', '惠', '平', '安'].map((w, i) => ({
                text: w,
                start: i,
                end: i + 1,
            })),
        });
        expect(result.words.map((w) => [w.start, w.end])).toEqual([
            [0, 1],
            [1, 2],
            [2, 3],
            [3, 4],
        ]);
        expect(result.untimedWords).toBe(0);
    });

    it('should count offsets in UTF-16 code units', () => {
        const c = plainTextToContent('🙏 Amen');
        const result = resolveWordTimings(c, {
            words: [{ text: 'Amen', start: 0, end: 1 }],
        });
        expect(result.words[0]).toMatchObject({ start: 3, end: 7 });
    });

    it('should fail when a word is not in the text after the previous word', () => {
        expect(() =>
            resolveWordTimings(content, {
                words: [
                    { text: 'peace', start: 1, end: 2 },
                    { text: 'grace', start: 3, end: 4 },
                ],
            })
        ).toThrow('Could not find the word "grace" (3s)');
    });

    it('should fail when start times go backwards', () => {
        expect(() =>
            resolveWordTimings(content, {
                words: [
                    { text: 'grace', start: 2, end: 3 },
                    { text: 'to', start: 1, end: 2 },
                ],
            })
        ).toThrow('starts before the previous word');
    });

    it('should accept positioned words', () => {
        const result = resolveWordTimings(content, {
            words: [
                {
                    block: 0,
                    item: 0,
                    start: 0,
                    end: 5,
                    startTime: 0,
                    endTime: 1,
                },
            ],
        });
        expect(result.words).toHaveLength(1);
    });

    it('should reject positioned words outside of the text', () => {
        expect(() =>
            resolveWordTimings(content, {
                words: [
                    {
                        block: 0,
                        item: 1,
                        start: 0,
                        end: 5,
                        startTime: 0,
                        endTime: 1,
                    },
                ],
            })
        ).toThrow('does not point at text');
        expect(() =>
            resolveWordTimings(content, {
                words: [
                    {
                        block: 0,
                        item: 0,
                        start: 0,
                        end: 50,
                        startTime: 0,
                        endTime: 1,
                    },
                ],
            })
        ).toThrow('outside of the text');
    });

    it('should reject an unknown format', () => {
        expect(() => resolveWordTimings(content, { segments: [] })).toThrow(
            'Expected'
        );
    });
});

describe('getBlockStartTimes()', () => {
    it('should give the first timed word of each block', () => {
        expect(
            getBlockStartTimes(3, [
                {
                    block: 0,
                    item: 0,
                    start: 0,
                    end: 1,
                    startTime: 0.12,
                    endTime: 1,
                },
                {
                    block: 0,
                    item: 0,
                    start: 2,
                    end: 3,
                    startTime: 1,
                    endTime: 2,
                },
                {
                    block: 2,
                    item: 0,
                    start: 0,
                    end: 1,
                    startTime: 95.8,
                    endTime: 96,
                },
            ])
        ).toEqual([0.12, null, 95.8]);
    });
});

describe('validateAuthorTextDate()', () => {
    it.each([
        '1998',
        '2024-03',
        '2024-03-31',
        '2024-03-31T10:30:00-05:00',
        '2024-03-31T10:30Z',
    ])('should accept %s', (date) => {
        expect(validateAuthorTextDate(date)).toBeNull();
    });

    it('should ask for an offset on a date-time without one', () => {
        expect(validateAuthorTextDate('2024-03-31T10:30:00')).toContain(
            'needs a UTC offset'
        );
    });

    it.each(['98', '2024-13', '2024-02-30', 'March 2024', '2024-03-31T25:00Z'])(
        'should reject %s',
        (date) => {
            expect(validateAuthorTextDate(date)).not.toBeNull();
        }
    );
});

describe('resolveWordTimings() with positioned words', () => {
    it.each([
        ['punctuation', 9, 13],
        ['leading whitespace', 5, 8],
        ['trailing whitespace', 6, 9],
    ])('should reject ranges that include %s', (_name, start, end) => {
        expect(() =>
            resolveWordTimings(plainTextToContent('Grace to you.'), {
                words: [
                    { block: 0, item: 0, start, end, startTime: 0, endTime: 1 },
                ],
            })
        ).toThrow('starts or ends with whitespace or punctuation');
    });
});

describe('isCountryCode()', () => {
    it('should accept ISO 3166-1 alpha-2 codes', () => {
        expect(isCountryCode('US')).toBe(true);
        expect(isCountryCode('KE')).toBe(true);
    });

    it('should reject other codes', () => {
        expect(isCountryCode('us')).toBe(false);
        expect(isCountryCode('USA')).toBe(false);
        expect(isCountryCode('XX')).toBe(false);
        // The United Kingdom is GB. UK, EU and ZZ aren't assigned to a country.
        expect(isCountryCode('UK')).toBe(false);
        expect(isCountryCode('EU')).toBe(false);
        expect(isCountryCode('ZZ')).toBe(false);
    });
});

describe('buildAuthorTexts()', () => {
    it('should build a single-part sermon credited to its owner', () => {
        const { authors } = buildAuthorTexts({
            authors: [
                author('gracechurch', 'Grace Church', [
                    text(
                        'gracechurch',
                        'easter-2024',
                        {
                            title: 'Easter',
                            language: 'eng',
                            date: '2024-03-31T10:30:00-05:00',
                            location: {
                                name: 'Grace Community Church',
                                locality: 'Dallas',
                                region: 'TX',
                                country: 'US',
                            },
                        },
                        { 1: 'He is risen.' }
                    ),
                ]),
            ],
        });
        expect(authors).toHaveLength(1);
        const [t] = authors[0].texts;
        expect(t).toMatchObject({
            id: 'easter-2024',
            language: 'eng',
            additionalLanguages: [],
            textDirection: 'ltr',
            date: '2024-03-31T10:30:00-05:00',
            translationOf: null,
            translations: [],
        });
        expect(t.parts).toHaveLength(1);
        expect(t.parts[0]).toMatchObject({
            number: 1,
            authors: [{ id: 'gracechurch', name: 'Grace Church' }],
            date: '2024-03-31T10:30:00-05:00',
            location: { name: 'Grace Community Church' },
        });
    });

    it('should let a part override the date', () => {
        const { authors } = buildAuthorTexts({
            authors: [
                author('conf', 'Conference', [
                    text(
                        'conf',
                        'summer',
                        {
                            title: 'Summer',
                            language: 'eng',
                            date: '2024-06-10',
                            parts: { 3: { date: '2024-06-11' } },
                        },
                        { 1: 'a', 2: 'b', 3: 'c' }
                    ),
                ]),
            ],
        });
        const t = authors[0].texts[0];
        expect(t.date).toBe('2024-06-10');
        expect(t.parts.map((p) => p.date)).toEqual([
            '2024-06-10',
            '2024-06-10',
            '2024-06-11',
        ]);
    });

    it('should credit several authors and list contributions', () => {
        const { authors } = buildAuthorTexts({
            authors: [
                author('gracechurch', 'Grace Church', [
                    text(
                        'gracechurch',
                        'easter-2024',
                        {
                            title: 'Easter',
                            language: 'eng',
                            date: '2024-03-31',
                            authors: [
                                { id: 'jsmith', role: 'speaker' },
                                { id: 'jdoe', role: 'interpreter' },
                            ],
                        },
                        { 1: 'Hello.' }
                    ),
                ]),
                author('jdoe', 'Jane Doe'),
                author('jsmith', 'John Smith'),
            ],
        });
        const grace = authors.find((a) => a.id === 'gracechurch')!;
        expect(grace.texts[0].parts[0].authors).toEqual([
            { id: 'jsmith', name: 'John Smith', role: 'speaker' },
            { id: 'jdoe', name: 'Jane Doe', role: 'interpreter' },
        ]);
        const jdoe = authors.find((a) => a.id === 'jdoe')!;
        expect(jdoe.texts).toEqual([]);
        expect(jdoe.contributions).toEqual([
            {
                authorId: 'gracechurch',
                id: 'easter-2024',
                title: 'Easter',
                date: '2024-03-31',
            },
        ]);
    });

    it('should make audio-only parts', () => {
        const { authors } = buildAuthorTexts({
            authors: [
                author('gracechurch', 'Grace Church', [
                    text(
                        'gracechurch',
                        'easter-2024',
                        {
                            title: 'Easter',
                            language: 'eng',
                            audio: {
                                original: {
                                    type: 'free-use-bible-api',
                                    parts: [1, 2],
                                    isTranscriptSource: true,
                                },
                            },
                        },
                        { 1: 'He is risen.' }
                    ),
                ]),
            ],
        });
        const [one, two] = authors[0].texts[0].parts;
        expect(one.content).not.toBeNull();
        expect(one.audio.original).toEqual({
            url: 'https://audio.bible.helloao.org/api/t/gracechurch/easter-2024/1/audio/original.mp3',
            isTranscriptSource: true,
        });
        expect(two.content).toBeNull();
        expect(two.audio.original).toEqual({
            url: 'https://audio.bible.helloao.org/api/t/gracechurch/easter-2024/2/audio/original.mp3',
        });
    });

    it('should link translations to their original', () => {
        const { authors } = buildAuthorTexts({
            authors: [
                author('gracechurch', 'Grace Church', [
                    text(
                        'gracechurch',
                        'easter-2024',
                        { title: 'Easter', language: 'eng' },
                        { 1: 'a', 2: 'b' }
                    ),
                ]),
                author('traducciones', 'Traducciones', [
                    text(
                        'traducciones',
                        'pascua-2024',
                        {
                            title: 'Pascua',
                            language: 'spa',
                            translationOf: {
                                authorId: 'gracechurch',
                                id: 'easter-2024',
                            },
                        },
                        { 1: 'a', 2: 'b' }
                    ),
                ]),
            ],
        });
        const original = authors.find((a) => a.id === 'gracechurch')!.texts[0];
        expect(original.translations).toEqual([
            {
                authorId: 'traducciones',
                id: 'pascua-2024',
                title: 'Pascua',
                language: 'spa',
            },
        ]);
    });

    it('should resolve word timings and warn about untimed words', () => {
        const { authors, warnings } = buildAuthorTexts({
            authors: [
                author('gracechurch', 'Grace Church', [
                    text(
                        'gracechurch',
                        'easter-2024',
                        {
                            title: 'Easter',
                            language: 'eng',
                            audio: { original: { type: 'free-use-bible-api' } },
                        },
                        { 1: 'Grace to you.' },
                        {
                            1: {
                                original: {
                                    words: [
                                        { text: 'grace', start: 0, end: 1 },
                                    ],
                                },
                            },
                        }
                    ),
                ]),
            ],
        });
        expect(authors[0].texts[0].parts[0].timings.original).toHaveLength(1);
        expect(warnings).toEqual([
            'texts/gracechurch/easter-2024/1.original.timings.json: 2 of 3 words have no timing.',
        ]);
    });

    it('should sort texts newest first, then undated by ID', () => {
        const { authors } = buildAuthorTexts({
            authors: [
                author('a', 'A', [
                    text(
                        'a',
                        'old',
                        { title: 'Old', language: 'eng', date: '1998' },
                        { 1: 'x' }
                    ),
                    text(
                        'a',
                        'z-undated',
                        { title: 'Z', language: 'eng' },
                        { 1: 'x' }
                    ),
                    text(
                        'a',
                        'b-undated',
                        { title: 'B', language: 'eng' },
                        { 1: 'x' }
                    ),
                    text(
                        'a',
                        'new',
                        { title: 'New', language: 'eng', date: '2024-03' },
                        { 1: 'x' }
                    ),
                ]),
            ],
        });
        expect(authors[0].texts.map((t) => t.id)).toEqual([
            'new',
            'old',
            'b-undated',
            'z-undated',
        ]);
    });

    describe('problems', () => {
        it('should reject invalid IDs', () => {
            expect(
                problemsOf({ authors: [author('Grace Church', 'Grace')] })
            ).toEqual([
                expect.stringContaining(
                    'the author ID "Grace Church" must match'
                ),
            ]);
        });

        it('should reject a gap in part numbers', () => {
            expect(
                problemsOf({
                    authors: [
                        author('a', 'A', [
                            text(
                                'a',
                                't',
                                { title: 'T', language: 'eng' },
                                {
                                    1: 'x',
                                    3: 'y',
                                }
                            ),
                        ]),
                    ],
                })
            ).toEqual([expect.stringContaining('part 2 is missing')]);
        });

        it('should reject a part with neither text nor audio', () => {
            expect(
                problemsOf({
                    authors: [
                        author('a', 'A', [
                            text(
                                'a',
                                't',
                                { title: 'T', language: 'eng' },
                                {
                                    1: '  \n',
                                }
                            ),
                        ]),
                    ],
                })
            ).toEqual([
                expect.stringContaining('part 1 has no text and no audio'),
            ]);
        });

        it('should reject an unknown credited author', () => {
            expect(
                problemsOf({
                    authors: [
                        author('a', 'A', [
                            text(
                                'a',
                                't',
                                {
                                    title: 'T',
                                    language: 'eng',
                                    authors: [{ id: 'nobody' }],
                                },
                                { 1: 'x' }
                            ),
                        ]),
                    ],
                })
            ).toEqual([
                expect.stringContaining('the author "nobody" does not exist'),
            ]);
        });

        it('should reject a date-time without an offset', () => {
            expect(
                problemsOf({
                    authors: [
                        author('a', 'A', [
                            text(
                                'a',
                                't',
                                {
                                    title: 'T',
                                    language: 'eng',
                                    date: '2024-03-31T10:30:00',
                                },
                                { 1: 'x' }
                            ),
                        ]),
                    ],
                })
            ).toEqual([expect.stringContaining('needs a UTC offset')]);
        });

        it('should reject a primary language repeated in additionalLanguages', () => {
            expect(
                problemsOf({
                    authors: [
                        author('a', 'A', [
                            text(
                                'a',
                                't',
                                {
                                    title: 'T',
                                    language: 'eng',
                                    additionalLanguages: ['eng', 'heb'],
                                },
                                { 1: 'x' }
                            ),
                        ]),
                    ],
                })
            ).toEqual([
                expect.stringContaining('"eng" is the primary language'),
            ]);
        });

        it('should reject unknown language codes', () => {
            expect(
                problemsOf({
                    authors: [
                        author('a', 'A', [
                            text(
                                'a',
                                't',
                                {
                                    title: 'T',
                                    language: 'eng',
                                    additionalLanguages: ['xx'],
                                },
                                { 1: 'x' }
                            ),
                        ]),
                    ],
                })
            ).toEqual([
                expect.stringContaining('"xx" is not a known ISO 639-3 code'),
            ]);
        });

        it('should reject timings for an audio-only part', () => {
            expect(
                problemsOf({
                    authors: [
                        author('a', 'A', [
                            text(
                                'a',
                                't',
                                {
                                    title: 'T',
                                    language: 'eng',
                                    audio: {
                                        original: {
                                            type: 'url',
                                            urls: {
                                                1: 'https://example.com/1.mp3',
                                            },
                                        },
                                    },
                                },
                                {},
                                { 1: { original: { words: [] } } }
                            ),
                        ]),
                    ],
                })
            ).toEqual([expect.stringContaining('there are no words to time')]);
        });

        it('should reject timings that do not match the text', () => {
            expect(
                problemsOf({
                    authors: [
                        author('a', 'A', [
                            text(
                                'a',
                                't',
                                {
                                    title: 'T',
                                    language: 'eng',
                                    audio: {
                                        original: {
                                            type: 'free-use-bible-api',
                                        },
                                    },
                                },
                                { 1: 'Grace to you.' },
                                {
                                    1: {
                                        original: {
                                            words: [
                                                {
                                                    text: 'mercy',
                                                    start: 4.2,
                                                    end: 5,
                                                },
                                            ],
                                        },
                                    },
                                }
                            ),
                        ]),
                    ],
                })
            ).toEqual([
                'texts/a/t/1.original.timings.json: Could not find the word "mercy" (4.2s) in the text after the previous word.',
            ]);
        });

        describe('translations', () => {
            const original = author('o', 'O', [
                text(
                    'o',
                    'orig',
                    { title: 'Orig', language: 'eng' },
                    {
                        1: 'a',
                        2: 'b',
                    }
                ),
            ]);

            it('should reject a translation of a translation', () => {
                expect(
                    problemsOf({
                        authors: [
                            original,
                            author('t', 'T', [
                                text(
                                    't',
                                    'spa',
                                    {
                                        title: 'S',
                                        language: 'spa',
                                        translationOf: {
                                            authorId: 'o',
                                            id: 'orig',
                                        },
                                    },
                                    { 1: 'a', 2: 'b' }
                                ),
                                text(
                                    't',
                                    'fra',
                                    {
                                        title: 'F',
                                        language: 'fra',
                                        translationOf: {
                                            authorId: 't',
                                            id: 'spa',
                                        },
                                    },
                                    { 1: 'a', 2: 'b' }
                                ),
                            ]),
                        ],
                    })
                ).toEqual([
                    expect.stringContaining('t/spa is itself a translation'),
                ]);
            });

            it('should reject a different number of parts', () => {
                expect(
                    problemsOf({
                        authors: [
                            original,
                            author('t', 'T', [
                                text(
                                    't',
                                    'spa',
                                    {
                                        title: 'S',
                                        language: 'spa',
                                        translationOf: {
                                            authorId: 'o',
                                            id: 'orig',
                                        },
                                    },
                                    { 1: 'a' }
                                ),
                            ]),
                        ],
                    })
                ).toEqual([
                    expect.stringContaining('has 1 parts, but o/orig has 2'),
                ]);
            });

            it('should reject the same language as the original', () => {
                expect(
                    problemsOf({
                        authors: [
                            original,
                            author('t', 'T', [
                                text(
                                    't',
                                    'eng2',
                                    {
                                        title: 'E',
                                        language: 'eng',
                                        translationOf: {
                                            authorId: 'o',
                                            id: 'orig',
                                        },
                                    },
                                    { 1: 'a', 2: 'b' }
                                ),
                            ]),
                        ],
                    })
                ).toEqual([expect.stringContaining('the same language (eng)')]);
            });

            it('should reject a missing original', () => {
                expect(
                    problemsOf({
                        authors: [
                            author('t', 'T', [
                                text(
                                    't',
                                    'spa',
                                    {
                                        title: 'S',
                                        language: 'spa',
                                        translationOf: {
                                            authorId: 'o',
                                            id: 'nope',
                                        },
                                    },
                                    { 1: 'a' }
                                ),
                            ]),
                        ],
                    })
                ).toEqual([
                    expect.stringContaining('the text o/nope does not exist'),
                ]);
            });
        });
    });
});

describe('generateAuthorTextsApi()', () => {
    const { authors } = buildAuthorTexts({
        authors: [
            author('gracechurch', 'Grace Church', [
                text(
                    'gracechurch',
                    'easter-2024',
                    {
                        title: 'Easter',
                        language: 'eng',
                        additionalLanguages: ['spa'],
                        date: '2024-03-31',
                        authors: [{ id: 'jsmith', role: 'speaker' }],
                        audio: {
                            original: {
                                type: 'free-use-bible-api',
                                parts: [1, 2],
                                isTranscriptSource: true,
                                durations: { 1: 120 },
                            },
                        },
                        parts: { 2: { title: 'Q&A' } },
                    },
                    { 1: 'Grace to you.\n\nLet us pray.' },
                    {
                        1: {
                            original: {
                                words: [
                                    { text: 'Grace', start: 0.12, end: 0.48 },
                                    { text: 'pray', start: 41.2, end: 41.6 },
                                ],
                            },
                        },
                    }
                ),
            ]),
            author('jsmith', 'John Smith'),
            author('traducciones', 'Traducciones', [
                text(
                    'traducciones',
                    'pascua-2024',
                    {
                        title: 'Pascua',
                        language: 'spa',
                        translationOf: {
                            authorId: 'gracechurch',
                            id: 'easter-2024',
                        },
                    },
                    { 1: 'Gracia a vosotros.', 2: 'Preguntas.' }
                ),
            ]),
        ],
    });
    const api = generateAuthorTextsApi(authors);

    it('should list every author', () => {
        expect(api.availableAuthors).toEqual([
            {
                id: 'gracechurch',
                name: 'Grace Church',
                numberOfTexts: 1,
                listOfTextsApiLink: '/api/t/gracechurch/texts.json',
            },
            {
                id: 'jsmith',
                name: 'John Smith',
                numberOfTexts: 0,
                listOfTextsApiLink: '/api/t/jsmith/texts.json',
            },
            {
                id: 'traducciones',
                name: 'Traducciones',
                numberOfTexts: 1,
                listOfTextsApiLink: '/api/t/traducciones/texts.json',
            },
        ]);
    });

    it('should list texts, parts and contributions', () => {
        const grace = api.authorTexts.find(
            (a) => a.author.id === 'gracechurch'
        )!;
        expect(grace.texts[0]).toMatchObject({
            authorId: 'gracechurch',
            id: 'easter-2024',
            additionalLanguages: ['spa'],
            authors: [{ id: 'jsmith', name: 'John Smith', role: 'speaker' }],
            numberOfParts: 2,
            firstPartApiLink: '/api/t/gracechurch/easter-2024/1.json',
            lastPartApiLink: '/api/t/gracechurch/easter-2024/2.json',
            translationOf: null,
            translations: [
                {
                    authorId: 'traducciones',
                    id: 'pascua-2024',
                    title: 'Pascua',
                    language: 'spa',
                    link: '/api/t/traducciones/pascua-2024/1.json',
                },
            ],
            parts: [
                {
                    number: 1,
                    hasText: true,
                    link: '/api/t/gracechurch/easter-2024/1.json',
                },
                {
                    number: 2,
                    title: 'Q&A',
                    hasText: false,
                    link: '/api/t/gracechurch/easter-2024/2.json',
                },
            ],
        });
        const jsmith = api.authorTexts.find((a) => a.author.id === 'jsmith')!;
        expect(jsmith.contributions).toEqual([
            {
                authorId: 'gracechurch',
                id: 'easter-2024',
                title: 'Easter',
                date: '2024-03-31',
                link: '/api/t/gracechurch/easter-2024/1.json',
            },
        ]);
    });

    it('should generate part files with audio, navigation and translation links', () => {
        const [one, two] = api.authorTextParts.filter(
            (p) => p.authorId === 'gracechurch'
        );
        expect(one).toMatchObject({
            number: 1,
            hasText: true,
            date: '2024-03-31',
            thisPartLink: '/api/t/gracechurch/easter-2024/1.json',
            previousPartApiLink: null,
            nextPartApiLink: '/api/t/gracechurch/easter-2024/2.json',
            thisPartAudioLinks: {
                original:
                    'https://audio.bible.helloao.org/api/t/gracechurch/easter-2024/1/audio/original.mp3',
            },
            thisPartAudio: {
                original: { isTranscriptSource: true, durationSeconds: 120 },
            },
            thisPartAudioTimings: {
                original:
                    '/api/t/gracechurch/easter-2024/1.original.audioTimings.json',
            },
            nextPartAudioTimings: {},
            translationOfPartLink: null,
            translationPartLinks: {
                'traducciones/pascua-2024':
                    '/api/t/traducciones/pascua-2024/1.json',
            },
        });
        expect(one.text).not.toHaveProperty('parts');
        expect(two).toMatchObject({
            title: 'Q&A',
            hasText: false,
            content: [],
            thisPartAudioTimings: {},
            thisPartAudio: { original: {} },
            nextPartApiLink: null,
            previousPartAudioTimings: {
                original:
                    '/api/t/gracechurch/easter-2024/1.original.audioTimings.json',
            },
        });

        const translated = api.authorTextParts.find(
            (p) => p.authorId === 'traducciones' && p.number === 2
        )!;
        expect(translated.translationOfPartLink).toBe(
            '/api/t/gracechurch/easter-2024/2.json'
        );
        expect(translated.text.translationOf).toEqual({
            authorId: 'gracechurch',
            id: 'easter-2024',
            link: '/api/t/gracechurch/easter-2024/1.json',
        });
    });

    it('should generate word timings files with block start times', () => {
        expect(api.authorTextPartAudioTimings).toEqual([
            {
                authorId: 'gracechurch',
                textId: 'easter-2024',
                partNumber: 1,
                audio: 'original',
                audioLink:
                    'https://audio.bible.helloao.org/api/t/gracechurch/easter-2024/1/audio/original.mp3',
                thisPartLink: '/api/t/gracechurch/easter-2024/1.json',
                nextPartLink: '/api/t/gracechurch/easter-2024/2.json',
                previousPartLink: null,
                thisPartAudioTimingsLink:
                    '/api/t/gracechurch/easter-2024/1.original.audioTimings.json',
                words: [
                    {
                        block: 0,
                        item: 0,
                        start: 0,
                        end: 5,
                        startTime: 0.12,
                        endTime: 0.48,
                    },
                    {
                        block: 1,
                        item: 0,
                        start: 7,
                        end: 11,
                        startTime: 41.2,
                        endTime: 41.6,
                    },
                ],
                blocks: [0.12, 41.2],
            },
        ]);
    });
});
