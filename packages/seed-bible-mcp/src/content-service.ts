// Reads and changes a Custom Branding's content library on Seed Bible's
// records server, the way the Seed Bible app does.
import type { LocatedCustomization } from './branding.js';
import {
    SeedBibleError,
    fail,
    unwrap,
    type BrandingService,
} from './branding-service.js';
import {
    ContentImportClient,
    fetchYouTubePlaylist,
    type ImportProgress,
    type PlaylistLookup,
} from './content-import.js';
import {
    CONTENT_ITEM_MARKER,
    CONTENT_LIBRARY_MARKER,
    CONTENT_MANIFEST_ADDRESS,
    CONTENT_RECORD_PREFIX,
    ContentLibraryError,
    affectedChapterKeys,
    contentItemAddress,
    contentItemSchema,
    contentLibraryManifestSchema,
    publishChapters,
    readChapterIndex,
    type ContentChapterIndex,
    type ContentItem,
    type ContentLibraryManifest,
    type ContentRecordStore,
} from './content-library.js';
import { DEAD_SESSION_ERROR_CODES } from './seed-bible-records.js';

/** An open library: its branding, record and manifest. */
export interface OpenLibrary {
    located: LocatedCustomization;
    recordName: string;
    manifest: ContentLibraryManifest;
}

export interface LinkPreview {
    title?: string;
    description?: string;
    image?: string;
    author?: string;
}

export interface ContentServiceOptions {
    brandings: BrandingService;
    /** Seed Bible's content import service, when this server has one. */
    importClient?: ContentImportClient;
    /** A YouTube Data API key, for reading playlists without the import service. */
    youtubeApiKey?: string;
    fetchImpl?: typeof fetch;
}

/** Items saved at once by a change to many of them. */
const PARALLEL_ITEM_WRITES = 6;

async function inParallel<T, R>(
    values: readonly T[],
    limit: number,
    run: (value: T) => Promise<R>
): Promise<R[]> {
    const results: R[] = new Array(values.length);
    let next = 0;
    const lane = async () => {
        while (next < values.length) {
            const index = next++;
            results[index] = await run(values[index]!);
        }
    };
    await Promise.all(
        Array.from({ length: Math.min(limit, values.length) }, lane)
    );
    return results;
}

function cleanText(value: string | undefined, max: number): string | undefined {
    const trimmed = value?.trim();
    return trimmed ? trimmed.slice(0, max) : undefined;
}

export class ContentService {
    readonly brandings: BrandingService;
    readonly importClient: ContentImportClient | undefined;
    private readonly youtubeApiKey: string | undefined;
    private readonly fetchImpl: typeof fetch | undefined;

    constructor(options: ContentServiceOptions) {
        this.brandings = options.brandings;
        this.importClient = options.importClient;
        this.youtubeApiKey = options.youtubeApiKey;
        this.fetchImpl = options.fetchImpl;
    }

    private get client() {
        return this.brandings.client;
    }

    now(): number {
        return this.brandings.timestamp();
    }

    newId(prefix: string): string {
        return this.brandings.generateId(prefix);
    }

    /** CasualOS errors become errors people can act on. */
    private failed(error: unknown, doing: string): never {
        if (error instanceof ContentLibraryError) {
            if (DEAD_SESSION_ERROR_CODES.has(error.code)) {
                fail(
                    { errorCode: error.code, errorMessage: error.message },
                    doing
                );
            }
            throw new SeedBibleError(error.code, error.message);
        }
        throw error;
    }

    /** The data calls publishing makes, through this account's client. */
    get store(): ContentRecordStore {
        const client = this.client;
        return {
            getData: (record, address) => client.getData(record, address),
            recordData: (record, address, data, marker) =>
                client.recordData(record, address, data, [marker]),
            eraseData: (record, address) => client.eraseData(record, address),
            listByMarker: async (record, marker) => {
                const result = await client.listAllDataByMarker(record, marker);
                if (!result.success) {
                    throw new ContentLibraryError(
                        result.errorCode,
                        `The content library couldn't be read: ${result.errorMessage}`
                    );
                }
                return result.items;
            },
        };
    }

