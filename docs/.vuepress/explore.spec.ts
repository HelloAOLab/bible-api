import {
    chapterBlocks,
    pickChapter,
    searchTranslations,
    type Book,
    type ChapterItem,
    type Translation,
} from './explore';

const translation = (
    id: string,
    name: string,
    englishName: string,
    language: string,
    languageEnglishName?: string,
    languageName = languageEnglishName
) =>
    ({
        id,
        name,
        englishName,
        language,
        languageEnglishName,
        languageName,
    }) as Translation;

const translations = [
    translation(
        'spa_rv',
        'Reina Valera',
        'Reina Valera',
        'spa',
        'Spanish',
        'español'
    ),
    translation(
        'BSB',
        'Berean Standard Bible',
        'Berean Standard Bible',
        'eng',
        'English'
    ),
    translation(
        'deu_l12',
        'Lutherbibel 1912',
        'German Luther Bible 1912',
        'deu',
        'German',
        'Deutsch'
    ),
    translation(
        'eng_asv',
        'American Standard Version',
        'American Standard Version',
        'eng',
        'English'
    ),
    translation('agd_nt', 'Agarabi NT', 'Agarabi NT', 'agd', 'Agarabi'),
    translation(
        'arb_vdv',
        'الكتاب المقدس',
        'Arabic Van Dyck Bible',
        'arb',
        'Arabic',
        'العربية'
    ),
    translation('plj_tsc', 'Zul', 'Zul', 'plj'),
];

const found = (query: string) =>
    searchTranslations(translations, query).map(
        (group) =>
            `${group.name}: ${group.translations.map((t) => t.id).join(' ')}`
    );

describe('searchTranslations', () => {
    it('should list every translation by language when nothing is typed', () => {
        expect(found(' ')).toEqual([
            'Agarabi: agd_nt',
            'Arabic: arb_vdv',
            'English: eng_asv BSB',
            'German: deu_l12',
            'plj: plj_tsc',
            'Spanish: spa_rv',
        ]);
    });

    it.each([
        ['bsb', ['English: BSB']],
        ['deutsch', ['German: deu_l12']],
        ['العربية', ['Arabic: arb_vdv']],
        ['espanol', ['Spanish: spa_rv']],
        ['german 1912', ['German: deu_l12']],
        ['klingon', []],
    ])('should find %s', (query, expected) => {
        expect(found(query)).toEqual(expected);
    });

    it('should put languages that start with the search first', () => {
        expect(found('arab')).toEqual(['Arabic: arb_vdv', 'Agarabi: agd_nt']);
    });
});

describe('pickChapter', () => {
    const book = (id: string, first: number, last: number) =>
        ({ id, firstChapterNumber: first, lastChapterNumber: last }) as Book;
    const books = [book('GEN', 1, 50), book('JHN', 1, 21), book('REV', 2, 22)];

    it.each([
        ['keep the open chapter', books, 'GEN', 50, 'GEN', 50],
        ['start the book when it is too short', books, 'JHN', 30, 'JHN', 1],
        ['start the book when it begins later', books, 'REV', 1, 'REV', 2],
        ['open John 3 when the book is missing', books, 'TOB', 9, 'JHN', 3],
        ['open the first book', [book('JON', 2, 4)], 'TOB', 9, 'JON', 2],
    ])('should %s', (_, list, current, chapter, id, number) => {
        expect(pickChapter(list, { book: current, chapter })).toEqual({
            book: id,
            chapter: number,
        });
    });

    it('should open nothing in a translation without books', () => {
        expect(pickChapter([], { book: 'JHN', chapter: 3 })).toBeUndefined();
    });
});

/**
 * Writes blocks out as text: `#` for a heading, `>` for each level of poetry,
 * `~` for a descriptive line, `[1]` for a verse and `(1)` for a footnote.
 */
const show = (content: ChapterItem[], noteIds: number[] = []) =>
    chapterBlocks(
        content,
        noteIds.map((noteId) => ({ noteId, text: '' }))
    ).map((block) =>
        block.type === 'heading'
            ? `# ${block.text}`
            : block.lines
                  .map(
                      (line) =>
                          '>'.repeat(line.indent) +
                          (line.descriptive ? '~' : '') +
                          line.parts
                              .map((part) =>
                                  'text' in part
                                      ? part.text
                                      : 'verse' in part
                                        ? `[${part.verse}]`
                                        : `(${part.note})`
                              )
                              .join('')
                  )
                  .join('\n')
    );

const verse = (
    number: number,
    ...content: Extract<ChapterItem, { type: 'verse' }>['content']
): ChapterItem => ({ type: 'verse', number, content });

