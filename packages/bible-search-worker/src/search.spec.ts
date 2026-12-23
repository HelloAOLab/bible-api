import type { BuiltIndex } from './build.js';
import {
    buildCommentaryIndex,
    type CompleteCommentary,
} from './commentaries.js';
import { getContentText } from './content-text.js';
import { decodeCore } from './format.js';
import { getSnippet, splitPassages } from './passages.js';
import { parseQuery } from './query.js';
import {
    QueryTooBroadError,
    gunzip,
    search,
    type IndexStorage,
    type SearchOptions,
} from './search.js';
import { getStemmer } from './stem.js';
import { tokenize } from './tokenize.js';
import {
    buildTranslationIndex,
    type CompleteTranslation,
} from './translations.js';

function createIndex(verses: string[], secondBook: string[] = []) {
    const book = (id: string, texts: string[]) => ({
        id,
        name: id,
        chapters: [
            {
                chapter: {
                    number: 1,
                    content: [
                        { type: 'heading', content: ['heading'] },
                        ...texts.map((text, i) => ({
                            type: 'verse',
                            number: i + 1,
                            content: [text],
                        })),
                    ],
                },
            },
        ],
    });
    const input: CompleteTranslation = {
        translation: {
            id: 'test',
            name: 'Test',
            language: 'eng',
            textDirection: 'ltr',
        },
        books: [book('GEN', verses), book('EXO', secondBook)],
    };
    return openIndex(buildTranslationIndex(input));
}

function openIndex({ manifest, files }: BuiltIndex) {
    const data = new Map(files.map((f) => [f.key, new Uint8Array(f.data)]));
    const reads: string[] = [];
    const storage: IndexStorage = {
        async get(key) {
            return data.get(key)?.slice().buffer ?? null;
        },
        async getRange(key, offset, length) {
            reads.push(key);
            return data.get(key)!.slice(offset, offset + length).buffer;
        },
    };
    const find = async (
        query: string,
        options: Partial<SearchOptions> = {}
    ) => {
        const core = decodeCore(
            await gunzip((await storage.get(files[0].key))!)
        );
        const { results, ...rest } = await search(
            storage,
            core,
            manifest.build,
            { clauses: parseQuery(query), limit: 20, offset: 0, ...options }
        );
        return {
            ...rest,
            results: results.map((r) => ({
                ...r,
                book: r.book?.id,
                source: r.source.id,
                text: r.document.text,
            })),
        };
    };
    const verseNumbers = async (query: string) =>
        (await find(query)).results.map((r) => r.verse!).sort((a, b) => a - b);
    return { find, verseNumbers, reads, manifest };
}

const terms = (text: string) => tokenize(text).map((t) => t.term);

describe('tokenize()', () => {
    it.each([
        [
            'case and punctuation',
            'In the beginning, GOD',
            'in the beginning god',
        ],
        ['Latin accents', 'Où êtes-vous', 'ou etes vous'],
        ['Greek accents and final sigma', 'ὁ Λόγος', 'ο λογοσ'],
        ['Hebrew points', 'בְּרֵאשִׁ֖ית', 'בראשית'],
        ['Arabic vowels and alef wasla', 'ٱللهُ', 'الله'],
        ['Hindi vowel signs are kept', 'परमेश्वर ने', 'परमेश्वर ने'],
    ])('should normalize %s', (_, text, expected) => {
        expect(terms(text)).toEqual(expected.split(' '));
    });

    it('should split unspaced scripts into pairs, across punctuation', () => {
        expect(terms('起初，神')).toEqual(['起初', '初神', '神']);
    });

    it('should keep the marks of Japanese and Thai', () => {
        expect(terms('がき')).toEqual(['がき', 'き']);
        expect(terms('ที่')).toEqual(['ที่']);
    });

    it('should record ranges in the original text', () => {
        const text = '“Où”, dit-il';
        expect(tokenize(text).map((t) => text.slice(t.start, t.end))).toEqual([
            'Où',
            'dit',
            'il',
        ]);
    });
});

describe('getContentText()', () => {
    it('should put spaces back between parts', () => {
        expect(
            getContentText([
                { text: 'He gave' },
                'His one',
                { noteId: 1 },
                'Son',
                { noteId: 2 },
                ', that',
                { heading: 'Heading' },
                '“everyone',
            ])
        ).toBe('He gave His one Son, that “everyone');
    });

    it('should put poem lines and line breaks on their own line', () => {
        expect(
            getContentText([
                { text: 'one', poem: 1 },
                { text: 'two', poem: 2 },
                { lineBreak: true },
                'three',
            ])
        ).toBe('one\ntwo\nthree');
    });

    it('should not put spaces in Chinese', () => {
        expect(getContentText(['结十二样', { noteId: 1 }, '果子'])).toBe(
            '结十二样果子'
        );
    });
});

