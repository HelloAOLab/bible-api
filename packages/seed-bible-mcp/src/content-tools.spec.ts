import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CUSTOMIZATION_MARKER } from './branding';
import {
    CONTENT_CHAPTER_MARKER,
    CONTENT_ITEM_MARKER,
    CONTENT_LIBRARY_MARKER,
} from './content-library';
import { createBibleMcpServer, type BibleMcpOptions } from './mcp';
import { FakeImportService, FakeRecordsServer } from './testing';

const USER = 'user_me';
const LIBRARY = 'seedbible-content-lib1';

let records: FakeRecordsServer;
let client: Client;

function branding(recordName: string, id: string, overrides = {}) {
    return {
        id,
        name: `Branding ${id}`,
        variants: [
            {
                id: `${id}_light`,
                name: 'Light',
                baseTheme: 'light',
                themes: {},
                highlightColors: {},
                createdAt: 1,
                updatedAt: 1,
            },
        ],
        defaultVariantId: `${id}_light`,
        createdAt: 1,
        updatedAt: 1,
        ...(recordName === USER ? {} : { studioId: recordName }),
        ...overrides,
    };
}

async function connect(options: BibleMcpOptions = {}) {
    await client?.close();
    const server = createBibleMcpServer(
        {
            recordsEndpoint: records.endpoint,
            fetch: records.fetch,
            ...options,
        },
        { userId: USER, sessionKey: records.createSession(USER) }
    );
    const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(clientTransport);
}

async function callTool(name: string, args: Record<string, unknown> = {}) {
    const result = (await client.callTool({ name, arguments: args })) as {
        content: { type: string; text: string }[];
        isError?: boolean;
    };
    const text = result.content[0]!.text;
    if (result.isError) return { error: text };
    return JSON.parse(text);
}

/** A library for c_lib, made directly in the fake server. */
function seedLibrary() {
    records.recordOwners.set(LIBRARY, 'studio_a');
    records.put(
        'studio_a',
        'c_lib',
        branding('studio_a', 'c_lib', { contentRecordName: LIBRARY }),
        [CUSTOMIZATION_MARKER]
    );
    records.put(
        LIBRARY,
        'manifest',
        {
            schemaVersion: 1,
            name: 'Grace Library',
            customizationLocator: 'studio_a.c_lib',
            defaultAuthor: 'Grace Church',
            categories: [
                { id: 'cat_sermons', name: 'Sermons' },
                { id: 'cat_music', name: 'Worship' },
            ],
            futureSetting: 'kept',
            updatedAt: 1,
        },
        [CONTENT_LIBRARY_MARKER]
    );
}

const chapter = (key: string) => records.get(LIBRARY, `ch.${key}`) as any;

beforeEach(async () => {
    records = new FakeRecordsServer();
    records.addStudio('studio_a', { [USER]: 'admin' }, 'Grace');
    records.addStudio('studio_b', { [USER]: 'member', user_x: 'admin' });
    records.put('studio_a', 'c_new', branding('studio_a', 'c_new'), [
        CUSTOMIZATION_MARKER,
    ]);
    records.put('studio_b', 'c_member', branding('studio_b', 'c_member'), [
        CUSTOMIZATION_MARKER,
    ]);
    records.put(USER, 'c_own', branding(USER, 'c_own'), [CUSTOMIZATION_MARKER]);
    seedLibrary();
    records.linkPreviews.set('https://grace.example/sermons/born-again', {
        title: 'Born Again — John 3:1-21',
        description: 'Nicodemus comes to Jesus by night.',
        imageUrl: 'https://grace.example/thumb.jpg',
        meta: { author: 'Pastor Sam' },
    });
    await connect();
});

afterEach(async () => {
    await client?.close();
});

