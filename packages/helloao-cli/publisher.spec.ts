/**
 * Tests that the sync can share a destination with the publisher (phase 3 of openspec/changes/add-publishing-service).
 *
 * The publisher runs in Workers, so a small server stands in for it here. Its requests and responses have the types
 * of the real API, and the publisher's own tests cover what the real one does with them.
 */
import { createServer, IncomingMessage, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import {
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { log } from '@helloao/tools';
import { buildMergedFileContents } from '@helloao/tools/publishing/merge.js';
import type { PublisherSchemas } from '@helloao/publisher-client';
import {
    exportPublisherFragments,
    LoadedSyncConfig,
    loadSyncConfig,
    syncWithConfig,
} from './sync';
import { CodeHashes } from './processor';

const FIXTURES = path.resolve(__dirname, 'test-fixtures', 'publishing');
const LIST = 'api/available_translations.json';
const TOKEN = 'fubapi_test';

const codeHashes: CodeHashes = {
    dataset: 'dataset',
    theographic: 'theographic',
    interlinear: 'interlinear',
    historyGlobe: 'history-globe',
    verseOfTheDay: 'verse-of-the-day',
    api: 'api',
};

type Publication = PublisherSchemas['Publication'];

let dir: string;
let server: Server;
let publisherUrl: string;
let logs: string[];
let requests: string[];
let publications: Map<string, Publication>;
/** The status of the next responses. */
let failures: number[];

const output = (p: string) => path.join(dir, 'api-out', p);
const read = (p: string) => readFileSync(output(p), 'utf-8');
const listed = () =>
    JSON.parse(read(LIST)).translations.map((t: { id: string }) => t.id);

/** What the publisher does with the merged files. */
function rebuild() {
    const files = buildMergedFileContents(
        [...publications.entries()]
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .map(([, { merged }]) => ({ merged, present: true }))
    );
    for (const { path: p, content } of files) {
        mkdirSync(path.dirname(output(p)), { recursive: true });
        writeFileSync(output(p), JSON.stringify(content));
    }
    return files.map((f) => f.path);
}

async function respond(
    request: IncomingMessage
): Promise<[status: number, body?: unknown]> {
    const url = new URL(request.url!, 'http://localhost');
    const { method } = request;
    requests.push(`${method} ${url.pathname}`);
    if (failures.length > 0) {
        return [failures.shift()!, { error: { code: 'x', message: 'Broken' } }];
    }
    if (request.headers.authorization !== `Bearer ${TOKEN}`) {
        return [401, { error: { code: 'x', message: 'Who are you?' } }];
    }
    const all = [...publications.values()];
    if (url.pathname === '/v1/system/owned-ids') {
        return [
            200,
            { resources: all.filter((p) => p.origin === 'publisher') },
        ];
    }
    if (url.pathname === '/v1/system/publications') {
        return [
            200,
            {
                publications: all.map(({ files, merged, ...rest }) => rest),
            },
        ];
    }
    if (url.pathname.endsWith('/rebuild')) {
        return [200, { uploaded: rebuild() }];
    }
    const [kind, id] = url.pathname.split('/').slice(-2);
    const key = `${kind}:${id}`;
    if (method === 'GET') {
        return [200, publications.get(key)];
    }
    if (method === 'DELETE') {
        publications.delete(key);
        return [204];
    }
    let text = '';
    for await (const chunk of request) {
        text += chunk;
    }
    const body: PublisherSchemas['CliPublication'] = JSON.parse(text);
    publications.set(key, {
        kind: kind as Publication['kind'],
        id,
        origin: 'cli',
        ...body,
    });
    return [204];
}

/** Publishes a translation the way that the publisher does. */
function publishOwn(id: string) {
    const files = [`/api/${id}/books.json`];
    publications.set(`translation:${id}`, {
        kind: 'translation',
        id,
        origin: 'publisher',
        sha256: 'a'.repeat(64),
        generatorVersion: 'b'.repeat(64),
        files,
        merged: {
            '/api/available_translations.json': {
                translations: [{ id, name: 'By the publisher' }],
            },
        },
    });
    mkdirSync(output(`api/${id}`), { recursive: true });
    writeFileSync(output(files[0]), 'By the publisher');
    rebuild();
}

function config(withPublisher = true): LoadedSyncConfig {
    return {
        baseDir: dir,
        db: 'bible.db',
        sources: [{ type: 'translations', path: 'translations' }],
        destinations: [
            {
                url: 'api-out',
                ...(withPublisher && { publisher: { url: publisherUrl } }),
            },
        ],
    };
}

const run = (c = config()) => syncWithConfig(c, { codeHashes });

async function runOk(c = config()) {
    const { errors, uploads } = await run(c);
    expect(errors).toEqual([]);
    return uploads[0];
}

beforeAll(async () => {
    server = createServer((request, response) => {
        void respond(request).then(([status, body]) => {
            response.writeHead(status, { 'Content-Type': 'application/json' });
            response.end(body === undefined ? undefined : JSON.stringify(body));
        });
    });
    await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve)
    );
    publisherUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
    server.close();
    log.setLogger(log.consoleLogger);
    jest.restoreAllMocks();
});

beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'helloao-publisher-'));
    cpSync(FIXTURES, path.join(dir, 'translations'), { recursive: true });
    logs = [];
    requests = [];
    failures = [];
    publications = new Map();
    process.env.PUBLISHER_TOKEN = TOKEN;
    const add = (message: unknown) => void logs.push(String(message));
    log.setLogger({ log: add, warn: add, error: add });
    jest.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
    delete process.env.PUBLISHER_TOKEN;
    rmSync(dir, { recursive: true, force: true });
});

const ALL = ['eng_gld', 'eng_gux', 'heb_gld'];

describe('sync with a publisher', () => {
    it('should register every item, and give the same files as without', async () => {
        await runOk(config(false));
        const tree = () =>
            Object.fromEntries(
                (readdirSync(output(''), { recursive: true }) as string[])
                    .filter((p) => statSync(output(p)).isFile())
                    .sort()
                    .map((p) => [p, read(p)])
            );
        const expected = tree();
        rmSync(output(''), { recursive: true });
        rmSync(path.join(dir, 'bible.db'));

        await runOk();
        expect(tree()).toEqual(expected);
        expect(expected).toHaveProperty(['openapi.json']);
        const one = publications.get('translation:eng_gld')!;
        expect(one.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(one.files).toContain('/api/eng_gld/GEN/1.json');
        expect(one.files.every((f) => existsSync(output(f)))).toBe(true);
    });

    it('should only send what changed', async () => {
        await runOk();
        requests.length = 0;
        await runOk();
        expect(requests.filter((r) => !r.startsWith('GET'))).toEqual([
            'POST /v1/system/destinations/api-out/rebuild',
        ]);
        // The publisher can lose something too, such as when its database is restored.
        publications.delete('translation:eng_gux');
        await runOk();
        expect(listed()).toEqual(ALL);
    });

    it("should keep the publisher's items in the lists, and leave them alone", async () => {
        await runOk();
        publishOwn('eng_new');
        await runOk();
        expect(listed()).toEqual(['eng_gld', 'eng_gux', 'eng_new', 'heb_gld']);

        // Someone adopts a translation that the sync has uploaded.
        publishOwn('eng_gld');
        const chapter = read('api/eng_gld/GEN/1.json');
        requests.length = 0;
        const { uploaded, removed, deletedFiles } = await runOk();
        expect({ uploaded, removed, deletedFiles }).toEqual({
            uploaded: [],
            removed: [],
            deletedFiles: 0,
        });
        expect(logs.join('\n')).toContain(
            'Skipping translation eng_gld because it is managed by the publisher.'
        );
        expect(read('api/eng_gld/books.json')).toBe('By the publisher');
        expect(read('api/eng_gld/GEN/1.json')).toBe(chapter);
        expect(requests.join()).not.toContain('eng_gld');

        // Not even when its source changes, or is deleted.
        rmSync(path.join(dir, 'translations', 'eng_gld'), { recursive: true });
        await runOk();
        expect(read('api/eng_gld/GEN/1.json')).toBe(chapter);
        expect(listed()).toContain('eng_gld');
    });

    it('should remove items from the lists before deleting their files', async () => {
        await runOk();
        rmSync(path.join(dir, 'translations', 'eng_gux'), { recursive: true });
        await runOk();
        expect(listed()).toEqual(['eng_gld', 'heb_gld']);
        expect(existsSync(output('api/eng_gux/books.json'))).toBe(false);
        expect(publications.has('translation:eng_gux')).toBe(false);
    });

    it('should change nothing if the publisher refuses', async () => {
        await runOk();
        rmSync(path.join(dir, 'translations', 'eng_gux'), { recursive: true });
        process.env.PUBLISHER_TOKEN = 'wrong';
        const { errors } = await run();
        expect(errors).toEqual([expect.stringContaining('Who are you?')]);
        expect(existsSync(output('api/eng_gux/books.json'))).toBe(true);
        delete process.env.PUBLISHER_TOKEN;
        expect((await run()).errors).toEqual([
            expect.stringContaining('PUBLISHER_TOKEN'),
        ]);
        process.env.PUBLISHER_TOKEN = TOKEN;
        await runOk();
        expect(existsSync(output('api/eng_gux/books.json'))).toBe(false);
    });

    it('should try again when the publisher is busy', async () => {
        failures = [503, 429];
        await runOk();
        expect(listed()).toEqual(ALL);
    });

    it('should keep the items after an export, without the publisher', async () => {
        await runOk();
        publishOwn('eng_new');
        publishOwn('eng_gld');
        const configPath = path.join(dir, 'sync.config.json');
        const { baseDir, ...json } = config();
        writeFileSync(
            configPath,
            JSON.stringify({
                ...json,
                destinations: [
                    { url: 's3://bucket', publisher: { url: publisherUrl } },
                ],
            })
        );
        const exported = await exportPublisherFragments(configPath);
        expect(exported.get('s3://bucket')).toHaveLength(2);

        // The sync of this test writes to a directory instead of the bucket.
        const { getDb } = await import('./db');
        const db = await getDb(path.join(dir, 'bible.db'));
        db.exec(
            "UPDATE OR REPLACE SyncUpload SET destination = 'api-out' WHERE destination = 's3://bucket'"
        );
        db.close();

        for (let i = 0; i < 2; i++) {
            const { removed, deletedFiles } = await runOk(config(false));
            expect({ removed, deletedFiles }).toEqual({
                removed: [],
                deletedFiles: 0,
            });
            expect(listed()).toEqual([
                'eng_gld',
                'eng_gux',
                'eng_new',
                'heb_gld',
            ]);
            expect(read('api/eng_gld/books.json')).toBe('By the publisher');
        }
        // And it can be added again.
        await runOk();
        expect(listed()).toContain('eng_new');
    });
});

describe('the publisher in the sync config', () => {
    const load = async (destination: object) => {
        const file = path.join(dir, 'sync.config.json');
        writeFileSync(
            file,
            JSON.stringify({ sources: [], destinations: [destination] })
        );
        return await loadSyncConfig(file);
    };
    const publisher = { url: 'https://publisher.example.org' };

    it('should only work for whole buckets', async () => {
        const url = 's3://bucket';
        expect((await load({ url, publisher })).destinations).toEqual([
            { url, publisher },
        ]);
        for (const other of ['out', 's3://bucket/folder', 'api.zip']) {
            await expect(load({ url: other, publisher })).rejects.toThrow(
                /whole S3 bucket/
            );
        }
        await expect(load({ url, publisher, pretty: true })).rejects.toThrow(
            /pretty/
        );
    });
});
