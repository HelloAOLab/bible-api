import { DOMParser, Element, Node } from 'linkedom';
import comparisonUsfm from './test/comparison.usfm';
import comparisonUsx from './test/comparison.usx';
import thirdJohnUsx from './test/engwebp-3jn.usx';
import thirdJohnUsfm from '../../../bible/engwebp/94-3JNengwebp.usfm';
import { generateDataset } from '../generation/dataset.js';
import { USXParser } from './usx-parser.js';
import { usfmToUsx } from './usfm-to-usx.js';
import type { Chapter, ParseTree, Verse } from './types.js';

Object.assign(globalThis, { Element, Node });

const parseUsx = (usx: string): ParseTree =>
    new USXParser(new DOMParser() as any).parse(usx);
const parse = (usfm: string) => parseUsx(usfmToUsx(usfm)!);

const chapters = (usfm: string) =>
    parse(`\\id GEN\n\\h Genesis\n${usfm}`).content.filter(
        (c): c is Chapter => c.type === 'chapter'
    );
const chapter = (usfm: string) => chapters(`\\c 1\n${usfm}`)[0]!;
const verses = (usfm: string) =>
    chapter(usfm)
        .content.filter((c): c is Verse => c.type === 'verse')
        .map((v) => [v.number, v.content]);

