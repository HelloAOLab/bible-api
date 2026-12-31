import type { ApiTranslationBookChapter } from '@helloao/tools/generation/api.js';
import { env, exports } from 'cloudflare:workers';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import type {
    BookDiffSchema,
    PreviewLinkSchema,
    RevisionDiffSchema,
} from '../src/api-schemas.js';
import {
    findExceededLimit,
    parseAudioPath,
    recordingPath,
    timingsPath,
} from '../src/imports/audio-paths.js';
import { LIMITS } from '../src/limits.js';
import { parseRange } from '../src/services/previews.js';
import {
    api,
    bucket,
    privateBucket,
    send,
    useFakeServices,
} from './helpers/publisher.js';
import {
    createFreeTranslation,
    folderOf,
    publish,
    publishFiles,
} from './helpers/publishing.js';
import {
    createTranslation,
    encode,
    expectOk,
    importFiles,
    importRevision,
    metadataFile,
    newRevision,
    putFiles,
    unzip,
    usfm,
    type Files,
} from './helpers/sources.js';

useFakeServices();
afterEach(() => {
    bucket.intercept = () => null;
});

/** Different every time, because all spec files share a database. */
const mp3 = (size = 200) => {
    const bytes = crypto.getRandomValues(new Uint8Array(size));
    bytes.set(encode('ID3'));
    return bytes;
};
/** The spaces don't matter, but make it different from the files of other tests. */
const json = (value: unknown) => {
    const salt = parseInt(crypto.randomUUID().slice(0, 8), 16);
    return encode(
        `${JSON.stringify(value)}\n${salt.toString(2).replaceAll('0', ' ').replaceAll('1', '\n')}`
    );
};

/** Genesis has two chapters with two verses, and Exodus has one. */
const textOf = (id: string): Files => ({
    'metadata.json': metadataFile(id),
    'GEN.usfm': encode(
        `\\id GEN ${id}\n\\h Genesis\n\\c 1\n\\p\n\\v 1 In\n\\v 2 Now\n\\c 2\n\\p\n\\v 1 Thus\n\\v 2 And\n`
    ),
    'EXO.usfm': usfm('EXO', 'Names', id),
});
const audioOf = (): Files => ({
    'audio/ann/GEN/1.mp3': mp3(),
    'audio/ann/GEN/1.audioTimings.json': json({ verses: [0.5, 3.25] }),
    'audio/ann/GEN/2.mp3': mp3(),
});

const chapter = (path: string, from = bucket) =>
    from.json(path) as ApiTranslationBookChapter;

describe('paths', () => {
    it('say what the audio is for', () => {
        const at = { reader: 'word_project-2', bookId: '1SA', chapter: 12 };
        expect(recordingPath(at)).toBe('audio/word_project-2/1SA/12.mp3');
        expect(parseAudioPath(recordingPath(at))).toEqual({
            type: 'recording',
            ...at,
        });
        expect(parseAudioPath(timingsPath(at))).toEqual({
            type: 'timings',
            ...at,
        });
    });

    it.each([
        'GEN/1.mp3',
        'audio/Hays/GEN/1.mp3',
        'audio/a.b/GEN/1.mp3',
        'audio/hays/gen/1.mp3',
        'audio/hays/GEN/01.mp3',
        'audio/hays/GEN/0.mp3',
        'audio/hays/GEN/1.wav',
        `audio/${'a'.repeat(65)}/GEN/1.mp3`,
    ])('are not %s', (path) => {
        expect(parseAudioPath(path)).toBeNull();
    });

    it('have limits of their own', () => {
        const files = (n: number, path: string, size = 1) =>
            Array.from({ length: n }, (_, i) => ({
                path: path.replace('#', String(i)),
                size,
            }));
        const recordings = files(5000, 'audio/#/GEN/1.mp3');
        expect(findExceededLimit(recordings)).toBeNull();
        expect(findExceededLimit(files(2001, '#.usfm'))).toBe('file_count');
        expect(findExceededLimit(files(10_001, 'audio/#/GEN/1.mp3'))).toBe(
            'audio_file_count'
        );
        const large = LIMITS.file_size + 1;
        expect(findExceededLimit(files(1, 'a.usfm', large))).toBe('file_size');
        expect(findExceededLimit(files(200, 'a.mp3', large))).toBeNull();
        expect(
            findExceededLimit(files(201, 'a.mp3', LIMITS.audio_file_size + 1))
        ).toBe('audio_file_size');
        expect(
            findExceededLimit(files(205, 'a.mp3', LIMITS.audio_file_size))
        ).toBe('audio_size');
    });
});

