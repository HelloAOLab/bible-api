/**
 * Tests importing the sources of an API that the sync has uploaded into the publisher.
 *
 * A small server stands in for the publisher, like in publisher.spec.ts. That the real one gets the same content from
 * the same files is checked by publisher-import.spec.ts, and that it finds out what is live by its own tests.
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
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import Database from 'better-sqlite3';
import { log } from '@helloao/tools';
import type { PublisherSchemas } from '@helloao/publisher-client';
import { importSources, ImportSourcesOptions, LiveApi } from './import-sources';
import { updateTranslationHashes, upsertChapterAudioTiming } from './db';
import { compareWithLive } from './live-compare';
import { SyncSourceConfig, syncWithConfig } from './sync';
import { buildSwordTestament } from '@helloao/tools/parser/test/sword-module-builder.js';
import { Uint8ArrayReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';

const FIXTURES = path.resolve(__dirname, 'test-fixtures', 'publishing');
const LIST = '/api/available_translations.json';
const DESTINATION = 's3://bucket';
const OTHER = 's3://other-bucket';
const GROUP = { id: 'group-1', slug: 'mine' };

type Resource = { kind: string; id: string; origin: string; groupId: string };
type Revision = {
    id: string;
    number: number;
    state: string;
    message: string;
    contentSha256: string | null;
    files: Map<string, string>;
};

let dir: string;
let server: Server;
let url: string;
let logs: string[];
let requests: string[];
/** By destination, and then by item. */
let destinations: Map<string, Map<string, PublisherSchemas['CliPublication']>>;
let resources: Map<string, Resource>;
let revisions: Map<string, Revision[]>;
let liveRevisions: Map<string, string>;
/** The hash that the publisher gets for a translation. */
let hashes: Map<string, string>;
let hasUploadUrls: boolean;
/** The lists of the websites that the publisher knows. */
let providers: {
    provider: string;
    refreshedAt: string | null;
    error: string | null;
}[];
/** What each check of the websites changes. */
let refresh: () => void;
let connected: Map<string, string>;

const file = (p: string, api = 'live') => path.join(dir, api, p);
const createLive = (api: string): LiveApi => ({
    read: async (p) =>
        existsSync(file(p, api)) ? readFileSync(file(p, api), 'utf-8') : null,
    listFiles: async (folder) =>
        (
            readdirSync(file(folder, api), {
                recursive: true,
                withFileTypes: true,
            }) ?? []
        )
            .filter((f) => f.isFile())
            .map(
                (f) =>
                    `/${path.relative(file('', api), path.join(f.parentPath, f.name))}`
            ),
    listFolders: async (folder) =>
        existsSync(file(folder, api))
            ? readdirSync(file(folder, api), { withFileTypes: true })
                  .filter((f) => f.isDirectory())
                  .map((f) => `${folder}${f.name}/`)
            : [],
});
const live = createLive('live');
const getPublications = (destination = DESTINATION) =>
    destinations.get(destination)!;