describe('creating a library', () => {
    it('creates one in the branding’s studio and links it to the branding', async () => {
        const result = await callTool('createContentLibrary', {
            branding: 'c_new',
            categories: ['Sermons', 'sermons', 'Kids'],
            defaultAuthor: 'Grace Church',
        });
        expect(result).toMatchObject({
            created: true,
            name: 'Branding c_new',
            categories: [
                { id: expect.stringMatching(/^cat_/), name: 'Sermons' },
                { id: expect.stringMatching(/^cat_/), name: 'Kids' },
            ],
        });
        const saved = records.get('studio_a', 'c_new') as any;
        expect(saved.contentRecordName).toMatch(/^seedbible-content-/);
        expect(records.recordOwners.get(saved.contentRecordName)).toBe(
            'studio_a'
        );
        expect(records.get(saved.contentRecordName, 'manifest')).toMatchObject({
            schemaVersion: 1,
            customizationLocator: 'studio_a.c_new',
            defaultAuthor: 'Grace Church',
        });
        expect(
            records.calls.find((c) => c.procedure === 'createRecord')!.input
        ).toMatchObject({ studioId: 'studio_a' });
    });

    it('creates a personal branding’s library under the person', async () => {
        await callTool('createContentLibrary', { branding: 'c_own' });
        expect(
            records.calls.find((c) => c.procedure === 'createRecord')!.input
        ).toMatchObject({ ownerId: USER });
    });

    it('refuses a second library, and team members who aren’t admins', async () => {
        expect(
            (await callTool('createContentLibrary', { branding: 'c_lib' }))
                .error
        ).toContain('already has a content library');
        expect(
            (await callTool('createContentLibrary', { branding: 'c_member' }))
                .error
        ).toContain('Only an admin');
    });

    it('says how to start when a branding has no library', async () => {
        expect(
            (await callTool('listContent', { branding: 'c_new' })).error
        ).toContain('createContentLibrary()');
    });
});

describe('adding and publishing content', () => {
    it('adds a link with its preview and publishes it beside its passages', async () => {
        const result = await callTool('addContent', {
            branding: 'c_lib',
            url: 'https://grace.example/sermons/born-again',
            categories: ['sermons', 'Missing'],
            publish: true,
        });
        expect(result.added).toMatchObject({
            title: 'Born Again — John 3:1-21',
            status: 'published',
            passages: ['John 3:1-21'],
            categories: ['Sermons'],
            author: 'Pastor Sam',
            image: 'https://grace.example/thumb.jpg',
        });
        expect(result.unknownCategories).toEqual(['Missing']);
        expect(chapter('JHN.3').entries).toEqual([
            expect.objectContaining({
                itemId: result.added.id,
                verses: Array.from({ length: 21 }, (_, i) => i + 1),
                categoryIds: ['cat_sermons'],
            }),
        ]);
        expect(records.get(LIBRARY, 'chapters')).toMatchObject({
            chapters: { 'JHN.3': 1 },
        });
        expect(
            records.records.get(LIBRARY)!.get(`item.${result.added.id}`)!
                .markers
        ).toEqual([CONTENT_ITEM_MARKER]);
        expect(records.records.get(LIBRARY)!.get('ch.JHN.3')!.markers).toEqual([
            CONTENT_CHAPTER_MARKER,
        ]);
    });

    it('saves a draft by default, and refuses duplicates and bad passages', async () => {
        const first = await callTool('addContent', {
            branding: 'c_lib',
            url: 'https://www.youtube.com/watch?v=vid1',
            title: 'Psalm 23 sung',
            description: 'A song.',
            image: 'https://img.example/1.jpg',
            passages: ['Psalm 23'],
        });
        expect(first.added).toMatchObject({
            status: 'draft',
            passages: ['Psalm 23'],
        });
        expect(chapter('PSA.23')).toBeUndefined();
        expect(
            (
                await callTool('addContent', {
                    branding: 'c_lib',
                    url: 'https://youtu.be/vid1',
                })
            ).error
        ).toContain(first.added.id);
        expect(
            (
                await callTool('addContent', {
                    branding: 'c_lib',
                    url: 'https://example.org/x',
                    passages: ['Hezekiah 3'],
                })
            ).error
        ).toContain('Hezekiah 3');
    });

    it('moves a published item when its passages change, and takes it down', async () => {
        const { added } = await callTool('addContent', {
            branding: 'c_lib',
            url: 'https://example.org/a',
            title: 'A',
            description: '',
            passages: ['John 3'],
            publish: true,
        });
        const moved = await callTool('updateContent', {
            branding: 'c_lib',
            itemId: added.id,
            passages: ['John 4:1-26'],
            title: 'The woman at the well',
        });
        expect(moved.updated).toMatchObject({
            title: 'The woman at the well',
            passages: ['John 4:1-26'],
            status: 'published',
        });
        expect(chapter('JHN.3')).toBeUndefined();
        expect(chapter('JHN.4').entries[0]).toMatchObject({
            title: 'The woman at the well',
            author: 'Grace Church',
        });

        expect(
            await callTool('unpublishContent', {
                branding: 'c_lib',
                itemIds: [added.id, 'nope'],
            })
        ).toEqual({ unpublished: [added.id], notFound: ['nope'] });
        expect(chapter('JHN.4')).toBeUndefined();
        expect(records.get(LIBRARY, 'chapters')).toMatchObject({
            chapters: {},
        });

        expect(
            (
                await callTool('updateContent', {
                    branding: 'c_lib',
                    itemId: added.id,
                    passages: [],
                    status: 'published',
                })
            ).error
        ).toContain('needs at least one passage');
    });

    it('adds and removes passages, and publishes what’s waiting for review', async () => {
        const { added } = await callTool('addContent', {
            branding: 'c_lib',
            url: 'https://example.org/b',
            title: 'B',
            description: '',
        });
        expect(added.passages).toEqual([]);
        await callTool('updateContent', {
            branding: 'c_lib',
            itemId: added.id,
            addPassages: ['Romans 8', 'Romans 12:1-2'],
            status: 'needs_review',
        });
        const updated = await callTool('updateContent', {
            branding: 'c_lib',
            itemId: added.id,
            removePassages: ['Rom 8'],
        });
        expect(updated.updated.passages).toEqual(['Romans 12:1-2']);

        const published = await callTool('publishContent', {
            branding: 'c_lib',
            allNeedingReview: true,
        });
        expect(published.published.map((i: any) => i.id)).toEqual([added.id]);
        expect(chapter('ROM.12').entries[0].verses).toEqual([1, 2]);
    });

    it('deletes items and takes them off Seed Bible', async () => {
        const { added } = await callTool('addContent', {
            branding: 'c_lib',
            url: 'https://example.org/c',
            title: 'C',
            description: '',
            passages: ['Acts 2'],
            publish: true,
        });
        expect(chapter('ACT.2')).toBeDefined();
        expect(
            await callTool('deleteContent', {
                branding: 'c_lib',
                itemIds: [added.id],
            })
        ).toEqual({ deleted: [added.id] });
        expect(records.get(LIBRARY, `item.${added.id}`)).toBeUndefined();
        expect(chapter('ACT.2')).toBeUndefined();
    });

    it('rebuilds everything readers see on request', async () => {
        records.put(LIBRARY, 'ch.GEN.1', { stale: true }, [
            CONTENT_CHAPTER_MARKER,
        ]);
        await callTool('publishContent', {
            branding: 'c_lib',
            rebuildAll: true,
        });
        expect(chapter('GEN.1')).toBeUndefined();
    });
});