describe('search()', () => {
    const english = createIndex(
        [
            'Love your enemies',
            'Your love for the enemies of God',
            'The loving kindness of God’s people',
            'Nothing here',
        ],
        ['God is love']
    );

    it('should find verses that have every word in any order', async () => {
        const { total, results } = await english.find('love your enemies');
        expect(total).toBe(2);
        expect(results.map((r) => r.verse)).toEqual([1, 2]);
        expect(results[0]).toMatchObject({
            book: 'GEN',
            chapter: 1,
            text: 'Love your enemies',
            highlights: [
                [0, 4],
                [5, 9],
                [10, 17],
            ],
        });
    });

    it('should support phrases', async () => {
        expect(await english.verseNumbers('"love your"')).toEqual([1]);
        expect(await english.verseNumbers("God's")).toEqual([3]);
    });

    it('should support wildcards', async () => {
        expect(await english.verseNumbers('lov* kindness')).toEqual([3]);
    });

    it('should filter by book and page through results', async () => {
        expect((await english.find('love', { book: 1 })).results).toMatchObject(
            [{ book: 'EXO', verse: 1 }]
        );
        const all = await english.find('love');
        const second = await english.find('love', { limit: 1, offset: 1 });
        // This includes "loving".
        expect(second.total).toBe(4);
        expect(second.results).toEqual([all.results[1]]);
    });

    it('should not read anything when a word is not in the vocabulary', async () => {
        const before = english.reads.length;
        expect((await english.find('love zebra')).total).toBe(0);
        expect((await english.find('lo')).total).toBe(0);
        expect(english.reads.length).toBe(before);
    });

    it('should find Chinese text of any length', async () => {
        const chinese = createIndex([
            '起初，神创造天地。',
            '耶和华神说',
            '这是耶稣',
            '敬拜 神， 说',
        ]);
        expect(await chinese.verseNumbers('神')).toEqual([1, 2, 4]);
        expect(await chinese.verseNumbers('耶稣')).toEqual([3]);
        expect(await chinese.verseNumbers('起初神创造')).toEqual([1]);
        expect(await chinese.verseNumbers('耶神')).toEqual([]);
        const { results } = await chinese.find('神', { limit: 4 });
        for (const { text, highlights } of results) {
            expect(highlights.map(([s, e]) => text.slice(s, e))).toEqual([
                '神',
            ]);
        }
    });

    it('should find Korean words that have a particle attached', async () => {
        const korean = createIndex(['태초에 하나님이 천지를 창조하시니라']);
        expect(await korean.verseNumbers('하나님')).toEqual([1]);
    });

    it('should find verses past the first text chunk', async () => {
        const many = createIndex(
            Array.from({ length: 300 }, (_, i) => `verse n${i + 1}`)
        );
        expect((await many.find('n290')).results).toMatchObject([
            { verse: 290, text: 'verse n290' },
        ]);
    });

    it('should name builds after their content', () => {
        expect(createIndex(['a']).manifest).toEqual(
            createIndex(['a']).manifest
        );
        expect(createIndex(['a']).manifest.build).not.toBe(
            createIndex(['b']).manifest.build
        );
    });
});

describe('splitPassages()', () => {
    it('should keep short text whole', () => {
        expect(splitPassages(' Short.\nText. ')).toEqual(['Short.\nText.']);
        expect(splitPassages(' ')).toEqual([]);
    });

    it('should prefer paragraphs, then sentences, then words', () => {
        const words = 'word '.repeat(120).trim();
        expect(splitPassages(`${words}.\n${words}. ${words}.`)).toEqual([
            `${words}.`,
            `${words}. ${words}.`.slice(0, words.length + 1),
            `${words}.`,
        ]);
        for (const passage of splitPassages('word '.repeat(1000))) {
            expect(passage).toMatch(/^word.*word$/);
            expect(passage.length).toBeLessThanOrEqual(1200);
        }
    });

    it('should not lose text that has no spaces', () => {
        const text = '\u{20000}'.repeat(1500);
        expect(splitPassages(`a${text}`).join('')).toBe(`a${text}`);
    });
});