describe('chapterBlocks', () => {
    it('should split prose into headings and paragraphs', () => {
        expect(
            show([
                { type: 'heading', content: ['Jesus and', 'Nicodemus'] },
                { type: 'line_break' },
                verse(1, 'Now there was a man.'),
                verse(2, 'He came to Jesus.'),
                { type: 'line_break' },
                { type: 'line_break' },
                verse(3, 'Jesus replied.'),
            ])
        ).toEqual([
            '# Jesus and Nicodemus',
            '[1]Now there was a man. [2]He came to Jesus.',
            '[3]Jesus replied.',
        ]);
    });

    it('should lay out poetry in lines', () => {
        // BSB Psalm 3:1-2
        expect(
            show(
                [
                    verse(
                        1,
                        { text: 'A Psalm of David.', descriptive: true },
                        { lineBreak: true },
                        {
                            text: 'O LORD, how my foes have increased!',
                            poem: 1,
                        },
                        { text: 'How many rise up against me!', poem: 2 }
                    ),
                    verse(
                        2,
                        { text: 'Many say of me,', poem: 1 },
                        { text: '“God will not deliver him.”', poem: 2 },
                        'Selah',
                        { noteId: 5 }
                    ),
                ],
                [5]
            )
        ).toEqual([
            [
                '~[1]A Psalm of David.',
                '>O LORD, how my foes have increased!',
                '>>How many rise up against me!',
                '>[2]Many say of me,',
                '>>“God will not deliver him.”',
                '>Selah(1)',
            ].join('\n'),
        ]);
    });

    it('should only split poetry of the same level at a line break or verse', () => {
        expect(
            show(
                [
                    verse(
                        1,
                        { text: 'one', poem: 1 },
                        { noteId: 7 },
                        { text: 'line', poem: 1 },
                        { lineBreak: true },
                        { text: 'next', poem: 1 }
                    ),
                    verse(2, { text: 'verse', poem: 1 }),
                ],
                [7]
            )
        ).toEqual(['>[1]one(1) line\n>next\n>[2]verse']);
    });

    it('should not indent prose that follows poetry in a new verse', () => {
        expect(
            show([
                verse(1, 'It is written:', { text: 'A voice', poem: 1 }),
                verse(2, 'John came.'),
            ])
        ).toEqual(['[1]It is written:\n>A voice\n[2]John came.']);
    });

    it('should not add a space between a bracket and a verse number', () => {
        // cmn_cu1 John 3:23-24
        expect(show([verse(23, '受洗。（'), verse(24, '那时')])).toEqual([
            '[23]受洗。（[24]那时',
        ]);
    });

    it('should keep verses apart in scripts without spaces', () => {
        // tha_kjv Psalm 3:1-2
        expect(show([verse(1, 'ข้าพระองค์'), verse(2, 'มี')])).toEqual([
            '[1]ข้าพระองค์ [2]มี',
        ]);
    });

    it('should start paragraphs and headings in the middle of a verse', () => {
        expect(
            show([
                verse(
                    1,
                    'One.',
                    { lineBreak: true, paragraph: 'p' },
                    'Two.',
                    { heading: 'Three' },
                    'Four.'
                ),
            ])
        ).toEqual(['[1]One.', 'Two.', '# Three', 'Four.']);
    });

    it('should show a Hebrew subtitle on a line of its own', () => {
        expect(
            show([
                { type: 'hebrew_subtitle', content: ['A Psalm of David.'] },
                verse(1, 'LORD, how are they increased!'),
            ])
        ).toEqual(['~A Psalm of David.', '[1]LORD, how are they increased!']);
    });

    it('should number footnotes in order and leave out missing ones', () => {
        expect(
            show([verse(1, 'a', { noteId: 30 }, 'b', { noteId: 9 }, 'c')], [30])
        ).toEqual(['[1]a(1) b c']);
    });

    it('should keep the number of an empty verse', () => {
        expect(show([verse(36, 'a'), verse(37), verse(38, 'b')])).toEqual([
            '[36]a [37] [38]b',
        ]);
    });

    it.each([
        [
            'words',
            ['that He gave', 'His one and only'],
            'that He gave His one and only',
        ],
        [
            'a closing quote',
            ['born again.', { noteId: 1 }, '”'],
            'born again.(1)”',
        ],
        ['a comma', ['I am he', ', he said'], 'I am he, he said'],
        ['an opening quote', ['He said, “', 'Come'], 'He said, “Come'],
        ['a quotation', ['Jesus replied,', '“Truly'], 'Jesus replied, “Truly'],
        ['Chinese', ['神爱世人', '甚至'], '神爱世人甚至'],
        ['Arabic', ['قال', '، ثم'], 'قال، ثم'],
        ['its own space', ['He was ', 'there'], 'He was there'],
    ])('should space %s', (_, content, expected) => {
        expect(show([verse(1, ...content)], [1])).toEqual([`[1]${expected}`]);
    });
});