describe('listing content', () => {
    beforeEach(async () => {
        for (const [url, title, passages, categories, publish] of [
            ['https://e.org/1', 'Love', ['1 Cor 13'], ['Sermons'], true],
            [
                'https://e.org/2',
                'Born again',
                ['John 3:1-8'],
                ['Sermons'],
                false,
            ],
            [
                'https://e.org/3',
                'God so loved',
                ['John 3:16'],
                ['Worship'],
                true,
            ],
        ] as const) {
            await callTool('addContent', {
                branding: 'c_lib',
                url,
                title,
                description: '',
                passages,
                categories,
                publish,
            });
        }
    });

    it('filters by status, category, passage and text', async () => {
        const titles = async (args: Record<string, unknown>) =>
            (
                await callTool('listContent', { branding: 'c_lib', ...args })
            ).items.map((i: any) => i.title);
        expect(await titles({})).toHaveLength(3);
        expect(await titles({ status: 'draft' })).toEqual(['Born again']);
        expect((await titles({ category: 'sermons' })).sort()).toEqual([
            'Born again',
            'Love',
        ]);
        expect((await titles({ passage: 'John 3' })).sort()).toEqual([
            'Born again',
            'God so loved',
        ]);
        expect(await titles({ passage: 'John 3:10-20' })).toEqual([
            'God so loved',
        ]);
        expect(await titles({ search: 'LOVE' })).toHaveLength(2);
        const page = await callTool('listContent', {
            branding: 'c_lib',
            limit: 2,
        });
        expect(page).toMatchObject({ total: 3, nextOffset: 2 });
    });

    it('summarizes the library', async () => {
        const library = await callTool('getContentLibrary', {
            branding: 'Branding c_lib',
        });
        expect(library).toMatchObject({
            name: 'Grace Library',
            defaultAuthor: 'Grace Church',
            categories: [
                { id: 'cat_sermons', name: 'Sermons' },
                { id: 'cat_music', name: 'Worship' },
            ],
            items: {
                total: 3,
                byStatus: { published: 2, draft: 1 },
            },
            published: {
                chaptersWithContent: 2,
                chaptersInBible: 1189,
            },
            canImportPlaylists: false,
        });
        expect(library.currentImport).toBeUndefined();
    });

    it('shows one item in full', async () => {
        const [first] = (
            await callTool('listContent', { branding: 'c_lib', search: 'Love' })
        ).items;
        const item = await callTool('getContentItem', {
            branding: 'c_lib',
            itemId: first.id,
        });
        expect(item).toMatchObject({
            id: first.id,
            passageDetails: [expect.objectContaining({ source: 'owner' })],
        });
    });

    it('edits settings and categories, keeping fields it doesn’t know', async () => {
        const result = await callTool('updateContentLibrary', {
            branding: 'c_lib',
            name: 'Renamed',
            defaultAuthor: null,
            autoPublish: true,
            addCategories: [{ name: 'Kids', hiddenByDefault: true }],
            updateCategories: [{ category: 'Worship', name: 'Music' }],
            removeCategories: ['cat_sermons'],
        });
        expect(result).toMatchObject({
            name: 'Renamed',
            defaultAuthor: null,
            autoPublish: true,
            categories: [
                { id: 'cat_music', name: 'Music' },
                { name: 'Kids', hiddenByDefault: true },
            ],
            itemsTakenOffRemovedCategories: 2,
        });
        expect(records.get(LIBRARY, 'manifest')).toMatchObject({
            futureSetting: 'kept',
        });
        // The published one's chapter is rebuilt without the category.
        expect(chapter('1CO.13').entries[0].categoryIds).toEqual([]);
        expect(
            (
                await callTool('updateContentLibrary', {
                    branding: 'c_lib',
                    addCategories: [{ name: 'music' }],
                })
            ).error
        ).toContain('already a category');
    });
});