async function respond(
    request: IncomingMessage
): Promise<[status: number, body?: unknown]> {
    const { pathname, searchParams } = new URL(
        request.url!,
        'http://localhost'
    );
    const chunks: Buffer[] = [];
    for await (const chunk of request) {
        chunks.push(chunk);
    }
    const text = Buffer.concat(chunks).toString('utf-8');
    const route = `${request.method} ${pathname}`;
    requests.push(route);
    const json = () => JSON.parse(text);

    if (route === 'GET /v1/me') {
        return [200, { isAdmin: true, scopes: ['read', 'write', 'admin'] }];
    }
    if (route === 'GET /v1/groups') {
        return [200, { groups: [GROUP] }];
    }
    if (route === 'GET /v1/upstreams/providers') {
        return [200, { providers }];
    }
    if (route === 'POST /v1/upstreams/refresh') {
        // It takes a while.
        setTimeout(refresh, 20);
        return [202];
    }
    if (route === 'POST /v1/upstreams/connect') {
        const { groupId, mode } = json();
        const found = [...resources.values()].filter(
            (r) =>
                r.groupId === groupId &&
                r.origin === 'publisher' &&
                r.id.startsWith('eng_') &&
                !connected.has(r.id) &&
                providers[0].refreshedAt
        );
        for (const { id } of found) {
            connected.set(id, mode);
        }
        return [200, { connected: found.length }];
    }
    if (route === 'GET /v1/upstreams') {
        // One on each page.
        const ids = [...connected.keys()];
        const index = ids.indexOf(searchParams.get('cursor') ?? '') + 1;
        return [
            200,
            {
                upstreams: ids.slice(index, index + 1).map((id) => ({ id })),
                next: index + 1 < ids.length ? ids[index] : null,
            },
        ];
    }
    if (route === 'GET /v1/resources') {
        return [200, { resources: [...resources.values()], next: null }];
    }
    if (route === 'GET /v1/system/publications') {
        const publications = destinations.get(searchParams.get('destination')!);
        if (!publications) {
            return [
                422,
                { error: { code: 'unknown_destination', message: '' } },
            ];
        }
        return [
            200,
            {
                publications: [...publications].map(([key, { sha256 }]) => ({
                    ...resources.get(key),
                    sha256,
                })),
            },
        ];
    }
    if (pathname.endsWith('/rebuild')) {
        return [200, { uploaded: [] }];
    }
    let match = /^\/v1\/system\/publications\/(\w+)\/([^/]+)$/.exec(pathname);
    if (match) {
        const [, kind, id] = match;
        getPublications(json().destination).set(`${kind}:${id}`, json());
        resources.set(`${kind}:${id}`, {
            kind,
            id,
            origin: 'cli',
            groupId: 'core',
        });
        return [204];
    }
    match = /^\/v1\/resources\/(\w+)\/([^/]+)(?:\/(\w+))?$/.exec(pathname);
    if (match) {
        const [, kind, id, action] = match;
        const resource = resources.get(`${kind}:${id}`)!;
        const own = revisions.get(id) ?? [];
        if (action === 'adopt') {
            Object.assign(resource, { origin: 'publisher', ...json() });
            return [200, resource];
        }
        if (action === 'move') {
            Object.assign(resource, json());
            return [200, resource];
        }
        if (action === 'revisions' && request.method === 'POST') {
            const revision: Revision = {
                id: `${id}-${own.length + 1}`,
                number: own.length + 1,
                state: 'open',
                contentSha256: null,
                files: new Map(),
                ...json(),
            };
            revisions.set(id, [revision, ...own]);
            return [201, revision];
        }
        if (action === 'revisions') {
            return [200, { revisions: own }];
        }
        return [
            200,
            { ...resource, liveRevisionId: liveRevisions.get(id) ?? null },
        ];
    }
    match = /^\/(?:v1\/revisions|upload)\/([^/]+)(?:\/(.+))?$/.exec(pathname);
    if (match) {
        const [, revisionId, action = ''] = match;
        const id = revisionId.slice(0, revisionId.lastIndexOf('-'));
        const revision = revisions.get(id)!.find((r) => r.id === revisionId)!;
        if (action === 'upload-urls') {
            return hasUploadUrls
                ? [
                      200,
                      {
                          uploads: json().files.map((f: { path: string }) => ({
                              path: f.path,
                              url: `${url}/upload/${revisionId}/files/${f.path}`,
                          })),
                          expiresAt: '',
                      },
                  ]
                : [
                      503,
                      { error: { code: 'uploads_unavailable', message: '' } },
                  ];
        }
        if (action.startsWith('files/')) {
            revision.files.set(action.slice('files/'.length), text);
            return [204];
        }
        if (action === 'submit') {
            revision.contentSha256 = hashes.get(id) ?? null;
            revision.state = revision.contentSha256 ? 'ready' : 'failed';
            if (
                [...destinations.values()].some((p) =>
                    [...p].some(
                        ([key, { sha256 }]) =>
                            key.endsWith(`:${id}`) &&
                            sha256 === revision.contentSha256
                    )
                )
            ) {
                revision.state = 'published';
                liveRevisions.set(id, revision.id);
            }
            return [202, {}];
        }
        return [
            200,
            {
                revision: {
                    ...revision,
                    report: { errors: [{ path: 'a.usfm', message: 'Broken' }] },
                },
                files: [],
                job: null,
            },
        ];
    }
    return [404, { error: { code: 'not_found', message: route } }];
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
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(() => {
    server.close();
    log.setLogger(log.consoleLogger);
    jest.restoreAllMocks();
});

beforeEach(async () => {
    dir = mkdtempSync(path.join(tmpdir(), 'helloao-import-'));
    cpSync(FIXTURES, path.join(dir, 'translations'), { recursive: true });
    logs = [];
    requests = [];
    destinations = new Map([
        [DESTINATION, new Map()],
        [OTHER, new Map()],
    ]);
    resources = new Map();
    revisions = new Map();
    liveRevisions = new Map();
    hasUploadUrls = true;
    connected = new Map();
    providers = ['ebible', 'ibt'].map((provider) => ({
        provider,
        refreshedAt: null,
        error: null,
    }));
    refresh = () => {
        for (const p of providers) {
            p.refreshedAt = '2026-01-01T00:00:00.000Z';
        }
    };
    process.env.PUBLISHER_TOKEN = 'token';
    const add = (message: unknown) => void logs.push(String(message));
    log.setLogger({ log: add, warn: add, error: add });
    jest.spyOn(console, 'log').mockImplementation(() => {});

    await syncLive();
});

/** Uploads the API, the way that the CLI does it. */
async function syncLive(sources: SyncSourceConfig[] = []) {
    const { errors } = await syncWithConfig(
        {
            baseDir: dir,
            db: 'bible.db',
            sources: [
                { type: 'translations', path: 'translations' },
                { type: 'verse-of-the-day' },
                ...sources,
            ],
            destinations: [{ url: 'live' }],
        },
        { codeHashes: null }
    );
    expect(errors).toEqual([]);
    hashes = new Map(
        [
            ...readList(),
            ...readList('commentaries'),
            ...readList('datasets'),
        ].map((t) => [t.id, t.sha256])
    );
}

afterEach(() => {
    delete process.env.PUBLISHER_TOKEN;
    rmSync(dir, { recursive: true, force: true });
});

const readList = (name = 'translations'): { id: string; sha256: string }[] => {
    const list = file(`/api/available_${name}.json`);
    return existsSync(list)
        ? JSON.parse(readFileSync(list, 'utf-8'))[name]
        : [];
};

const run = (options: Partial<ImportSourcesOptions> = {}) =>
    importSources([path.join(dir, 'translations')], {
        apis: [{ destination: DESTINATION, live }],
        publisher: { url },
        group: GROUP.slug,
        report: path.join(dir, 'report.json'),
        pollMs: 1,
        ...options,
    });

const statuses = ({
    translations,
}: {
    translations: Record<string, { status: string }>;
}) =>
    Object.fromEntries(
        Object.entries(translations)
            .map(([id, { status }]) => [id, status])
            .sort()
    );

const changeSource = () => {
    const source = path.join(dir, 'translations', 'eng_gld', '01GENGLD.usfm');
    writeFileSync(
        source,
        readFileSync(source, 'utf-8').replace(/(\\v 1 )/, '$1Changed ')
    );
};

const ALL_SAME = { eng_gld: 'same', eng_gux: 'same', heb_gld: 'same' };

describe('importSources', () => {
    it('should register everything, and import the sources', async () => {
        const report = await run();
        expect(statuses(report)).toEqual(ALL_SAME);
        expect(report).toMatchObject({
            // Datasets are only found with a config.
            withoutSource: ['dataset:verse-of-the-day'],
            notInApi: [],
            unknownFolders: [],
        });

        expect([...resources.values()].map((r) => [r.id, r.origin])).toEqual(
            expect.arrayContaining([
                ['eng_gld', 'publisher'],
                ['eng_gux', 'publisher'],
                ['heb_gld', 'publisher'],
                ['verse-of-the-day', 'cli'],
            ])
        );
        expect(
            [...resources.values()].every((r) => r.groupId === GROUP.id)
        ).toBe(true);
        const publication = getPublications().get('translation:eng_gld')!;
        expect(publication.destination).toBe(DESTINATION);
        expect(publication.files.sort()).toEqual(
            (await live.listFiles('/api/eng_gld/')).sort()
        );
        expect(publication.files).toContain('/api/eng_gld/GEN/1.json');

        const [revision] = revisions.get('eng_gld')!;
        expect(report.translations.eng_gld.revisionId).toBe(revision.id);
        expect([...revision.files.keys()].sort()).toEqual([
            '01GENGLD.usfm',
            '19PSAGLD.usfm',
            '41MATGLD.usfm',
            'metadata.json',
        ]);
        expect(revision.files.get('01GENGLD.usfm')).toBe(
            readFileSync(path.join(FIXTURES, 'eng_gld/01GENGLD.usfm'), 'utf-8')
        );
        expect(JSON.parse(revision.files.get('metadata.json')!)).toMatchObject({
            id: 'eng_gld',
        });
        // Everything is known before the lists are rebuilt, and before anything is imported.
        const rebuild = requests.findIndex((r) => r.endsWith('/rebuild'));
        expect(
            requests
                .slice(rebuild)
                .filter((r) => r.startsWith('PUT /v1/system'))
        ).toEqual([]);
    });

    it('should not repeat what is done', async () => {
        await run();
        requests.length = 0;
        expect(statuses(await run())).toEqual(ALL_SAME);
        // Also when the report is lost.
        rmSync(path.join(dir, 'report.json'));
        expect(statuses(await run())).toEqual(ALL_SAME);
        expect(
            requests.filter(
                (r) => !r.startsWith('GET') && !r.endsWith('/rebuild')
            )
        ).toEqual([]);
    });

    it('should go on with a revision that an earlier run has started', async () => {
        await run();
        const [revision] = revisions.get('eng_gux')!;
        Object.assign(revision, { state: 'open', contentSha256: null });
        revision.files.clear();
        await run();
        expect(revisions.get('eng_gux')).toHaveLength(1);
        expect(revision.state).toBe('published');
        expect(revision.files.has('JHN.usx')).toBe(true);
    });

    it('should import what is different, and say what it is', async () => {
        changeSource();
        hashes.set('eng_gld', 'f'.repeat(64));
        // The real publisher gets this one from the files. Here it has to be told.
        const { contentSha256 } = (await run({ dryRun: true })).translations
            .eng_gld;
        hashes.set('eng_gld', contentSha256!);

        const report = await run();
        expect(statuses(report)).toEqual({ ...ALL_SAME, eng_gld: 'different' });
        expect(report.translations.eng_gld).toMatchObject({
            apis: {
                [DESTINATION]: {
                    summary: '1 different chapters (GEN 1)',
                    differences: { changedChapters: ['GEN 1'] },
                },
            },
        });
        expect(revisions.get('eng_gld')![0].state).toBe('ready');
        expect(liveRevisions.has('eng_gld')).toBe(false);
    });

    it('should choose the source that the API was made from', async () => {
        const other = path.join(dir, 'other');
        cpSync(path.join(dir, 'translations'), other, { recursive: true });
        changeSource();
        const report = await importSources(
            [path.join(dir, 'translations'), other],
            {
                apis: [{ destination: DESTINATION, live }],
                report: path.join(dir, 'report.json'),
                dryRun: true,
            }
        );
        expect(statuses(report)).toEqual(ALL_SAME);
        expect(report.translations.eng_gld.source).toContain('other');
        expect(requests).toEqual([]);
    });

    it('should fail when the publisher gets something else from the files', async () => {
        hashes.set('eng_gld', 'f'.repeat(64));
        hashes.delete('heb_gld');
        const { translations } = await run();
        expect(translations).toMatchObject({
            eng_gld: {
                status: 'failed',
                error: expect.stringContaining('did not get the same content'),
            },
            eng_gux: { status: 'same' },
            heb_gld: {
                status: 'failed',
                error: expect.stringContaining('a.usfm: Broken'),
            },
        });
    });

    it('should take the audio timings from the API', async () => {
        const verses = [0.5, 3.25];
        const db = new Database(path.join(dir, 'bible.db'));
        for (const reader of ['ann', 'bob']) {
            upsertChapterAudioTiming(db, 'eng_gld', 'GEN', 1, reader, verses);
        }
        updateTranslationHashes(db, ['eng_gld']);
        db.close();
        await syncLive();

        const expectTimings = () => {
            const [revision] = revisions.get('eng_gld')!;
            expect(
                JSON.parse(revision.files.get('audio/timings.json')!)
            ).toEqual(
                ['ann', 'bob'].map((reader) => ({
                    bookId: 'GEN',
                    chapterNumber: 1,
                    reader,
                    verses,
                }))
            );
            expect(revisions.get('heb_gld')![0].files.size).toBeGreaterThan(0);
            expect(
                revisions.get('heb_gld')![0].files.has('audio/timings.json')
            ).toBe(false);
        };
        // The result of a dry run is used again, but the timings are still uploaded.
        const report = await run({ dryRun: true });
        expect(statuses(report)).toEqual(ALL_SAME);
        expect(report.translations.eng_gld.timings).toBe(2);
        expect(statuses(await run())).toEqual(ALL_SAME);
        expectTimings();
    });

    it('should upload through the API without upload URLs', async () => {
        hasUploadUrls = false;
        expect(statuses(await run())).toEqual(ALL_SAME);
        expect(revisions.get('eng_gux')![0].files.has('JHN.usx')).toBe(true);
    });

    it('should leave out what only one side has', async () => {
        rmSync(path.join(dir, 'translations', 'heb_gld'), { recursive: true });
        writeFileSync(
            file(LIST),
            JSON.stringify({
                translations: readList().filter((t) => t.id !== 'eng_gux'),
            })
        );
        const report = await run();
        expect(report).toMatchObject({
            withoutSource: ['translation:heb_gld', 'dataset:verse-of-the-day'],
            notInApi: ['translation:eng_gux'],
            unknownFolders: ['/api/eng_gux/'],
        });
        expect(statuses(report)).toEqual({ eng_gld: 'same' });
        expect(resources.get('translation:heb_gld')).toMatchObject({
            origin: 'cli',
            groupId: GROUP.id,
        });
        expect(resources.has('translation:eng_gux')).toBe(false);
    });

    it('should tell the publisher about the authors of texts', async () => {
        const texts = '/api/t/jdoe/texts.json';
        mkdirSync(path.dirname(file(texts)), { recursive: true });
        writeFileSync(file(texts), '{}');
        const author = {
            id: 'jdoe',
            name: 'Jane Doe',
            numberOfTexts: 0,
            listOfTextsApiLink: texts,
        };
        writeFileSync(
            file('/api/available_authors.json'),
            JSON.stringify({ authors: [author] })
        );
        const report = await run();
        expect(statuses(report)).toEqual(ALL_SAME);
        expect(report.unknownFolders).toEqual([]);
        expect(getPublications().get('author:jdoe')).toMatchObject({
            files: [texts],
            merged: { '/api/available_authors.json': { authors: [author] } },
        });
        // The CLI still manages it.
        expect(resources.get('author:jdoe')).toMatchObject({
            origin: 'cli',
            groupId: GROUP.id,
        });
    });

    describe('with commentaries', () => {
        const METADATA = {
            name: 'Notes',
            englishName: 'Notes',
            language: 'eng',
            direction: 'ltr',
            website: 'https://example.com',
            licenseUrl: 'https://example.com/license',
        };
        const CSV = [
            'book,chapter,verse,commentaries',
            'Genesis,,,About Genesis',
            ',1,,About the chapter',
            ',,Genesis 1:1,In the beginning',
        ].join('\n');
        const CONF = [
            '[TestCom]',
            'DataPath=./modules/comments/zcom/testcom/',
            'ModDrv=zCom',
            'SourceType=OSIS',
            'Encoding=UTF-8',
            'CompressType=ZIP',
            'BlockType=BOOK',
            'Versification=KJV',
            'Lang=en',
        ].join('\n');
        const source = (...names: string[]) =>
            path.join(dir, 'comments', ...names);
        const importAll = (options: Partial<ImportSourcesOptions> = {}) =>
            importSources(
                [path.join(dir, 'translations'), path.join(dir, 'sync.json')],
                {
                    apis: [{ destination: DESTINATION, live }],
                    publisher: { url },
                    group: GROUP.slug,
                    report: path.join(dir, 'report.json'),
                    pollMs: 1,
                    ...options,
                }
            );

        beforeEach(async () => {
            const sources: SyncSourceConfig[] = [
                { type: 'commentaries', path: 'comments' },
            ];
            for (const id of ['notes', 'testcom']) {
                mkdirSync(source(id), { recursive: true });
                writeFileSync(
                    source(id, 'metadata.json'),
                    JSON.stringify({ id, ...METADATA, licenseNotes: 'Free' })
                );
            }
            writeFileSync(source('notes', 'notes.csv'), CSV);
            const { index, data, blocks } = buildSwordTestament('nt', [
                ['JHN', 3, 16, 'For God'],
            ]);
            const zip = new ZipWriter(new Uint8ArrayWriter());
            for (const [name, content] of Object.entries({
                'mods.d/testcom.conf': new TextEncoder().encode(CONF),
                'modules/comments/zcom/testcom/nt.bzv': index,
                'modules/comments/zcom/testcom/nt.bzz': data,
                'modules/comments/zcom/testcom/nt.bzs': blocks!,
                'README.txt': new TextEncoder().encode('Not needed'),
            })) {
                await zip.add(name, new Uint8ArrayReader(content));
            }
            writeFileSync(source('testcom', 'TestCom.zip'), await zip.close());
            writeFileSync(
                path.join(dir, 'sync.json'),
                JSON.stringify({ sources, destinations: [{ url: 'live' }] })
            );
            await syncLive(sources);
        });

        it('should import their sources', async () => {
            const report = await importAll();
            expect(statuses(report)).toEqual(ALL_SAME);
            expect(statuses({ translations: report.commentaries })).toEqual({
                notes: 'same',
                testcom: 'same',
            });
            expect(report).toMatchObject({
                withoutSource: ['dataset:verse-of-the-day'],
                notInApi: [],
            });
            expect(resources.get('commentary:notes')).toMatchObject({
                origin: 'publisher',
                groupId: GROUP.id,
            });

            const [notes] = revisions.get('notes')!;
            expect([...notes.files.keys()].sort()).toEqual([
                'metadata.json',
                'notes.csv',
            ]);
            expect(notes.files.get('notes.csv')).toBe(CSV);
            expect(JSON.parse(notes.files.get('metadata.json')!)).toEqual({
                id: 'notes',
                ...METADATA,
                licenseNotes: 'Free',
            });
            // The publisher gets the files of a module instead of its ZIP file.
            const [module] = revisions.get('testcom')!;
            expect([...module.files.keys()].sort()).toEqual([
                'metadata.json',
                'mods.d/testcom.conf',
                'modules/comments/zcom/testcom/nt.bzs',
                'modules/comments/zcom/testcom/nt.bzv',
                'modules/comments/zcom/testcom/nt.bzz',
            ]);

            // Nothing is done again.
            requests.length = 0;
            await importAll();
            expect(requests.filter((r) => r.endsWith('/submit'))).toEqual([]);
        });

        it('should say what is different', async () => {
            writeFileSync(
                source('notes', 'notes.csv'),
                CSV.replace('About the chapter', 'Changed')
            );
            const report = await importAll({ dryRun: true });
            expect(report.commentaries).toMatchObject({
                notes: {
                    status: 'different',
                    apis: {
                        [DESTINATION]: {
                            summary: '1 different chapters (GEN 1)',
                        },
                    },
                },
                testcom: { status: 'same' },
            });
        });

        it('should only know them from a config', async () => {
            const report = await run();
            expect(report.commentaries).toEqual({});
            expect(report.withoutSource).toEqual([
                'commentary:notes',
                'commentary:testcom',
                'dataset:verse-of-the-day',
            ]);
            expect(resources.get('commentary:notes')).toMatchObject({
                origin: 'cli',
                groupId: GROUP.id,
            });
        });
    });

    describe('with datasets', () => {
        const DATASET = {
            id: 'people-data',
            name: 'People',
            englishName: 'People',
            language: 'eng',
            textDirection: 'ltr',
            website: 'https://example.com',
            licenseUrl: 'https://example.com/license',
            licenseNotes: 'Free',
        };
        const api = (...names: string[]) =>
            path.join(dir, 'own', 'api', ...names);
        const write = (p: string, value: unknown) => {
            mkdirSync(path.dirname(p), { recursive: true });
            writeFileSync(p, JSON.stringify(value));
        };
        const SOURCES: SyncSourceConfig[] = [{ type: 'api', path: 'own' }];
        const importAll = (options: Partial<ImportSourcesOptions> = {}) =>
            importSources([path.join(dir, 'sync.json')], {
                apis: [{ destination: DESTINATION, live }],
                publisher: { url },
                group: GROUP.slug,
                report: path.join(dir, 'report.json'),
                pollMs: 1,
                ...options,
            });
        const writePerson = (description: string) =>
            write(api('d', DATASET.id, 'people', 'adam_1.json'), {
                dataset: DATASET,
                person: {
                    id: 'adam_1',
                    name: 'Adam',
                    description: [description],
                    references: [{ book: 'GEN', chapter: 2, verse: 7 }],
                },
            });

        beforeEach(async () => {
            write(api('available_translations.json'), { translations: [] });
            write(api('available_datasets.json'), { datasets: [DATASET] });
            write(api('d', DATASET.id, 'GEN', '1.json'), {
                dataset: DATASET,
                book: { id: 'GEN' },
                chapter: {
                    number: 1,
                    content: [
                        {
                            verse: 1,
                            references: [
                                { book: 'JHN', chapter: 1, verse: 1, score: 9 },
                            ],
                        },
                    ],
                },
            });
            writePerson('The first man');
            write(path.join(dir, 'sync.json'), {
                sources: [...SOURCES, { type: 'verse-of-the-day' }],
                destinations: [{ url: 'live' }],
            });
            await syncLive(SOURCES);
        });

        it('should import them', async () => {
            const report = await importAll();
            expect(statuses({ translations: report.datasets })).toEqual({
                [DATASET.id]: 'same',
                'verse-of-the-day': 'same',
            });
            expect(resources.get(`dataset:${DATASET.id}`)).toMatchObject({
                origin: 'publisher',
                groupId: GROUP.id,
            });
            const [{ files }] = revisions.get(DATASET.id)!;
            const { textDirection, ...metadata } = DATASET;
            expect(
                Object.fromEntries(
                    [...files].map(([p, text]) => [p, JSON.parse(text)])
                )
            ).toMatchObject({
                'metadata.json': { ...metadata, direction: textDirection },
                'GEN.json': [{ number: 1, content: [{ verse: 1 }] }],
                'people.json': [{ id: 'adam_1' }],
            });
            expect([
                ...revisions.get('verse-of-the-day')![0].files.keys(),
            ]).toEqual(
                expect.arrayContaining(['metadata.json', 'categories.json'])
            );

            // Nothing is done again.
            requests.length = 0;
            await importAll();
            expect(requests.filter((r) => r.endsWith('/submit'))).toEqual([]);
        });

        it('should split large ones', async () => {
            writePerson('x'.repeat(2 * 1024 * 1024));
            write(api('d', DATASET.id, 'people', 'eve_1.json'), {
                person: {
                    id: 'eve_1',
                    name: 'Eve',
                    description: ['x'.repeat(2 * 1024 * 1024)],
                    references: [],
                },
            });
            await syncLive(SOURCES);
            const report = await importAll();
            expect(report.datasets[DATASET.id].status).toBe('same');
            const [{ files }] = revisions.get(DATASET.id)!;
            expect([...files.keys()].sort()).toEqual([
                'GEN.json',
                'metadata.json',
                'people/1.json',
                'people/2.json',
            ]);
        });

        it('should say what is different', async () => {
            writePerson('Made of dust');
            rmSync(file(`/api/d/${DATASET.id}/GEN/1.json`));
            write(file(`/api/d/${DATASET.id}/EXO/1.json`), {});
            const report = await importAll({ dryRun: true });
            expect(report.datasets[DATASET.id]).toMatchObject({
                status: 'different',
                apis: {
                    [DESTINATION]: {
                        summary:
                            '1 files only in the API (EXO/1.json); 1 files that the API does not have (GEN/1.json); 1 different files (people/adam_1.json)',
                    },
                },
            });
        });
    });

    it('should stop before anything if the lists would not stay the same', async () => {
        const list = JSON.parse(readFileSync(file(LIST), 'utf-8'));
        writeFileSync(file(LIST), JSON.stringify({ ...list, extra: 1 }));
        await expect(run()).rejects.toThrow('would not stay the same');
        expect(requests).toEqual([]);
    });

    describe('with more than one API', () => {
        const apis = [
            { destination: DESTINATION, live },
            { destination: OTHER, live: createLive('other-live') },
        ];
        const setIds = (api: string, ids: string[], sha256?: string) => {
            const list = JSON.parse(readFileSync(file(LIST, api), 'utf-8'));
            list.translations = list.translations
                .filter((t: { id: string }) => ids.includes(t.id))
                .map((t: { id: string }) =>
                    sha256 && t.id === 'eng_gld' ? { ...t, sha256 } : t
                );
            writeFileSync(file(LIST, api), JSON.stringify(list));
        };

        beforeEach(() => {
            cpSync(file('', 'live'), file('', 'other-live'), {
                recursive: true,
            });
        });

        it('should register all of them first, and compare with each', async () => {
            // One is only in the second API, and one has changed since it was uploaded there.
            setIds('live', ['eng_gld', 'eng_gux']);
            setIds(
                'other-live',
                ['eng_gld', 'eng_gux', 'heb_gld'],
                'a'.repeat(64)
            );
            const report = await run({ apis });
            expect(statuses(report)).toEqual({
                ...ALL_SAME,
                eng_gld: 'different',
            });
            expect(report.translations.eng_gld.apis).toMatchObject({
                [DESTINATION]: { status: 'same' },
                [OTHER]: {
                    status: 'different',
                    summary: 'only the hash is different',
                },
            });
            expect(Object.keys(report.translations.heb_gld.apis!)).toEqual([
                OTHER,
            ]);
            expect(report).toMatchObject({
                differentBetweenApis: ['translation:eng_gld'],
                missing: {
                    [DESTINATION]: ['translation:heb_gld'],
                    [OTHER]: [],
                },
            });
            expect(getPublications().has('translation:heb_gld')).toBe(false);
            expect(getPublications(OTHER).has('translation:heb_gld')).toBe(
                true
            );

            const last = requests.findLastIndex((r) =>
                r.startsWith('PUT /v1/system')
            );
            const adopt = requests.findIndex((r) => r.endsWith('/adopt'));
            expect(adopt).toBeGreaterThan(last);
            expect(requests.filter((r) => r.endsWith('/rebuild'))).toHaveLength(
                2
            );
        });

        it('should stop before anything if the publisher does not know one', async () => {
            destinations.delete(OTHER);
            await expect(run({ apis })).rejects.toThrow();
            expect(resources.size).toBe(0);
        });
    });

    describe('updates', () => {
        it('should connect the translations with the websites that they come from', async () => {
            const report = await run({ updates: 'publish' });
            expect(report.updates).toEqual({
                connected: 2,
                notConnected: ['heb_gld'],
            });
            expect(connected).toEqual(
                new Map([
                    ['eng_gld', 'publish'],
                    ['eng_gux', 'publish'],
                ])
            );
            // Only after everything is imported.
            expect(
                requests
                    .slice(requests.indexOf('POST /v1/upstreams/refresh'))
                    .filter((r) => !r.includes('/v1/upstreams'))
            ).toEqual([]);

            // The lists are there now.
            requests.length = 0;
            expect((await run({ updates: 'review' })).updates).toEqual({
                connected: 0,
                notConnected: ['heb_gld'],
            });
            expect(requests).not.toContain('POST /v1/upstreams/refresh');
        });

        it('should go on without the lists that can not be loaded', async () => {
            refresh = () => {
                providers[0].refreshedAt = '2026-01-01T00:00:00.000Z';
                providers[1].error = 'It is down.';
            };
            const report = await run({ updates: 'review' });
            expect(report.updates).toMatchObject({ connected: 2 });
            expect(logs.join(' ')).toContain('ibt is missing: It is down.');
        });

        it('should not wait forever', async () => {
            refresh = () => {};
            const report = await run({
                updates: 'review',
                listsTimeoutMs: 30,
            });
            expect(statuses(report)).toEqual(ALL_SAME);
            expect(report.updates).toMatchObject({ connected: 0 });
            expect(logs.join(' ')).toContain('it took too long');
        });

        it('should keep the import if they can not be connected', async () => {
            Object.assign(providers, { toJSON: () => null });
            const report = await run({ updates: 'review' });
            expect(statuses(report)).toEqual(ALL_SAME);
            expect(report.updates!.error).toBeTruthy();
        });

        it('should connect nothing without the option', async () => {
            expect((await run()).updates).toBeUndefined();
            expect(connected.size).toBe(0);
        });
    });

    it('should stop if the group does not exist', async () => {
        await expect(run({ group: 'typo' })).rejects.toThrow('mine');
        expect(resources.size).toBe(0);
    });
});

describe('compareWithLive', () => {
    const translation = () => ({
        translation: { id: 'a', name: 'A', sha256: '1' },
        books: ['GEN', 'EXO'].map((id) => ({
            id,
            name: id,
            chapters: [1, 2].map((number) => ({
                chapter: { number, content: [{ type: 'verse', number: 1 }] },
                sha256: '1',
            })),
        })),
    });

    it('should ignore hashes and fields that are not written', () => {
        const next = translation();
        next.translation.sha256 = '2';
        next.books[0].chapters[0].sha256 = '2';
        Object.assign(next.translation, { licenseNotice: undefined });
        expect(compareWithLive(translation(), next)).toBeNull();
    });

    it('should find every kind of difference', () => {
        const old = translation();
        const next = translation();
        next.translation.name = 'B';
        next.books[0].name = 'Genesis';
        next.books[0].chapters[0].chapter.content[0].number = 2;
        next.books[0].chapters[1].chapter.number = 3;
        next.books[1].id = 'LEV';
        expect(compareWithLive(old, next)).toEqual({
            fields: ['name'],
            missingBooks: ['EXO'],
            extraBooks: ['LEV'],
            bookFields: ['GEN.name'],
            missingChapters: ['GEN 2'],
            extraChapters: ['GEN 3'],
            changedChapters: ['GEN 1'],
        });
    });

    it('should compare the profiles of commentaries', () => {
        const withProfiles = (content: string) => ({
            ...translation(),
            profiles: [{ id: 'adam', content: [content] }],
        });
        expect(
            compareWithLive(withProfiles('A'), withProfiles('A'))
        ).toBeNull();
        expect(
            compareWithLive(withProfiles('A'), withProfiles('B'))?.fields
        ).toEqual(['profiles']);
    });

    it('should notice another order of the books', () => {
        const next = translation();
        next.books.reverse();
        expect(compareWithLive(translation(), next)?.fields).toEqual([
            'order of the books',
        ]);
    });
});