describe('audio', () => {
    it('is published with the chapters', async () => {
        const t = await createFreeTranslation();
        const audio = audioOf();
        const { revision } = await importFiles(t, {
            ...textOf(t.id),
            ...audio,
        });
        expect(revision).toMatchObject({
            state: 'ready',
            report: {
                audio: [{ reader: 'ann', chapters: 2, timings: 1 }],
                errorCount: 0,
            },
        });
        await publish(t.editor, revision.id);

        const folder = folderOf(t.id);
        const path = `${folder}GEN/1.ann.mp3`;
        const address = env.API_URL + path;
        expect(chapter(`${folder}GEN/1.json`)).toMatchObject({
            thisChapterAudioLinks: { ann: address },
            thisChapterAudioTimings: {
                ann: `${folder}GEN/1.ann.audioTimings.json`,
            },
            nextChapterAudioLinks: {
                ann: `${env.API_URL}${folder}GEN/2.ann.mp3`,
            },
        });
        expect(chapter(`${folder}EXO/1.json`)).toMatchObject({
            thisChapterAudioLinks: {},
            previousChapterAudioLinks: {
                ann: `${env.API_URL}${folder}GEN/2.ann.mp3`,
            },
        });
        expect(
            bucket.json(`${folder}GEN/1.ann.audioTimings.json`)
        ).toMatchObject({
            translationId: t.id,
            reader: 'ann',
            audioLink: address,
            verses: [0.5, 3.25],
        });
        expect(bucket.json(`${folder}complete.json`)).toMatchObject({
            translation: { sha256: revision.contentSha256 },
            books: [
                {
                    chapters: [
                        {
                            thisChapterAudioLinks: { ann: address },
                            thisChapterAudioTimings: { ann: [0.5, 3.25] },
                        },
                        {},
                    ],
                },
                {},
            ],
        });

        const digest = await crypto.subtle.digest(
            'SHA-256',
            audio['audio/ann/GEN/1.mp3'] ?? new Uint8Array()
        );
        expect(bucket.files.get(path)?.hash).toBe(
            btoa(String.fromCharCode(...new Uint8Array(digest)))
        );
        expect(bucket.contentType.get(path)).toBe('audio/mpeg');
        // Nobody gets a link to a recording that isn't there yet.
        const uploads = bucket.log.map((l) => l.path);
        expect(uploads.indexOf(path)).toBeLessThan(
            uploads.indexOf(`${folder}GEN/1.json`)
        );
        // The references that are only for the publisher don't get out.
        for (const p of bucket.paths(folder)) {
            expect(bucket.files.get(p)?.text).not.toContain('recording:');
        }
    });

    it('stays in new versions, and can be replaced and removed', async () => {
        const t = await createFreeTranslation();
        await publishFiles(t, { ...textOf(t.id), ...audioOf() });
        const folder = folderOf(t.id);
        const before = bucket.files.get(`${folder}GEN/1.ann.mp3`)?.hash;
        bucket.log.length = 0;

        let version = 1;
        const next = async (files: Files, removed: string[] = []) => {
            const revision = await newRevision(t.editor, t.path, {
                fromVersion: version++,
            });
            for (const path of removed) {
                await api(
                    t.editor,
                    'DELETE',
                    `/v1/revisions/${revision.id}/files/${encodeURIComponent(path)}`
                );
            }
            await putFiles(t.editor, revision.id, files);
            const result = await importRevision(t.editor, revision.id);
            const diff = await expectOk(
                api<z.infer<typeof RevisionDiffSchema>>(
                    t.editor,
                    'GET',
                    `/v1/revisions/${revision.id}/diff`
                )
            );
            const book = await expectOk(
                api<z.infer<typeof BookDiffSchema>>(
                    t.editor,
                    'GET',
                    `/v1/revisions/${revision.id}/diff/GEN`
                )
            );
            await publish(t.editor, revision.id);
            return { ...result, diff, book };
        };

        // Only the text of another book.
        await next({ 'EXO.usfm': usfm('EXO', 'Others', t.id) });
        expect(bucket.files.get(`${folder}GEN/1.ann.mp3`)?.hash).toBe(before);
        expect(bucket.log.some((l) => l.path.endsWith('.mp3'))).toBe(false);

        // Another recording is a change, even though its address is the same.
        const replaced = await next({ 'audio/ann/GEN/1.mp3': mp3() });
        expect(replaced.revision.unchanged).toBe(false);
        expect(replaced.diff).toMatchObject({
            chapters: { added: 0, changed: 1, removed: 0 },
            verses: { added: 0, changed: 0, removed: 0 },
        });
        expect(replaced.book.chapters).toEqual([
            {
                number: 1,
                change: 'changed',
                differences: [
                    {
                        type: 'audio',
                        verse: null,
                        change: 'changed',
                        before: 'ann (audio, timings)',
                        after: 'ann (audio, timings)',
                    },
                ],
            },
        ]);
        expect(bucket.files.get(`${folder}GEN/1.ann.mp3`)?.hash).not.toBe(
            before
        );

        const removed = await next({ 'audio/bob/GEN/2.mp3': mp3() }, [
            'audio/ann/',
        ]);
        expect(removed.book.chapters[1]?.differences).toMatchObject([
            { change: 'removed', before: 'ann (audio)' },
            { change: 'added', after: 'bob (audio)' },
        ]);
        expect(chapter(`${folder}GEN/2.json`)).toMatchObject({
            thisChapterAudioLinks: {
                bob: `${env.API_URL}${folder}GEN/2.bob.mp3`,
            },
        });
        expect(
            bucket.paths(folder).filter((p) => /mp3|audioTimings/.test(p))
        ).toEqual([`${folder}GEN/2.bob.mp3`]);
    });

    it('has the address of each API that it is in', async () => {
        const t = await createFreeTranslation();
        await expectOk(
            api(t.editor, 'PUT', `${t.path}/targets`, {
                targets: ['free', 'private'],
            })
        );
        const revision = await publishFiles(t, {
            ...textOf(t.id),
            ...audioOf(),
        });
        const folder = folderOf(t.id);
        for (const [b, url] of [
            [bucket, env.API_URL],
            [privateBucket, env.PRIVATE_API_URL],
        ] as const) {
            expect(
                chapter(`${folder}GEN/1.json`, b).thisChapterAudioLinks
            ).toEqual({
                ann: `${url.replace(/\/$/, '')}${folder}GEN/1.ann.mp3`,
            });
            expect(b.files.has(`${folder}GEN/1.ann.mp3`)).toBe(true);
        }
        // Nobody may find out about the private one from the free one.
        for (const path of bucket.paths(folder)) {
            expect(bucket.files.get(path)?.text).not.toContain(
                new URL(env.PRIVATE_API_URL).host
            );
        }
        expect(
            await api(t.editor, 'POST', `/v1/revisions/${revision.id}/publish`)
        ).toMatchObject({ code: 'unchanged' });
    });

    it('can be timed all at once, also if it is somewhere else', async () => {
        const t = await createTranslation();
        const verses = [1, 2];
        const { revision } = await importFiles(t, {
            ...textOf(t.id),
            'audio/timings.json': json([
                // Like the CLI's files, which have the ID of any translation.
                {
                    translationId: 'BSB',
                    bookId: 'GEN',
                    chapterNumber: 1,
                    reader: 'ann',
                    verses,
                },
                { bookId: 'GEN', chapterNumber: 2, reader: 'ann', verses: [1] },
                { bookId: 'LEV', chapterNumber: 1, reader: 'ann', verses },
                { bookId: 'EXO', chapterNumber: 9, reader: 'ann', verses },
            ]),
            'audio/ann/GEN/1.mp3': mp3(),
            // Only the numbers.
            'audio/ann/EXO/1.audioTimings.json': json([0, 0]),
        });
        expect(revision.state).toBe('ready');
        const { report } = revision;
        expect(report?.audio).toEqual([
            { reader: 'ann', chapters: 1, timings: 3 },
        ]);
        expect(
            report?.warnings.map((w) => [w.code, w.book, w.chapter])
        ).toEqual(
            expect.arrayContaining([
                ['audio_unused', 'LEV', undefined],
                ['audio_unused', 'EXO', 9],
                ['timings_count', 'GEN', 2],
                ['timings_without_audio', 'GEN', 2],
                ['timings_without_audio', 'EXO', 1],
            ])
        );
    });

    it('says what is wrong with the files', async () => {
        const t = await createTranslation();
        const { revision } = await importFiles(t, {
            ...textOf(t.id),
            'Genesis 1.mp3': mp3(),
            'audio/ann/XYZ/1.mp3': mp3(),
            'audio/ann/GEN/1.mp3': encode(`<html>${t.id}</html>`),
            'audio/ann/GEN/1.audioTimings.json': json({ verses: [2, 1] }),
            'audio/ann/GEN/2.audioTimings.json': json({ times: [2, 1] }),
            'audio/a.json': encode(`{ ${crypto.randomUUID()}`),
            'audio/b.json': json([{ bookId: 'GEN', verses: [1] }]),
            'audio/c.json': json([
                { reader: 'bob', bookId: 'EXO', chapterNumber: 1, verses: [1] },
            ]),
            'audio/d.json': json([
                { reader: 'bob', bookId: 'EXO', chapterNumber: 1, verses: [1] },
            ]),
        });
        expect(revision.state).toBe('failed');
        expect(
            revision.report?.errors.map((e) => `${e.path} ${e.code}`).sort()
        ).toEqual([
            'Genesis 1.mp3 audio_path',
            'audio/a.json timings_invalid',
            'audio/ann/GEN/1.audioTimings.json timings_invalid',
            'audio/ann/GEN/1.mp3 audio_invalid',
            'audio/ann/GEN/2.audioTimings.json timings_invalid',
            'audio/ann/XYZ/1.mp3 audio_path',
            'audio/b.json timings_invalid',
            'audio/d.json timings_invalid',
        ]);
    });

    it('is not in the zip of the sources, but can be downloaded', async () => {
        const t = await createTranslation();
        const audio = audioOf();
        await importFiles(t, { ...textOf(t.id), ...audio });
        const zipped = await send(t.editor, 'GET', `${t.path}/sources/1/zip`);
        expect(
            Object.keys(
                await unzip(new Uint8Array(await zipped.arrayBuffer()))
            ).sort()
        ).toEqual([
            'EXO.usfm',
            'GEN.usfm',
            'audio/ann/GEN/1.audioTimings.json',
            'metadata.json',
        ]);
        const path = 'audio/ann/GEN/1.mp3';
        const file = await send(
            t.editor,
            'GET',
            `${t.path}/sources/1/files/${encodeURIComponent(path)}`
        );
        expect(new Uint8Array(await file.arrayBuffer())).toEqual(audio[path]);
    });
});