describe('adding links', () => {
    it('adds links directly, reading previews and the passages they name', async () => {
        const result = await callTool('addContentFromLinks', {
            branding: 'c_lib',
            links: [
                { url: 'https://grace.example/sermons/born-again' },
                {
                    url: 'https://example.org/psalm',
                    title: 'The Shepherd',
                    description: 'A study.',
                    passages: ['Psalm 23'],
                    categories: ['Worship'],
                },
                {
                    url: 'https://example.org/nothing',
                    title: 'Untitled',
                    description: '',
                },
                { url: 'https://example.org/psalm/' },
                { url: 'mailto:someone@example.org' },
            ],
            categories: ['Sermons'],
            publish: true,
        });
        expect(result).toMatchObject({
            added: 3,
            published: 2,
            duplicatesInRequest: 1,
            invalidLinks: ['mailto:someone@example.org'],
        });
        const byTitle = Object.fromEntries(
            result.items.map((i: any) => [i.title, i])
        );
        expect(byTitle['Born Again — John 3:1-21']).toMatchObject({
            status: 'published',
            categories: ['Sermons'],
            author: 'Pastor Sam',
        });
        expect(byTitle['The Shepherd']).toMatchObject({
            categories: ['Worship'],
            passages: ['Psalm 23'],
        });
        expect(byTitle.Untitled.status).toBe('needs_review');
        expect(result.needPassages).toEqual([byTitle.Untitled.id]);
        expect(chapter('PSA.23').entries).toHaveLength(1);

        const again = await callTool('addContentFromLinks', {
            branding: 'c_lib',
            links: [{ url: 'https://example.org/psalm' }],
        });
        expect(again).toEqual({ added: 0, alreadyInLibrary: 1 });
    });

    it('limits direct adds without the import service', async () => {
        const links = Array.from({ length: 26 }, (_, i) => ({
            url: `https://example.org/${i}`,
        }));
        const result = await callTool('addContentFromLinks', {
            branding: 'c_lib',
            links,
        });
        expect(result.error).toMatch(/links|25/);
    });
});

