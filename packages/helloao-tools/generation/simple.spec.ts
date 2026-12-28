import { ChapterData, ChapterVerse } from './common-types.js';
import {
    simplifyChapter,
    simplifyCommentaryChapter,
    simplifyVerse,
    simplifyVerseContent,
} from './simple.js';
import { UsfmParser } from '../parser/usfm-parser.js';

describe('simplifyVerse()', () => {
    it('should concatenate string content', () => {
        const verse: ChapterVerse = {
            type: 'verse',
            number: 1,
            content: ['In ', 'the ', 'beginning'],
        };

        expect(simplifyVerse(verse)).toEqual({
            type: 'verse',
            number: 1,
            text: 'In the beginning',
            footnotes: [],
        });
    });

    it('should include the text from formatted content', () => {
        const verse: ChapterVerse = {
            type: 'verse',
            number: 1,
            content: ['Hello ', { text: 'world' }, '!'],
        };

        expect(simplifyVerse(verse)).toEqual({
            type: 'verse',
            number: 1,
            text: 'Hello world!',
            footnotes: [],
        });
    });

    it('should start a new line for inline line breaks', () => {
        const verse: ChapterVerse = {
            type: 'verse',
            number: 1,
            content: ['Line 1', { lineBreak: true }, 'Line 2'],
        };

        expect(simplifyVerse(verse).text).toBe('Line 1\nLine 2');
    });

    it('records the offset and style of an inline paragraph', () => {
        const verse: ChapterVerse = {
            type: 'verse',
            number: 1,
            content: [
                'Au commencement',
                { lineBreak: true, paragraph: 'p' },
                'Dieu créa',
            ],
        };
        expect(simplifyVerse(verse)).toMatchObject({
            text: 'Au commencement\nDieu créa',
            paragraphs: [{ offset: 16, style: 'p' }],
        });
    });

    it('adjusts paragraph offsets when verse text is trimmed', () => {
        const verse: ChapterVerse = {
            type: 'verse',
            number: 1,
            content: [
                '  First ',
                { lineBreak: true, paragraph: 'p' },
                'Second  ',
            ],
        };
        expect(simplifyVerse(verse)).toMatchObject({
            text: 'First\nSecond',
            paragraphs: [{ offset: 6, style: 'p' }],
        });
    });

    it('should not add a line break when the text already ends with one', () => {
        const verse: ChapterVerse = {
            type: 'verse',
            number: 1,
            content: [
                'Line 1',
                { lineBreak: true },
                { lineBreak: true },
                'Line 2',
            ],
        };

        expect(simplifyVerse(verse).text).toBe('Line 1\nLine 2');
    });

    it('should trim the trailing line break that poem verses can end with', () => {
        const verse: ChapterVerse = {
            type: 'verse',
            number: 1,
            content: ['Line 1', { lineBreak: true }],
        };

        expect(simplifyVerse(verse).text).toBe('Line 1');
    });

    it('should place each line of poetry on its own line', () => {
        const verse: ChapterVerse = {
            type: 'verse',
            number: 1,
            content: [
                { text: 'God is our refuge and strength,', poem: 1 },
                { text: 'a very present help in trouble.', poem: 2 },
            ],
        };

        const simplified = simplifyVerse(verse);

        expect(simplified.text).toBe(
            'God is our refuge and strength,\na very present help in trouble.'
        );
        expect(simplified.poem).toEqual([
            { start: 0, end: 31, level: 1 },
            { start: 32, end: 63, level: 2 },
        ]);
        expect(
            simplified.poem!.map((p) => simplified.text.slice(p.start, p.end))
        ).toEqual([
            'God is our refuge and strength,',
            'a very present help in trouble.',
        ]);
    });

    it('should record the ranges that contain the Words of Jesus', () => {
        const verse: ChapterVerse = {
            type: 'verse',
            number: 5,
            content: [
                'Jesus said to the centurion, ',
                {
                    text: '“Go your way. Let it be done for you as you have believed.”',
                    wordsOfJesus: true,
                },
                ' His servant was healed in that hour.',
            ],
        };

        const simplified = simplifyVerse(verse);

        expect(simplified.wordsOfJesus).toEqual([{ start: 29, end: 88 }]);
        expect(
            simplified.text.slice(
                simplified.wordsOfJesus![0].start,
                simplified.wordsOfJesus![0].end
            )
        ).toBe('“Go your way. Let it be done for you as you have believed.”');
    });

    it('should merge Words of Jesus ranges that are next to each other', () => {
        const verse: ChapterVerse = {
            type: 'verse',
            number: 3,
            content: [
                {
                    text: '“Blessed are the poor in spirit,',
                    poem: 1,
                    wordsOfJesus: true,
                },
                {
                    text: 'for theirs is the Kingdom of Heaven.',
                    poem: 2,
                    wordsOfJesus: true,
                },
            ],
        };

        const simplified = simplifyVerse(verse);

        expect(simplified.text).toBe(
            '“Blessed are the poor in spirit,\nfor theirs is the Kingdom of Heaven.'
        );
        expect(simplified.wordsOfJesus).toEqual([{ start: 0, end: 69 }]);
        expect(simplified.poem).toEqual([
            { start: 0, end: 32, level: 1 },
            { start: 33, end: 69, level: 2 },
        ]);
    });

    it('should not merge Words of Jesus ranges that are separated by other text', () => {
        const verse: ChapterVerse = {
            type: 'verse',
            number: 1,
            content: [
                { text: 'Follow me,', wordsOfJesus: true },
                ' he said, ',
                {
                    text: 'and I will make you fishers of men.',
                    wordsOfJesus: true,
                },
            ],
        };

        expect(simplifyVerse(verse).wordsOfJesus).toEqual([
            { start: 0, end: 10 },
            { start: 20, end: 55 },
        ]);
    });

    it('should record inline headings', () => {
        const verse: ChapterVerse = {
            type: 'verse',
            number: 1,
            content: [
                'The end of the matter.',
                { heading: 'A New Section' },
                'The beginning of the next.',
            ],
        };

        const simplified = simplifyVerse(verse);

        expect(simplified.text).toBe(
            'The end of the matter. The beginning of the next.'
        );
        expect(simplified.headings).toEqual([
            { offset: 22, text: 'A New Section' },
        ]);
    });
});