describe('getSnippet()', () => {
    it('should pick the part with the most matches', () => {
        const filler = 'filler '.repeat(50);
        const text = `faith ${filler}faith and works ${filler}`;
        const at = text.lastIndexOf('faith');
        const snippet = getSnippet(
            text,
            [
                [0, 5],
                [at, at + 5],
                [at + 10, at + 15],
            ],
            60
        );
        expect(snippet.text).toMatch(/^…filler .*faith and works.* filler…$/);
        expect(snippet.text.length).toBeLessThanOrEqual(62);
        expect(
            snippet.highlights.map(([s, e]) => snippet.text.slice(s, e))
        ).toEqual(['faith', 'works']);
    });
});

describe('commentaries', () => {
    const commentary = (
        id: string,
        content: string[],
        extra: Partial<CompleteCommentary> = {},
        introduction?: string
    ): CompleteCommentary => ({
        commentary: { id, name: id, language: 'eng', textDirection: 'ltr' },
        books: [
            {
                id: 'ROM',
                name: 'Romans',
                introduction,
                chapters: [
                    {
                        chapter: {
                            number: 3,
                            introduction,
                            content: content.map((text, i) => ({
                                type: 'verse',
                                number: i + 1,
                                content: [text],
                            })),
                        },
                    },
                ],
            },
        ],
        ...extra,
    });
    const createCommentaries = async (...inputs: CompleteCommentary[]) =>
        openIndex(
            await buildCommentaryIndex(
                'eng',
                (async function* () {
                    yield* inputs;
                })()
            )
        );

    it('should search several commentaries, or only some', async () => {
        const { find } = await createCommentaries(
            commentary('one', ['Justified by faith']),
            commentary('two', ['Nothing', 'Faith alone'])
        );
        expect((await find('faith')).results).toHaveLength(2);
        expect(
            (await find('faith', { sources: new Set([1]) })).results
        ).toMatchObject([{ source: 'two', book: 'ROM', chapter: 3, verse: 2 }]);
        expect((await find('faith', { book: 0, chapter: 4 })).total).toBe(0);
    });

    it('should return the best passage of an entry once', async () => {
        const filler = `${'filler '.repeat(100)}\n`;
        const { find } = await createCommentaries(
            commentary('one', [
                `grace ${filler}${filler}grace and grace ${filler}`,
            ])
        );
        const { total, results } = await find('grace');
        expect(total).toBe(1);
        expect(results[0].text).toMatch(/^grace and grace/);
    });

    it('should find introductions and profiles', async () => {
        const { find } = await createCommentaries(
            commentary(
                'one',
                [],
                {
                    profiles: [
                        {
                            id: 'aaron',
                            subject: 'Aaron',
                            content: ['Aaron the priest'],
                        },
                    ],
                },
                'An epistle'
            )
        );
        const { results } = await find('epistle');
        expect(
            results.map((r) => [r.document.type, r.book, r.chapter, r.verse])
        ).toEqual([
            ['book_introduction', 'ROM', undefined, undefined],
            ['chapter_introduction', 'ROM', 3, undefined],
        ]);
        expect((await find('aaron')).results).toMatchObject([
            { document: { type: 'profile', profile: 'aaron' } },
        ]);
    });

    describe('stemming', () => {
        const createStemmed = () =>
            createCommentaries(
                commentary('one', [
                    'Justified by faith',
                    'The justification of sinners',
                    'He justifieth the ungodly',
                    'He is just',
                ])
            );

        it('should find every form of a word', async () => {
            const { find, verseNumbers } = await createStemmed();
            for (const word of ['justify', 'justified', 'justification']) {
                expect(await verseNumbers(word)).toEqual([1, 2, 3]);
            }
            expect(await verseNumbers('just')).toEqual([4]);
            expect(await verseNumbers('sinner justifying')).toEqual([2]);
            const [result] = (await find('justifying faiths')).results;
            expect(result.highlights).toEqual([
                [0, 9],
                [13, 18],
            ]);
        });

        it('should only find exact words in quotes', async () => {
            const { verseNumbers } = await createStemmed();
            expect(await verseNumbers('"justified"')).toEqual([1]);
            expect(await verseNumbers('"justified" faiths')).toEqual([1]);
            expect(await verseNumbers('"justify"')).toEqual([]);
        });

        it('should not change wildcards', async () => {
            const { verseNumbers } = await createStemmed();
            expect(await verseNumbers('justi*')).toEqual([1, 2, 3]);
            expect(await verseNumbers('justifie*')).toEqual([1, 3]);
        });

        it('should still find words that have no other forms', async () => {
            const { verseNumbers } = await createStemmed();
            expect(await verseNumbers('ungodly')).toEqual([3]);
            expect(await verseNumbers('by')).toEqual([1]);
        });

        it('should rank the words that were typed first', async () => {
            const { find } = createIndex(['He loves', 'He loved', 'He loveth']);
            for (const [word, verse] of [
                ['loves', 1],
                ['loved', 2],
                ['loveth', 3],
            ] as const) {
                const { total, results } = await find(word);
                expect(total).toBe(3);
                expect(results[0].verse).toBe(verse);
            }
            expect((await find('loving')).total).toBe(3);
        });
    });

    it('should ignore very common words, except in phrases', async () => {
        const { find, reads } = await createCommentaries(
            commentary('one', [
                ...Array.from({ length: 3000 }, () => 'the '.repeat(100)),
                'love of the law',
                'the law',
            ])
        );
        expect(await find('the law')).toMatchObject({
            total: 2,
            ignored: ['the'],
        });
        reads.length = 0;
        // The words that are left keep their distance, so this is still in the exact order.
        const [first] = (await find('love of the law')).results;
        expect(first.verse).toBe(3001);
        expect(await find('"of the law"')).toMatchObject({
            total: 1,
            ignored: [],
        });
        expect((await find('the')).total).toBe(3002);
    });

    it('should reject queries that match too much', async () => {
        const { find } = await createCommentaries(
            commentary('one', ['the '.repeat(100)])
        );
        await expect(find('the', { maxPostingsBytes: 50 })).rejects.toThrow(
            QueryTooBroadError
        );
    });
});

