import { publishedRecordings, releaseObject } from './pronunciation-release';
import { lexiconFingerprint } from './lexicon-fingerprint';
import { createHash } from 'node:crypto';
import {
    mkdir,
    mkdtemp,
    readFile,
    readdir,
    rm,
    writeFile,
} from 'node:fs/promises';
import { Readable } from 'node:stream';
import { FilesUploader } from './files';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    STEPBIBLE_LEXICON_DATASET,
    parseLexicon,
} from '@helloao/tools/generation/interlinear.js';
import { serializeAndUploadDatasets } from './uploads';
import { loadPronunciations } from './pronunciations';

let root: string;
const bytes = Buffer.from([0xff, 0xfb, 0x90, 0x64]);
const asset = 'v1/H0001.mp3';
const link = '/api/audio/lexicon/' + asset;
const entry = '/api/d/stepbible-lexicon/lexicon/H0001.json';
const hash = createHash('sha256').update(bytes).digest('hex');

function exampleSenses() {
    return parseLexicon(
        ['A', 'B', 'C']
            .map(
                (suffix) =>
                    'H0001\tH0001' +
                    suffix +
                    '\t-\tab\tab\tH:N\tfather\tdefinition'
            )
            .join('\n')
    );
}

async function* datasets(senses = exampleSenses()) {
    yield {
        translations: [],
        commentaries: [],
        datasets: [
            {
                ...STEPBIBLE_LEXICON_DATASET,
                books: [],
                lexicon: [{ id: 'H0001', language: 'hebrew' as const, senses }],
            },
        ],
    };
}

beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'pronunciations-'));
    await mkdir(join(root, 'clips/v1'), { recursive: true });
    await mkdir(join(root, 'indexes'));
    await writeFile(join(root, 'clips', asset), bytes);
    await writeFile(
        join(root, 'baseline.json'),
        JSON.stringify({
            lexiconSha256: lexiconFingerprint(exampleSenses()),
            files: { [asset]: hash },
            senses: { H0001A: asset, H0001B: asset },
        })
    );
    for (const name of ['hebrew', 'greek', 'supplement', 'generated']) {
        const rows =
            name === 'hebrew'
                ? { H0001A: ['ab', 'H0001'], H0001B: ['ab', 'H0001'] }
                : {};
        await writeFile(
            join(root, 'indexes', name + '.json'),
            JSON.stringify(rows)
        );
    }
});
afterEach(async () => rm(root, { recursive: true, force: true }));

it('publishes one shared asset before the entry and preserves it on rollback', async () => {
    const dest = join(root, 'out');
    const options = { pronunciations: root, overwrite: true };
    await serializeAndUploadDatasets(dest, datasets(), options);
    expect(await readFile(join(dest, link))).toEqual(bytes);
    const readEntry = async () =>
        JSON.parse(await readFile(join(dest, entry), 'utf8')).entry;
    const { senses } = await readEntry();
    expect(senses.map((s: { id: string }) => s.id)).toEqual([
        'H0001A',
        'H0001B',
        'H0001C',
    ]);
    expect(senses[0].pronunciation).toMatchObject({
        audioLink: link,
        tradition: 'israeliHebrew',
        attributionUrl: 'https://hinneh.us/',
    });
    expect(senses[1].pronunciation).toEqual(senses[0].pronunciation);
    expect(senses[2].pronunciation).toBeNull();
    await serializeAndUploadDatasets(dest, datasets(), { overwrite: true });
    expect((await readEntry()).senses[0].pronunciation).toBeNull();
    expect(await readFile(join(dest, link))).toEqual(bytes);
});

it('blocks JSON promotion on immutable path collisions even with overwrite enabled', async () => {
    const dest = join(root, 'out');
    await mkdir(join(dest, 'api/audio/lexicon/v1'), { recursive: true });
    await writeFile(join(dest, link), 'older clip');
    await expect(
        serializeAndUploadDatasets(dest, datasets(), {
            pronunciations: root,
            overwrite: true,
        })
    ).rejects.toThrow(/Immutable asset/);
    expect(await readFile(join(dest, link), 'utf8')).toBe('older clip');
    await expect(readFile(join(dest, entry))).rejects.toMatchObject({
        code: 'ENOENT',
    });
});

it('rejects stale indexes, corrupt audio and absent clips', async () => {
    const recordings = await loadPronunciations(root);
    const batch = (await datasets().next()).value!;
    const sense = batch.datasets[0].lexicon[0].senses[0];
    expect(() => recordings.lookup({ ...sense, lemma: 'changed' })).toThrow(
        /H0001A/
    );
    await writeFile(join(root, 'clips', asset), 'bad');
    await expect(recordings.assets().next()).rejects.toThrow(/checksum/);
    await rm(join(root, 'clips', asset));
    await expect(recordings.assets().next()).rejects.toMatchObject({
        code: 'ENOENT',
    });
});

