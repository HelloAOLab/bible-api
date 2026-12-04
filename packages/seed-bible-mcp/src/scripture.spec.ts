import {
    findPassagesInText,
    findTitlePassages,
    formatPassage,
    parsePassage,
    parsePassages,
    singleBookNamed,
} from './scripture';

const read = (text: string) => {
    const passage = parsePassage(text);
    return passage && formatPassage(passage);
};

describe('parsePassage()', () => {
    it.each([
        ['John 3:16', 'John 3:16'],
        ['John 3:16-18', 'John 3:16-18'],
        ['john 3:16–18', 'John 3:16-18'],
        ['John 3', 'John 3'],
        ['John 3-4', 'John 3-4'],
        ['Acts 1:13-2:4', 'Acts 1:13-2:4'],
        ['1 Cor 13', '1 Corinthians 13'],
        ['1st John 4:8', '1 John 4:8'],
        ['II Kings 2', '2 Kings 2'],
        ['JHN 3:16', 'John 3:16'],
        ['Gen. 1:1', 'Genesis 1:1'],
        ['Ps 23', 'Psalm 23'],
        ['Psalms 120-134', 'Psalms 120-134'],
        ['Song of Songs 2:1', 'Song of Solomon 2:1'],
        ['Jude 3', 'Jude 1:3'],
        ['Philemon 1', 'Philemon 1'],
        ['Ruth', 'Ruth 1-4'],
        ['Obadiah', 'Obadiah 1'],
    ])('reads %s', (text, expected) => {
        expect(read(text)).toBe(expected);
    });

    it.each([
        'Psalm 151',
        'John 22',
        'John 3:37',
        'John 3:18-16',
        'Nonsense 3',
        '',
    ])('refuses %s', (text) => {
        expect(parsePassage(text)).toBeNull();
    });

    it('gives each part its own fields', () => {
        expect(parsePassage('Acts 1:13-2:4')).toEqual({
            book: 'ACT',
            chapter: 1,
            verse: 13,
            endChapter: 2,
            endVerse: 4,
        });
    });
});

describe('parsePassages()', () => {
    it('splits on semicolons and lines, and hands back what isn’t a passage', () => {
        const { passages, unrecognized } = parsePassages([
            'John 10:1-18; Psalm 23',
            'Hezekiah 4\nRom 8',
        ]);
        expect(passages.map(formatPassage)).toEqual([
            'John 10:1-18',
            'Psalm 23',
            'Romans 8',
        ]);
        expect(unrecognized).toEqual(['Hezekiah 4']);
    });
});

describe('findPassagesInText()', () => {
    it('finds references in running text', () => {
        expect(
            findPassagesInText(
                'Sermon on Romans 8:28 and 1 Cor 13; also John 3:16. Mark 4 (Gen 1).'
            ).map(formatPassage)
        ).toEqual([
            'Romans 8:28',
            '1 Corinthians 13',
            'John 3:16',
            'Mark 4',
            'Genesis 1',
        ]);
    });

    it('ignores ordinary words that look like abbreviations', () => {
        expect(
            findPassagesInText('It is 5 years old, act 2 of the song 3, gen 1')
        ).toEqual([]);
    });

    it('lists a passage once', () => {
        expect(findPassagesInText('John 3:16 … John 3:16')).toHaveLength(1);
    });
});

describe('findTitlePassages()', () => {
    it('reads chapters written out in words', () => {
        expect(
            findTitlePassages('Gospel of Mark - Chapter 1').map(formatPassage)
        ).toEqual(['Mark 1']);
        expect(
            findTitlePassages('Acts, Chapters 3 & 4').map(formatPassage)
        ).toEqual(['Acts 3-4']);
        expect(
            findTitlePassages('Chapter 2 of the Book of Ruth').map(
                formatPassage
            )
        ).toEqual(['Ruth 2']);
    });

    it('takes the playlist’s book when the title names none', () => {
        const book = singleBookNamed('The Gospel of John, verse by verse');
        expect(book).toBe('JHN');
        expect(findTitlePassages('Chapter 3', book).map(formatPassage)).toEqual(
            ['John 3']
        );
        expect(findTitlePassages('Chapter 3')).toEqual([]);
    });

    it('leaves out chapters of other works', () => {
        expect(
            findTitlePassages('Chapter 3 of Mere Christianity', 'MRK')
        ).toEqual([]);
    });

    it('reads ordinary references too', () => {
        expect(
            findTitlePassages('Romans 8:1-11 | Sunday Sermon').map(
                formatPassage
            )
        ).toEqual(['Romans 8:1-11']);
    });
});