    /** The branding's library, or an error saying to create one. */
    async open(brandingRef: string): Promise<OpenLibrary> {
        const located = await this.brandings.get(brandingRef);
        const recordName = located.customization.contentRecordName;
        if (!recordName) {
            throw new SeedBibleError(
                'no_library',
                `"${located.customization.name}" has no content library yet. Create one with createContentLibrary().`
            );
        }
        const result = await this.client.getData(
            recordName,
            CONTENT_MANIFEST_ADDRESS
        );
        if (!result.success) {
            if (result.errorCode === 'data_not_found') {
                throw new SeedBibleError(
                    'library_not_found',
                    `"${located.customization.name}"'s content library couldn't be found; it may have been deleted. Open the branding in Seed Bible to check it.`
                );
            }
            fail(result, 'open the content library');
        }
        const parsed = contentLibraryManifestSchema.safeParse(result.data);
        if (!parsed.success) {
            throw new SeedBibleError(
                'invalid_library',
                'This content library is saved in a form this server doesn’t understand. Open it in Seed Bible instead.'
            );
        }
        return { located, recordName, manifest: parsed.data };
    }

    async create(
        brandingRef: string,
        options: {
            name?: string;
            defaultAuthor?: string;
            categories?: string[];
        }
    ): Promise<OpenLibrary> {
        const located = await this.brandings.get(brandingRef);
        const { customization } = located;
        if (customization.contentRecordName) {
            throw new SeedBibleError(
                'library_exists',
                `"${customization.name}" already has a content library.`
            );
        }
        if (located.role === 'member') {
            throw new SeedBibleError(
                'not_authorized',
                `Only an admin of "${customization.name}"'s team can create its content library.`
            );
        }
        const recordName = `${CONTENT_RECORD_PREFIX}${this.brandings.uuid()}`;
        // A shared branding's library belongs to its studio too.
        unwrap(
            await this.client.createRecord(
                recordName,
                located.recordName === this.brandings.userId
                    ? { ownerId: this.brandings.userId }
                    : { studioId: located.recordName }
            ),
            'create the content library'
        );
        const now = this.now();
        const seen = new Set<string>();
        const manifest: ContentLibraryManifest = {
            schemaVersion: 1,
            name: (options.name?.trim() || customization.name).slice(0, 200),
            customizationLocator: `${located.recordName}.${customization.id}`,
            ...(options.defaultAuthor?.trim()
                ? { defaultAuthor: options.defaultAuthor.trim().slice(0, 200) }
                : {}),
            categories: (options.categories ?? [])
                .map((name) => name.trim().slice(0, 100))
                .filter((name) => {
                    const key = name.toLowerCase();
                    if (!name || seen.has(key)) return false;
                    seen.add(key);
                    return true;
                })
                .map((name) => ({ id: this.newId('cat'), name })),
            updatedAt: now,
        };
        await this.writeManifest(recordName, manifest);
        const updated = await this.brandings.update(
            customization.id,
            (current) => ({ ...current, contentRecordName: recordName })
        );
        return { located: updated, recordName, manifest };
    }

    async writeManifest(
        recordName: string,
        manifest: ContentLibraryManifest
    ): Promise<void> {
        unwrap(
            await this.client.recordData(
                recordName,
                CONTENT_MANIFEST_ADDRESS,
                manifest,
                [CONTENT_LIBRARY_MARKER]
            ),
            'save the content library'
        );
    }

    /** Every item in the library that parses. */
    async loadItems(recordName: string): Promise<ContentItem[]> {
        const result = await this.client.listAllDataByMarker(
            recordName,
            CONTENT_ITEM_MARKER
        );
        if (!result.success) fail(result, 'read the content library');
        const items: ContentItem[] = [];
        for (const entry of result.items) {
            const parsed = contentItemSchema.safeParse(entry.data);
            if (parsed.success) items.push(parsed.data);
        }
        return items.sort((a, b) => b.createdAt - a.createdAt);
    }

    async chapterIndex(recordName: string): Promise<ContentChapterIndex> {
        try {
            return await readChapterIndex(this.store, recordName);
        } catch (error) {
            this.failed(error, 'read the content library');
        }
    }

    async writeItems(
        recordName: string,
        items: readonly ContentItem[]
    ): Promise<void> {
        await inParallel(items, PARALLEL_ITEM_WRITES, async (item) => {
            const parsed = contentItemSchema.safeParse(item);
            if (!parsed.success) {
                throw new SeedBibleError(
                    'invalid_item',
                    `The item "${item.title || item.url}" isn't valid: ${parsed.error.issues
                        .map((i) => `${i.path.join('.')}: ${i.message}`)
                        .join('; ')}`
                );
            }
            unwrap(
                await this.client.recordData(
                    recordName,
                    contentItemAddress(item.id),
                    parsed.data,
                    [CONTENT_ITEM_MARKER]
                ),
                `save "${item.title || item.url}"`
            );
        });
    }