describe('with the import service', () => {
    let importer: FakeImportService;

    beforeEach(async () => {
        importer = new FakeImportService(records);
        await connect({
            fetch: importer.fetch,
            contentImportUrl: importer.url,
        });
    });

    it('imports many links in the background', async () => {
        const links = Array.from({ length: 30 }, (_, i) => ({
            url: `https://example.org/${i}`,
            ...(i === 0
                ? { passages: ['John 1'], categories: ['Sermons'] }
                : {}),
        }));
        const result = await callTool('addContentFromLinks', {
            branding: 'c_lib',
            links,
            author: 'Grace',
        });
        expect(result).toMatchObject({
            queued: 30,
            importStarted: { status: 'running', active: true, total: 30 },
        });
        expect(importer.jobs[0]!.items[0]).toEqual({
            url: 'https://example.org/0',
            author: 'Grace',
            categoryIds: ['cat_sermons'],
            references: [
                { book: 'JHN', chapter: 1, source: 'owner', confidence: 1 },
            ],
        });

        expect(
            await callTool('getContentImportStatus', { branding: 'c_lib' })
        ).toMatchObject({ importRunning: true, import: { waiting: 30 } });
        expect(
            (
                await callTool('addContentFromLinks', {
                    branding: 'c_lib',
                    links: [{ url: 'https://example.org/more' }],
                    inBackground: true,
                })
            ).error
        ).toContain('already has an import running');
        expect(
            await callTool('cancelContentImport', { branding: 'c_lib' })
        ).toMatchObject({ cancelled: true, import: { status: 'cancelled' } });
        expect(
            await callTool('getContentImportStatus', { branding: 'c_lib' })
        ).toMatchObject({ importRunning: false });
    });

    it('publishes through the import service', async () => {
        await callTool('addContent', {
            branding: 'c_lib',
            url: 'https://example.org/a',
            title: 'A',
            description: '',
            passages: ['Mark 1'],
            publish: true,
        });
        expect(importer.publishCalls).toEqual([
            { contentRecordName: LIBRARY, keys: ['MRK.1'] },
        ]);
        expect(chapter('MRK.1').entries).toHaveLength(1);
    });

    it('previews and imports a playlist, reading passages from titles', async () => {
        importer.playlists.set('PLmark0000001', {
            id: 'PLmark0000001',
            title: 'The Gospel of Mark',
            description: '',
            channelTitle: 'Grace Church',
            capped: false,
            videos: [
                {
                    videoId: 'v1',
                    url: 'https://www.youtube.com/watch?v=v1',
                    title: 'Chapter 1',
                    description: 'The beginning.',
                    position: 0,
                    thumbnail: 'https://i.ytimg.com/v1.jpg',
                    channelTitle: 'Grace Church',
                },
                {
                    videoId: 'v2',
                    url: 'https://www.youtube.com/watch?v=v2',
                    title: 'Mark 2:1-12 | The paralytic',
                    description: '',
                    position: 1,
                    channelTitle: 'Grace Church',
                },
                {
                    videoId: 'v3',
                    url: 'https://www.youtube.com/watch?v=v3',
                    title: 'Q&A night',
                    description: '',
                    position: 2,
                    channelTitle: 'Grace Church',
                },
            ],
        });
        const link = 'https://www.youtube.com/playlist?list=PLmark0000001';
        const preview = await callTool('importYouTubePlaylist', {
            branding: 'c_lib',
            playlist: link,
            preview: true,
        });
        expect(preview).toMatchObject({
            playlist: { title: 'The Gospel of Mark', videos: 3 },
            withPassages: 2,
            withoutPassages: 1,
            videos: [
                { videoId: 'v1', passages: ['Mark 1'] },
                { videoId: 'v2', passages: ['Mark 2:1-12'] },
                { videoId: 'v3', passages: [] },
            ],
        });
        expect(records.records.get(LIBRARY)!.size).toBe(1);

        const imported = await callTool('importYouTubePlaylist', {
            branding: 'c_lib',
            playlist: link,
            passages: { v3: ['Mark 16'] },
            categories: ['Sermons'],
            publish: true,
        });
        expect(imported).toMatchObject({
            added: 3,
            published: 3,
            needPassages: [],
            publishedPassages: ['Mark 1', 'Mark 2:1-12', 'Mark 16'],
        });
        expect(chapter('MRK.1').entries[0]).toMatchObject({
            title: 'Chapter 1',
            author: 'Grace Church',
            image: 'https://i.ytimg.com/v1.jpg',
            mediaKind: 'embed',
            categoryIds: ['cat_sermons'],
        });
        const items = (await callTool('listContent', { branding: 'c_lib' }))
            .items;
        const full = await callTool('getContentItem', {
            branding: 'c_lib',
            itemId: items[0].id,
        });
        expect(full.origin).toEqual({
            kind: 'playlist',
            playlistId: 'PLmark0000001',
        });

        expect(
            await callTool('importYouTubePlaylist', {
                branding: 'c_lib',
                playlist: link,
            })
        ).toMatchObject({ added: 0, alreadyInLibrary: 3 });
    });

    it('explains a playlist it can’t find', async () => {
        expect(
            (
                await callTool('importYouTubePlaylist', {
                    branding: 'c_lib',
                    playlist: 'PLmissing00001',
                })
            ).error
        ).toContain("doesn't exist");
        expect(
            (
                await callTool('importYouTubePlaylist', {
                    branding: 'c_lib',
                    playlist: 'https://example.org',
                })
            ).error
        ).toContain('isn’t a link to a YouTube playlist');
    });
});

