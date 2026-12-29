import { describe, expect, it } from 'vitest';
import { withoutCommonFolder } from '@helloao/publisher/paths.js';
import { listTexts } from '../src/lib/list-texts.js';
import { readTextAudioFiles } from '../src/lib/audio-files.js';
import { readAuthorFiles, readParts } from '../src/lib/text-files.js';

const file = (name: string, text = 'Text') => new File([text], name);
/** A file of a folder that somebody chose. */
const inFolder = (path: string) =>
    Object.defineProperty(
        file(path.split('/').at(-1) ?? ''),
        'webkitRelativePath',
        { value: path }
    );
const pathsOf = (files: { path: string }[]) => files.map((f) => f.path);

describe('readAuthorFiles()', () => {
    it('leaves out the folder of the author, but not the one of a text', async () => {
        expect(
            pathsOf(
                await readAuthorFiles(
                    ['ann/author.json', 'ann/on-prayer/1.txt'].map(inFolder)
                )
            )
        ).toEqual(['author.json', 'on-prayer/1.txt']);
        expect(
            pathsOf(
                await readAuthorFiles(
                    ['on-prayer/text.json', 'on-prayer/1.txt'].map(inFolder)
                )
            )
        ).toEqual(['on-prayer/text.json', 'on-prayer/1.txt']);
        // The API unpacks archives with the same function.
        expect(withoutCommonFolder(['a/metadata.json', 'a/GEN.usx'])).toEqual([
            'metadata.json',
            'GEN.usx',
        ]);
    });

    it('explains how the files have to be when none of them fit', async () => {
        await expect(readAuthorFiles([file('sermon.txt')])).rejects.toThrow(
            'Each text needs its own folder'
        );
    });
});

describe('readParts()', () => {
    it('finds the number of each part', () => {
        expect(
            pathsOf(
                readParts('on-prayer', [
                    file('2.txt'),
                    file('Volume 3, sermon 01.TXT'),
                ])
            )
        ).toEqual(['on-prayer/2.txt', 'on-prayer/1.txt']);
        expect(pathsOf(readParts('on-prayer', [file('Prayer.txt')]))).toEqual([
            'on-prayer/1.txt',
        ]);
    });

    it('refuses numbers that are not clear', () => {
        expect(() => readParts('a', [file('1.txt'), file('x 1.txt')])).toThrow(
            'two files for part 1'
        );
        expect(() => readParts('a', [file('0.txt')])).toThrow(
            '0.txt doesn’t say which part it is'
        );
    });
});

it('lists the texts with their parts', () => {
    expect(
        listTexts(
            [
                'author.json',
                'b/10.txt',
                'b/2.txt',
                'b/text.json',
                'a/1.ann.mp3',
                'README.md',
            ].map((path) => ({ path }))
        )
    ).toEqual([
        { id: 'a', hasMetadata: false, parts: [] },
        { id: 'b', hasMetadata: true, parts: [2, 10] },
    ]);
});

describe('readTextAudioFiles()', () => {
    const read = (...files: File[]) =>
        readTextAudioFiles(files, { textId: 'on-prayer', audio: 'ann2' });

    it('finds the part of each file', async () => {
        const { files, unknown } = await read(
            file('Part 1.mp3'),
            file('1.ann2.timings.json'),
            file('ann2 - 02.mp3'),
            file('2.ann2.audioTimings.json'),
            file('cover.jpg')
        );
        expect(pathsOf(files)).toEqual([
            'on-prayer/1.ann2.mp3',
            'on-prayer/1.ann2.timings.json',
            'on-prayer/2.ann2.mp3',
            'on-prayer/2.ann2.timings.json',
        ]);
        expect(unknown).toEqual(['cover.jpg']);
    });

    it('does not need numbers for a single part', async () => {
        const { files } = await read(file('Prayer.mp3'), file('Prayer.json'));
        expect(pathsOf(files)).toEqual([
            'on-prayer/1.ann2.mp3',
            'on-prayer/1.ann2.timings.json',
        ]);
        await expect(read(file('a.mp3'), file('b.mp3'))).rejects.toThrow(
            'would both be the recording of part 1 of on-prayer'
        );
    });
});