describe('simplifyVerseContent() spacing', () => {
    const wj = (text: string) => ({ text, wordsOfJesus: true });
    const footnotes = new Map(
        [17, 18].map((noteId) => [
            noteId,
            { noteId, text: 'Note', caller: '+' },
        ])
    );
    const textOf = (content: ChapterVerse['content']) =>
        simplifyVerseContent(content, footnotes).text;

    it('should keep words apart when text is directly adjacent, with correct offsets', () => {
        // BSB John 3:16
        const content: ChapterVerse['content'] = [
            wj('For God so loved the world that He gave'),
            'His one and only',
            { noteId: 17 },
            'Son, that everyone',
        ];
        const simplified = simplifyVerseContent(content, footnotes, new Set(), [
            { contentIndex: 0, start: 35, end: 39, strongs: ['G1325'] },
            { contentIndex: 1, start: 0, end: 3, strongs: ['G0846'] },
            { contentIndex: 3, start: 0, end: 3, strongs: ['G5207'] },
        ]);

        expect(simplified.text).toBe(
            'For God so loved the world that He gave His one and only Son, that everyone'
        );
        expect(simplified.wordsOfJesus).toEqual([{ start: 0, end: 39 }]);
        expect(simplified.footnotes).toMatchObject([
            { noteId: 17, offset: 56 },
        ]);
        expect(
            simplified.words.map((w) => simplified.text.slice(w.start, w.end))
        ).toEqual(['gave', 'His', 'Son']);
    });

    it('should not include the added space in the ranges on either side of it', () => {
        const simplified = simplifyVerseContent([
            { text: 'The first line', poem: 1 },
            'and prose',
            wj('Follow me'),
            'he said',
        ]);

        expect(simplified.text).toBe(
            'The first line and prose Follow me he said'
        );
        expect(simplified.poem).toEqual([{ start: 0, end: 14, level: 1 }]);
        expect(simplified.wordsOfJesus).toEqual([{ start: 25, end: 34 }]);
    });

    it.each<[string, ChapterVerse['content'], string]>([
        ['Luke 6:35', [wj('do good'), 'to them'], 'do good to them'],
        ['Revelation 22:13', [wj('I'), 'am the Alpha'], 'I am the Alpha'],
        [
            'an opening quote',
            ['He answered,', wj('“It is')],
            'He answered, “It is',
        ],
        ['a closing quote', [wj('“Come.”'), 'Then he'], '“Come.” Then he'],
        [
            'a parenthesis',
            [wj('“Ephphatha!”'), '(which'],
            '“Ephphatha!” (which',
        ],
        ['a number', [wj('walked'), '300 years'], 'walked 300 years'],
        ['German quotes', [wj('„Komm!“'), 'sagte er'], '„Komm!“ sagte er'],
        ['Swedish quotes', ['Han sade:', wj('”Kom”')], 'Han sade: ”Kom”'],
        [
            'French quotes',
            ['Il dit :', wj('« Viens »'), 'et'],
            'Il dit : « Viens » et',
        ],
        [
            'a quote on its own',
            ['He replied.', wj('“'), 'You'],
            'He replied. “You',
        ],
        [
            'a leading apostrophe',
            ['horen;', wj("'s morgens")],
            "horen; 's morgens",
        ],
        [
            'a dash with a space',
            [wj('the ages —'), 'Selah'],
            'the ages — Selah',
        ],
        ['Hindi', [wj('विश्वास'), 'राई के'], 'विश्वास राई के'],
        ['Korean', [wj('하나님이'), '세상을'], '하나님이 세상을'],
    ])('should add a space for %s', (_, content, expected) => {
        expect(textOf(content)).toBe(expected);
    });

    it.each<[string, ChapterVerse['content'], string]>([
        ['a comma', [wj('I am he'), ', he said'], 'I am he, he said'],
        ['a closing quote', ['‘Who?', wj('”')], '‘Who?”'],
        [
            'a closing quote and more text',
            ['“Go.', wj('” So he')],
            '“Go.” So he',
        ],
        ['nested closing quotes', [wj('‘Walk.’'), '”'], '‘Walk.’”'],
        ['a closing parenthesis', ['(the Sea', wj(').')], '(the Sea).'],
        ['an opening quote', ['said, “', wj('Come')], 'said, “Come'],
        [
            'an opening parenthesis',
            ['(', wj('let the reader')],
            '(let the reader',
        ],
        ['a contraction', [wj('God'), '’s word'], 'God’s word'],
        ['a dash', [wj('sins”'), '—he said'], 'sins”—he said'],
        ['a combining mark', [wj('क'), 'ि'], 'कि'],
        ['an Arabic comma', [wj('قال'), '، ثم'], 'قال، ثم'],
        ['a danda', [wj('किया'), '।'], 'किया।'],
        ['Chinese', [wj('神爱世人'), '甚至'], '神爱世人甚至'],
        [
            'Chinese quotes',
            ['耶稣说：', wj('“来吧。”'), '他'],
            '耶稣说：“来吧。”他',
        ],
        [
            'Japanese',
            ['イエスは', wj('「来なさい」'), 'と'],
            'イエスは「来なさい」と',
        ],
        ['Thai', [wj('พระเจ้า'), 'ทรงรัก'], 'พระเจ้าทรงรัก'],
    ])('should not add a space for %s', (_, content, expected) => {
        expect(textOf(content)).toBe(expected);
    });

    it('should use the same rules for text that is separated by footnotes', () => {
        const notes = [{ noteId: 17 }, { noteId: 18 }];

        expect(textOf(['gave', ...notes, 'His'])).toBe('gave His');
        expect(textOf(['your offspring.', ...notes, '” So'])).toBe(
            'your offspring.” So'
        );
        expect(textOf(['神', ...notes, '創造'])).toBe('神創造');
    });

    it('should not split words when the whitespace in the source was kept', () => {
        // The Lockman parser does not trim the text around formatting.
        expect(
            textOf(['He was ', { text: 'un' }, 'willing to ', wj('go')])
        ).toBe('He was unwilling to go');
        // Markers are still replaced with a space.
        expect(textOf(['He ', wj('was'), { noteId: 17 }, 'there'])).toBe(
            'He was there'
        );
    });

    it('should restore the spaces that the USFM parser trims', () => {
        const tree = new UsfmParser().parse(
            '\\id JHN\n\\c 3\n\\v 16 \\wj For God gave \\wj*His Son, \\wj “Come”\\wj*, he said.'
        );
        const chapter = tree.content.find((c) => c.type === 'chapter')!;
        const verse = chapter.content.find((c) => c.type === 'verse')!;

        expect(verse.content).toEqual([
            wj('For God gave'),
            'His Son,',
            wj('“Come”'),
            ', he said.',
        ]);
        expect(textOf(verse.content as ChapterVerse['content'])).toBe(
            'For God gave His Son, “Come”, he said.'
        );
    });
});