describe('reading playlists with a YouTube key', () => {
    it('reads the playlist from the YouTube Data API', async () => {
        const requested: string[] = [];
        const youtube: typeof fetch = async (input, init) => {
            const url = new URL(String(input));
            if (url.hostname !== 'www.googleapis.com') {
                return records.fetch(input, init);
            }
            requested.push(url.pathname + url.search);
            expect(url.searchParams.get('key')).toBe('yt-key');
            if (url.pathname.endsWith('/playlists')) {
                return Response.json({
                    items: [
                        { snippet: { title: 'Romans', channelTitle: 'Grace' } },
                    ],
                });
            }
            const page = url.searchParams.get('pageToken');
            return Response.json(
                page
                    ? {
                          items: [
                              {
                                  snippet: {
                                      title: 'Chapter 2',
                                      position: 1,
                                      videoOwnerChannelTitle: 'Grace',
                                      resourceId: { videoId: 'r2' },
                                  },
                                  status: { privacyStatus: 'public' },
                              },
                          ],
                      }
                    : {
                          nextPageToken: 'next',
                          items: [
                              {
                                  snippet: {
                                      title: 'Chapter 1',
                                      position: 0,
                                      videoOwnerChannelTitle: 'Grace',
                                      resourceId: { videoId: 'r1' },
                                      thumbnails: {
                                          high: {
                                              url: 'https://i.ytimg.com/r1.jpg',
                                          },
                                      },
                                  },
                              },
                              {
                                  snippet: {
                                      title: 'Private video',
                                      resourceId: { videoId: 'gone' },
                                  },
                                  status: { privacyStatus: 'private' },
                              },
                          ],
                      }
            );
        };
        await connect({ fetch: youtube, youtubeApiKey: 'yt-key' });
        const preview = await callTool('importYouTubePlaylist', {
            branding: 'c_lib',
            playlist: 'PLromans00001',
            preview: true,
        });
        expect(preview.videos).toEqual([
            { videoId: 'r1', title: 'Chapter 1', passages: ['Romans 1'] },
            { videoId: 'r2', title: 'Chapter 2', passages: ['Romans 2'] },
        ]);
        expect(requested).toHaveLength(3);
    });

    it('says when playlists can’t be read', async () => {
        expect(
            (
                await callTool('importYouTubePlaylist', {
                    branding: 'c_lib',
                    playlist: 'PLromans00001',
                })
            ).error
        ).toContain('isn’t set up on this server');
    });
});

it('sends Seed Bible’s origin with every call', async () => {
    await connect({ seedBibleOrigin: 'https://elsewhere.example' });
    expect(
        (await callTool('listContent', { branding: 'c_lib' })).error
    ).toContain('invalid_origin');
});
