import { describe, expect, it } from 'vitest';
import { findChapter, readAudioFiles } from '../src/lib/audio-files.js';

const file = (name: string, text = 'ID3') => new File([text], name);

describe('findChapter()', () => {
    it.each([
        ['BSB_01_Gen_001_H.mp3', 'GEN', 1],
        ['BSB_56_Tts_003.mp3', 'TIT', 3],
        ['GEN/1.mp3', 'GEN', 1],
        ['GEN/12.hays.mp3', 'GEN', 12],
        ['GEN001.mp3', 'GEN', 1],
        ['1SA12.mp3', '1SA', 12],
        ['1 John 3.mp3', '1JN', 3],
        ['62_1John_03.mp3', '1JN', 3],
        ['43 John 03.mp3', 'JHN', 3],
        ['Song of Solomon - 8.MP3', 'SNG', 8],
        ['Psalm 119.mp3', 'PSA', 119],
        ['mark_GEN_2.mp3', 'GEN', 2],
        ['Genesis chapter 50.mp3', 'GEN', 50],
        ['Jude.mp3', 'JUD', 1],
        ['01_GEN_01.audioTimings.json', 'GEN', 1],
    ])('understands %s', (name, bookId, chapter) => {
        expect(findChapter(name)).toEqual({ bookId, chapter });
    });

    it.each(['1.mp3', 'Track 01.mp3', 'GEN.mp3', 'GEN 51.mp3', 'intro.mp3'])(
        'does not guess what %s is',
        (name) => {
            expect(findChapter(name)).toBeNull();
        }
    );
});

describe('readAudioFiles()', () => {
    it('makes a file for each chapter out of a list, for proposals', async () => {
        const list = [
            { bookId: 'GEN', chapterNumber: 1, verses: [1] },
            { bookId: 'GEN', chapterNumber: 2, verses: [2], reader: 'bob' },
        ];
        const read = (records: unknown[], ...more: File[]) =>
            readAudioFiles(
                [file('all.json', JSON.stringify(records)), ...more],
                'ann',
                { splitTimings: true }
            );
        const { files } = await read(list);
        expect(files.map((f) => f.path)).toEqual([
            'audio/ann/GEN/1.audioTimings.json',
            'audio/bob/GEN/2.audioTimings.json',
        ]);
        expect(JSON.parse((await files[0]?.content.text()) ?? '')).toEqual({
            reader: 'ann',
            ...list[0],
        });
        await expect(read([{ verses: [1] }])).rejects.toThrow(
            'don’t say which reader, book and chapter'
        );
        await expect(read(list, file('GEN 1.json', '{}'))).rejects.toThrow(
            'would both be GEN 1'
        );
    });

    it('puts every file in its place', async () => {
        const { files, unknown } = await readAudioFiles(
            [
                file('Genesis 1.mp3'),
                file('audio/bob/GEN/2.mp3'),
                file(
                    '1.hays.audioTimings.json',
                    '{"bookId":"GEN","chapterNumber":1,"reader":"hays","verses":[1]}'
                ),
                file('EXO 1.json', '[1, 2]'),
                file(
                    'all.json',
                    '[{"bookId":"LEV","chapterNumber":1,"verses":[1]},{"reader":"bob"}]'
                ),
                file('cover.jpg'),
                file('broken.json', '{'),
            ],
            'ann'
        );
        expect(files.map((f) => [f.name, f.path])).toEqual([
            ['Genesis 1.mp3', 'audio/ann/GEN/1.mp3'],
            ['audio/bob/GEN/2.mp3', 'audio/bob/GEN/2.mp3'],
            ['1.hays.audioTimings.json', 'audio/ann/GEN/1.audioTimings.json'],
            ['EXO 1.json', 'audio/ann/EXO/1.audioTimings.json'],
            ['all.json', 'audio/all.json'],
        ]);
        expect(JSON.parse(await (files[4]?.content.text() ?? ''))).toEqual([
            { reader: 'ann', bookId: 'LEV', chapterNumber: 1, verses: [1] },
            { reader: 'bob' },
        ]);
        expect(unknown).toEqual(['cover.jpg', 'broken.json']);
    });

    it('refuses two files for the same chapter', async () => {
        await expect(
            readAudioFiles([file('GEN 1.mp3'), file('Genesis 1.mp3')], 'ann')
        ).rejects.toThrow('would both be GEN 1');
    });
});