it('rejects incompatible filters before creating any output', async () => {
    const dest = join(root, 'out');
    for (const filters of [
        { filePattern: 'books' },
        { translations: ['BSB'] },
    ]) {
        await expect(
            serializeAndUploadDatasets(dest, datasets(), {
                pronunciations: root,
                ...filters,
            })
        ).rejects.toThrow(/--pronunciations/);
    }
    await expect(readdir(dest)).rejects.toMatchObject({ code: 'ENOENT' });
});

it('leaves an interrupted immutable upload retryable', async () => {
    const uploader = new FilesUploader(root);
    async function* broken() {
        yield bytes;
        throw new Error('interrupted');
    }
    const file = { path: link, immutable: true };
    await expect(
        uploader.upload({ ...file, content: Readable.from(broken()) }, true)
    ).rejects.toThrow('interrupted');
    expect(await readdir(join(root, 'api/audio/lexicon/v1'))).toEqual([]);
    expect(await uploader.upload({ ...file, content: bytes }, true)).toBe(true);
    expect(await uploader.upload({ ...file, content: bytes }, true)).toBe(
        false
    );
});

it('rejects new or changed unrecorded senses before publishing JSON', async () => {
    const dest = join(root, 'out');
    const senses = exampleSenses();
    const extra = { ...senses[2], id: 'H0001D' };
    for (const changed of [
        [...senses, extra],
        [...senses.slice(0, 2), { ...senses[2], transliteration: 'changed' }],
        senses.slice(0, 2),
    ]) {
        await expect(
            serializeAndUploadDatasets(dest, datasets(changed), {
                pronunciations: root,
            })
        ).rejects.toThrow(/reviewed pronunciation baseline/);
        await expect(readFile(join(dest, entry))).rejects.toMatchObject({
            code: 'ENOENT',
        });
    }
    await serializeAndUploadDatasets(dest, datasets(senses.reverse()), {
        pronunciations: root,
    });
    expect(
        JSON.parse(await readFile(join(dest, entry), 'utf8')).entry.senses[0]
            .pronunciation
    ).toBeNull();
});

it('preserves the previous ZIP on failure before and after staging audio', async () => {
    const dest = join(root, 'api.zip');
    await serializeAndUploadDatasets(dest, datasets());
    const previous = await readFile(dest);
    expect(previous.subarray(0, 2).toString()).toBe('PK');
    await expect(
        serializeAndUploadDatasets(dest, datasets(), {
            pronunciations: join(root, 'absent'),
        })
    ).rejects.toMatchObject({ code: 'ENOENT' });
    expect(await readFile(dest)).toEqual(previous);
    await expect(
        serializeAndUploadDatasets(dest, datasets([]), { pronunciations: root })
    ).rejects.toThrow(/reviewed pronunciation baseline/);
    expect(await readFile(dest)).toEqual(previous);
    expect(
        (await readdir(root)).filter((name) => name.endsWith('.tmp'))
    ).toEqual([]);
    await serializeAndUploadDatasets(dest, datasets(), {
        pronunciations: root,
    });
    expect(await readFile(dest)).not.toEqual(previous);
});

test('published exports load only the verified playback manifest', async () => {
    const [recorded, missing] = exampleSenses();
    const { id, file } = releaseObject('manifest', {
        lexiconSha256: lexiconFingerprint(exampleSenses()),
        inputsSha256: hash,
        recordings: { [recorded.id]: [asset, true] },
    });
    const read = jest.fn(async (_key: string) =>
        Buffer.from(file.content as Buffer)
    );
    const release = await publishedRecordings(read, id);
    expect(release.lookup(recorded)).toMatchObject({
        audioLink: link,
        source: 'Hinneh / Love Jesus Software',
    });
    expect(release.lookup(missing)).toBeNull();
    expect((await release.assets().next()).done).toBe(true);
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith(
        '/api/audio/lexicon/manifest/' + id + '.json'
    );
    expect(release.baselineDigest).toBe(id);
});

test('published exports reject an altered manifest before resolving links', async () => {
    await expect(
        publishedRecordings(async () => Buffer.from('{}'), hash)
    ).rejects.toThrow(/checksum mismatch/);
});

test('published neural voices carry the correct credit and entry links', async () => {
    const [hebrew, other] = exampleSenses();
    const greek = { ...other, language: 'greek' as const };
    const { id, file } = releaseObject('manifest', {
        recordings: {
            [hebrew.id]: ['v4/file.mp3', false],
            [greek.id]: ['v5/file.mp3', false, 'adapted', 'ὦ μέγα'],
        },
    });
    const release = await publishedRecordings(
        async () => Buffer.from(file.content as Buffer),
        id
    );
    expect(release.lookup(hebrew)).toMatchObject({
        source: expect.stringContaining('Daniel'),
        licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
    });
    expect(release.lookup(greek)).toMatchObject({
        source: expect.stringContaining('Adapted from Wiktionary'),
        attributionUrl:
            'https://en.wiktionary.org/wiki/' +
            encodeURIComponent('ὦ_μέγα') +
            '#Ancient_Greek',
        licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
    });
});
