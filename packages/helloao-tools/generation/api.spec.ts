import {
    completeTranslationApiLink,
    GenerateApiOptions,
    generateApiForDataset,
    generateFilesForApi,
    replaceSpacesWithUnderscores,
} from './api.js';
import Genesis from '../../../bible/bsb/01GENBSB.usfm';
import Exodus from '../../../bible/bsb/02EXOBSB.usfm';
import _1Chronicles from '../../../bible/bsb/131CHBSB.usfm';
import { DatasetOutput, generateDataset } from './dataset.js';
import {
    InputCommentaryMetadata,
    InputFile,
    InputTranslationMetadata,
    OutputFile,
} from './common-types.js';
import { DOMParser, Element, Node } from 'linkedom';
import { unparse } from 'papaparse';
import { buildAuthorTexts } from './texts.js';

describe('replaceSpacesWithUnderscores()', () => {
    const cases = [
        ['Hello World', 'Hello_World'],
        ['Hello World 2', 'Hello_World_2'],
    ];

    it.each(cases)(
        'should replace spaces with underscores',
        (input, expected) => {
            expect(replaceSpacesWithUnderscores(input)).toBe(expected);
        }
    );
});

describe('generateApiForDataset', () => {
    beforeEach(() => {
        globalThis.DOMParser = DOMParser as any; // window.DOMParser as any;
        globalThis.Element = Element as any; // window.Element;
        globalThis.Node = Node as any; // window.Node;
    });

    it('passes chapter and inline paragraphs through standard and simplified APIs', () => {
        const metadata: InputTranslationMetadata = {
            id: 'fixture',
            name: 'Fixture',
            englishName: 'Fixture',
            shortName: 'F',
            language: 'eng',
            direction: 'ltr',
            licenseUrl: 'https://example.com',
            website: 'https://example.com',
        };
        const dataset = generateDataset(
            [
                {
                    fileType: 'usfm',
                    metadata,
                    content:
                        '\\id GEN\n\\c 1\n\\p\n\\v 1 Au commencement\\p Dieu créa.',
                },
            ],
            new DOMParser() as any
        );
        const api = generateApiForDataset(dataset, {
            generateSimpleChapterFiles: true,
        });
        expect(api.translationBookChapters[0].chapter.content).toEqual([
            { type: 'line_break', paragraph: 'p' },
            {
                type: 'verse',
                number: 1,
                content: [
                    'Au commencement',
                    { lineBreak: true, paragraph: 'p' },
                    'Dieu créa.',
                ],
            },
        ]);
        expect(api.simpleTranslationBookChapters![0].chapter.content).toEqual([
            { type: 'line_break', paragraph: 'p' },
            {
                type: 'verse',
                number: 1,
                text: 'Au commencement\nDieu créa.',
                footnotes: [],
                paragraphs: [{ offset: 16, style: 'p' }],
            },
        ]);
    });

    it('should output a file tree', () => {
        let translation1: InputTranslationMetadata = {
            id: 'bsb',
            name: 'Berean Standard Bible',
            englishName: 'Berean Standard Bible',
            shortName: 'BSB',
            language: 'eng',
            direction: 'ltr',
            licenseUrl: 'https://berean.bible/terms.htm',
            website: 'https://berean.bible',
        };

        let inputFiles: InputFile[] = [
            {
                fileType: 'usfm',
                metadata: translation1,
                content: firstXLines(Genesis, 13),
            },
            {
                fileType: 'usfm',
                metadata: translation1,
                content: firstXLines(Exodus, 14),
            },
        ];

        const dataset = generateDataset(inputFiles, new DOMParser() as any);
        const generated = generateApiForDataset(dataset);
        const files = generateFilesForApi(generated);

        const tree = fileTree(files);

        const expectedTranslation = {
            id: 'bsb',
            name: 'Berean Standard Bible',
            englishName: 'Berean Standard Bible',
            shortName: 'BSB',
            language: 'eng',
            textDirection: 'ltr',
            licenseUrl: 'https://berean.bible/terms.htm',
            website: 'https://berean.bible',
            availableFormats: ['json'],
            listOfBooksApiLink: '/api/bsb/books.json',
            numberOfBooks: 2,
            totalNumberOfChapters: 2,
            totalNumberOfVerses: 4,
        };

        expect(tree).toEqual({
            '/api/available_translations.json': {
                translations: [expectedTranslation],
            },
            '/api/available_commentaries.json': {
                commentaries: [],
            },
            '/api/bsb/books.json': {
                translation: expectedTranslation,
                books: [
                    {
                        id: 'GEN',
                        name: 'Genesis',
                        commonName: 'Genesis',
                        title: 'Genesis',
                        order: 1,
                        numberOfChapters: 1,
                        totalNumberOfVerses: 2,
                        firstChapterNumber: 1,
                        firstChapterApiLink: '/api/bsb/GEN/1.json',
                        firstChapterReference: {
                            translationId: 'bsb',
                            book: 'GEN',
                            chapter: 1,
                        },
                        lastChapterNumber: 1,
                        lastChapterApiLink: '/api/bsb/GEN/1.json',
                        lastChapterReference: {
                            translationId: 'bsb',
                            book: 'GEN',
                            chapter: 1,
                        },
                    },
                    {
                        id: 'EXO',
                        name: 'Exodus',
                        commonName: 'Exodus',
                        title: 'Exodus',
                        order: 2,
                        numberOfChapters: 1,
                        totalNumberOfVerses: 2,
                        firstChapterNumber: 1,
                        firstChapterApiLink: '/api/bsb/EXO/1.json',
                        firstChapterReference: {
                            translationId: 'bsb',
                            book: 'EXO',
                            chapter: 1,
                        },
                        lastChapterNumber: 1,
                        lastChapterApiLink: '/api/bsb/EXO/1.json',
                        lastChapterReference: {
                            translationId: 'bsb',
                            book: 'EXO',
                            chapter: 1,
                        },
                    },
                ],
            },
            '/api/bsb/GEN/1.json': {
                translation: expectedTranslation,
                book: {
                    id: 'GEN',
                    name: 'Genesis',
                    commonName: 'Genesis',
                    title: 'Genesis',
                    order: 1,
                    numberOfChapters: 1,
                    totalNumberOfVerses: 2,
                    firstChapterNumber: 1,
                    firstChapterApiLink: '/api/bsb/GEN/1.json',
                    firstChapterReference: {
                        translationId: 'bsb',
                        book: 'GEN',
                        chapter: 1,
                    },
                    lastChapterNumber: 1,
                    lastChapterApiLink: '/api/bsb/GEN/1.json',
                    lastChapterReference: {
                        translationId: 'bsb',
                        book: 'GEN',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/api/bsb/GEN/1.json',
                thisChapterReference: {
                    translationId: 'bsb',
                    book: 'GEN',
                    chapter: 1,
                },
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
                nextChapterApiLink: '/api/bsb/EXO/1.json',
                nextChapterReference: {
                    translationId: 'bsb',
                    book: 'EXO',
                    chapter: 1,
                },
                nextChapterAudioLinks: {},
                nextChapterAudioTimings: {},
                previousChapterApiLink: null,
                previousChapterReference: null,
                previousChapterAudioLinks: null,
                previousChapterAudioTimings: null,
                numberOfVerses: 2,
                chapter: {
                    number: 1,
                    content: [
                        {
                            type: 'heading',
                            content: ['The Creation'],
                        },
                        { type: 'line_break', paragraph: 'm' },
                        {
                            type: 'verse',
                            number: 1,
                            content: [
                                'In the beginning God created the heavens and the earth.',
                            ],
                        },
                        { type: 'line_break', paragraph: 'm' },
                        {
                            type: 'verse',
                            number: 2,
                            content: [
                                'Now the earth was formless and void, and darkness was over the surface of the deep. And the Spirit of God was hovering over the surface of the waters.',
                            ],
                        },
                    ],
                    footnotes: [],
                },
            },
            '/api/bsb/EXO/1.json': {
                translation: expectedTranslation,
                book: {
                    id: 'EXO',
                    name: 'Exodus',
                    commonName: 'Exodus',
                    title: 'Exodus',
                    order: 2,
                    numberOfChapters: 1,
                    totalNumberOfVerses: 2,
                    firstChapterNumber: 1,
                    firstChapterApiLink: '/api/bsb/EXO/1.json',
                    firstChapterReference: {
                        translationId: 'bsb',
                        book: 'EXO',
                        chapter: 1,
                    },
                    lastChapterNumber: 1,
                    lastChapterApiLink: '/api/bsb/EXO/1.json',
                    lastChapterReference: {
                        translationId: 'bsb',
                        book: 'EXO',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/api/bsb/EXO/1.json',
                thisChapterReference: {
                    translationId: 'bsb',
                    book: 'EXO',
                    chapter: 1,
                },
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
                nextChapterApiLink: null,
                nextChapterReference: null,
                nextChapterAudioLinks: null,
                nextChapterAudioTimings: null,
                previousChapterApiLink: '/api/bsb/GEN/1.json',
                previousChapterReference: {
                    translationId: 'bsb',
                    book: 'GEN',
                    chapter: 1,
                },
                previousChapterAudioLinks: {},
                previousChapterAudioTimings: {},
                numberOfVerses: 2,
                chapter: {
                    number: 1,
                    content: [
                        {
                            type: 'heading',
                            content: ['The Israelites Multiply in Egypt'],
                        },
                        { type: 'line_break', paragraph: 'm' },
                        {
                            type: 'verse',
                            number: 1,
                            content: [
                                'These are the names of the sons of Israel who went to Egypt with Jacob, each with his family:',
                            ],
                        },
                        {
                            type: 'line_break',
                        },
                        {
                            type: 'verse',
                            number: 2,
                            content: ['Reuben, Simeon, Levi, and Judah;'],
                        },
                    ],
                    footnotes: [],
                },
            },
        });
    });

    it('should be able to generate complete translation files', () => {
        let translation1: InputTranslationMetadata = {
            id: 'bsb',
            name: 'Berean Standard Bible',
            englishName: 'Berean Standard Bible',
            shortName: 'BSB',
            language: 'eng',
            direction: 'ltr',
            licenseUrl: 'https://berean.bible/terms.htm',
            website: 'https://berean.bible',
        };

        let inputFiles: InputFile[] = [
            {
                fileType: 'usfm',
                metadata: translation1,
                content: firstXLines(Genesis, 13),
            },
            {
                fileType: 'usfm',
                metadata: translation1,
                content: firstXLines(Exodus, 14),
            },
        ];

        const dataset = generateDataset(inputFiles, new DOMParser() as any);
        const generated = generateApiForDataset(dataset, {
            generateCompleteTranslationFiles: true,
        });
        const files = generateFilesForApi(generated);

        const tree = fileTree(files);

        const expectedTranslation = {
            id: 'bsb',
            name: 'Berean Standard Bible',
            englishName: 'Berean Standard Bible',
            shortName: 'BSB',
            language: 'eng',
            textDirection: 'ltr',
            licenseUrl: 'https://berean.bible/terms.htm',
            website: 'https://berean.bible',
            availableFormats: ['json'],
            listOfBooksApiLink: '/api/bsb/books.json',
            completeTranslationApiLink: '/api/bsb/complete.json',
            simpleCompleteTranslationApiLink: '/api/bsb/complete.simple.json',
            numberOfBooks: 2,
            totalNumberOfChapters: 2,
            totalNumberOfVerses: 4,
        };

        expect(tree).toEqual({
            '/api/available_translations.json': {
                translations: [expectedTranslation],
            },
            '/api/available_commentaries.json': {
                commentaries: [],
            },
            '/api/bsb/books.json': {
                translation: expectedTranslation,
                books: [
                    {
                        id: 'GEN',
                        name: 'Genesis',
                        commonName: 'Genesis',
                        title: 'Genesis',
                        order: 1,
                        numberOfChapters: 1,
                        totalNumberOfVerses: 2,
                        firstChapterNumber: 1,
                        firstChapterApiLink: '/api/bsb/GEN/1.json',
                        firstChapterReference: {
                            translationId: 'bsb',
                            book: 'GEN',
                            chapter: 1,
                        },
                        lastChapterNumber: 1,
                        lastChapterApiLink: '/api/bsb/GEN/1.json',
                        lastChapterReference: {
                            translationId: 'bsb',
                            book: 'GEN',
                            chapter: 1,
                        },
                    },
                    {
                        id: 'EXO',
                        name: 'Exodus',
                        commonName: 'Exodus',
                        title: 'Exodus',
                        order: 2,
                        numberOfChapters: 1,
                        totalNumberOfVerses: 2,
                        firstChapterNumber: 1,
                        firstChapterApiLink: '/api/bsb/EXO/1.json',
                        firstChapterReference: {
                            translationId: 'bsb',
                            book: 'EXO',
                            chapter: 1,
                        },
                        lastChapterNumber: 1,
                        lastChapterApiLink: '/api/bsb/EXO/1.json',
                        lastChapterReference: {
                            translationId: 'bsb',
                            book: 'EXO',
                            chapter: 1,
                        },
                    },
                ],
            },
            '/api/bsb/GEN/1.json': {
                translation: expectedTranslation,
                book: {
                    id: 'GEN',
                    name: 'Genesis',
                    commonName: 'Genesis',
                    title: 'Genesis',
                    order: 1,
                    numberOfChapters: 1,
                    totalNumberOfVerses: 2,
                    firstChapterNumber: 1,
                    firstChapterApiLink: '/api/bsb/GEN/1.json',
                    firstChapterReference: {
                        translationId: 'bsb',
                        book: 'GEN',
                        chapter: 1,
                    },
                    lastChapterNumber: 1,
                    lastChapterApiLink: '/api/bsb/GEN/1.json',
                    lastChapterReference: {
                        translationId: 'bsb',
                        book: 'GEN',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/api/bsb/GEN/1.json',
                thisChapterReference: {
                    translationId: 'bsb',
                    book: 'GEN',
                    chapter: 1,
                },
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
                nextChapterApiLink: '/api/bsb/EXO/1.json',
                nextChapterReference: {
                    translationId: 'bsb',
                    book: 'EXO',
                    chapter: 1,
                },
                nextChapterAudioLinks: {},
                nextChapterAudioTimings: {},
                previousChapterApiLink: null,
                previousChapterReference: null,
                previousChapterAudioLinks: null,
                previousChapterAudioTimings: null,
                numberOfVerses: 2,
                chapter: {
                    number: 1,
                    content: [
                        {
                            type: 'heading',
                            content: ['The Creation'],
                        },
                        { type: 'line_break', paragraph: 'm' },
                        {
                            type: 'verse',
                            number: 1,
                            content: [
                                'In the beginning God created the heavens and the earth.',
                            ],
                        },
                        { type: 'line_break', paragraph: 'm' },
                        {
                            type: 'verse',
                            number: 2,
                            content: [
                                'Now the earth was formless and void, and darkness was over the surface of the deep. And the Spirit of God was hovering over the surface of the waters.',
                            ],
                        },
                    ],
                    footnotes: [],
                },
            },
            '/api/bsb/EXO/1.json': {
                translation: expectedTranslation,
                book: {
                    id: 'EXO',
                    name: 'Exodus',
                    commonName: 'Exodus',
                    title: 'Exodus',
                    order: 2,
                    numberOfChapters: 1,
                    totalNumberOfVerses: 2,
                    firstChapterNumber: 1,
                    firstChapterApiLink: '/api/bsb/EXO/1.json',
                    firstChapterReference: {
                        translationId: 'bsb',
                        book: 'EXO',
                        chapter: 1,
                    },
                    lastChapterNumber: 1,
                    lastChapterApiLink: '/api/bsb/EXO/1.json',
                    lastChapterReference: {
                        translationId: 'bsb',
                        book: 'EXO',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/api/bsb/EXO/1.json',
                thisChapterReference: {
                    translationId: 'bsb',
                    book: 'EXO',
                    chapter: 1,
                },
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
                nextChapterApiLink: null,
                nextChapterReference: null,
                nextChapterAudioLinks: null,
                nextChapterAudioTimings: null,
                previousChapterApiLink: '/api/bsb/GEN/1.json',
                previousChapterReference: {
                    translationId: 'bsb',
                    book: 'GEN',
                    chapter: 1,
                },
                previousChapterAudioLinks: {},
                previousChapterAudioTimings: {},
                numberOfVerses: 2,
                chapter: {
                    number: 1,
                    content: [
                        {
                            type: 'heading',
                            content: ['The Israelites Multiply in Egypt'],
                        },
                        { type: 'line_break', paragraph: 'm' },
                        {
                            type: 'verse',
                            number: 1,
                            content: [
                                'These are the names of the sons of Israel who went to Egypt with Jacob, each with his family:',
                            ],
                        },
                        {
                            type: 'line_break',
                        },
                        {
                            type: 'verse',
                            number: 2,
                            content: ['Reuben, Simeon, Levi, and Judah;'],
                        },
                    ],
                    footnotes: [],
                },
            },
            '/api/bsb/complete.json': {
                translation: expectedTranslation,
                books: [
                    {
                        id: 'GEN',
                        name: 'Genesis',
                        commonName: 'Genesis',
                        title: 'Genesis',
                        order: 1,
                        numberOfChapters: 1,
                        totalNumberOfVerses: 2,
                        chapters: [
                            {
                                thisChapterAudioLinks: {},
                                thisChapterAudioTimings: {},
                                numberOfVerses: 2,
                                chapter: {
                                    number: 1,
                                    content: [
                                        {
                                            type: 'heading',
                                            content: ['The Creation'],
                                        },
                                        { type: 'line_break', paragraph: 'm' },
                                        {
                                            type: 'verse',
                                            number: 1,
                                            content: [
                                                'In the beginning God created the heavens and the earth.',
                                            ],
                                        },
                                        { type: 'line_break', paragraph: 'm' },
                                        {
                                            type: 'verse',
                                            number: 2,
                                            content: [
                                                'Now the earth was formless and void, and darkness was over the surface of the deep. And the Spirit of God was hovering over the surface of the waters.',
                                            ],
                                        },
                                    ],
                                    footnotes: [],
                                },
                            },
                        ],
                    },
                    {
                        id: 'EXO',
                        name: 'Exodus',
                        commonName: 'Exodus',
                        title: 'Exodus',
                        order: 2,
                        numberOfChapters: 1,
                        totalNumberOfVerses: 2,
                        chapters: [
                            {
                                thisChapterAudioLinks: {},
                                thisChapterAudioTimings: {},
                                numberOfVerses: 2,
                                chapter: {
                                    number: 1,
                                    content: [
                                        {
                                            type: 'heading',
                                            content: [
                                                'The Israelites Multiply in Egypt',
                                            ],
                                        },
                                        { type: 'line_break', paragraph: 'm' },
                                        {
                                            type: 'verse',
                                            number: 1,
                                            content: [
                                                'These are the names of the sons of Israel who went to Egypt with Jacob, each with his family:',
                                            ],
                                        },
                                        {
                                            type: 'line_break',
                                        },
                                        {
                                            type: 'verse',
                                            number: 2,
                                            content: [
                                                'Reuben, Simeon, Levi, and Judah;',
                                            ],
                                        },
                                    ],
                                    footnotes: [],
                                },
                            },
                        ],
                    },
                ],
            },
            '/api/bsb/complete.simple.json': {
                translation: expectedTranslation,
                books: [
                    {
                        id: 'GEN',
                        name: 'Genesis',
                        commonName: 'Genesis',
                        title: 'Genesis',
                        order: 1,
                        numberOfChapters: 1,
                        totalNumberOfVerses: 2,
                        chapters: [
                            {
                                thisChapterAudioLinks: {},
                                thisChapterAudioTimings: {},
                                numberOfVerses: 2,
                                chapter: {
                                    number: 1,
                                    content: [
                                        {
                                            type: 'heading',
                                            text: 'The Creation',
                                        },
                                        { type: 'line_break', paragraph: 'm' },
                                        {
                                            type: 'verse',
                                            number: 1,
                                            text: 'In the beginning God created the heavens and the earth.',
                                            footnotes: [],
                                        },
                                        { type: 'line_break', paragraph: 'm' },
                                        {
                                            type: 'verse',
                                            number: 2,
                                            text: 'Now the earth was formless and void, and darkness was over the surface of the deep. And the Spirit of God was hovering over the surface of the waters.',
                                            footnotes: [],
                                        },
                                    ],
                                    footnotes: [],
                                },
                            },
                        ],
                    },
                    {
                        id: 'EXO',
                        name: 'Exodus',
                        commonName: 'Exodus',
                        title: 'Exodus',
                        order: 2,
                        numberOfChapters: 1,
                        totalNumberOfVerses: 2,
                        chapters: [
                            {
                                thisChapterAudioLinks: {},
                                thisChapterAudioTimings: {},
                                numberOfVerses: 2,
                                chapter: {
                                    number: 1,
                                    content: [
                                        {
                                            type: 'heading',
                                            text: 'The Israelites Multiply in Egypt',
                                        },
                                        { type: 'line_break', paragraph: 'm' },
                                        {
                                            type: 'verse',
                                            number: 1,
                                            text: 'These are the names of the sons of Israel who went to Egypt with Jacob, each with his family:',
                                            footnotes: [],
                                        },
                                        {
                                            type: 'line_break',
                                        },
                                        {
                                            type: 'verse',
                                            number: 2,
                                            text: 'Reuben, Simeon, Levi, and Judah;',
                                            footnotes: [],
                                        },
                                    ],
                                    footnotes: [],
                                },
                            },
                        ],
                    },
                ],
            },
        });
    });

    it('should support books that start on a different chapter than 1', () => {
        let translation1: InputTranslationMetadata = {
            id: 'bsb',
            name: 'Berean Standard Bible',
            englishName: 'Berean Standard Bible',
            shortName: 'BSB',
            language: 'eng',
            direction: 'ltr',
            licenseUrl: 'https://berean.bible/terms.htm',
            website: 'https://berean.bible',
        };

        let inputFiles: InputFile[] = [
            {
                fileType: 'usx',
                metadata: translation1,
                content: `
            <usx version="3.0">
                    <book code="GEN" style="id">- Berean Study Bible</book>
                    <para style="h">Genesis</para>
                    <para style="toc2">Genesis</para>
                    <para style="toc1">Genesis</para>
                    <para style="mt1">Genesis</para>
                    <chapter number="5" style="c" sid="GEN 5"/>
                    <para style="s1">The Creation</para>
                    <para style="r">(John 1:1–5; Hebrews 11:1–3)</para>
                    <para style="m">
                        <verse number="1" style="v" sid="GEN 5:1"/>
                        <char style="w" strong="H8064">In</char>
                        <char style="w" strong="H1254">the</char>
                        <char style="w" strong="H7225">beginning</char>
                        <char style="w" strong="H8064">God</char>
                        <char style="w" strong="H1254">created</char>
                        <char style="w" strong="H1254">the</char>
                        <char style="w" strong="H8064">heavens</char>
                        <char style="w" strong="H8064">and</char>
                        <char style="w" strong="H1254">the</char>
                        <char style="w" strong="H8064">earth</char>.
                        <verse eid="GEN 5:1"/>
                    </para>
                    <chapter eid="GEN 5"/>
                    <para style="s2">The Second Section</para>
                    <chapter number="6" sid="GEN 6"/>
                    <para style="s1">The Seventh Day</para>
                    <para style="r">(Exodus 16:22–30; Hebrews 4:1–11)</para>
                    <para style="m">
                        <verse number="1" style="v" sid="GEN 6:1"/>
                        <char style="w" strong="H3541">Thus</char>
                        <char style="w" strong="H3605">the</char>
                        <char style="w" strong="H8064">heavens</char>
                        <char style="w" strong="H8064">and</char>
                        <char style="w" strong="H3605">the</char>
                        <char style="w" strong="H8064">earth</char>
                        <char style="w" strong="H8064">were</char>
                        <char style="w" strong="H3615">completed</char>
                        <char style="w" strong="H6635">in</char>
                        <char style="w" strong="H3605">all</char>
                        <char style="w" strong="H3605">their</char>
                        <char style="w" strong="H6635">vast</char>
                        <char style="w" strong="H6635">array</char>.
                        <verse eid="GEN 6:1"/>
                    </para>
                </usx>`,
            },
        ];

        const dataset = generateDataset(inputFiles, new DOMParser() as any);
        const generated = generateApiForDataset(dataset);
        const files = generateFilesForApi(generated);

        const tree = fileTree(files);

        const expectedTranslation = {
            id: 'bsb',
            name: 'Berean Standard Bible',
            englishName: 'Berean Standard Bible',
            shortName: 'BSB',
            language: 'eng',
            textDirection: 'ltr',
            licenseUrl: 'https://berean.bible/terms.htm',
            website: 'https://berean.bible',
            availableFormats: ['json'],
            listOfBooksApiLink: '/api/bsb/books.json',
            numberOfBooks: 1,
            totalNumberOfChapters: 2,
            totalNumberOfVerses: 2,
        };

        // Each range slices the word out of the single string that the verse's
        // content was merged into.
        const word = (start: number, end: number, strong: string) => ({
            contentIndex: 0,
            start,
            end,
            strongs: [strong],
        });

        expect(tree).toEqual({
            '/api/available_translations.json': {
                translations: [expectedTranslation],
            },
            '/api/available_commentaries.json': {
                commentaries: [],
            },
            '/api/bsb/books.json': {
                translation: expectedTranslation,
                books: [
                    {
                        id: 'GEN',
                        name: 'Genesis',
                        commonName: 'Genesis',
                        title: 'Genesis',
                        order: 1,
                        numberOfChapters: 2,
                        totalNumberOfVerses: 2,
                        firstChapterNumber: 5,
                        lastChapterNumber: 6,
                        firstChapterApiLink: '/api/bsb/GEN/5.json',
                        firstChapterReference: {
                            translationId: 'bsb',
                            book: 'GEN',
                            chapter: 5,
                        },
                        lastChapterApiLink: '/api/bsb/GEN/6.json',
                        lastChapterReference: {
                            translationId: 'bsb',
                            book: 'GEN',
                            chapter: 6,
                        },
                    },
                ],
            },
            '/api/bsb/GEN/5.json': {
                translation: expectedTranslation,
                book: {
                    id: 'GEN',
                    name: 'Genesis',
                    commonName: 'Genesis',
                    title: 'Genesis',
                    order: 1,
                    numberOfChapters: 2,
                    totalNumberOfVerses: 2,
                    firstChapterNumber: 5,
                    firstChapterApiLink: '/api/bsb/GEN/5.json',
                    firstChapterReference: {
                        translationId: 'bsb',
                        book: 'GEN',
                        chapter: 5,
                    },
                    lastChapterNumber: 6,
                    lastChapterApiLink: '/api/bsb/GEN/6.json',
                    lastChapterReference: {
                        translationId: 'bsb',
                        book: 'GEN',
                        chapter: 6,
                    },
                },
                thisChapterLink: '/api/bsb/GEN/5.json',
                thisChapterReference: {
                    translationId: 'bsb',
                    book: 'GEN',
                    chapter: 5,
                },
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
                nextChapterApiLink: '/api/bsb/GEN/6.json',
                nextChapterReference: {
                    translationId: 'bsb',
                    book: 'GEN',
                    chapter: 6,
                },
                nextChapterAudioLinks: {},
                nextChapterAudioTimings: {},
                previousChapterApiLink: null,
                previousChapterReference: null,
                previousChapterAudioLinks: null,
                previousChapterAudioTimings: null,
                thisChapterWordsLink: '/api/bsb/GEN/5.words.json',
                nextChapterWordsLink: '/api/bsb/GEN/6.words.json',
                numberOfVerses: 1,
                chapter: {
                    number: 5,
                    content: [
                        {
                            type: 'heading',
                            content: ['The Creation'],
                        },
                        { type: 'line_break', paragraph: 'm' },
                        {
                            type: 'verse',
                            number: 1,
                            content: [
                                'In the beginning God created the heavens and the earth.',
                            ],
                        },
                    ],
                    footnotes: [],
                },
            },
            '/api/bsb/GEN/5.words.json': {
                translationId: 'bsb',
                bookId: 'GEN',
                chapterNumber: 5,
                thisChapterLink: '/api/bsb/GEN/5.json',
                nextChapterLink: '/api/bsb/GEN/6.json',
                previousChapterLink: null,
                thisChapterWordsLink: '/api/bsb/GEN/5.words.json',
                nextChapterWordsLink: '/api/bsb/GEN/6.words.json',
                previousChapterWordsLink: null,
                verses: {
                    // In the beginning God created the heavens and the earth.
                    '1': [
                        word(0, 2, 'H8064'),
                        word(3, 6, 'H1254'),
                        word(7, 16, 'H7225'),
                        word(17, 20, 'H8064'),
                        word(21, 28, 'H1254'),
                        word(29, 32, 'H1254'),
                        word(33, 40, 'H8064'),
                        word(41, 44, 'H8064'),
                        word(45, 48, 'H1254'),
                        word(49, 54, 'H8064'),
                    ],
                },
            },
            '/api/bsb/GEN/6.json': {
                translation: expectedTranslation,
                book: {
                    id: 'GEN',
                    name: 'Genesis',
                    commonName: 'Genesis',
                    title: 'Genesis',
                    order: 1,
                    numberOfChapters: 2,
                    totalNumberOfVerses: 2,
                    firstChapterNumber: 5,
                    lastChapterNumber: 6,
                    firstChapterApiLink: '/api/bsb/GEN/5.json',
                    firstChapterReference: {
                        translationId: 'bsb',
                        book: 'GEN',
                        chapter: 5,
                    },
                    lastChapterApiLink: '/api/bsb/GEN/6.json',
                    lastChapterReference: {
                        translationId: 'bsb',
                        book: 'GEN',
                        chapter: 6,
                    },
                },
                thisChapterLink: '/api/bsb/GEN/6.json',
                thisChapterReference: {
                    translationId: 'bsb',
                    book: 'GEN',
                    chapter: 6,
                },
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
                nextChapterApiLink: null,
                nextChapterReference: null,
                nextChapterAudioLinks: null,
                nextChapterAudioTimings: null,
                previousChapterApiLink: '/api/bsb/GEN/5.json',
                previousChapterReference: {
                    translationId: 'bsb',
                    book: 'GEN',
                    chapter: 5,
                },
                previousChapterAudioLinks: {},
                previousChapterAudioTimings: {},
                thisChapterWordsLink: '/api/bsb/GEN/6.words.json',
                previousChapterWordsLink: '/api/bsb/GEN/5.words.json',
                numberOfVerses: 1,
                chapter: {
                    number: 6,
                    content: [
                        {
                            type: 'heading',
                            content: ['The Seventh Day'],
                        },
                        { type: 'line_break', paragraph: 'm' },
                        {
                            type: 'verse',
                            number: 1,
                            content: [
                                'Thus the heavens and the earth were completed in all their vast array.',
                            ],
                        },
                    ],
                    footnotes: [],
                },
            },
            '/api/bsb/GEN/6.words.json': {
                translationId: 'bsb',
                bookId: 'GEN',
                chapterNumber: 6,
                thisChapterLink: '/api/bsb/GEN/6.json',
                nextChapterLink: null,
                previousChapterLink: '/api/bsb/GEN/5.json',
                thisChapterWordsLink: '/api/bsb/GEN/6.words.json',
                nextChapterWordsLink: null,
                previousChapterWordsLink: '/api/bsb/GEN/5.words.json',
                verses: {
                    // Thus the heavens and the earth were completed in all their vast array.
                    '1': [
                        word(0, 4, 'H3541'),
                        word(5, 8, 'H3605'),
                        word(9, 16, 'H8064'),
                        word(17, 20, 'H8064'),
                        word(21, 24, 'H3605'),
                        word(25, 30, 'H8064'),
                        word(31, 35, 'H8064'),
                        word(36, 45, 'H3615'),
                        word(46, 48, 'H6635'),
                        word(49, 52, 'H3605'),
                        word(53, 58, 'H3605'),
                        word(59, 63, 'H6635'),
                        word(64, 69, 'H6635'),
                    ],
                },
            },
        });

        // expect(availableTranslations).toEqual({
        //     translations: [
        //         expectedTranslation
        //     ]
        // });
    });

    it('should not link to words for chapters that have no annotations', () => {
        let translation1: InputTranslationMetadata = {
            id: 'bsb',
            name: 'Berean Standard Bible',
            englishName: 'Berean Standard Bible',
            shortName: 'BSB',
            language: 'eng',
            direction: 'ltr',
            licenseUrl: 'https://berean.bible/terms.htm',
            website: 'https://berean.bible',
        };

        let inputFiles: InputFile[] = [
            {
                fileType: 'usx',
                metadata: translation1,
                content: `
            <usx version="3.0">
                    <book code="GEN" style="id">- Berean Study Bible</book>
                    <para style="h">Genesis</para>
                    <para style="mt1">Genesis</para>
                    <chapter number="1" style="c" sid="GEN 1"/>
                    <para style="m">
                        <verse number="1" style="v" sid="GEN 1:1"/>
                        In the beginning God created the heavens and the earth.
                        <verse eid="GEN 1:1"/>
                    </para>
                </usx>`,
            },
        ];

        const dataset = generateDataset(inputFiles, new DOMParser() as any);
        const generated = generateApiForDataset(dataset);
        const files = generateFilesForApi(generated);

        const tree = fileTree(files);

        expect(Object.keys(tree)).not.toContain('/api/bsb/GEN/1.words.json');
        expect(generated.translationBookChapterWords).toEqual([]);

        const chapter = tree['/api/bsb/GEN/1.json'];
        expect('thisChapterWordsLink' in chapter).toBe(false);
        expect('nextChapterWordsLink' in chapter).toBe(false);
        expect('previousChapterWordsLink' in chapter).toBe(false);
        expect('thisChapterWords' in chapter).toBe(false);
    });

    it('should use the given path prefix', () => {
        let translation1: InputTranslationMetadata = {
            id: 'bsb',
            name: 'Berean Standard Bible',
            englishName: 'Berean Standard Bible',
            shortName: 'BSB',
            language: 'eng',
            direction: 'ltr',
            licenseUrl: 'https://berean.bible/terms.htm',
            website: 'https://berean.bible',
        };

        let inputFiles: InputFile[] = [
            {
                fileType: 'usfm',
                metadata: translation1,
                content: firstXLines(Genesis, 13),
            },
            {
                fileType: 'usfm',
                metadata: translation1,
                content: firstXLines(Exodus, 14),
            },
        ];

        const dataset = generateDataset(inputFiles, new DOMParser() as any);
        const generated = generateApiForDataset(dataset, {
            pathPrefix: '/hello',
        });
        const files = generateFilesForApi(generated);

        const tree = fileTree(files);

        const expectedTranslation = {
            id: 'bsb',
            name: 'Berean Standard Bible',
            englishName: 'Berean Standard Bible',
            shortName: 'BSB',
            language: 'eng',
            textDirection: 'ltr',
            licenseUrl: 'https://berean.bible/terms.htm',
            website: 'https://berean.bible',
            availableFormats: ['json'],
            listOfBooksApiLink: '/hello/api/bsb/books.json',
            numberOfBooks: 2,
            totalNumberOfChapters: 2,
            totalNumberOfVerses: 4,
        };

        expect(tree).toEqual({
            '/hello/api/available_translations.json': {
                translations: [expectedTranslation],
            },
            '/hello/api/available_commentaries.json': {
                commentaries: [],
            },
            '/hello/api/bsb/books.json': {
                translation: expectedTranslation,
                books: [
                    {
                        id: 'GEN',
                        name: 'Genesis',
                        commonName: 'Genesis',
                        title: 'Genesis',
                        order: 1,
                        numberOfChapters: 1,
                        totalNumberOfVerses: 2,
                        firstChapterNumber: 1,
                        lastChapterNumber: 1,
                        firstChapterApiLink: '/hello/api/bsb/GEN/1.json',
                        firstChapterReference: {
                            translationId: 'bsb',
                            book: 'GEN',
                            chapter: 1,
                        },
                        lastChapterApiLink: '/hello/api/bsb/GEN/1.json',
                        lastChapterReference: {
                            translationId: 'bsb',
                            book: 'GEN',
                            chapter: 1,
                        },
                    },
                    {
                        id: 'EXO',
                        name: 'Exodus',
                        commonName: 'Exodus',
                        title: 'Exodus',
                        order: 2,
                        numberOfChapters: 1,
                        totalNumberOfVerses: 2,
                        firstChapterNumber: 1,
                        lastChapterNumber: 1,
                        firstChapterApiLink: '/hello/api/bsb/EXO/1.json',
                        firstChapterReference: {
                            translationId: 'bsb',
                            book: 'EXO',
                            chapter: 1,
                        },
                        lastChapterApiLink: '/hello/api/bsb/EXO/1.json',
                        lastChapterReference: {
                            translationId: 'bsb',
                            book: 'EXO',
                            chapter: 1,
                        },
                    },
                ],
            },
            '/hello/api/bsb/GEN/1.json': {
                translation: expectedTranslation,
                book: {
                    id: 'GEN',
                    name: 'Genesis',
                    commonName: 'Genesis',
                    title: 'Genesis',
                    order: 1,
                    numberOfChapters: 1,
                    totalNumberOfVerses: 2,
                    firstChapterNumber: 1,
                    lastChapterNumber: 1,
                    firstChapterApiLink: '/hello/api/bsb/GEN/1.json',
                    firstChapterReference: {
                        translationId: 'bsb',
                        book: 'GEN',
                        chapter: 1,
                    },
                    lastChapterApiLink: '/hello/api/bsb/GEN/1.json',
                    lastChapterReference: {
                        translationId: 'bsb',
                        book: 'GEN',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/hello/api/bsb/GEN/1.json',
                thisChapterReference: {
                    translationId: 'bsb',
                    book: 'GEN',
                    chapter: 1,
                },
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
                nextChapterApiLink: '/hello/api/bsb/EXO/1.json',
                nextChapterReference: {
                    translationId: 'bsb',
                    book: 'EXO',
                    chapter: 1,
                },
                nextChapterAudioLinks: {},
                nextChapterAudioTimings: {},
                previousChapterApiLink: null,
                previousChapterReference: null,
                previousChapterAudioLinks: null,
                previousChapterAudioTimings: null,
                numberOfVerses: 2,
                chapter: {
                    number: 1,
                    content: [
                        {
                            type: 'heading',
                            content: ['The Creation'],
                        },
                        { type: 'line_break', paragraph: 'm' },
                        {
                            type: 'verse',
                            number: 1,
                            content: [
                                'In the beginning God created the heavens and the earth.',
                            ],
                        },
                        { type: 'line_break', paragraph: 'm' },
                        {
                            type: 'verse',
                            number: 2,
                            content: [
                                'Now the earth was formless and void, and darkness was over the surface of the deep. And the Spirit of God was hovering over the surface of the waters.',
                            ],
                        },
                    ],
                    footnotes: [],
                },
            },
            '/hello/api/bsb/EXO/1.json': {
                translation: expectedTranslation,
                book: {
                    id: 'EXO',
                    name: 'Exodus',
                    commonName: 'Exodus',
                    title: 'Exodus',
                    order: 2,
                    numberOfChapters: 1,
                    totalNumberOfVerses: 2,
                    firstChapterNumber: 1,
                    lastChapterNumber: 1,
                    firstChapterApiLink: '/hello/api/bsb/EXO/1.json',
                    firstChapterReference: {
                        translationId: 'bsb',
                        book: 'EXO',
                        chapter: 1,
                    },
                    lastChapterApiLink: '/hello/api/bsb/EXO/1.json',
                    lastChapterReference: {
                        translationId: 'bsb',
                        book: 'EXO',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/hello/api/bsb/EXO/1.json',
                thisChapterReference: {
                    translationId: 'bsb',
                    book: 'EXO',
                    chapter: 1,
                },
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
                nextChapterApiLink: null,
                nextChapterReference: null,
                nextChapterAudioLinks: null,
                nextChapterAudioTimings: null,
                previousChapterApiLink: '/hello/api/bsb/GEN/1.json',
                previousChapterReference: {
                    translationId: 'bsb',
                    book: 'GEN',
                    chapter: 1,
                },
                previousChapterAudioLinks: {},
                previousChapterAudioTimings: {},
                numberOfVerses: 2,
                chapter: {
                    number: 1,
                    content: [
                        {
                            type: 'heading',
                            content: ['The Israelites Multiply in Egypt'],
                        },
                        { type: 'line_break', paragraph: 'm' },
                        {
                            type: 'verse',
                            number: 1,
                            content: [
                                'These are the names of the sons of Israel who went to Egypt with Jacob, each with his family:',
                            ],
                        },
                        {
                            type: 'line_break',
                        },
                        {
                            type: 'verse',
                            number: 2,
                            content: ['Reuben, Simeon, Levi, and Judah;'],
                        },
                    ],
                    footnotes: [],
                },
            },
        });
    });

    it('should use underscores for spaces in the book name', () => {
        let translation1: InputTranslationMetadata = {
            id: 'bsb',
            name: 'Berean Standard Bible',
            englishName: 'Berean Standard Bible',
            shortName: 'BSB',
            language: 'eng',
            direction: 'ltr',
            licenseUrl: 'https://berean.bible/terms.htm',
            website: 'https://berean.bible',
        };

        let inputFiles: InputFile[] = [
            {
                fileType: 'usfm',
                metadata: translation1,
                content: firstXLines(_1Chronicles, 11),
            },
        ];

        const dataset = generateDataset(inputFiles, new DOMParser() as any);
        const generated = generateApiForDataset(dataset, {
            useCommonName: true,
        });
        const files = generateFilesForApi(generated);
        const tree = fileTree(files);

        const expectedTranslation = {
            id: 'bsb',
            name: 'Berean Standard Bible',
            englishName: 'Berean Standard Bible',
            shortName: 'BSB',
            language: 'eng',
            textDirection: 'ltr',
            licenseUrl: 'https://berean.bible/terms.htm',
            website: 'https://berean.bible',
            availableFormats: ['json'],
            listOfBooksApiLink: '/api/bsb/books.json',
            numberOfBooks: 1,
            totalNumberOfChapters: 1,
            totalNumberOfVerses: 1,
        };

        expect(tree).toEqual({
            '/api/available_translations.json': {
                translations: [expectedTranslation],
            },
            '/api/available_commentaries.json': {
                commentaries: [],
            },
            '/api/bsb/books.json': {
                translation: expectedTranslation,
                books: [
                    {
                        id: '1CH',
                        name: '1 Chronicles',
                        commonName: '1 Chronicles',
                        title: '1 Chronicles',
                        numberOfChapters: 1,
                        totalNumberOfVerses: 1,
                        order: 13,
                        firstChapterNumber: 1,
                        lastChapterNumber: 1,
                        firstChapterApiLink: '/api/bsb/1_Chronicles/1.json',
                        lastChapterApiLink: '/api/bsb/1_Chronicles/1.json',
                        firstChapterReference: {
                            translationId: 'bsb',
                            book: '1CH',
                            chapter: 1,
                        },
                        lastChapterReference: {
                            translationId: 'bsb',
                            book: '1CH',
                            chapter: 1,
                        },
                    },
                ],
            },
            '/api/bsb/1_Chronicles/1.json': {
                translation: expectedTranslation,
                book: {
                    id: '1CH',
                    name: '1 Chronicles',
                    commonName: '1 Chronicles',
                    title: '1 Chronicles',
                    numberOfChapters: 1,
                    totalNumberOfVerses: 1,
                    order: 13,
                    firstChapterNumber: 1,
                    lastChapterNumber: 1,
                    firstChapterApiLink: '/api/bsb/1_Chronicles/1.json',
                    lastChapterApiLink: '/api/bsb/1_Chronicles/1.json',
                    firstChapterReference: {
                        translationId: 'bsb',
                        book: '1CH',
                        chapter: 1,
                    },
                    lastChapterReference: {
                        translationId: 'bsb',
                        book: '1CH',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/api/bsb/1_Chronicles/1.json',
                thisChapterReference: {
                    translationId: 'bsb',
                    book: '1CH',
                    chapter: 1,
                },
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
                nextChapterApiLink: null,
                nextChapterReference: null,
                nextChapterAudioLinks: null,
                nextChapterAudioTimings: null,
                previousChapterApiLink: null,
                previousChapterReference: null,
                previousChapterAudioLinks: null,
                previousChapterAudioTimings: null,
                numberOfVerses: 1,
                chapter: {
                    number: 1,
                    content: [
                        {
                            type: 'heading',
                            content: ['From Adam to Abraham'],
                        },
                        { type: 'line_break', paragraph: 'm' },
                        {
                            type: 'verse',
                            number: 1,
                            content: ['Adam, Seth, Enosh,'],
                        },
                    ],
                    footnotes: [],
                },
            },
        });
    });

    it('produce the correct names for languages', () => {
        let translation1: InputTranslationMetadata = {
            id: 'bsb',
            name: 'Berean Standard Bible',
            englishName: 'Berean Standard Bible',
            shortName: 'BSB',
            language: 'spa',
            direction: 'ltr',
            licenseUrl: 'https://berean.bible/terms.htm',
            website: 'https://berean.bible',
        };

        let inputFiles: InputFile[] = [
            {
                fileType: 'usfm',
                metadata: translation1,
                content: firstXLines(_1Chronicles, 11),
            },
        ];

        const dataset = generateDataset(inputFiles, new DOMParser() as any);
        const generated = generateApiForDataset(dataset, {
            useCommonName: true,
        });
        const files = generateFilesForApi(generated);
        const tree = fileTree(files);

        const expectedTranslation = {
            id: 'bsb',
            name: 'Berean Standard Bible',
            englishName: 'Berean Standard Bible',
            shortName: 'BSB',
            language: 'spa',
            textDirection: 'ltr',
            licenseUrl: 'https://berean.bible/terms.htm',
            website: 'https://berean.bible',
            availableFormats: ['json'],
            listOfBooksApiLink: '/api/bsb/books.json',
            numberOfBooks: 1,
            totalNumberOfChapters: 1,
            totalNumberOfVerses: 1,
        };

        expect(tree).toEqual({
            '/api/available_translations.json': {
                translations: [expectedTranslation],
            },
            '/api/available_commentaries.json': {
                commentaries: [],
            },
            '/api/bsb/books.json': {
                translation: expectedTranslation,
                books: [
                    {
                        id: '1CH',
                        name: '1 Chronicles',
                        commonName: '1 Chronicles',
                        title: '1 Chronicles',
                        numberOfChapters: 1,
                        totalNumberOfVerses: 1,
                        order: 13,
                        firstChapterNumber: 1,
                        lastChapterNumber: 1,
                        firstChapterApiLink: '/api/bsb/1_Chronicles/1.json',
                        lastChapterApiLink: '/api/bsb/1_Chronicles/1.json',
                        firstChapterReference: {
                            translationId: 'bsb',
                            book: '1CH',
                            chapter: 1,
                        },
                        lastChapterReference: {
                            translationId: 'bsb',
                            book: '1CH',
                            chapter: 1,
                        },
                    },
                ],
            },
            '/api/bsb/1_Chronicles/1.json': {
                translation: expectedTranslation,
                book: {
                    id: '1CH',
                    name: '1 Chronicles',
                    commonName: '1 Chronicles',
                    title: '1 Chronicles',
                    numberOfChapters: 1,
                    totalNumberOfVerses: 1,
                    order: 13,
                    firstChapterNumber: 1,
                    lastChapterNumber: 1,
                    firstChapterApiLink: '/api/bsb/1_Chronicles/1.json',
                    lastChapterApiLink: '/api/bsb/1_Chronicles/1.json',
                    firstChapterReference: {
                        translationId: 'bsb',
                        book: '1CH',
                        chapter: 1,
                    },
                    lastChapterReference: {
                        translationId: 'bsb',
                        book: '1CH',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/api/bsb/1_Chronicles/1.json',
                thisChapterReference: {
                    translationId: 'bsb',
                    book: '1CH',
                    chapter: 1,
                },
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
                nextChapterApiLink: null,
                nextChapterReference: null,
                nextChapterAudioLinks: null,
                nextChapterAudioTimings: null,
                previousChapterApiLink: null,
                previousChapterReference: null,
                previousChapterAudioLinks: null,
                previousChapterAudioTimings: null,
                numberOfVerses: 1,
                chapter: {
                    number: 1,
                    content: [
                        {
                            type: 'heading',
                            content: ['From Adam to Abraham'],
                        },
                        { type: 'line_break', paragraph: 'm' },
                        {
                            type: 'verse',
                            number: 1,
                            content: ['Adam, Seth, Enosh,'],
                        },
                    ],
                    footnotes: [],
                },
            },
        });

        // expect(availableTranslations).toEqual({
        //     translations: [
        //         expectedTranslation
        //     ]
        // });
    });

    it('use the given book ID map', () => {
        let translation1: InputTranslationMetadata = {
            id: 'bsb',
            name: 'Berean Standard Bible',
            englishName: 'Berean Standard Bible',
            shortName: 'BSB',
            language: 'spa',
            direction: 'ltr',
            licenseUrl: 'https://berean.bible/terms.htm',
            website: 'https://berean.bible',
        };

        let inputFiles: InputFile[] = [
            {
                fileType: 'usfm',
                metadata: translation1,
                content: firstXLines(_1Chronicles, 11),
            },
        ];

        const dataset = generateDataset(
            inputFiles,
            new DOMParser() as any,
            new Map([
                [
                    '1CH',
                    {
                        commonName: 'test book name',
                    },
                ],
            ])
        );
        const generated = generateApiForDataset(dataset, {
            useCommonName: false,
        });
        const files = generateFilesForApi(generated);
        const tree = fileTree(files);

        const expectedTranslation = {
            id: 'bsb',
            name: 'Berean Standard Bible',
            englishName: 'Berean Standard Bible',
            shortName: 'BSB',
            language: 'spa',
            textDirection: 'ltr',
            licenseUrl: 'https://berean.bible/terms.htm',
            website: 'https://berean.bible',
            availableFormats: ['json'],
            listOfBooksApiLink: '/api/bsb/books.json',
            numberOfBooks: 1,
            totalNumberOfChapters: 1,
            totalNumberOfVerses: 1,
        };

        expect(tree).toEqual({
            '/api/available_translations.json': {
                translations: [expectedTranslation],
            },
            '/api/available_commentaries.json': {
                commentaries: [],
            },
            '/api/bsb/books.json': {
                translation: expectedTranslation,
                books: [
                    {
                        id: '1CH',
                        name: '1 Chronicles',
                        commonName: 'test book name',
                        title: '1 Chronicles',
                        numberOfChapters: 1,
                        totalNumberOfVerses: 1,
                        order: 13,
                        firstChapterNumber: 1,
                        lastChapterNumber: 1,
                        firstChapterApiLink: '/api/bsb/1CH/1.json',
                        lastChapterApiLink: '/api/bsb/1CH/1.json',
                        firstChapterReference: {
                            translationId: 'bsb',
                            book: '1CH',
                            chapter: 1,
                        },
                        lastChapterReference: {
                            translationId: 'bsb',
                            book: '1CH',
                            chapter: 1,
                        },
                    },
                ],
            },
            '/api/bsb/1CH/1.json': {
                translation: expectedTranslation,
                book: {
                    id: '1CH',
                    name: '1 Chronicles',
                    commonName: 'test book name',
                    title: '1 Chronicles',
                    numberOfChapters: 1,
                    totalNumberOfVerses: 1,
                    order: 13,
                    firstChapterNumber: 1,
                    lastChapterNumber: 1,
                    firstChapterApiLink: '/api/bsb/1CH/1.json',
                    lastChapterApiLink: '/api/bsb/1CH/1.json',
                    firstChapterReference: {
                        translationId: 'bsb',
                        book: '1CH',
                        chapter: 1,
                    },
                    lastChapterReference: {
                        translationId: 'bsb',
                        book: '1CH',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/api/bsb/1CH/1.json',
                thisChapterReference: {
                    translationId: 'bsb',
                    book: '1CH',
                    chapter: 1,
                },
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
                nextChapterApiLink: null,
                nextChapterReference: null,
                nextChapterAudioLinks: null,
                nextChapterAudioTimings: null,
                previousChapterApiLink: null,
                previousChapterReference: null,
                previousChapterAudioLinks: null,
                previousChapterAudioTimings: null,
                numberOfVerses: 1,
                chapter: {
                    number: 1,
                    content: [
                        {
                            type: 'heading',
                            content: ['From Adam to Abraham'],
                        },
                        { type: 'line_break', paragraph: 'm' },
                        {
                            type: 'verse',
                            number: 1,
                            content: ['Adam, Seth, Enosh,'],
                        },
                    ],
                    footnotes: [],
                },
            },
        });
    });

    it('should support commentary files', () => {
        let comment1: InputCommentaryMetadata = {
            id: 'comment',
            name: 'Commentary',
            englishName: 'Commentary',
            language: 'eng',
            direction: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
        };

        let inputFiles: InputFile[] = [
            {
                fileType: 'commentary/csv',
                content: unparse([
                    {
                        book: 'Genesis',
                        chapter: '',
                        verse: 'Book Introduction',
                        commentaries: 'Genesis Book Intro',
                    },
                    {
                        book: '',
                        chapter: '1',
                        verse: 'Chapter Introduction',
                        commentaries: 'Chapter introduction',
                    },
                    {
                        book: '',
                        chapter: '',
                        verse: 'Genesis 1:1',
                        commentaries: 'This is the commentary for Genesis 1:1.',
                    },
                ]),
                metadata: comment1,
            },
        ];

        const dataset = generateDataset(inputFiles, new DOMParser() as any);
        const generated = generateApiForDataset(dataset);
        const files = generateFilesForApi(generated);

        const tree = fileTree(files);

        const expectedCommentary = {
            id: 'comment',
            name: 'Commentary',
            englishName: 'Commentary',
            language: 'eng',
            textDirection: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
            availableFormats: ['json'],
            listOfBooksApiLink: '/api/c/comment/books.json',
            listOfProfilesApiLink: '/api/c/comment/profiles.json',
            numberOfBooks: 1,
            totalNumberOfChapters: 1,
            totalNumberOfVerses: 1,
            totalNumberOfProfiles: 0,
        };

        expect(tree).toEqual({
            '/api/available_translations.json': {
                translations: [],
            },
            '/api/available_commentaries.json': {
                commentaries: [expectedCommentary],
            },
            '/api/c/comment/books.json': {
                commentary: expectedCommentary,
                books: [
                    {
                        id: 'GEN',
                        order: 1,
                        name: 'Genesis',
                        commonName: 'Genesis',
                        introduction: 'Genesis Book Intro',
                        numberOfChapters: 1,
                        totalNumberOfVerses: 1,
                        firstChapterNumber: 1,
                        lastChapterNumber: 1,
                        firstChapterApiLink: '/api/c/comment/GEN/1.json',
                        firstChapterReference: {
                            commentaryId: 'comment',
                            book: 'GEN',
                            chapter: 1,
                        },
                        lastChapterApiLink: '/api/c/comment/GEN/1.json',
                        lastChapterReference: {
                            commentaryId: 'comment',
                            book: 'GEN',
                            chapter: 1,
                        },
                    },
                ],
            },
            '/api/c/comment/profiles.json': {
                commentary: expectedCommentary,
                profiles: [],
            },
            '/api/c/comment/GEN/1.json': {
                commentary: expectedCommentary,
                book: {
                    id: 'GEN',
                    order: 1,
                    name: 'Genesis',
                    commonName: 'Genesis',
                    introduction: 'Genesis Book Intro',
                    numberOfChapters: 1,
                    totalNumberOfVerses: 1,
                    firstChapterNumber: 1,
                    lastChapterNumber: 1,
                    firstChapterApiLink: '/api/c/comment/GEN/1.json',
                    firstChapterReference: {
                        commentaryId: 'comment',
                        book: 'GEN',
                        chapter: 1,
                    },
                    lastChapterApiLink: '/api/c/comment/GEN/1.json',
                    lastChapterReference: {
                        commentaryId: 'comment',
                        book: 'GEN',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/api/c/comment/GEN/1.json',
                thisChapterReference: {
                    commentaryId: 'comment',
                    book: 'GEN',
                    chapter: 1,
                },
                // thisChapterAudioLinks: {},
                nextChapterApiLink: null,
                nextChapterReference: null,
                previousChapterApiLink: null,
                previousChapterReference: null,
                numberOfVerses: 1,
                chapter: {
                    number: 1,
                    introduction: 'Chapter introduction',
                    content: [
                        {
                            type: 'verse',
                            number: 1,
                            content: [
                                'This is the commentary for Genesis 1:1.',
                            ],
                        },
                    ],
                },
            },
        });

        // expect(availableTranslations).toEqual({
        //     translations: [
        //         expectedTranslation
        //     ]
        // });
    });

    it('should support commentary chapters that have audio', () => {
        const chapter = (number: number, audio: object = {}) => ({
            chapter: {
                number,
                content: [
                    { type: 'verse' as const, number: 1, content: ['Text'] },
                ],
            },
            ...audio,
        });
        const files = fileTree(
            generateFilesForApi(
                generateApiForDataset(
                    {
                        translations: [],
                        commentaries: [
                            {
                                id: 'comment',
                                name: 'Commentary',
                                englishName: 'Commentary',
                                language: 'eng',
                                textDirection: 'ltr',
                                licenseUrl: 'https://example.com/terms.htm',
                                website: 'https://example.com',
                                profiles: [],
                                books: [
                                    {
                                        id: 'GEN',
                                        order: 1,
                                        name: 'Genesis',
                                        commonName: 'Genesis',
                                        chapters: [
                                            chapter(1),
                                            chapter(2, {
                                                thisChapterAudioLinks: {
                                                    hays: 'https://example.com/2.mp3',
                                                },
                                                thisChapterAudioTimings: {
                                                    hays: [1.5],
                                                },
                                            }),
                                            chapter(3),
                                        ],
                                    },
                                ],
                            },
                        ],
                    },
                    {
                        generateSimpleChapterFiles: true,
                        generateCompleteCommentaryFiles: true,
                    }
                )
            )
        ) as Record<string, any>;

        const links = { hays: 'https://example.com/2.mp3' };
        const timings = { hays: '/api/c/comment/GEN/2.hays.audioTimings.json' };
        for (const extension of ['json', 'simple.json']) {
            const [first, second, third] = [1, 2, 3].map(
                (n) => files[`/api/c/comment/GEN/${n}.${extension}`]
            );
            expect(second).toMatchObject({
                thisChapterAudioLinks: links,
                thisChapterAudioTimings: timings,
            });
            expect(first).toMatchObject({
                nextChapterAudioLinks: links,
                nextChapterAudioTimings: timings,
            });
            expect(third).toMatchObject({
                previousChapterAudioLinks: links,
                previousChapterAudioTimings: timings,
            });
            // Nothing says anything about audio where there is none.
            expect(Object.keys(first).filter((k) => /Audio/.test(k))).toEqual([
                'nextChapterAudioLinks',
                'nextChapterAudioTimings',
            ]);
        }
        expect(files[timings.hays]).toEqual({
            commentaryId: 'comment',
            bookId: 'GEN',
            chapterNumber: 2,
            reader: 'hays',
            audioLink: links.hays,
            thisChapterLink: '/api/c/comment/GEN/2.json',
            nextChapterLink: '/api/c/comment/GEN/3.json',
            previousChapterLink: '/api/c/comment/GEN/1.json',
            thisChapterAudioTimingsLink: timings.hays,
            nextChapterAudioTimingsLink: null,
            previousChapterAudioTimingsLink: null,
            verses: [1.5],
        });
        for (const name of ['complete.json', 'complete.simple.json']) {
            const { chapters } = files[`/api/c/comment/${name}`].books[0];
            expect(chapters[1]).toMatchObject({
                thisChapterAudioLinks: links,
                thisChapterAudioTimings: { hays: [1.5] },
            });
            expect(Object.keys(chapters[0])).toEqual([
                'numberOfVerses',
                'chapter',
            ]);
        }
    });

    it('should support commentary books that have no chapters', () => {
        let comment1: InputCommentaryMetadata = {
            id: 'comment',
            name: 'Commentary',
            englishName: 'Commentary',
            language: 'eng',
            direction: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
        };

        let inputFiles: InputFile[] = [
            {
                fileType: 'commentary/csv',
                content: unparse([
                    {
                        book: 'Genesis',
                        chapter: '',
                        verse: 'Book Introduction',
                        commentaries: 'Genesis Book Intro',
                    },
                ]),
                metadata: comment1,
            },
        ];

        const dataset = generateDataset(inputFiles, new DOMParser() as any);
        const generated = generateApiForDataset(dataset);
        const files = generateFilesForApi(generated);

        const tree = fileTree(files);

        const expectedCommentary = {
            id: 'comment',
            name: 'Commentary',
            englishName: 'Commentary',
            language: 'eng',
            textDirection: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
            availableFormats: ['json'],
            listOfBooksApiLink: '/api/c/comment/books.json',
            listOfProfilesApiLink: '/api/c/comment/profiles.json',
            numberOfBooks: 1,
            totalNumberOfChapters: 0,
            totalNumberOfVerses: 0,
            totalNumberOfProfiles: 0,
        };

        expect(tree).toEqual({
            '/api/available_translations.json': {
                translations: [],
            },
            '/api/available_commentaries.json': {
                commentaries: [expectedCommentary],
            },
            '/api/c/comment/books.json': {
                commentary: expectedCommentary,
                books: [
                    {
                        id: 'GEN',
                        order: 1,
                        name: 'Genesis',
                        commonName: 'Genesis',
                        introduction: 'Genesis Book Intro',
                        numberOfChapters: 0,
                        totalNumberOfVerses: 0,
                        firstChapterNumber: null,
                        lastChapterNumber: null,
                        firstChapterApiLink: null,
                        firstChapterReference: null,
                        lastChapterApiLink: null,
                        lastChapterReference: null,
                    },
                ],
            },
            '/api/c/comment/profiles.json': {
                commentary: expectedCommentary,
                profiles: [],
            },
        });

        // expect(availableTranslations).toEqual({
        //     translations: [
        //         expectedTranslation
        //     ]
        // });
    });

    it('should be able to merge commentary files', () => {
        let comment1: InputCommentaryMetadata = {
            id: 'comment',
            name: 'Commentary',
            englishName: 'Commentary',
            language: 'eng',
            direction: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
        };

        let inputFiles: InputFile[] = [
            {
                fileType: 'commentary/csv',
                content: unparse([
                    {
                        book: 'Exodus',
                        chapter: '',
                        verse: 'Book Introduction',
                        commentaries: 'Exodus Book Intro',
                    },
                    {
                        book: '',
                        chapter: '1',
                        verse: 'Chapter Introduction',
                        commentaries: 'Chapter introduction',
                    },
                    {
                        book: '',
                        chapter: '',
                        verse: 'Exodus 1:1',
                        commentaries: 'This is the commentary for Exodus 1:1.',
                    },
                ]),
                metadata: comment1,
            },
            {
                fileType: 'commentary/csv',
                content: unparse([
                    {
                        book: 'Genesis',
                        chapter: '',
                        verse: 'Book Introduction',
                        commentaries: 'Genesis Book Intro',
                    },
                    {
                        book: '',
                        chapter: '1',
                        verse: 'Chapter Introduction',
                        commentaries: 'Chapter introduction',
                    },
                    {
                        book: '',
                        chapter: '',
                        verse: 'Genesis 1:1',
                        commentaries: 'This is the commentary for Genesis 1:1.',
                    },
                ]),
                metadata: comment1,
            },
        ];

        const dataset = generateDataset(inputFiles, new DOMParser() as any);
        const generated = generateApiForDataset(dataset);
        const files = generateFilesForApi(generated);

        const tree = fileTree(files);

        const expectedCommentary = {
            id: 'comment',
            name: 'Commentary',
            englishName: 'Commentary',
            language: 'eng',
            textDirection: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
            availableFormats: ['json'],
            listOfBooksApiLink: '/api/c/comment/books.json',
            listOfProfilesApiLink: '/api/c/comment/profiles.json',
            numberOfBooks: 2,
            totalNumberOfChapters: 2,
            totalNumberOfVerses: 2,
            totalNumberOfProfiles: 0,
        };

        expect(tree).toEqual({
            '/api/available_translations.json': {
                translations: [],
            },
            '/api/available_commentaries.json': {
                commentaries: [expectedCommentary],
            },
            '/api/c/comment/books.json': {
                commentary: expectedCommentary,
                books: [
                    {
                        id: 'GEN',
                        order: 1,
                        name: 'Genesis',
                        commonName: 'Genesis',
                        introduction: 'Genesis Book Intro',
                        numberOfChapters: 1,
                        totalNumberOfVerses: 1,
                        firstChapterNumber: 1,
                        lastChapterNumber: 1,
                        firstChapterApiLink: '/api/c/comment/GEN/1.json',
                        firstChapterReference: {
                            commentaryId: 'comment',
                            book: 'GEN',
                            chapter: 1,
                        },
                        lastChapterApiLink: '/api/c/comment/GEN/1.json',
                        lastChapterReference: {
                            commentaryId: 'comment',
                            book: 'GEN',
                            chapter: 1,
                        },
                    },
                    {
                        id: 'EXO',
                        order: 2,
                        name: 'Exodus',
                        commonName: 'Exodus',
                        introduction: 'Exodus Book Intro',
                        numberOfChapters: 1,
                        totalNumberOfVerses: 1,
                        firstChapterNumber: 1,
                        lastChapterNumber: 1,
                        firstChapterApiLink: '/api/c/comment/EXO/1.json',
                        firstChapterReference: {
                            commentaryId: 'comment',
                            book: 'EXO',
                            chapter: 1,
                        },
                        lastChapterApiLink: '/api/c/comment/EXO/1.json',
                        lastChapterReference: {
                            commentaryId: 'comment',
                            book: 'EXO',
                            chapter: 1,
                        },
                    },
                ],
            },
            '/api/c/comment/profiles.json': {
                commentary: expectedCommentary,
                profiles: [],
            },
            '/api/c/comment/GEN/1.json': {
                commentary: expectedCommentary,
                book: {
                    id: 'GEN',
                    order: 1,
                    name: 'Genesis',
                    commonName: 'Genesis',
                    introduction: 'Genesis Book Intro',
                    numberOfChapters: 1,
                    totalNumberOfVerses: 1,
                    firstChapterNumber: 1,
                    lastChapterNumber: 1,
                    firstChapterApiLink: '/api/c/comment/GEN/1.json',
                    firstChapterReference: {
                        commentaryId: 'comment',
                        book: 'GEN',
                        chapter: 1,
                    },
                    lastChapterApiLink: '/api/c/comment/GEN/1.json',
                    lastChapterReference: {
                        commentaryId: 'comment',
                        book: 'GEN',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/api/c/comment/GEN/1.json',
                thisChapterReference: {
                    commentaryId: 'comment',
                    book: 'GEN',
                    chapter: 1,
                },
                // thisChapterAudioLinks: {},
                nextChapterApiLink: '/api/c/comment/EXO/1.json',
                nextChapterReference: {
                    commentaryId: 'comment',
                    book: 'EXO',
                    chapter: 1,
                },
                previousChapterApiLink: null,
                previousChapterReference: null,
                numberOfVerses: 1,
                chapter: {
                    number: 1,
                    introduction: 'Chapter introduction',
                    content: [
                        {
                            type: 'verse',
                            number: 1,
                            content: [
                                'This is the commentary for Genesis 1:1.',
                            ],
                        },
                    ],
                },
            },
            '/api/c/comment/EXO/1.json': {
                commentary: expectedCommentary,
                book: {
                    id: 'EXO',
                    order: 2,
                    name: 'Exodus',
                    commonName: 'Exodus',
                    introduction: 'Exodus Book Intro',
                    numberOfChapters: 1,
                    totalNumberOfVerses: 1,
                    firstChapterNumber: 1,
                    lastChapterNumber: 1,
                    firstChapterApiLink: '/api/c/comment/EXO/1.json',
                    firstChapterReference: {
                        commentaryId: 'comment',
                        book: 'EXO',
                        chapter: 1,
                    },
                    lastChapterApiLink: '/api/c/comment/EXO/1.json',
                    lastChapterReference: {
                        commentaryId: 'comment',
                        book: 'EXO',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/api/c/comment/EXO/1.json',
                thisChapterReference: {
                    commentaryId: 'comment',
                    book: 'EXO',
                    chapter: 1,
                },
                // thisChapterAudioLinks: {},
                nextChapterApiLink: null,
                nextChapterReference: null,
                previousChapterApiLink: '/api/c/comment/GEN/1.json',
                previousChapterReference: {
                    commentaryId: 'comment',
                    book: 'GEN',
                    chapter: 1,
                },
                numberOfVerses: 1,
                chapter: {
                    number: 1,
                    introduction: 'Chapter introduction',
                    content: [
                        {
                            type: 'verse',
                            number: 1,
                            content: ['This is the commentary for Exodus 1:1.'],
                        },
                    ],
                },
            },
        });

        // expect(availableTranslations).toEqual({
        //     translations: [
        //         expectedTranslation
        //     ]
        // });
    });

    it('should support tyndale files', () => {
        let comment1: InputCommentaryMetadata = {
            id: 'comment',
            name: 'Commentary',
            englishName: 'Commentary',
            language: 'eng',
            direction: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
        };

        let inputFiles: InputFile[] = [
            {
                fileType: 'commentary/tyndale-xml',
                content: [
                    `<items release="1.25">`,
                    `<item name="Gen.1.1-2.3" typename="StudyNote" product="TyndaleOpenStudyNotes">`,
                    `<refs>Gen.1.1-2.3</refs>`,
                    `<body>`,
                    `<p class="sn-text"><span class="sn-ref"><a href="?bref=Gen.1.1-2.3">1:1–2:3</a></span> These verses introduce the Pentateuch (Genesis—Deuteronomy) and teach</p>`,
                    `</body>`,
                    `</item>`,
                    `</items>`,
                ].join('\n'),
                metadata: comment1,
            },
        ];

        const dataset = generateDataset(inputFiles, new DOMParser() as any);
        const generated = generateApiForDataset(dataset);
        const files = generateFilesForApi(generated);

        const tree = fileTree(files);

        const expectedCommentary = {
            id: 'comment',
            name: 'Commentary',
            englishName: 'Commentary',
            language: 'eng',
            textDirection: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
            availableFormats: ['json'],
            listOfBooksApiLink: '/api/c/comment/books.json',
            listOfProfilesApiLink: '/api/c/comment/profiles.json',
            numberOfBooks: 1,
            totalNumberOfChapters: 1,
            totalNumberOfVerses: 1,
            totalNumberOfProfiles: 0,
        };

        expect(tree).toEqual({
            '/api/available_translations.json': {
                translations: [],
            },
            '/api/available_commentaries.json': {
                commentaries: [expectedCommentary],
            },
            '/api/c/comment/books.json': {
                commentary: expectedCommentary,
                books: [
                    {
                        id: 'GEN',
                        order: 1,
                        name: 'Genesis',
                        commonName: 'Genesis',
                        numberOfChapters: 1,
                        totalNumberOfVerses: 1,
                        firstChapterNumber: 1,
                        lastChapterNumber: 1,
                        firstChapterApiLink: '/api/c/comment/GEN/1.json',
                        firstChapterReference: {
                            commentaryId: 'comment',
                            book: 'GEN',
                            chapter: 1,
                        },
                        lastChapterApiLink: '/api/c/comment/GEN/1.json',
                        lastChapterReference: {
                            commentaryId: 'comment',
                            book: 'GEN',
                            chapter: 1,
                        },
                    },
                ],
            },
            '/api/c/comment/profiles.json': {
                commentary: expectedCommentary,
                profiles: [],
            },
            '/api/c/comment/GEN/1.json': {
                commentary: expectedCommentary,
                book: {
                    id: 'GEN',
                    order: 1,
                    name: 'Genesis',
                    commonName: 'Genesis',
                    numberOfChapters: 1,
                    totalNumberOfVerses: 1,
                    firstChapterNumber: 1,
                    lastChapterNumber: 1,
                    firstChapterApiLink: '/api/c/comment/GEN/1.json',
                    firstChapterReference: {
                        commentaryId: 'comment',
                        book: 'GEN',
                        chapter: 1,
                    },
                    lastChapterApiLink: '/api/c/comment/GEN/1.json',
                    lastChapterReference: {
                        commentaryId: 'comment',
                        book: 'GEN',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/api/c/comment/GEN/1.json',
                thisChapterReference: {
                    commentaryId: 'comment',
                    book: 'GEN',
                    chapter: 1,
                },
                nextChapterApiLink: null,
                nextChapterReference: null,
                previousChapterApiLink: null,
                previousChapterReference: null,
                numberOfVerses: 1,
                chapter: {
                    number: 1,
                    content: [
                        {
                            type: 'verse',
                            number: 1,
                            content: [
                                '1:1–2:3 These verses introduce the Pentateuch (Genesis—Deuteronomy) and teach',
                            ],
                        },
                    ],
                },
            },
        });

        // expect(availableTranslations).toEqual({
        //     translations: [
        //         expectedTranslation
        //     ]
        // });
    });

    it('should support book summary introductions files', () => {
        let comment1: InputCommentaryMetadata = {
            id: 'comment',
            name: 'Commentary',
            englishName: 'Commentary',
            language: 'eng',
            direction: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
        };

        let inputFiles: InputFile[] = [
            {
                fileType: 'commentary/tyndale-xml',
                content: [
                    `<items release="1.25">`,
                    `<item name="Gen.1.1-2.3" typename="StudyNote" product="TyndaleOpenStudyNotes">`,
                    `<refs>Gen.1.1-2.3</refs>`,
                    `<body>`,
                    `<p class="sn-text"><span class="sn-ref"><a href="?bref=Gen.1.1-2.3">1:1–2:3</a></span> These verses introduce the Pentateuch (Genesis—Deuteronomy) and teach</p>`,
                    `</body>`,
                    `</item>`,
                    `<item name="GenIntro" typename="BookIntroSummary" product="TyndaleOpenStudyNotes">`,
                    `<title>Genesis</title>`,
                    `<refs>Gen.1.1-50.26</refs>`,
                    `<body>`,
                    `<p class="intro-overview">Genesis is the book of beginnings—of the universe and of humanity, of sin and its catastrophic effects, and of God’s plan to restore blessing to the world through his chosen people. God began his plan when he called Abraham and made a covenant with him. Genesis traces God’s promised blessings from.</p>`,
                    `</body>`,
                    `</item>`,
                    `</items>`,
                ].join('\n'),
                metadata: comment1,
            },
        ];

        const dataset = generateDataset(inputFiles, new DOMParser() as any);
        const generated = generateApiForDataset(dataset);
        const files = generateFilesForApi(generated);

        const tree = fileTree(files);

        const expectedCommentary = {
            id: 'comment',
            name: 'Commentary',
            englishName: 'Commentary',
            language: 'eng',
            textDirection: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
            availableFormats: ['json'],
            listOfBooksApiLink: '/api/c/comment/books.json',
            listOfProfilesApiLink: '/api/c/comment/profiles.json',
            numberOfBooks: 1,
            totalNumberOfChapters: 1,
            totalNumberOfVerses: 1,
            totalNumberOfProfiles: 0,
        };

        expect(tree).toEqual({
            '/api/available_translations.json': {
                translations: [],
            },
            '/api/available_commentaries.json': {
                commentaries: [expectedCommentary],
            },
            '/api/c/comment/books.json': {
                commentary: expectedCommentary,
                books: [
                    {
                        id: 'GEN',
                        order: 1,
                        name: 'Genesis',
                        commonName: 'Genesis',
                        introductionSummary:
                            'Genesis is the book of beginnings—of the universe and of humanity, of sin and its catastrophic effects, and of God’s plan to restore blessing to the world through his chosen people. God began his plan when he called Abraham and made a covenant with him. Genesis traces God’s promised blessings from.',
                        numberOfChapters: 1,
                        totalNumberOfVerses: 1,
                        firstChapterNumber: 1,
                        lastChapterNumber: 1,
                        firstChapterApiLink: '/api/c/comment/GEN/1.json',
                        firstChapterReference: {
                            commentaryId: 'comment',
                            book: 'GEN',
                            chapter: 1,
                        },
                        lastChapterApiLink: '/api/c/comment/GEN/1.json',
                        lastChapterReference: {
                            commentaryId: 'comment',
                            book: 'GEN',
                            chapter: 1,
                        },
                    },
                ],
            },
            '/api/c/comment/profiles.json': {
                commentary: expectedCommentary,
                profiles: [],
            },
            '/api/c/comment/GEN/1.json': {
                commentary: expectedCommentary,
                book: {
                    id: 'GEN',
                    order: 1,
                    name: 'Genesis',
                    commonName: 'Genesis',
                    introductionSummary:
                        'Genesis is the book of beginnings—of the universe and of humanity, of sin and its catastrophic effects, and of God’s plan to restore blessing to the world through his chosen people. God began his plan when he called Abraham and made a covenant with him. Genesis traces God’s promised blessings from.',
                    numberOfChapters: 1,
                    totalNumberOfVerses: 1,
                    firstChapterNumber: 1,
                    lastChapterNumber: 1,
                    firstChapterApiLink: '/api/c/comment/GEN/1.json',
                    firstChapterReference: {
                        commentaryId: 'comment',
                        book: 'GEN',
                        chapter: 1,
                    },
                    lastChapterApiLink: '/api/c/comment/GEN/1.json',
                    lastChapterReference: {
                        commentaryId: 'comment',
                        book: 'GEN',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/api/c/comment/GEN/1.json',
                thisChapterReference: {
                    commentaryId: 'comment',
                    book: 'GEN',
                    chapter: 1,
                },
                nextChapterApiLink: null,
                nextChapterReference: null,
                previousChapterApiLink: null,
                previousChapterReference: null,
                numberOfVerses: 1,
                chapter: {
                    number: 1,
                    content: [
                        {
                            type: 'verse',
                            number: 1,
                            content: [
                                '1:1–2:3 These verses introduce the Pentateuch (Genesis—Deuteronomy) and teach',
                            ],
                        },
                    ],
                },
            },
        });

        // expect(availableTranslations).toEqual({
        //     translations: [
        //         expectedTranslation
        //     ]
        // });
    });

    it('should support profiles', () => {
        let comment1: InputCommentaryMetadata = {
            id: 'comment',
            name: 'Commentary',
            englishName: 'Commentary',
            language: 'eng',
            direction: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
        };

        let inputFiles: InputFile[] = [
            {
                fileType: 'commentary/tyndale-xml',
                content: [
                    `<items release="1.25">`,
                    `<item name="AdamAndEve" typename="Profile" product="TyndaleOpenStudyNotes">`,
                    `<title>Adam and Eve</title>`,
                    `<refs>Gen.1.7-4.2</refs>`,
                    `<body>`,
                    `<p class="profile-title">Adam and Eve</p>`,
                    `<p class="profile-body-fl">Adam was the first man, the father of the human race.</p>`,
                    `</body>`,
                    `</item>`,
                    `</items>`,
                ].join('\n'),
                metadata: comment1,
            },
        ];

        const dataset = generateDataset(inputFiles, new DOMParser() as any);
        const generated = generateApiForDataset(dataset);
        const files = generateFilesForApi(generated);

        const tree = fileTree(files);

        const expectedCommentary = {
            id: 'comment',
            name: 'Commentary',
            englishName: 'Commentary',
            language: 'eng',
            textDirection: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
            availableFormats: ['json'],
            listOfBooksApiLink: '/api/c/comment/books.json',
            listOfProfilesApiLink: '/api/c/comment/profiles.json',
            numberOfBooks: 0,
            totalNumberOfChapters: 0,
            totalNumberOfVerses: 0,
            totalNumberOfProfiles: 1,
        };

        expect(tree).toEqual({
            '/api/available_translations.json': {
                translations: [],
            },
            '/api/available_commentaries.json': {
                commentaries: [expectedCommentary],
            },
            '/api/c/comment/books.json': {
                commentary: expectedCommentary,
                books: [],
            },
            '/api/c/comment/profiles.json': {
                commentary: expectedCommentary,
                profiles: [
                    {
                        id: 'adam-and-eve',
                        subject: 'Adam and Eve',
                        reference: {
                            book: 'GEN',
                            chapter: 1,
                            verse: 7,
                            endChapter: 4,
                            endVerse: 2,
                        },
                        thisProfileLink:
                            '/api/c/comment/profiles/adam-and-eve.json',
                        referenceChapterLink: '/api/c/comment/GEN/1.json',
                    },
                ],
            },
            '/api/c/comment/profiles/adam-and-eve.json': {
                commentary: expectedCommentary,
                profile: {
                    id: 'adam-and-eve',
                    subject: 'Adam and Eve',
                    reference: {
                        book: 'GEN',
                        chapter: 1,
                        verse: 7,
                        endChapter: 4,
                        endVerse: 2,
                    },
                    thisProfileLink:
                        '/api/c/comment/profiles/adam-and-eve.json',
                    referenceChapterLink: '/api/c/comment/GEN/1.json',
                },
                content: [
                    [
                        'Adam and Eve',
                        '',
                        'Adam was the first man, the father of the human race.',
                    ].join('\n'),
                ],
            },
        });

        // expect(availableTranslations).toEqual({
        //     translations: [
        //         expectedTranslation
        //     ]
        // });
    });

    it('should support apocryphal books', () => {
        let translation1: InputTranslationMetadata = {
            id: 'test',
            name: 'Test Translation',
            englishName: 'Test Translation',
            shortName: 'TT',
            language: 'eng',
            direction: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
        };

        let inputFiles: InputFile[] = [
            {
                fileType: 'usx',
                metadata: translation1,
                content: `<usx version="3.0"><book code="2MA" style="id">A12-2MA-kjv.sfm The King James Version of the Holy Bible Wednesday, October 14, 2009</book>
  <para style="h">2 Maccabees</para>
  <para style="toc1">The Second Book of the Maccabees</para>
  <para style="toc2">2 Maccabees</para>
  <para style="toc3">2Ma</para>
  <para style="mt1">The Second Book of the Maccabees</para>
  <chapter number="1" style="c" sid="2MA 1"/>
  <para style="p"><verse number="1" style="v" sid="2MA 1:1"/>The brethren, the Jews that be at Jerusalem and in the land of Judea, wish unto the brethren, the Jews that are throughout Egypt health and peace:<verse eid="2MA 1:1"/></para>
  <para style="p"><verse number="2" style="v" sid="2MA 1:2"/>God be gracious unto you, and remember his covenant that he made with Abraham, Isaac, and Jacob, his faithful servants;<verse eid="2MA 1:2"/></para>
  <para style="p"><verse number="3" style="v" sid="2MA 1:3"/>And give you all an heart to serve him, and to do his will, with a good courage and a willing mind;<verse eid="2MA 1:3"/></para>
  <para style="p"><verse number="4" style="v" sid="2MA 1:4"/>And open your hearts in his law and commandments, and send you peace,<verse eid="2MA 1:4"/></para>
  <para style="p"><verse number="5" style="v" sid="2MA 1:5"/>And hear your prayers, and be at one with you, and never forsake you in time of trouble.<verse eid="2MA 1:5"/></para>
 </usx>`,
            },
            {
                fileType: 'usx',
                metadata: translation1,
                content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<usx version="3.0"><book code="BEL" style="id">A10-BEL-kjv.sfm The King James Version of the Holy Bible Wednesday, October 14, 2009</book>
  <para style="h">Bel</para>
  <para style="toc1">The History of the Destruction of Bel and the Dragon</para>
  <para style="toc2">Bel and the Dragon</para>
  <para style="toc3">Bel</para>
  <para style="mt1">The Book of Bel and the Dragon [in Daniel]</para>
  <para style="is1">The History of the Destruction of Bel and the Dragon, Cut off from the end of Daniel.</para>
  <chapter number="1" style="c" sid="BEL 1"/>
  <para style="p"><verse number="1" style="v" sid="BEL 1:1"/>And king Astyages was gathered to his fathers, and Cyrus of Persia received his kingdom.<verse eid="BEL 1:1"/></para>
  <para style="p"><verse number="2" style="v" sid="BEL 1:2"/>And Daniel conversed with the king, and was honoured above all his friends.<verse eid="BEL 1:2"/></para>
  <para style="p"><verse number="3" style="v" sid="BEL 1:3"/>Now the Babylons had an idol, called Bel, and there were spent upon him every day twelve great measures of fine flour, and forty sheep, and six vessels of wine.<verse eid="BEL 1:3"/></para>
</usx>`,
            },
        ];

        const dataset = generateDataset(inputFiles, new DOMParser() as any);
        const generated = generateApiForDataset(dataset);
        const files = generateFilesForApi(generated);

        const tree = fileTree(files);

        const expectedTranslation = {
            id: 'test',
            name: 'Test Translation',
            englishName: 'Test Translation',
            shortName: 'TT',
            language: 'eng',
            textDirection: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
            availableFormats: ['json'],
            listOfBooksApiLink: '/api/test/books.json',
            numberOfBooks: 0,
            totalNumberOfChapters: 0,
            totalNumberOfVerses: 0,
            numberOfApocryphalBooks: 2,
            totalNumberOfApocryphalChapters: 2,
            totalNumberOfApocryphalVerses: 8,
        };

        expect(tree).toEqual({
            '/api/available_translations.json': {
                translations: [expectedTranslation],
            },
            '/api/available_commentaries.json': {
                commentaries: [],
            },
            '/api/test/books.json': {
                translation: expectedTranslation,
                books: [
                    {
                        id: 'BEL',
                        name: 'Bel',
                        commonName: 'Bel',
                        shortName: 'Bel',
                        title: 'The Book of Bel and the Dragon [in Daniel]',
                        order: 76,
                        numberOfChapters: 1,
                        totalNumberOfVerses: 3,
                        firstChapterNumber: 1,
                        lastChapterNumber: 1,
                        firstChapterApiLink: '/api/test/BEL/1.json',
                        lastChapterApiLink: '/api/test/BEL/1.json',
                        firstChapterReference: {
                            translationId: 'test',
                            book: 'BEL',
                            chapter: 1,
                        },
                        lastChapterReference: {
                            translationId: 'test',
                            book: 'BEL',
                            chapter: 1,
                        },
                        isApocryphal: true,
                    },
                    {
                        id: '2MA',
                        name: '2 Maccabees',
                        commonName: '2 Maccabees',
                        shortName: '2Ma',
                        title: 'The Second Book of the Maccabees',
                        order: 78,
                        numberOfChapters: 1,
                        totalNumberOfVerses: 5,
                        firstChapterNumber: 1,
                        lastChapterNumber: 1,
                        firstChapterApiLink: '/api/test/2MA/1.json',
                        lastChapterApiLink: '/api/test/2MA/1.json',
                        firstChapterReference: {
                            translationId: 'test',
                            book: '2MA',
                            chapter: 1,
                        },
                        lastChapterReference: {
                            translationId: 'test',
                            book: '2MA',
                            chapter: 1,
                        },
                        isApocryphal: true,
                    },
                ],
            },
            '/api/test/BEL/1.json': {
                translation: expectedTranslation,
                book: {
                    id: 'BEL',
                    name: 'Bel',
                    commonName: 'Bel',
                    shortName: 'Bel',
                    title: 'The Book of Bel and the Dragon [in Daniel]',
                    order: 76,
                    numberOfChapters: 1,
                    totalNumberOfVerses: 3,
                    firstChapterNumber: 1,
                    lastChapterNumber: 1,
                    firstChapterApiLink: '/api/test/BEL/1.json',
                    lastChapterApiLink: '/api/test/BEL/1.json',
                    firstChapterReference: {
                        translationId: 'test',
                        book: 'BEL',
                        chapter: 1,
                    },
                    lastChapterReference: {
                        translationId: 'test',
                        book: 'BEL',
                        chapter: 1,
                    },
                    isApocryphal: true,
                },
                thisChapterLink: '/api/test/BEL/1.json',
                thisChapterReference: {
                    translationId: 'test',
                    book: 'BEL',
                    chapter: 1,
                },
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
                nextChapterApiLink: '/api/test/2MA/1.json',
                nextChapterReference: {
                    translationId: 'test',
                    book: '2MA',
                    chapter: 1,
                },
                nextChapterAudioLinks: {},
                nextChapterAudioTimings: {},
                previousChapterApiLink: null,
                previousChapterReference: null,
                previousChapterAudioLinks: null,
                previousChapterAudioTimings: null,
                numberOfVerses: 3,
                chapter: {
                    number: 1,
                    content: [
                        { type: 'line_break', paragraph: 'p' },
                        {
                            type: 'verse',
                            number: 1,
                            content: [
                                'And king Astyages was gathered to his fathers, and Cyrus of Persia received his kingdom.',
                            ],
                        },
                        { type: 'line_break', paragraph: 'p' },
                        {
                            type: 'verse',
                            number: 2,
                            content: [
                                'And Daniel conversed with the king, and was honoured above all his friends.',
                            ],
                        },
                        { type: 'line_break', paragraph: 'p' },
                        {
                            type: 'verse',
                            number: 3,
                            content: [
                                'Now the Babylons had an idol, called Bel, and there were spent upon him every day twelve great measures of fine flour, and forty sheep, and six vessels of wine.',
                            ],
                        },
                    ],
                    footnotes: [],
                },
            },
            '/api/test/2MA/1.json': {
                translation: expectedTranslation,
                book: {
                    id: '2MA',
                    name: '2 Maccabees',
                    commonName: '2 Maccabees',
                    shortName: '2Ma',
                    title: 'The Second Book of the Maccabees',
                    order: 78,
                    numberOfChapters: 1,
                    totalNumberOfVerses: 5,
                    firstChapterNumber: 1,
                    lastChapterNumber: 1,
                    firstChapterApiLink: '/api/test/2MA/1.json',
                    lastChapterApiLink: '/api/test/2MA/1.json',
                    firstChapterReference: {
                        translationId: 'test',
                        book: '2MA',
                        chapter: 1,
                    },
                    lastChapterReference: {
                        translationId: 'test',
                        book: '2MA',
                        chapter: 1,
                    },
                    isApocryphal: true,
                },
                thisChapterLink: '/api/test/2MA/1.json',
                thisChapterReference: {
                    translationId: 'test',
                    book: '2MA',
                    chapter: 1,
                },
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
                nextChapterApiLink: null,
                nextChapterReference: null,
                nextChapterAudioLinks: null,
                nextChapterAudioTimings: null,
                previousChapterApiLink: '/api/test/BEL/1.json',
                previousChapterReference: {
                    translationId: 'test',
                    book: 'BEL',
                    chapter: 1,
                },
                previousChapterAudioLinks: {},
                previousChapterAudioTimings: {},
                numberOfVerses: 5,
                chapter: {
                    number: 1,
                    content: [
                        { type: 'line_break', paragraph: 'p' },
                        {
                            type: 'verse',
                            number: 1,
                            content: [
                                'The brethren, the Jews that be at Jerusalem and in the land of Judea, wish unto the brethren, the Jews that are throughout Egypt health and peace:',
                            ],
                        },
                        { type: 'line_break', paragraph: 'p' },
                        {
                            type: 'verse',
                            number: 2,
                            content: [
                                'God be gracious unto you, and remember his covenant that he made with Abraham, Isaac, and Jacob, his faithful servants;',
                            ],
                        },
                        { type: 'line_break', paragraph: 'p' },
                        {
                            type: 'verse',
                            number: 3,
                            content: [
                                'And give you all an heart to serve him, and to do his will, with a good courage and a willing mind;',
                            ],
                        },
                        { type: 'line_break', paragraph: 'p' },
                        {
                            type: 'verse',
                            number: 4,
                            content: [
                                'And open your hearts in his law and commandments, and send you peace,',
                            ],
                        },
                        { type: 'line_break', paragraph: 'p' },
                        {
                            type: 'verse',
                            number: 5,
                            content: [
                                'And hear your prayers, and be at one with you, and never forsake you in time of trouble.',
                            ],
                        },
                    ],
                    footnotes: [],
                },
            },
        });

        // expect(availableTranslations).toEqual({
        //     translations: [
        //         expectedTranslation
        //     ]
        // });
    });

    it('use the native names instead of english for the common name', () => {
        let translation1: InputTranslationMetadata = {
            id: 'bsb',
            name: 'Test Translation',
            englishName: 'Test Translation',
            shortName: 'BSB',
            language: 'spa',
            direction: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
        };

        let inputFiles: InputFile[] = [
            {
                fileType: 'usx',
                metadata: translation1,
                content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<usx version="3.0"><book code="1CO" style="id">- Ambulas (Maprik) NT [abtM] -Papua New Guinea 1983 (DBL 2014 bd)</book>
  <para style="h">1 Korinba</para>
  <para style="toc1">Korinba rakwa du taakwak&#233; Pol taale kavin ny&#233;ga</para>
  <para style="toc2">1 Korinba</para>
  <para style="toc3">1 Ko</para>
  <para style="mt1">Korinba rakwa du taakwak&#233; Pol taale kavin ny&#233;ga</para>
  <chapter number="1" style="c" sid="1CO 1"/>
  <para style="p"><verse number="1" style="v" sid="1CO 1:1"/>Got wunat wad&#233;k wun&#233; Pol Krais Jisasna kudi kure yaakwa du wun&#233; ro. Rate gunat wun&#233; wakweyo ny&#233;gaba. Sostenis wawo Krais Jisasna j&#233;baaba d&#233;bu yaalak. Yaale wun&#233; wale rate an&#233; k&#233;ni ny&#233;ga kaviyu gun&#233;k&#233;.<verse eid="1CO 1:1"/> <verse number="2" style="v" sid="1CO 1:2"/>Gun&#233; Korinba rate Gotna kudi mit&#233;k v&#233;knwukwa du taakwak&#233; an&#233; k&#233;ni ny&#233;ga kaviyu.</para>
 </usx>`,
            },
        ];

        const dataset = generateDataset(inputFiles, new DOMParser() as any);
        const generated = generateApiForDataset(dataset, {
            useCommonName: false,
        });
        const files = generateFilesForApi(generated);
        const tree = fileTree(files);

        const expectedTranslation = {
            id: 'bsb',
            name: 'Test Translation',
            englishName: 'Test Translation',
            shortName: 'BSB',
            language: 'spa',
            textDirection: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
            availableFormats: ['json'],
            listOfBooksApiLink: '/api/bsb/books.json',
            numberOfBooks: 1,
            totalNumberOfChapters: 1,
            totalNumberOfVerses: 2,
        };

        expect(tree).toEqual({
            '/api/available_translations.json': {
                translations: [expectedTranslation],
            },
            '/api/available_commentaries.json': {
                commentaries: [],
            },
            '/api/bsb/books.json': {
                translation: expectedTranslation,
                books: [
                    {
                        id: '1CO',
                        name: '1 Korinba',
                        commonName: '1 Korinba',
                        shortName: '1 Ko',
                        title: 'Korinba rakwa du taakwaké Pol taale kavin nyéga',
                        numberOfChapters: 1,
                        totalNumberOfVerses: 2,
                        order: 46,
                        firstChapterNumber: 1,
                        lastChapterNumber: 1,
                        firstChapterApiLink: '/api/bsb/1CO/1.json',
                        lastChapterApiLink: '/api/bsb/1CO/1.json',
                        firstChapterReference: {
                            translationId: 'bsb',
                            book: '1CO',
                            chapter: 1,
                        },
                        lastChapterReference: {
                            translationId: 'bsb',
                            book: '1CO',
                            chapter: 1,
                        },
                    },
                ],
            },
            '/api/bsb/1CO/1.json': {
                translation: expectedTranslation,
                book: {
                    id: '1CO',
                    name: '1 Korinba',
                    commonName: '1 Korinba',
                    shortName: '1 Ko',
                    title: 'Korinba rakwa du taakwaké Pol taale kavin nyéga',
                    numberOfChapters: 1,
                    totalNumberOfVerses: 2,
                    order: 46,
                    firstChapterNumber: 1,
                    lastChapterNumber: 1,
                    firstChapterApiLink: '/api/bsb/1CO/1.json',
                    lastChapterApiLink: '/api/bsb/1CO/1.json',
                    firstChapterReference: {
                        translationId: 'bsb',
                        book: '1CO',
                        chapter: 1,
                    },
                    lastChapterReference: {
                        translationId: 'bsb',
                        book: '1CO',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/api/bsb/1CO/1.json',
                thisChapterReference: {
                    translationId: 'bsb',
                    book: '1CO',
                    chapter: 1,
                },
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
                nextChapterApiLink: null,
                nextChapterReference: null,
                nextChapterAudioLinks: null,
                nextChapterAudioTimings: null,
                previousChapterApiLink: null,
                previousChapterReference: null,
                previousChapterAudioLinks: null,
                previousChapterAudioTimings: null,
                numberOfVerses: 2,
                chapter: {
                    number: 1,
                    content: [
                        { type: 'line_break', paragraph: 'p' },
                        {
                            type: 'verse',
                            number: 1,
                            content: [
                                'Got wunat wadék wuné Pol Krais Jisasna kudi kure yaakwa du wuné ro. Rate gunat wuné wakweyo nyégaba. Sostenis wawo Krais Jisasna jébaaba débu yaalak. Yaale wuné wale rate ané kéni nyéga kaviyu gunéké.',
                            ],
                        },
                        {
                            type: 'verse',
                            number: 2,
                            content: [
                                'Guné Korinba rate Gotna kudi miték véknwukwa du taakwaké ané kéni nyéga kaviyu.',
                            ],
                        },
                    ],
                    footnotes: [],
                },
            },
        });

        // expect(availableTranslations).toEqual({
        //     translations: [
        //         expectedTranslation
        //     ]
        // });
    });

    it('use the english names for languages that dont have predefined common names and also dont include titles', () => {
        let translation1: InputTranslationMetadata = {
            id: 'bsb',
            name: 'Test Translation',
            englishName: 'Test Translation',
            shortName: 'BSB',
            language: 'spa',
            direction: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
        };

        let inputFiles: InputFile[] = [
            {
                fileType: 'usx',
                metadata: translation1,
                content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<usx version="3.0"><book code="1CO" style="id">- Ambulas (Maprik) NT [abtM] -Papua New Guinea 1983 (DBL 2014 bd)</book>
  <chapter number="1" style="c" sid="1CO 1"/>
  <para style="p"><verse number="1" style="v" sid="1CO 1:1"/>Got wunat wad&#233;k wun&#233; Pol Krais Jisasna kudi kure yaakwa du wun&#233; ro. Rate gunat wun&#233; wakweyo ny&#233;gaba. Sostenis wawo Krais Jisasna j&#233;baaba d&#233;bu yaalak. Yaale wun&#233; wale rate an&#233; k&#233;ni ny&#233;ga kaviyu gun&#233;k&#233;.<verse eid="1CO 1:1"/> <verse number="2" style="v" sid="1CO 1:2"/>Gun&#233; Korinba rate Gotna kudi mit&#233;k v&#233;knwukwa du taakwak&#233; an&#233; k&#233;ni ny&#233;ga kaviyu.</para>
 </usx>`,
            },
        ];

        const dataset = generateDataset(inputFiles, new DOMParser() as any);
        const generated = generateApiForDataset(dataset, {
            useCommonName: false,
        });
        const files = generateFilesForApi(generated);
        const tree = fileTree(files);

        const expectedTranslation = {
            id: 'bsb',
            name: 'Test Translation',
            englishName: 'Test Translation',
            shortName: 'BSB',
            language: 'spa',
            textDirection: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
            availableFormats: ['json'],
            listOfBooksApiLink: '/api/bsb/books.json',
            numberOfBooks: 1,
            totalNumberOfChapters: 1,
            totalNumberOfVerses: 2,
        };

        expect(tree).toEqual({
            '/api/available_translations.json': {
                translations: [expectedTranslation],
            },
            '/api/available_commentaries.json': {
                commentaries: [],
            },
            '/api/bsb/books.json': {
                translation: expectedTranslation,
                books: [
                    {
                        id: '1CO',
                        name: '1 Corinthians',
                        commonName: '1 Corinthians',
                        title: null,
                        numberOfChapters: 1,
                        totalNumberOfVerses: 2,
                        order: 46,
                        firstChapterNumber: 1,
                        lastChapterNumber: 1,
                        firstChapterApiLink: '/api/bsb/1CO/1.json',
                        lastChapterApiLink: '/api/bsb/1CO/1.json',
                        firstChapterReference: {
                            translationId: 'bsb',
                            book: '1CO',
                            chapter: 1,
                        },
                        lastChapterReference: {
                            translationId: 'bsb',
                            book: '1CO',
                            chapter: 1,
                        },
                    },
                ],
            },
            '/api/bsb/1CO/1.json': {
                translation: expectedTranslation,
                book: {
                    id: '1CO',
                    name: '1 Corinthians',
                    commonName: '1 Corinthians',
                    title: null,
                    numberOfChapters: 1,
                    totalNumberOfVerses: 2,
                    order: 46,
                    firstChapterNumber: 1,
                    lastChapterNumber: 1,
                    firstChapterApiLink: '/api/bsb/1CO/1.json',
                    lastChapterApiLink: '/api/bsb/1CO/1.json',
                    firstChapterReference: {
                        translationId: 'bsb',
                        book: '1CO',
                        chapter: 1,
                    },
                    lastChapterReference: {
                        translationId: 'bsb',
                        book: '1CO',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/api/bsb/1CO/1.json',
                thisChapterReference: {
                    translationId: 'bsb',
                    book: '1CO',
                    chapter: 1,
                },
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
                nextChapterApiLink: null,
                nextChapterReference: null,
                nextChapterAudioLinks: null,
                nextChapterAudioTimings: null,
                previousChapterApiLink: null,
                previousChapterReference: null,
                previousChapterAudioLinks: null,
                previousChapterAudioTimings: null,
                numberOfVerses: 2,
                chapter: {
                    number: 1,
                    content: [
                        { type: 'line_break', paragraph: 'p' },
                        {
                            type: 'verse',
                            number: 1,
                            content: [
                                'Got wunat wadék wuné Pol Krais Jisasna kudi kure yaakwa du wuné ro. Rate gunat wuné wakweyo nyégaba. Sostenis wawo Krais Jisasna jébaaba débu yaalak. Yaale wuné wale rate ané kéni nyéga kaviyu gunéké.',
                            ],
                        },
                        {
                            type: 'verse',
                            number: 2,
                            content: [
                                'Guné Korinba rate Gotna kudi miték véknwukwa du taakwaké ané kéni nyéga kaviyu.',
                            ],
                        },
                    ],
                    footnotes: [],
                },
            },
        });

        // expect(availableTranslations).toEqual({
        //     translations: [
        //         expectedTranslation
        //     ]
        // });
    });

    it('use the native names instead of english for the common name for multiple languages', () => {
        let translation1: InputTranslationMetadata = {
            id: 'bsb',
            name: 'Test Translation',
            englishName: 'Test Translation',
            shortName: 'BSB',
            language: 'spa',
            direction: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
        };

        let translation2: InputTranslationMetadata = {
            id: 'test',
            name: 'Test Translation 2',
            englishName: 'Test Translation 2',
            shortName: 'TEST',
            language: 'hin',
            direction: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
        };

        let inputFiles: InputFile[] = [
            {
                fileType: 'usx',
                metadata: translation1,
                content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<usx version="3.0"><book code="1CO" style="id">- Ambulas (Maprik) NT [abtM] -Papua New Guinea 1983 (DBL 2014 bd)</book>
  <para style="h">1 Korinba</para>
  <para style="toc1">Korinba rakwa du taakwak&#233; Pol taale kavin ny&#233;ga</para>
  <para style="toc2">1 Korinba</para>
  <para style="toc3">1 Ko</para>
  <para style="mt1">Korinba rakwa du taakwak&#233; Pol taale kavin ny&#233;ga</para>
  <chapter number="1" style="c" sid="1CO 1"/>
  <para style="p"><verse number="1" style="v" sid="1CO 1:1"/>Got wunat wad&#233;k wun&#233; Pol Krais Jisasna kudi kure yaakwa du wun&#233; ro. Rate gunat wun&#233; wakweyo ny&#233;gaba. Sostenis wawo Krais Jisasna j&#233;baaba d&#233;bu yaalak. Yaale wun&#233; wale rate an&#233; k&#233;ni ny&#233;ga kaviyu gun&#233;k&#233;.<verse eid="1CO 1:1"/> <verse number="2" style="v" sid="1CO 1:2"/>Gun&#233; Korinba rate Gotna kudi mit&#233;k v&#233;knwukwa du taakwak&#233; an&#233; k&#233;ni ny&#233;ga kaviyu.</para>
 </usx>`,
            },
            {
                fileType: 'usx',
                metadata: translation2,
                content: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<usx version="3.0"><book code="1CO" style="id">- Ambulas (Maprik) NT [abtM] -Papua New Guinea 1983 (DBL 2014 bd)</book>
  <para style="h">1 Korinba</para>
  <para style="toc1">Korinba rakwa du taakwak&#233; Pol taale kavin ny&#233;ga</para>
  <para style="toc2">1 Korinba</para>
  <para style="toc3">1 Ko</para>
  <para style="mt1">Korinba rakwa du taakwak&#233; Pol taale kavin ny&#233;ga</para>
  <chapter number="1" style="c" sid="1CO 1"/>
  <para style="p"><verse number="1" style="v" sid="1CO 1:1"/>Got wunat wad&#233;k wun&#233; Pol Krais Jisasna kudi kure yaakwa du wun&#233; ro. Rate gunat wun&#233; wakweyo ny&#233;gaba. Sostenis wawo Krais Jisasna j&#233;baaba d&#233;bu yaalak. Yaale wun&#233; wale rate an&#233; k&#233;ni ny&#233;ga kaviyu gun&#233;k&#233;.<verse eid="1CO 1:1"/> <verse number="2" style="v" sid="1CO 1:2"/>Gun&#233; Korinba rate Gotna kudi mit&#233;k v&#233;knwukwa du taakwak&#233; an&#233; k&#233;ni ny&#233;ga kaviyu.</para>
 </usx>`,
            },
        ];

        const dataset = generateDataset(inputFiles, new DOMParser() as any);
        const generated = generateApiForDataset(dataset, {
            useCommonName: false,
        });
        const files = generateFilesForApi(generated);
        const tree = fileTree(files);

        const expectedTranslation = {
            id: 'bsb',
            name: 'Test Translation',
            englishName: 'Test Translation',
            shortName: 'BSB',
            language: 'spa',
            textDirection: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
            availableFormats: ['json'],
            listOfBooksApiLink: '/api/bsb/books.json',
            numberOfBooks: 1,
            totalNumberOfChapters: 1,
            totalNumberOfVerses: 2,
        };

        const expectedTranslation2 = {
            id: 'test',
            name: 'Test Translation 2',
            englishName: 'Test Translation 2',
            shortName: 'TEST',
            language: 'hin',
            textDirection: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
            availableFormats: ['json'],
            listOfBooksApiLink: '/api/test/books.json',
            numberOfBooks: 1,
            totalNumberOfChapters: 1,
            totalNumberOfVerses: 2,
        };

        expect(tree).toEqual({
            '/api/available_translations.json': {
                translations: [expectedTranslation, expectedTranslation2],
            },
            '/api/available_commentaries.json': {
                commentaries: [],
            },
            '/api/bsb/books.json': {
                translation: expectedTranslation,
                books: [
                    {
                        id: '1CO',
                        name: '1 Korinba',
                        commonName: '1 Korinba',
                        shortName: '1 Ko',
                        title: 'Korinba rakwa du taakwaké Pol taale kavin nyéga',
                        numberOfChapters: 1,
                        totalNumberOfVerses: 2,
                        order: 46,
                        firstChapterNumber: 1,
                        lastChapterNumber: 1,
                        firstChapterApiLink: '/api/bsb/1CO/1.json',
                        lastChapterApiLink: '/api/bsb/1CO/1.json',
                        firstChapterReference: {
                            translationId: 'bsb',
                            book: '1CO',
                            chapter: 1,
                        },
                        lastChapterReference: {
                            translationId: 'bsb',
                            book: '1CO',
                            chapter: 1,
                        },
                    },
                ],
            },
            '/api/test/books.json': {
                translation: expectedTranslation2,
                books: [
                    {
                        id: '1CO',
                        name: '1 Korinba',
                        commonName: '1 Korinba',
                        shortName: '1 Ko',
                        title: 'Korinba rakwa du taakwaké Pol taale kavin nyéga',
                        numberOfChapters: 1,
                        totalNumberOfVerses: 2,
                        order: 46,
                        firstChapterNumber: 1,
                        lastChapterNumber: 1,
                        firstChapterApiLink: '/api/test/1CO/1.json',
                        lastChapterApiLink: '/api/test/1CO/1.json',
                        firstChapterReference: {
                            translationId: 'test',
                            book: '1CO',
                            chapter: 1,
                        },
                        lastChapterReference: {
                            translationId: 'test',
                            book: '1CO',
                            chapter: 1,
                        },
                    },
                ],
            },
            '/api/bsb/1CO/1.json': {
                translation: expectedTranslation,
                book: {
                    id: '1CO',
                    name: '1 Korinba',
                    commonName: '1 Korinba',
                    shortName: '1 Ko',
                    title: 'Korinba rakwa du taakwaké Pol taale kavin nyéga',
                    numberOfChapters: 1,
                    totalNumberOfVerses: 2,
                    order: 46,
                    firstChapterNumber: 1,
                    lastChapterNumber: 1,
                    firstChapterApiLink: '/api/bsb/1CO/1.json',
                    lastChapterApiLink: '/api/bsb/1CO/1.json',
                    firstChapterReference: {
                        translationId: 'bsb',
                        book: '1CO',
                        chapter: 1,
                    },
                    lastChapterReference: {
                        translationId: 'bsb',
                        book: '1CO',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/api/bsb/1CO/1.json',
                thisChapterReference: {
                    translationId: 'bsb',
                    book: '1CO',
                    chapter: 1,
                },
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
                nextChapterApiLink: null,
                nextChapterReference: null,
                nextChapterAudioLinks: null,
                nextChapterAudioTimings: null,
                previousChapterApiLink: null,
                previousChapterReference: null,
                previousChapterAudioLinks: null,
                previousChapterAudioTimings: null,
                numberOfVerses: 2,
                chapter: {
                    number: 1,
                    content: [
                        { type: 'line_break', paragraph: 'p' },
                        {
                            type: 'verse',
                            number: 1,
                            content: [
                                'Got wunat wadék wuné Pol Krais Jisasna kudi kure yaakwa du wuné ro. Rate gunat wuné wakweyo nyégaba. Sostenis wawo Krais Jisasna jébaaba débu yaalak. Yaale wuné wale rate ané kéni nyéga kaviyu gunéké.',
                            ],
                        },
                        {
                            type: 'verse',
                            number: 2,
                            content: [
                                'Guné Korinba rate Gotna kudi miték véknwukwa du taakwaké ané kéni nyéga kaviyu.',
                            ],
                        },
                    ],
                    footnotes: [],
                },
            },
            '/api/test/1CO/1.json': {
                translation: expectedTranslation2,
                book: {
                    id: '1CO',
                    name: '1 Korinba',
                    commonName: '1 Korinba',
                    shortName: '1 Ko',
                    title: 'Korinba rakwa du taakwaké Pol taale kavin nyéga',
                    numberOfChapters: 1,
                    totalNumberOfVerses: 2,
                    order: 46,
                    firstChapterNumber: 1,
                    lastChapterNumber: 1,
                    firstChapterApiLink: '/api/test/1CO/1.json',
                    lastChapterApiLink: '/api/test/1CO/1.json',
                    firstChapterReference: {
                        translationId: 'test',
                        book: '1CO',
                        chapter: 1,
                    },
                    lastChapterReference: {
                        translationId: 'test',
                        book: '1CO',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/api/test/1CO/1.json',
                thisChapterReference: {
                    translationId: 'test',
                    book: '1CO',
                    chapter: 1,
                },
                thisChapterAudioLinks: {},
                thisChapterAudioTimings: {},
                nextChapterApiLink: null,
                nextChapterReference: null,
                nextChapterAudioLinks: null,
                nextChapterAudioTimings: null,
                previousChapterApiLink: null,
                previousChapterReference: null,
                previousChapterAudioLinks: null,
                previousChapterAudioTimings: null,
                numberOfVerses: 2,
                chapter: {
                    number: 1,
                    content: [
                        { type: 'line_break', paragraph: 'p' },
                        {
                            type: 'verse',
                            number: 1,
                            content: [
                                'Got wunat wadék wuné Pol Krais Jisasna kudi kure yaakwa du wuné ro. Rate gunat wuné wakweyo nyégaba. Sostenis wawo Krais Jisasna jébaaba débu yaalak. Yaale wuné wale rate ané kéni nyéga kaviyu gunéké.',
                            ],
                        },
                        {
                            type: 'verse',
                            number: 2,
                            content: [
                                'Guné Korinba rate Gotna kudi miték véknwukwa du taakwaké ané kéni nyéga kaviyu.',
                            ],
                        },
                    ],
                    footnotes: [],
                },
            },
        });

        // expect(availableTranslations).toEqual({
        //     translations: [
        //         expectedTranslation
        //     ]
        // });
    });

    it('should support datasets', () => {
        const dataset: DatasetOutput = {
            translations: [],
            commentaries: [],
            datasets: [
                {
                    id: 'default',
                    englishName: 'Default Dataset',
                    name: 'Default Dataset',
                    language: 'eng',
                    textDirection: 'ltr',
                    licenseUrl: 'https://example.com/terms.htm',
                    website: 'https://example.com',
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
                                                        book: 'JHN',
                                                        chapter: 1,
                                                        verse: 1,
                                                        endVerse: 3,
                                                        score: 500,
                                                    },
                                                ],
                                            },
                                        ],
                                    },
                                },
                            ],
                        },
                    ],
                },
            ],
        };
        const generated = generateApiForDataset(dataset);
        const files = generateFilesForApi(generated);

        const tree = fileTree(files);

        const expectedDataset = {
            id: 'default',
            englishName: 'Default Dataset',
            name: 'Default Dataset',
            language: 'eng',
            textDirection: 'ltr',
            licenseUrl: 'https://example.com/terms.htm',
            website: 'https://example.com',
            availableFormats: ['json'],
            listOfBooksApiLink: '/api/d/default/books.json',
            numberOfBooks: 1,
            totalNumberOfChapters: 1,
            totalNumberOfVerses: 1,
            totalNumberOfReferences: 1,
        };

        expect(tree).toEqual({
            '/api/available_translations.json': {
                translations: [],
            },
            '/api/available_commentaries.json': {
                commentaries: [],
            },
            '/api/available_datasets.json': {
                datasets: [expectedDataset],
            },
            '/api/d/default/books.json': {
                dataset: expectedDataset,
                books: [
                    {
                        id: 'GEN',
                        order: 1,
                        numberOfChapters: 1,
                        totalNumberOfVerses: 1,
                        totalNumberOfReferences: 1,
                        firstChapterNumber: 1,
                        lastChapterNumber: 1,
                        firstChapterApiLink: '/api/d/default/GEN/1.json',
                        firstChapterReference: {
                            datasetId: 'default',
                            book: 'GEN',
                            chapter: 1,
                        },
                        lastChapterApiLink: '/api/d/default/GEN/1.json',
                        lastChapterReference: {
                            datasetId: 'default',
                            book: 'GEN',
                            chapter: 1,
                        },
                    },
                ],
            },
            '/api/d/default/GEN/1.json': {
                dataset: expectedDataset,
                book: {
                    id: 'GEN',
                    order: 1,
                    numberOfChapters: 1,
                    totalNumberOfVerses: 1,
                    totalNumberOfReferences: 1,
                    firstChapterNumber: 1,
                    lastChapterNumber: 1,
                    firstChapterApiLink: '/api/d/default/GEN/1.json',
                    firstChapterReference: {
                        datasetId: 'default',
                        book: 'GEN',
                        chapter: 1,
                    },
                    lastChapterApiLink: '/api/d/default/GEN/1.json',
                    lastChapterReference: {
                        datasetId: 'default',
                        book: 'GEN',
                        chapter: 1,
                    },
                },
                thisChapterLink: '/api/d/default/GEN/1.json',
                thisChapterReference: {
                    datasetId: 'default',
                    book: 'GEN',
                    chapter: 1,
                },
                nextChapterApiLink: null,
                nextChapterReference: null,
                previousChapterApiLink: null,
                previousChapterReference: null,
                numberOfVerses: 1,
                numberOfReferences: 1,
                chapter: {
                    number: 1,
                    content: [
                        {
                            verse: 1,
                            references: [
                                {
                                    book: 'JHN',
                                    chapter: 1,
                                    verse: 1,
                                    endVerse: 3,
                                    score: 500,
                                },
                            ],
                        },
                    ],
                },
            },
        });

        // expect(availableTranslations).toEqual({
        //     translations: [
        //         expectedTranslation
        //     ]
        // });
    });
});

describe('generateApiForDataset() simplified chapters', () => {
    beforeEach(() => {
        globalThis.DOMParser = DOMParser as any;
        globalThis.Element = Element as any;
        globalThis.Node = Node as any;
    });

    const translation: InputTranslationMetadata = {
        id: 'bsb',
        name: 'Berean Standard Bible',
        englishName: 'Berean Standard Bible',
        shortName: 'BSB',
        language: 'eng',
        direction: 'ltr',
        licenseUrl: 'https://berean.bible/terms.htm',
        website: 'https://berean.bible',
    };

    const commentary: InputCommentaryMetadata = {
        id: 'comment',
        name: 'Commentary',
        englishName: 'Commentary',
        language: 'eng',
        direction: 'ltr',
        licenseUrl: 'https://example.com/terms.htm',
        website: 'https://example.com',
    };

    function generateTree(inputFiles: InputFile[], simple: boolean) {
        const dataset = generateDataset(inputFiles, new DOMParser() as any);
        const generated = generateApiForDataset(dataset, {
            generateSimpleChapterFiles: simple,
        });
        return fileTree(generateFilesForApi(generated));
    }

    const translationFiles: InputFile[] = [
        {
            fileType: 'usfm',
            metadata: translation,
            content: firstXLines(Genesis, 13),
        },
        {
            fileType: 'usfm',
            metadata: translation,
            content: firstXLines(Exodus, 14),
        },
    ];

    const commentaryFiles: InputFile[] = [
        {
            fileType: 'commentary/csv',
            content: unparse([
                {
                    book: 'Genesis',
                    chapter: '',
                    verse: 'Book Introduction',
                    commentaries: 'Genesis Book Intro',
                },
                {
                    book: '',
                    chapter: '1',
                    verse: 'Chapter Introduction',
                    commentaries: 'Chapter introduction',
                },
                {
                    book: '',
                    chapter: '',
                    verse: 'Genesis 1:1',
                    commentaries: 'This is the commentary for Genesis 1:1.',
                },
            ]),
            metadata: commentary,
        },
    ];

    it('should not generate simplified chapters by default', () => {
        const dataset = generateDataset(
            translationFiles,
            new DOMParser() as any
        );
        const generated = generateApiForDataset(dataset);
        const tree = fileTree(generateFilesForApi(generated));

        expect(generated.simpleTranslationBookChapters).toBeUndefined();
        expect(tree['/api/bsb/GEN/1.simple.json']).toBeUndefined();
        expect(
            tree['/api/bsb/GEN/1.json'].simpleChapterApiLink
        ).toBeUndefined();
    });

    it('should generate a simplified file for each translation chapter', () => {
        const tree = generateTree(translationFiles, true);

        expect(Object.keys(tree).sort()).toEqual([
            '/api/available_commentaries.json',
            '/api/available_translations.json',
            '/api/bsb/EXO/1.json',
            '/api/bsb/EXO/1.simple.json',
            '/api/bsb/GEN/1.json',
            '/api/bsb/GEN/1.simple.json',
            '/api/bsb/books.json',
        ]);

        const chapter = tree['/api/bsb/GEN/1.simple.json'];

        expect(chapter.thisChapterLink).toBe('/api/bsb/GEN/1.simple.json');
        expect(chapter.fullChapterApiLink).toBe('/api/bsb/GEN/1.json');
        expect(chapter.nextChapterApiLink).toBe('/api/bsb/EXO/1.simple.json');
        expect(chapter.previousChapterApiLink).toBe(null);
        expect(chapter.simpleChapterApiLink).toBeUndefined();
        expect(chapter.numberOfVerses).toBe(2);
        expect(chapter.translation).toEqual(
            tree['/api/bsb/GEN/1.json'].translation
        );
        expect(chapter.book).toEqual(tree['/api/bsb/GEN/1.json'].book);
        expect(chapter.thisChapterReference).toEqual({
            translationId: 'bsb',
            book: 'GEN',
            chapter: 1,
        });
        expect(chapter.chapter).toEqual({
            number: 1,
            content: [
                {
                    type: 'heading',
                    text: 'The Creation',
                },
                { type: 'line_break', paragraph: 'm' },
                {
                    type: 'verse',
                    number: 1,
                    text: 'In the beginning God created the heavens and the earth.',
                    footnotes: [],
                },
                { type: 'line_break', paragraph: 'm' },
                {
                    type: 'verse',
                    number: 2,
                    text: 'Now the earth was formless and void, and darkness was over the surface of the deep. And the Spirit of God was hovering over the surface of the waters.',
                    footnotes: [],
                },
            ],
            footnotes: [],
        });
    });

    it('should link the regular chapters to their simplified versions', () => {
        const tree = generateTree(translationFiles, true);

        expect(tree['/api/bsb/GEN/1.json'].simpleChapterApiLink).toBe(
            '/api/bsb/GEN/1.simple.json'
        );
        expect(tree['/api/bsb/EXO/1.json'].simpleChapterApiLink).toBe(
            '/api/bsb/EXO/1.simple.json'
        );
    });

    it('should generate a simplified file for each commentary chapter', () => {
        const tree = generateTree(commentaryFiles, true);

        expect(tree['/api/c/comment/GEN/1.json'].simpleChapterApiLink).toBe(
            '/api/c/comment/GEN/1.simple.json'
        );

        const chapter = tree['/api/c/comment/GEN/1.simple.json'];

        expect(chapter.thisChapterLink).toBe(
            '/api/c/comment/GEN/1.simple.json'
        );
        expect(chapter.fullChapterApiLink).toBe('/api/c/comment/GEN/1.json');
        expect(chapter.nextChapterApiLink).toBe(null);
        expect(chapter.previousChapterApiLink).toBe(null);
        expect(chapter.simpleChapterApiLink).toBeUndefined();
        expect(chapter.chapter).toEqual({
            number: 1,
            introduction: 'Chapter introduction',
            content: [
                {
                    type: 'verse',
                    number: 1,
                    text: 'This is the commentary for Genesis 1:1.',
                    footnotes: [],
                },
            ],
        });
    });

    it('should use the given path prefix', () => {
        const dataset = generateDataset(
            translationFiles,
            new DOMParser() as any
        );
        const generated = generateApiForDataset(dataset, {
            generateSimpleChapterFiles: true,
            pathPrefix: '/prefix',
        });
        const tree = fileTree(generateFilesForApi(generated));

        expect(tree['/prefix/api/bsb/GEN/1.simple.json'].thisChapterLink).toBe(
            '/prefix/api/bsb/GEN/1.simple.json'
        );
        expect(tree['/prefix/api/bsb/GEN/1.json'].simpleChapterApiLink).toBe(
            '/prefix/api/bsb/GEN/1.simple.json'
        );
    });

    it('should use the common name for the link when requested', () => {
        const dataset = generateDataset(
            translationFiles,
            new DOMParser() as any
        );
        const generated = generateApiForDataset(dataset, {
            generateSimpleChapterFiles: true,
            useCommonName: true,
        });
        const tree = fileTree(generateFilesForApi(generated));

        expect(tree['/api/bsb/Genesis/1.simple.json'].thisChapterLink).toBe(
            '/api/bsb/Genesis/1.simple.json'
        );
        expect(tree['/api/bsb/Genesis/1.simple.json'].nextChapterApiLink).toBe(
            '/api/bsb/Exodus/1.simple.json'
        );
    });

    describe('complete translation files', () => {
        function generateCompleteTree(options: GenerateApiOptions) {
            const dataset = generateDataset(
                translationFiles,
                new DOMParser() as any
            );
            return fileTree(
                generateFilesForApi(generateApiForDataset(dataset, options))
            );
        }

        it('should not generate a simplified complete file by default', () => {
            const tree = generateCompleteTree({});

            expect(tree['/api/bsb/complete.simple.json']).toBeUndefined();
            expect(tree['/api/bsb/complete.json']).toBeUndefined();
            expect(
                tree['/api/bsb/books.json'].translation
                    .simpleCompleteTranslationApiLink
            ).toBeUndefined();
        });

        it('should generate a simplified complete file alongside the regular one', () => {
            const tree = generateCompleteTree({
                generateCompleteTranslationFiles: true,
            });

            expect(
                tree['/api/bsb/books.json'].translation
                    .simpleCompleteTranslationApiLink
            ).toBe('/api/bsb/complete.simple.json');

            const complete = tree['/api/bsb/complete.simple.json'];

            expect(complete.translation).toEqual(
                tree['/api/bsb/complete.json'].translation
            );
            expect(complete.books.map((b: any) => b.id)).toEqual([
                'GEN',
                'EXO',
            ]);
            expect(complete.books[0].chapters[0].chapter).toEqual({
                number: 1,
                content: [
                    {
                        type: 'heading',
                        text: 'The Creation',
                    },
                    { type: 'line_break', paragraph: 'm' },
                    {
                        type: 'verse',
                        number: 1,
                        text: 'In the beginning God created the heavens and the earth.',
                        footnotes: [],
                    },
                    { type: 'line_break', paragraph: 'm' },
                    {
                        type: 'verse',
                        number: 2,
                        text: 'Now the earth was formless and void, and darkness was over the surface of the deep. And the Spirit of God was hovering over the surface of the waters.',
                        footnotes: [],
                    },
                ],
                footnotes: [],
            });
        });

        it('should keep the same per-chapter metadata as the regular complete file', () => {
            const tree = generateCompleteTree({
                generateCompleteTranslationFiles: true,
            });

            const simple = tree['/api/bsb/complete.simple.json'];
            const regular = tree['/api/bsb/complete.json'];

            for (let i = 0; i < regular.books.length; i++) {
                const { chapters: regularChapters, ...regularBook } =
                    regular.books[i];
                const { chapters: simpleChapters, ...simpleBook } =
                    simple.books[i];

                expect(simpleBook).toEqual(regularBook);

                for (let j = 0; j < regularChapters.length; j++) {
                    const { chapter: _regular, ...regularMeta } =
                        regularChapters[j];
                    const { chapter: _simple, ...simpleMeta } =
                        simpleChapters[j];

                    expect(simpleMeta).toEqual(regularMeta);
                }
            }
        });

        it('should generate a simplified complete file even when simplified chapters are disabled', () => {
            const tree = generateCompleteTree({
                generateCompleteTranslationFiles: true,
                generateSimpleChapterFiles: false,
            });

            expect(tree['/api/bsb/complete.simple.json']).toBeDefined();
            expect(tree['/api/bsb/GEN/1.simple.json']).toBeUndefined();
        });

        it('should contain the same chapters as the simplified chapter files', () => {
            const tree = generateCompleteTree({
                generateCompleteTranslationFiles: true,
                generateSimpleChapterFiles: true,
            });

            const complete = tree['/api/bsb/complete.simple.json'];

            expect(complete.books[0].chapters[0].chapter).toEqual(
                tree['/api/bsb/GEN/1.simple.json'].chapter
            );
            expect(complete.books[1].chapters[0].chapter).toEqual(
                tree['/api/bsb/EXO/1.simple.json'].chapter
            );
        });

        it('should use the given path prefix', () => {
            const tree = generateCompleteTree({
                generateCompleteTranslationFiles: true,
                pathPrefix: '/prefix',
            });

            expect(
                tree['/prefix/api/bsb/complete.simple.json'].translation
                    .simpleCompleteTranslationApiLink
            ).toBe('/prefix/api/bsb/complete.simple.json');
        });
    });

    describe('complete commentary files', () => {
        function generateCompleteTree(
            inputFiles: InputFile[],
            options: GenerateApiOptions
        ) {
            const dataset = generateDataset(inputFiles, new DOMParser() as any);
            return fileTree(
                generateFilesForApi(generateApiForDataset(dataset, options))
            );
        }

        const profileFiles: InputFile[] = [
            {
                fileType: 'commentary/tyndale-xml',
                content: [
                    `<items release="1.25">`,
                    `<item name="AdamAndEve" typename="Profile" product="TyndaleOpenStudyNotes">`,
                    `<title>Adam and Eve</title>`,
                    `<refs>Gen.1.7-4.2</refs>`,
                    `<body>`,
                    `<p class="profile-title">Adam and Eve</p>`,
                    `<p class="profile-body-fl">Adam was the first man, the father of the human race.</p>`,
                    `</body>`,
                    `</item>`,
                    `</items>`,
                ].join('\n'),
                metadata: commentary,
            },
        ];

        it('should not generate complete commentary files by default', () => {
            const tree = generateCompleteTree(commentaryFiles, {});

            expect(tree['/api/c/comment/complete.json']).toBeUndefined();
            expect(tree['/api/c/comment/complete.simple.json']).toBeUndefined();

            const apiCommentary = tree['/api/c/comment/books.json'].commentary;
            expect(apiCommentary.completeCommentaryApiLink).toBeUndefined();
            expect(
                apiCommentary.simpleCompleteCommentaryApiLink
            ).toBeUndefined();
        });

        it('should not be enabled by the complete translation option', () => {
            const tree = generateCompleteTree(commentaryFiles, {
                generateCompleteTranslationFiles: true,
            });

            expect(tree['/api/c/comment/complete.json']).toBeUndefined();
        });

        it('should generate a complete file with every book and chapter', () => {
            const tree = generateCompleteTree(commentaryFiles, {
                generateCompleteCommentaryFiles: true,
            });

            const books = tree['/api/c/comment/books.json'];
            expect(books.commentary.completeCommentaryApiLink).toBe(
                '/api/c/comment/complete.json'
            );
            expect(books.commentary.simpleCompleteCommentaryApiLink).toBe(
                '/api/c/comment/complete.simple.json'
            );
            expect(
                tree['/api/available_commentaries.json'].commentaries[0]
                    .completeCommentaryApiLink
            ).toBe('/api/c/comment/complete.json');

            const complete = tree['/api/c/comment/complete.json'];

            expect(complete).toEqual({
                commentary: books.commentary,
                books: [
                    {
                        id: 'GEN',
                        name: 'Genesis',
                        commonName: 'Genesis',
                        introduction: 'Genesis Book Intro',
                        order: 1,
                        numberOfChapters: 1,
                        totalNumberOfVerses: 1,
                        chapters: [
                            {
                                numberOfVerses: 1,
                                chapter:
                                    tree['/api/c/comment/GEN/1.json'].chapter,
                            },
                        ],
                    },
                ],
                profiles: [],
            });
        });

        it('should generate a simplified complete file alongside the regular one', () => {
            const tree = generateCompleteTree(commentaryFiles, {
                generateCompleteCommentaryFiles: true,
                generateSimpleChapterFiles: true,
            });

            const simple = tree['/api/c/comment/complete.simple.json'];
            const regular = tree['/api/c/comment/complete.json'];

            expect(simple.commentary).toEqual(regular.commentary);
            expect(simple.profiles).toEqual(regular.profiles);

            const { chapters: simpleChapters, ...simpleBook } = simple.books[0];
            const { chapters: regularChapters, ...regularBook } =
                regular.books[0];
            expect(simpleBook).toEqual(regularBook);
            expect(simpleChapters[0].numberOfVerses).toBe(
                regularChapters[0].numberOfVerses
            );
            expect(simpleChapters[0].chapter).toEqual(
                tree['/api/c/comment/GEN/1.simple.json'].chapter
            );
        });

        it('should generate a simplified complete file even when simplified chapters are disabled', () => {
            const tree = generateCompleteTree(commentaryFiles, {
                generateCompleteCommentaryFiles: true,
                generateSimpleChapterFiles: false,
            });

            expect(
                tree['/api/c/comment/complete.simple.json'].books[0].chapters[0]
                    .chapter
            ).toEqual({
                number: 1,
                introduction: 'Chapter introduction',
                content: [
                    {
                        type: 'verse',
                        number: 1,
                        text: 'This is the commentary for Genesis 1:1.',
                        footnotes: [],
                    },
                ],
            });
            expect(tree['/api/c/comment/GEN/1.simple.json']).toBeUndefined();
        });

        it('should include the content of every profile', () => {
            const tree = generateCompleteTree(profileFiles, {
                generateCompleteCommentaryFiles: true,
            });

            const complete = tree['/api/c/comment/complete.json'];
            const profile = tree['/api/c/comment/profiles/adam-and-eve.json'];

            expect(complete.books).toEqual([]);
            expect(complete.profiles).toEqual([
                {
                    id: profile.profile.id,
                    subject: profile.profile.subject,
                    reference: profile.profile.reference,
                    content: profile.content,
                },
            ]);
            expect(
                tree['/api/c/comment/complete.simple.json'].profiles
            ).toEqual(complete.profiles);
        });

        it('should use the given path prefix', () => {
            const tree = generateCompleteTree(commentaryFiles, {
                generateCompleteCommentaryFiles: true,
                pathPrefix: '/prefix',
            });

            expect(
                tree['/prefix/api/c/comment/complete.json'].commentary
                    .completeCommentaryApiLink
            ).toBe('/prefix/api/c/comment/complete.json');
            expect(
                tree['/prefix/api/c/comment/complete.simple.json'].commentary
                    .simpleCompleteCommentaryApiLink
            ).toBe('/prefix/api/c/comment/complete.simple.json');
        });
    });

    describe('word annotations', () => {
        // Genesis 1 has annotations, Genesis 2 does not.
        const wordFiles: InputFile[] = [
            {
                fileType: 'usx',
                metadata: translation,
                content: `
            <usx version="3.0">
                    <book code="GEN" style="id">- Berean Study Bible</book>
                    <para style="h">Genesis</para>
                    <para style="toc2">Genesis</para>
                    <para style="toc1">Genesis</para>
                    <para style="mt1">Genesis</para>
                    <chapter number="1" style="c" sid="GEN 1"/>
                    <para style="s1">The Creation</para>
                    <para style="q1">
                        <verse number="1" style="v" sid="GEN 1:1"/>
                        <char style="w" strong="H8064">In</char>
                        <char style="w" strong="H1254">the</char>
                        <char style="w" strong="H7225">beginning</char>
                        <verse eid="GEN 1:1"/>
                    </para>
                    <para style="q2">
                        <verse number="2" style="v" sid="GEN 1:2"/>
                        <char style="w" strong="H8064">God</char>
                        <char style="w" strong="H1254">created</char>
                        <char style="w" strong="H8064">the</char>
                        <char style="w" strong="H8064">earth</char>.
                        <verse eid="GEN 1:2"/>
                    </para>
                    <chapter eid="GEN 1"/>
                    <chapter number="2" sid="GEN 2"/>
                    <para style="m">
                        <verse number="1" style="v" sid="GEN 2:1"/>
                        And the earth was formless and void.
                        <verse eid="GEN 2:1"/>
                    </para>
                </usx>`,
            },
        ];

        function generateWordTree(options: GenerateApiOptions) {
            const dataset = generateDataset(wordFiles, new DOMParser() as any);
            return fileTree(
                generateFilesForApi(generateApiForDataset(dataset, options))
            );
        }

        it('should not generate simplified words by default', () => {
            const tree = generateWordTree({});

            expect(tree['/api/bsb/GEN/1.words.json']).toBeDefined();
            expect(tree['/api/bsb/GEN/1.words.simple.json']).toBeUndefined();
        });

        it('should generate a simplified words file for each annotated chapter', () => {
            const tree = generateWordTree({
                generateSimpleChapterFiles: true,
            });

            const words = tree['/api/bsb/GEN/1.words.simple.json'];

            expect(words.translationId).toBe('bsb');
            expect(words.bookId).toBe('GEN');
            expect(words.chapterNumber).toBe(1);
            expect(words.thisChapterLink).toBe('/api/bsb/GEN/1.simple.json');
            expect(words.nextChapterLink).toBe('/api/bsb/GEN/2.simple.json');
            expect(words.previousChapterLink).toBe(null);
            expect(words.thisChapterWordsLink).toBe(
                '/api/bsb/GEN/1.words.simple.json'
            );
            // Genesis 2 has no annotations.
            expect(words.nextChapterWordsLink).toBe(null);
            expect(words.previousChapterWordsLink).toBe(null);
            expect(Object.keys(words.verses).sort()).toEqual(['1', '2']);
        });

        it('should link the simplified chapters to the simplified words', () => {
            const tree = generateWordTree({
                generateSimpleChapterFiles: true,
            });

            expect(
                tree['/api/bsb/GEN/1.simple.json'].thisChapterWordsLink
            ).toBe('/api/bsb/GEN/1.words.simple.json');
            expect(
                tree['/api/bsb/GEN/2.simple.json'].previousChapterWordsLink
            ).toBe('/api/bsb/GEN/1.words.simple.json');
        });

        it('should not link to simplified words for chapters that have no annotations', () => {
            const tree = generateWordTree({
                generateSimpleChapterFiles: true,
            });

            const chapter = tree['/api/bsb/GEN/2.simple.json'];

            expect(Object.keys(tree)).not.toContain(
                '/api/bsb/GEN/2.words.simple.json'
            );
            expect('thisChapterWordsLink' in chapter).toBe(false);
            expect('nextChapterWordsLink' in chapter).toBe(false);
            expect('thisChapterWords' in chapter).toBe(false);
        });

        it('should annotate the same words as the regular annotations do', () => {
            const tree = generateWordTree({
                generateSimpleChapterFiles: true,
            });

            const regular = tree['/api/bsb/GEN/1.words.json'];
            const simple = tree['/api/bsb/GEN/1.words.simple.json'];
            const regularChapter = tree['/api/bsb/GEN/1.json'].chapter;
            const simpleChapter = tree['/api/bsb/GEN/1.simple.json'].chapter;

            const verseContent = (chapter: any, number: number) =>
                chapter.content.find(
                    (c: any) => c.type === 'verse' && c.number === number
                );

            for (let verseNumber of Object.keys(regular.verses)) {
                const regularVerse = verseContent(
                    regularChapter,
                    Number(verseNumber)
                );
                const simpleVerse = verseContent(
                    simpleChapter,
                    Number(verseNumber)
                );

                const expectedWords = regular.verses[verseNumber].map(
                    (w: any) => {
                        const item = regularVerse.content[w.contentIndex];
                        const itemText =
                            typeof item === 'string' ? item : item.text;
                        return itemText.slice(w.start, w.end);
                    }
                );
                const actualWords = simple.verses[verseNumber].map((w: any) =>
                    simpleVerse.text.slice(w.start, w.end)
                );

                expect(actualWords).toEqual(expectedWords);
                expect(actualWords.length).toBeGreaterThan(0);
            }
        });

        it('should link to the simplified annotations in the complete file instead of inlining them', () => {
            const tree = generateWordTree({
                generateSimpleChapterFiles: true,
                generateCompleteTranslationFiles: true,
            });

            const complete = tree['/api/bsb/complete.simple.json'];
            const chapters = complete.books[0].chapters;

            expect(chapters[0].thisChapterWordsLink).toBe(
                '/api/bsb/GEN/1.words.simple.json'
            );
            expect('thisChapterWords' in chapters[0]).toBe(false);
            expect(tree['/api/bsb/GEN/1.words.simple.json']).toBeDefined();
            // Genesis 2 has no annotations.
            expect('thisChapterWordsLink' in chapters[1]).toBe(false);
            expect('thisChapterWords' in chapters[1]).toBe(false);
        });

        it('should still generate and link to the simplified words file when simplified chapters are disabled', () => {
            const tree = generateWordTree({
                generateCompleteTranslationFiles: true,
                generateSimpleChapterFiles: false,
            });

            const chapters =
                tree['/api/bsb/complete.simple.json'].books[0].chapters;

            expect(chapters[0].thisChapterWordsLink).toBe(
                '/api/bsb/GEN/1.words.simple.json'
            );
            expect('thisChapterWords' in chapters[0]).toBe(false);
            expect(
                Object.keys(tree['/api/bsb/GEN/1.words.simple.json'].verses)
            ).toEqual(['1', '2']);
            // Per-chapter simplified files should still not be generated.
            expect(tree['/api/bsb/GEN/1.simple.json']).toBeUndefined();
        });

        it('should link to the regular annotations in the complete file instead of inlining them', () => {
            const tree = generateWordTree({
                generateCompleteTranslationFiles: true,
            });

            const complete = tree['/api/bsb/complete.json'];
            const chapters = complete.books[0].chapters;

            expect(chapters[0].thisChapterWordsLink).toBe(
                '/api/bsb/GEN/1.words.json'
            );
            expect('thisChapterWords' in chapters[0]).toBe(false);
            expect(tree['/api/bsb/GEN/1.words.json']).toBeDefined();
            // Genesis 2 has no annotations.
            expect('thisChapterWordsLink' in chapters[1]).toBe(false);
            expect('thisChapterWords' in chapters[1]).toBe(false);
        });
    });
});

function firstXLines(content: string, x: number) {
    const lines = content.split('\n');
    return lines.slice(0, x).join('\n');
}

function fileTree(outputFiles: OutputFile[]): any {
    let result: any = {};

    for (let file of outputFiles) {
        result[file.path] = file.content;
    }

    return result;
}

describe('generateFilesForApi() for author texts', () => {
    it('should generate the author, text, part and timings files', () => {
        const { authors } = buildAuthorTexts({
            authors: [
                {
                    id: 'gracechurch',
                    path: 'texts/gracechurch',
                    metadata: { name: 'Grace Church' },
                    texts: [
                        {
                            id: 'easter-2024',
                            path: 'texts/gracechurch/easter-2024',
                            metadata: {
                                title: 'Easter',
                                language: 'eng',
                                licenseUrl: 'https://example.com',
                                audio: {
                                    original: {
                                        type: 'free-use-bible-api',
                                        parts: [1, 2],
                                    },
                                },
                            },
                            parts: { 1: 'He is risen.' },
                            timings: {
                                1: {
                                    original: {
                                        words: [
                                            { text: 'He', start: 0, end: 1 },
                                        ],
                                    },
                                },
                            },
                        },
                    ],
                },
            ],
        });
        const dataset: DatasetOutput = {
            translations: [],
            commentaries: [],
            authors,
        };

        const files = generateFilesForApi(generateApiForDataset(dataset));
        const authorFiles = files.filter((f) =>
            /available_authors|\/api\/t\//.test(f.path)
        );
        expect(authorFiles.map((f) => [f.path, !!f.mergable])).toEqual([
            ['/api/available_authors.json', true],
            ['/api/t/gracechurch/texts.json', false],
            ['/api/t/gracechurch/easter-2024/1.json', false],
            ['/api/t/gracechurch/easter-2024/2.json', false],
            [
                '/api/t/gracechurch/easter-2024/1.original.audioTimings.json',
                false,
            ],
        ]);
    });

    it('should not generate author files when there are no authors', () => {
        const files = generateFilesForApi(
            generateApiForDataset({ translations: [], commentaries: [] })
        );
        expect(files.some((f) => f.path.includes('available_authors'))).toBe(
            false
        );
    });
});