describe('previews of audio', () => {
    it('can be played, also in parts', async () => {
        const t = await createTranslation();
        const audio = audioOf();
        const { revision } = await importFiles(t, {
            ...textOf(t.id),
            ...audio,
        });
        const { booksUrl } = await expectOk(
            api<z.infer<typeof PreviewLinkSchema>>(
                t.editor,
                'POST',
                `/v1/revisions/${revision.id}/preview-link`
            )
        );
        const root = new URL('GEN/', booksUrl);
        const get = async (url: string | URL, range?: string) =>
            await exports.default.fetch(
                new Request(url, range ? { headers: { Range: range } } : {})
            );
        const { thisChapterAudioLinks } = await (
            await get(new URL('1.json', root))
        ).json<ApiTranslationBookChapter>();
        const url = new URL('1.ann.mp3', root).href;
        expect(thisChapterAudioLinks).toEqual({ ann: url });

        const bytes = audio['audio/ann/GEN/1.mp3'] ?? new Uint8Array();
        const all = await get(url);
        expect(all.status).toBe(200);
        expect(all.headers.get('Content-Type')).toBe('audio/mpeg');
        expect(new Uint8Array(await all.arrayBuffer())).toEqual(bytes);

        const part = await get(url, 'bytes=10-19');
        expect(part.status).toBe(206);
        expect(part.headers.get('Content-Range')).toBe('bytes 10-19/200');
        expect(new Uint8Array(await part.arrayBuffer())).toEqual(
            bytes.slice(10, 20)
        );
        expect((await get(new URL('1.bob.mp3', root))).status).toBe(404);
        expect(
            (
                await send(
                    null,
                    'GET',
                    `/preview/${revision.id}/api/x/GEN/1.ann.mp3`
                )
            ).status
        ).toBe(401);
    });

    it('understand the ranges that players ask for', () => {
        expect(parseRange(undefined, 100)).toBeNull();
        expect(parseRange('bytes=0-', 100)).toEqual({ offset: 0, length: 100 });
        expect(parseRange('bytes=90-500', 100)).toEqual({
            offset: 90,
            length: 10,
        });
        expect(parseRange('bytes=-30', 100)).toEqual({
            offset: 70,
            length: 30,
        });
        expect(parseRange('bytes=100-', 100)).toBeNull();
        expect(parseRange('bytes=5-1', 100)).toBeNull();
        expect(parseRange('bytes=0-1,5-6', 100)).toBeNull();
    });
});