describe('usfmToUsx()', () => {
    // The .usx files were made by BibleMultiConverter, by running convertUsfmToUsx3() from
    // packages/helloao-cli/conversion.ts on the .usfm files.
    it.each([
        ['every common marker', comparisonUsfm, comparisonUsx],
        ['a real book with words', thirdJohnUsfm, thirdJohnUsx],
    ])(
        'should give the same result as BibleMultiConverter for %s',
        (_, usfm, usx) => {
            const expected = parseUsx(usx);
            expect(expected.content.length).toBeGreaterThan(0);
            expect(parse(usfm)).toEqual(expected);
        }
    );

    it.each([
        ['the target of a link', '\\v 1 See (\\ref Ps. 1:1|PSA 1:1\\ref*).'],
        ['a nested link', '\\v 1 See \\add (\\+ref Ps. 1:1|PSA 1:1\\+ref*).'],
        ['implied quotes', '\\v 1 See (Ps. 1:1).[’’]'],
        [
            'a picture',
            '\\v 1 See \\fig |src="a.jpg" size="col"\\fig*(Ps. 1:1).',
        ],
        [
            'an old picture',
            '\\v 1 See (Ps. 1:1).\\fig a|a.jpg|col|||b|1.1\\fig*',
        ],
        [
            'another verse number',
            '\\v 1 \\va 2\\va* \\vp 1b\\vp* See (Ps. 1:1).',
        ],
        [
            'a major title',
            '\\v 1 See\n\\ms BOOK 2\n\\mr (Ps. 2)\n\\p (Ps. 1:1).',
        ],
        ['a speaker', '\\v 1 See\n\\sp Beloved\n\\p (Ps. 1:1).'],
        [
            'a cross reference',
            '\\v 1 See\\x - \\xo 1:1 \\xt Ps. 2\\x* (Ps. 1:1).',
        ],
        ['a remark', '\\v 1 See (Ps. 1:1).\n\\rem Check this'],
        [
            'a sidebar',
            '\\v 1 See\n\\esb \\cat x\\cat*\n\\p Note\n\\esbe\n\\p (Ps. 1:1).',
        ],
        [
            'a milestone',
            '\\v 1 \\qt-s |sid="q1" who="A"\\*See (Ps. 1:1).\\qt-e |eid="q1"\\*',
        ],
        ['a chapter label', '\\cl Chapter One\n\\p\n\\v 1 See (Ps. 1:1).'],
        [
            'the attributes of a word',
            '\\v 1 \\w See|see\\w* (\\w Ps|x="1"\\w*. 1:1).',
        ],
        ['an introduction', '\\ip Hi \\bk x\\bk*\n\\p\n\\v 1 See (Ps. 1:1).'],
    ])('should leave out %s', (_, usfm) => {
        const [verse, ...others] = verses(`\\p\n${usfm}`);
        expect(others).toEqual([]);
        // The breaks between paragraphs are there on purpose.
        const text = (verse![1] as Verse['content'])
            .filter((c) => typeof c === 'string')
            .join(' ');
        expect(text).toBe('See (Ps. 1:1).');
    });

    it('should break lines of poetry that have the same level', () => {
        expect(verses('\\q1\n\\v 1 One\n\\q2 Two\n\\q2 Three')).toEqual([
            [
                1,
                [
                    { text: 'One', poem: 1 },
                    { text: 'Two', poem: 2 },
                    { lineBreak: true },
                    { text: 'Three', poem: 2 },
                ],
            ],
        ]);
    });

    it('should keep the text after a picture, and the words of table cells apart', () => {
        expect(
            verses(
                '\\p\n\\v 1 A \\fig a|src="a.jpg"\\fig* B\n\\tr \\th1 C \\th2 D\n\\tr \\tc1 E \\tcr2 F'
            )
        ).toEqual([[1, ['A B C D E F']]]);
    });

    it('should keep words of Jesus and words', () => {
        const { content, words } = chapter(
            '\\p\n\\v 1 He said, \\wj “\\+w Follow|strong="G0190" lemma="ἀκολουθέω" x-morph="V"\\+w* me”\\wj*.'
        );
        expect(content.at(-1)).toMatchObject({
            content: [
                'He said,',
                { text: '“Follow me”', wordsOfJesus: true },
                '.',
            ],
        });
        expect(words).toEqual({
            1: [
                {
                    contentIndex: 1,
                    start: 1,
                    end: 7,
                    strongs: ['G0190'],
                    lemma: 'ἀκολουθέω',
                    morph: 'V',
                },
            ],
        });
    });

    it('should keep words of Jesus around other markers and across verses', () => {
        const wj = (text: string) => ({ text, wordsOfJesus: true });
        expect(
            verses('\\p\n\\v 16 \\wj He gave \\add His\\add* only Son.\\wj* So')
        ).toEqual([[16, [wj('He gave His only Son.'), 'So']]]);
        expect(
            verses(
                '\\p \\wj \\v 16 “My teaching”\\wj* he said. \\wj “Sent \\add me\\add*. \\v 17 If (\\ref a|GEN 1\\ref*) \\add any\\add*. \\v 18 One”\\wj*'
            )
        ).toEqual([
            [16, [wj('“My teaching”'), 'he said.', wj('“Sent me.')]],
            [17, [wj('If (a) any.')]],
            [18, [wj('One”')]],
        ]);
    });

    it.each([
        ['\\fr 1:1 \\ft Text', 'Text'],
        ['\\fr 1:1-3 \\ft Text', 'Text'],
        ['\\fr 1.1: \\ft Text', 'Text'],
        ['\\ft Text', 'Text'],
        ['\\fr 15:25  \\ft 9:00 a.m.', '9:00 a.m.'],
        ['\\ft 9:00 a.m.', '9:00 a.m.'],
    ])('should read the footnote "%s"', (note, text) => {
        expect(chapter(`\\p\n\\v 1 A\\f + ${note}\\f* B`).footnotes).toEqual([
            expect.objectContaining({ caller: '+', text }),
        ]);
    });

    it('should end a footnote that was not closed at the next one or the next verse', () => {
        const result = chapter(
            '\\p\n\\v 1 A\\f + \\ft One\\f + \\ft Two\\f* B \\f + \\ft Three\n\\v 2 C'
        );
        expect(result.footnotes.map((f) => f.text)).toEqual([
            'One',
            'Two',
            'Three',
        ]);
        expect(result.content.at(-1)).toMatchObject({
            number: 2,
            content: ['C'],
        });
    });

    it('should restore the first verse if only its marker is missing', () => {
        // The Berean Standard Bible has 34 psalms like this.
        expect(
            verses(
                '\\s1 The Two Paths\n\\q1 Blessed is\n\\q2 the man\n\\q1\n\\v 2 But'
            )
        ).toEqual([
            [
                1,
                [
                    { text: 'Blessed is', poem: 1 },
                    { text: 'the man', poem: 2 },
                ],
            ],
            [2, [{ text: 'But', poem: 1 }]],
        ]);
        // These aren't verses.
        expect(verses('\\d Of David.\n\\q1\n\\v 2 But')).toHaveLength(1);
        expect(verses('\\p Text\n\\v 1 In')).toEqual([[1, ['In']]]);
        expect(verses('\\p Text\n\\v 5 In')).toEqual([[5, ['In']]]);
    });

    it('should not add headings before the next verse to the verse', () => {
        expect(
            chapter('\\p\n\\v 1 One\n\\s1 Heading\n\\b\n\\p\n\\v 2 Two').content
        ).toMatchObject([
            { type: 'line_break', paragraph: 'p' },
            { type: 'verse', content: ['One'] },
            { type: 'heading', content: ['Heading'] },
            { type: 'line_break' },
            { type: 'verse', content: ['Two'] },
        ]);
    });

    it('should read numbers in every form', () => {
        expect(
            verses(
                '\\p\n\\v 1a A\n\\v 2-3 B\n\\v 4\u200f-5 C\n\\v6 D\n\\v 7\n\\v 8,9 E\n\\v 10 11 days'
            )
        ).toEqual([
            [1, ['A']],
            [2, ['B']],
            [4, ['C']],
            [6, ['D']],
            [7, []],
            [8, ['E']],
            [10, ['11 days']],
        ]);
    });

    it('should handle Windows line endings, byte order marks and special characters', () => {
        const tree = parse(
            '\uFEFF\r\n\\id gen Name\r\n\\h Genesis\r\n\\c 1\r\n\\p\r\n\\v 1 a<b>&"\u0000\uD800\r\nc~d // e\r\n'
        );
        expect(tree).toMatchObject({
            id: 'GEN',
            header: 'Genesis',
            content: [
                {
                    content: [
                        { type: 'line_break' },
                        { number: 1, content: ['a<b>&" c d e'] },
                    ],
                },
            ],
        });
    });

    it.each([
        [
            '\\id GEN\n\\v 1 Text',
            '(2, 1, \\v) Cannot parse a verse without chapter information!',
        ],
        [
            '\\id GEN\n\\c one',
            '(2, 1, \\c) The first word token after a chapter marker must be parsable to an integer!',
        ],
        [
            '\\id GEN\n\\c 1\n\\p Text \\v x',
            '(3, 9, \\v) The first word token after a verse marker must be parsable to an integer!',
        ],
        [
            '\\id GEN\n\\c 1\n\\v 99999',
            '(3, 1, \\v) "99999" is not a verse number!',
        ],
        [
            // The preprocessing doesn't move it.
            '\\id GEN\n\\c 1\n\\v 1 \\wj a \\add b\\add*\\wj* [”]\\c x',
            '(3, 31, \\c) The first word token after a chapter marker must be parsable to an integer!',
        ],
        [
            `\\id GEN\n\\c 1\n\\v 1 ${'\\+add '.repeat(50)}`,
            '(3, 246, \\+add) Too many markers are not closed!',
        ],
    ])('should say where the problem in %j is', (usfm, message) => {
        expect(() => usfmToUsx(usfm)).toThrow(message);
    });

    it('should return null if there is no book ID', () => {
        expect(usfmToUsx('\\h Genesis\n\\c 1\n\\p\n\\v 1 Text')).toBeNull();
        expect(usfmToUsx('')).toBeNull();
    });

    it('should be used by generateDataset()', () => {
        const metadata = {
            id: 'test',
            name: 'Test',
            englishName: 'Test',
            shortName: 'TST',
            language: 'eng',
            direction: 'ltr' as const,
            website: '',
            licenseUrl: '',
        };
        const [usfm, usx] = [
            { fileType: 'usfm' as const, content: comparisonUsfm },
            { fileType: 'usx' as const, content: comparisonUsx },
        ].map((file) =>
            generateDataset([{ ...file, metadata }], new DOMParser() as any)
        );
        expect(usfm!.translations[0]!.books[0]!.chapters).toHaveLength(3);
        expect(usfm!.translations).toEqual(usx!.translations);
    });
});