    async eraseItem(recordName: string, itemId: string): Promise<void> {
        const erased = await this.client.eraseData(
            recordName,
            contentItemAddress(itemId)
        );
        if (!erased.success && erased.errorCode !== 'data_not_found') {
            fail(erased, 'delete the item');
        }
    }

    /**
     * Rebuilds the chapters readers see. `items` is every item in the
     * library as it is now; `changes` the items before and after this edit.
     */
    async publish(
        library: OpenLibrary,
        options: {
            items: readonly ContentItem[];
            changes?: readonly [
                ContentItem | undefined,
                ContentItem | undefined,
            ][];
            full?: boolean;
        }
    ): Promise<ContentChapterIndex | null> {
        const keys = new Set<string>();
        for (const [before, after] of options.changes ?? []) {
            for (const key of affectedChapterKeys(before, after)) keys.add(key);
        }
        if (!options.full && keys.size === 0) return null;
        try {
            if (this.importClient) {
                // The service is the library's single writer when it's set up.
                return await this.importClient.publish(library.recordName, {
                    ...(options.full ? { full: true } : { keys: [...keys] }),
                });
            }
            return await publishChapters(this.store, library.recordName, {
                items: options.items,
                keys,
                full: options.full,
                defaultAuthor: library.manifest.defaultAuthor,
                now: this.now(),
            });
        } catch (error) {
            this.failed(error, 'publish the content library');
        }
    }

    /** Fills in the library's default author on a published item without one. */
    withDefaultAuthor(library: OpenLibrary, item: ContentItem): ContentItem {
        const fallback = library.manifest.defaultAuthor?.trim();
        return item.status === 'published' && !item.author?.trim() && fallback
            ? { ...item, author: fallback }
            : item;
    }

    /** The page's title, description, image and author, as Seed Bible previews links. */
    async linkPreview(url: string): Promise<LinkPreview | null> {
        const result = await this.client.getLinkPreview(url);
        if (!result.success) return null;
        const image = result.imageUrl?.trim();
        const preview: LinkPreview = {
            title: cleanText(result.title, 300),
            description: cleanText(result.description, 2000),
            image: image && /^https:\/\//i.test(image) ? image : undefined,
            author: cleanText(
                result.meta?.author_name ?? result.meta?.author,
                200
            ),
        };
        return Object.values(preview).some(Boolean) ? preview : null;
    }

    get canReadPlaylists(): boolean {
        return !!this.importClient || !!this.youtubeApiKey;
    }

    async getPlaylist(playlistId: string): Promise<PlaylistLookup> {
        try {
            if (this.importClient) {
                return await this.importClient.getPlaylist(playlistId);
            }
            if (this.youtubeApiKey) {
                return await fetchYouTubePlaylist(
                    playlistId,
                    this.youtubeApiKey,
                    this.fetchImpl
                );
            }
        } catch (error) {
            this.failed(error, 'read the playlist');
        }
        throw new SeedBibleError(
            'playlist_unavailable',
            'Importing YouTube playlists isn’t set up on this server (it needs CONTENT_IMPORT_URL or YOUTUBE_API_KEY). Add the videos with addContentFromLinks() instead.'
        );
    }

    async activeImport(recordName: string): Promise<ImportProgress | null> {
        if (!this.importClient) return null;
        try {
            return await this.importClient.findActiveImport(recordName);
        } catch (error) {
            this.failed(error, 'check the import');
        }
    }

    async startImport(
        recordName: string,
        items: Parameters<ContentImportClient['startImport']>[1]
    ): Promise<ImportProgress> {
        if (!this.importClient) {
            throw new SeedBibleError(
                'import_unavailable',
                'Importing in the background isn’t set up on this server.'
            );
        }
        try {
            return await this.importClient.startImport(recordName, items);
        } catch (error) {
            if (
                error instanceof ContentLibraryError &&
                error.code === 'import_running'
            ) {
                throw new SeedBibleError(
                    error.code,
                    'This library already has an import running. Check it with getContentImportStatus(), and wait for it to finish or cancel it.'
                );
            }
            this.failed(error, 'start the import');
        }
    }

    async cancelImport(id: string): Promise<ImportProgress> {
        try {
            return await this.importClient!.cancelImport(id);
        } catch (error) {
            this.failed(error, 'cancel the import');
        }
    }
}