describe('getStemmer()', () => {
    const english = getStemmer('eng')!;
    it.each([
        ['justify justified justifieth justification justifications'],
        ['believe believed believeth believer'],
        ['sit sitteth sitting'],
        ['go goeth'],
        ['see seeth'],
        ['righteous righteousness'],
    ])('should connect %s', (words) => {
        expect(new Set(words.split(' ').map(english)).size).toBe(1);
    });

    it.each([
        ['nazareth', 'nazar'],
        ['teeth', 'tee'],
        ['twentieth', 'twentied'],
    ])('should keep %s apart from %s', (a, b) => {
        expect(english(a)).not.toBe(english(b));
    });

    it('should support German and Dutch', () => {
        expect(getStemmer('deu')!('sunden')).toBe(getStemmer('deu')!('sunde'));
        expect(getStemmer('nld')!('zonden')).toBe(getStemmer('nld')!('zonde'));
    });

    it.each([
        ['arb', 'كلام الكلام كلامي'],
        ['ces', 'hospodinu hospodina hospodine'],
        ['dan', 'hellig hellige helliget'],
        ['fin', 'kansa kansan kansalle'],
        ['fra', 'parle parler parlait'],
        ['hun', 'kiraly kiralynak kiralyi'],
        ['ita', 'nostro nostri nostra'],
        ['nob', 'hellig hellige'],
        ['por', 'morte morto mortos'],
        ['rus', 'народ народа народы'],
        ['spa', 'pecado pecados pecar'],
        ['swe', 'helig heliga heligt'],
        ['tur', 'halk halkın halkım'],
    ])('should connect words in %s', (language, words) => {
        const stem = getStemmer(language)!;
        expect(new Set(words.split(' ').map(stem)).size).toBe(1);
    });

    it.each([
        ['ces', 'pro', 'pri'],
        ['dan', 'hellig', 'hele'],
        ['ita', 'tempio', 'tempo'],
        ['nob', 'hellig', 'hele'],
        ['spa', 'peces', 'pecado'],
        ['swe', 'heliga', 'hela'],
    ])('should keep words apart in %s: %s and %s', (language, a, b) => {
        const stem = getStemmer(language)!;
        expect(stem(a)).not.toBe(stem(b));
    });

    it('should return null for other languages', () => {
        expect(getStemmer('ron')).toBeNull();
        expect(getStemmer('cmn')).toBeNull();
        expect(getStemmer(undefined)).toBeNull();
    });

    it('should not change words in other scripts', () => {
        expect(english('λογοσ')).toBe('λογοσ');
    });
});