describe('simplifyChapter()', () => {
    it('should flatten the chapter content', () => {
        const chapter: ChapterData = {
            number: 1,
            content: [
                {
                    type: 'heading',
                    content: ['The', 'Creation'],
                },
                { type: 'line_break', paragraph: 'p' },
                {
                    type: 'verse',
                    number: 1,
                    content: [
                        'In the beginning God created the heavens and the earth.',
                    ],
                },
            ],
            footnotes: [],
        };

        expect(simplifyChapter(chapter).chapter).toEqual({
            number: 1,
            content: [
                {
                    type: 'heading',
                    text: 'The Creation',
                },
                { type: 'line_break', paragraph: 'p' },
                {
                    type: 'verse',
                    number: 1,
                    text: 'In the beginning God created the heavens and the earth.',
                    footnotes: [],
                },
            ],
            footnotes: [],
        });
    });

    it('should place footnotes on the verse that references them', () => {
        const chapter: ChapterData = {
            number: 1,
            content: [
                {
                    type: 'verse',
                    number: 6,
                    content: [
                        'And God said, “Let there be an expanse',
                        {
                            noteId: 2,
                        },
                        'between the waters, to separate the waters from the waters.”',
                    ],
                },
            ],
            footnotes: [
                {
                    noteId: 2,
                    text: 'Or a firmament',
                    reference: {
                        chapter: 1,
                        verse: 6,
                    },
                    caller: '+',
                },
            ],
        };

        const { chapter: simplified } = simplifyChapter(chapter);
        const verse = simplified.content[0];

        if (verse.type !== 'verse') {
            throw new Error('Expected a verse');
        }

        expect(verse.text).toBe(
            'And God said, “Let there be an expanse between the waters, to separate the waters from the waters.”'
        );
        expect(verse.footnotes).toEqual([
            {
                noteId: 2,
                offset: 38,
                text: 'Or a firmament',
                caller: '+',
            },
        ]);
        expect(verse.text.slice(0, 38)).toBe(
            'And God said, “Let there be an expanse'
        );
        expect(simplified.footnotes).toEqual([]);
    });

    it('should place footnotes that occur at the end of a verse at the end of the text', () => {
        const chapter: ChapterData = {
            number: 1,
            content: [
                {
                    type: 'verse',
                    number: 1,
                    content: ['In the beginning.', { noteId: 0 }],
                },
            ],
            footnotes: [
                {
                    noteId: 0,
                    text: 'Or in a beginning',
                    caller: '+',
                },
            ],
        };

        const { chapter: simplified } = simplifyChapter(chapter);
        const verse = simplified.content[0];

        if (verse.type !== 'verse') {
            throw new Error('Expected a verse');
        }

        expect(verse.text).toBe('In the beginning.');
        expect(verse.footnotes).toEqual([
            {
                noteId: 0,
                offset: 17,
                text: 'Or in a beginning',
                caller: '+',
            },
        ]);
    });

    it('should use the footnote reference when the verse does not contain a marker', () => {
        const chapter: ChapterData = {
            number: 1,
            content: [
                {
                    type: 'verse',
                    number: 1,
                    content: ['In the beginning.'],
                },
            ],
            footnotes: [
                {
                    noteId: 0,
                    text: 'Or in a beginning',
                    reference: {
                        chapter: 1,
                        verse: 1,
                    },
                    caller: '+',
                },
            ],
        };

        const { chapter: simplified } = simplifyChapter(chapter);
        const verse = simplified.content[0];

        if (verse.type !== 'verse') {
            throw new Error('Expected a verse');
        }

        expect(verse.footnotes).toEqual([
            {
                noteId: 0,
                offset: 17,
                text: 'Or in a beginning',
                caller: '+',
            },
        ]);
        expect(simplified.footnotes).toEqual([]);
    });

    it('should keep footnotes that cannot be matched to a verse on the chapter', () => {
        const chapter: ChapterData = {
            number: 1,
            content: [
                {
                    type: 'verse',
                    number: 1,
                    content: ['In the beginning.'],
                },
            ],
            footnotes: [
                {
                    noteId: 0,
                    text: 'A note about the chapter',
                    caller: '+',
                },
            ],
        };

        const { chapter: simplified } = simplifyChapter(chapter);
        const verse = simplified.content[0];

        if (verse.type !== 'verse') {
            throw new Error('Expected a verse');
        }

        expect(verse.footnotes).toEqual([]);
        expect(simplified.footnotes).toEqual([
            {
                noteId: 0,
                text: 'A note about the chapter',
                caller: '+',
            },
        ]);
    });

    it('should simplify Hebrew Subtitles', () => {
        const chapter: ChapterData = {
            number: 3,
            content: [
                {
                    type: 'hebrew_subtitle',
                    content: [
                        'A Psalm of David, when he fled from Absalom his son.',
                    ],
                },
            ],
            footnotes: [],
        };

        expect(simplifyChapter(chapter).chapter.content).toEqual([
            {
                type: 'hebrew_subtitle',
                text: 'A Psalm of David, when he fled from Absalom his son.',
                footnotes: [],
            },
        ]);
    });

    it('should keep footnote offsets inside the text when trailing whitespace is trimmed', () => {
        const chapter: ChapterData = {
            number: 1,
            content: [
                {
                    type: 'verse',
                    number: 1,
                    content: [
                        'In the beginning.',
                        { noteId: 0 },
                        { lineBreak: true },
                    ],
                },
            ],
            footnotes: [
                {
                    noteId: 0,
                    text: 'Or in a beginning',
                    caller: '+',
                },
            ],
        };

        const { chapter: simplified } = simplifyChapter(chapter);
        const verse = simplified.content[0];

        if (verse.type !== 'verse') {
            throw new Error('Expected a verse');
        }

        expect(verse.text).toBe('In the beginning.');
        expect(verse.footnotes[0].offset).toBe(17);
    });
});

describe('simplifyChapter() word annotations', () => {
    it('should remap the offsets of a word in a single-string verse', () => {
        const chapter: ChapterData = {
            number: 1,
            content: [
                {
                    type: 'verse',
                    number: 1,
                    content: [
                        'In the beginning was the Word, and the Word was with God.',
                    ],
                },
            ],
            footnotes: [],
        };

        const simplified = simplifyChapter(chapter, {
            '1': [
                {
                    contentIndex: 0,
                    start: 7,
                    end: 16,
                    strongs: ['G0746'],
                },
            ],
        });

        expect(simplified.words).toEqual({
            '1': [
                {
                    start: 7,
                    end: 16,
                    strongs: ['G0746'],
                },
            ],
        });

        const verse = simplified.chapter.content[0];
        if (verse.type !== 'verse') {
            throw new Error('Expected a verse');
        }
        expect(verse.text.slice(7, 16)).toBe('beginning');
    });

    it('should remap words that are anchored to later content items', () => {
        const chapter: ChapterData = {
            number: 3,
            content: [
                {
                    type: 'verse',
                    number: 3,
                    content: [
                        {
                            text: '“Blessed are the poor in spirit,',
                            poem: 1,
                            wordsOfJesus: true,
                        },
                        {
                            text: 'for theirs is the Kingdom of Heaven.',
                            poem: 2,
                            wordsOfJesus: true,
                        },
                    ],
                },
            ],
            footnotes: [],
        };

        const simplified = simplifyChapter(chapter, {
            // "Blessed" in the first line, and "Kingdom" in the second.
            '3': [
                { contentIndex: 0, start: 1, end: 8, strongs: ['G3107'] },
                { contentIndex: 1, start: 18, end: 25, strongs: ['G0932'] },
            ],
        });

        const verse = simplified.chapter.content[0];
        if (verse.type !== 'verse') {
            throw new Error('Expected a verse');
        }

        expect(
            simplified.words['3'].map((w) => verse.text.slice(w.start, w.end))
        ).toEqual(['Blessed', 'Kingdom']);
    });

    it('should remap words across the space that replaces a footnote marker', () => {
        const chapter: ChapterData = {
            number: 1,
            content: [
                {
                    type: 'verse',
                    number: 6,
                    content: [
                        'And God said, “Let there be an expanse',
                        { noteId: 2 },
                        'between the waters.”',
                    ],
                },
            ],
            footnotes: [
                {
                    noteId: 2,
                    text: 'Or a firmament',
                    caller: '+',
                },
            ],
        };

        const simplified = simplifyChapter(chapter, {
            '6': [
                // "expanse" in the first item, "waters" in the third.
                { contentIndex: 0, start: 31, end: 38, strongs: ['H7549'] },
                { contentIndex: 2, start: 12, end: 18, strongs: ['H4325'] },
            ],
        });

        const verse = simplified.chapter.content[0];
        if (verse.type !== 'verse') {
            throw new Error('Expected a verse');
        }

        expect(
            simplified.words['6'].map((w) => verse.text.slice(w.start, w.end))
        ).toEqual(['expanse', 'waters']);
    });

    it('should keep word offsets inside the text when trailing whitespace is trimmed', () => {
        const chapter: ChapterData = {
            number: 1,
            content: [
                {
                    type: 'verse',
                    number: 1,
                    content: ['In the beginning.', { lineBreak: true }],
                },
            ],
            footnotes: [],
        };

        const simplified = simplifyChapter(chapter, {
            '1': [{ contentIndex: 0, start: 7, end: 16, strongs: ['H7225'] }],
        });

        const verse = simplified.chapter.content[0];
        if (verse.type !== 'verse') {
            throw new Error('Expected a verse');
        }

        expect(verse.text).toBe('In the beginning.');
        expect(simplified.words['1']).toEqual([
            { start: 7, end: 16, strongs: ['H7225'] },
        ]);
    });

    it('should drop words that are anchored to content that has no text', () => {
        const chapter: ChapterData = {
            number: 1,
            content: [
                {
                    type: 'verse',
                    number: 1,
                    content: ['In the beginning.', { lineBreak: true }],
                },
            ],
            footnotes: [],
        };

        const simplified = simplifyChapter(chapter, {
            '1': [{ contentIndex: 1, start: 0, end: 5, strongs: ['H7225'] }],
        });

        expect(simplified.words).toEqual({});
    });

    it('should carry all of the annotation properties through', () => {
        const chapter: ChapterData = {
            number: 1,
            content: [
                {
                    type: 'verse',
                    number: 1,
                    content: ['In the beginning.'],
                },
            ],
            footnotes: [],
        };

        const simplified = simplifyChapter(chapter, {
            '1': [
                {
                    contentIndex: 0,
                    start: 7,
                    end: 16,
                    strongs: ['H7225'],
                    lemma: 'רֵאשִׁית',
                    morph: 'He,Ncfsa',
                    srcloc: 'wlc/1:1.2',
                    occurrence: 1,
                    occurrences: 1,
                },
            ],
        });

        expect(simplified.words['1']).toEqual([
            {
                start: 7,
                end: 16,
                strongs: ['H7225'],
                lemma: 'רֵאשִׁית',
                morph: 'He,Ncfsa',
                srcloc: 'wlc/1:1.2',
                occurrence: 1,
                occurrences: 1,
            },
        ]);
    });

    it('should return no words when the chapter has no annotations', () => {
        const chapter: ChapterData = {
            number: 1,
            content: [
                {
                    type: 'verse',
                    number: 1,
                    content: ['In the beginning.'],
                },
            ],
            footnotes: [],
        };

        expect(simplifyChapter(chapter).words).toEqual({});
    });
});

describe('simplifyCommentaryChapter()', () => {
    it('should simplify the verses and keep the introduction', () => {
        expect(
            simplifyCommentaryChapter({
                number: 1,
                introduction: 'An introduction to the chapter.',
                content: [
                    {
                        type: 'verse',
                        number: 1,
                        content: ['Some ', 'commentary.'],
                    },
                ],
            })
        ).toEqual({
            number: 1,
            introduction: 'An introduction to the chapter.',
            content: [
                {
                    type: 'verse',
                    number: 1,
                    text: 'Some commentary.',
                    footnotes: [],
                },
            ],
        });
    });

    it('should omit the introduction when there is none', () => {
        expect(
            simplifyCommentaryChapter({
                number: 1,
                content: [],
            })
        ).toEqual({
            number: 1,
            content: [],
        });
    });
});
