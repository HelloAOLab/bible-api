// A Custom Branding's content library: links (sermons, videos, articles)
// tied to Bible passages, which readers find beside those chapters in Seed
// Bible. The format is Seed Bible's own (docs/custom-content-database.md in
// the seed-bible repo); the schemas and the chapter rebuild below are ported
// from the app's customContent/ code so both write exactly the same records.
//
// A library is a record of its own, named in the branding's
// `contentRecordName`:
// - `manifest`: name, categories and settings (public)
// - `chapters`: published item count per chapter (public)
// - `item.{id}`: each item, with its review state (private)
// - `ch.{BOOK}.{chapter}[.pN]`: what readers see for a chapter (public)

import { z } from 'zod';
import {
    getBookChapterCount,
    getChapterVerseCount,
    type Passage,
} from './scripture.js';
import { BOOK_CHAPTER_VERSE_COUNTS } from './verse-counts.js';

export const CONTENT_MANIFEST_ADDRESS = 'manifest';
export const CONTENT_CHAPTER_INDEX_ADDRESS = 'chapters';
export const CONTENT_LIBRARY_MARKER = 'publicRead:seedBibleContentLibrary';
export const CONTENT_IMPORT_STATUS_ADDRESS = 'importStatus';
export const CONTENT_IMPORT_ACCESS_ADDRESS = 'importAccess';
export const CONTENT_ITEM_MARKER = 'seedBibleContentItem';
export const CONTENT_CHAPTER_MARKER = 'publicRead:seedBibleContentChapter';
export const CONTENT_RECORD_PREFIX = 'seedbible-content-';

export function contentItemAddress(itemId: string): string {
    return `item.${itemId}`;
}

/** `"JHN.3"`: how chapters are keyed in the index and chapter addresses. */
export function contentChapterKey(book: string, chapter: number): string {
    return `${book}.${chapter}`;
}

/** Page 1 of a chapter is `ch.JHN.3`, page 2 `ch.JHN.3.p2`. */
export function contentChapterAddress(
    book: string,
    chapter: number,
    page = 1
): string {
    const address = `ch.${contentChapterKey(book, chapter)}`;
    return page > 1 ? `${address}.p${page}` : address;
}

export function parseContentChapterAddress(
    address: string
): { key: string; page: number } | null {
    const match = /^ch\.(.+?)(?:\.p(\d+))?$/.exec(address);
    if (!match || !parseContentChapterKey(match[1]!)) return null;
    const page = match[2] ? Number(match[2]) : 1;
    return page >= 1 ? { key: match[1]!, page } : null;
}

export function parseContentChapterKey(
    key: string
): { book: string; chapter: number } | null {
    const dot = key.lastIndexOf('.');
    const chapter = Number(key.slice(dot + 1));
    if (dot <= 0 || !Number.isInteger(chapter) || chapter < 1) return null;
    return { book: key.slice(0, dot), chapter };
}

export const MAX_CONTENT_TITLE_LENGTH = 300;
export const MAX_CONTENT_DESCRIPTION_LENGTH = 2000;
export const MAX_CONTENT_URL_LENGTH = 2048;
export const MAX_AUTHOR_LENGTH = 200;
export const MAX_CATEGORY_NAME_LENGTH = 100;

export const contentCategorySchema = z
    .object({
        id: z.string().min(1),
        name: z.string().min(1).max(MAX_CATEGORY_NAME_LENGTH),
        description: z.string().max(500).optional(),
        hiddenByDefault: z.boolean().optional(),
        priority: z.number().optional(),
    })
    .passthrough();

export type ContentCategory = z.infer<typeof contentCategorySchema>;

// Unknown fields are kept, so settings the app adds later survive an edit here.
export const contentLibraryManifestSchema = z
    .object({
        schemaVersion: z.literal(1),
        name: z.string().min(1).max(200),
        customizationLocator: z.string().min(1),
        defaultAuthor: z.string().max(MAX_AUTHOR_LENGTH).optional(),
        categories: z.array(contentCategorySchema),
        classifierProviderId: z.string().min(1).max(200).optional(),
        autoPublish: z.boolean().optional(),
        siteSources: z.array(z.unknown()).max(20).optional(),
        updatedAt: z.number(),
    })
    .passthrough();

export type ContentLibraryManifest = z.infer<
    typeof contentLibraryManifestSchema
>;

export const contentChapterIndexSchema = z.object({
    schemaVersion: z.literal(1),
    chapters: z.record(z.string(), z.number().int().nonnegative()),
    pages: z.record(z.string(), z.number().int().min(2)).optional(),
    updatedAt: z.number(),
});

export type ContentChapterIndex = z.infer<typeof contentChapterIndexSchema>;

export const CONTENT_REFERENCE_SOURCES = ['explicit', 'ai', 'owner'] as const;

export const contentReferenceSchema = z.object({
    book: z.string().min(1),
    chapter: z.number().int().positive(),
    endChapter: z.number().int().positive().optional(),
    verse: z.number().int().positive().optional(),
    endVerse: z.number().int().positive().optional(),
    /** Owner-entered references are never replaced by a later re-classify. */
    source: z.enum(CONTENT_REFERENCE_SOURCES),
    confidence: z.number().min(0).max(1),
});

export type ContentReference = z.infer<typeof contentReferenceSchema>;

export const CONTENT_ITEM_STATUSES = [
    'draft',
    'pending',
    'needs_review',
    'published',
    'failed',
] as const;

export type ContentItemStatus = (typeof CONTENT_ITEM_STATUSES)[number];

export const contentItemOriginSchema = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('links') }),
    z.object({ kind: z.literal('playlist'), playlistId: z.string() }),
    z.object({
        kind: z.literal('site'),
        sourceId: z.string(),
        crawlId: z.string(),
        capturedAt: z.string(),
    }),
]);

export const contentItemSchema = z
    .object({
        id: z.string().min(1),
        url: z.string().min(1).max(MAX_CONTENT_URL_LENGTH),
        status: z.enum(CONTENT_ITEM_STATUSES),
        title: z.string().max(MAX_CONTENT_TITLE_LENGTH),
        description: z.string().max(MAX_CONTENT_DESCRIPTION_LENGTH),
        image: z.string().max(MAX_CONTENT_URL_LENGTH).optional(),
        author: z.string().max(MAX_AUTHOR_LENGTH).optional(),
        /** The first is the primary category: it decides the item's section. */
        categoryIds: z.array(z.string()),
        references: z.array(contentReferenceSchema),
        mediaUrl: z.string().max(MAX_CONTENT_URL_LENGTH).optional(),
        playInline: z.boolean().optional(),
        origin: contentItemOriginSchema.optional(),
        error: z.string().optional(),
        classification: z
            .object({
                status: z.enum(['done', 'failed']),
                providerId: z.string().optional(),
                suggestedCategories: z
                    .array(z.string().max(100))
                    .max(10)
                    .optional(),
                error: z.string().max(500).optional(),
                at: z.number(),
            })
            .optional(),
        createdAt: z.number(),
        updatedAt: z.number(),
    })
    .passthrough();

export type ContentItem = z.infer<typeof contentItemSchema>;

export type ContentMediaKind = 'embed' | 'video' | 'link';

export interface ContentChapterEntry {
    itemId: string;
    url: string;
    mediaUrl?: string;
    mediaKind: ContentMediaKind;
    playInline?: boolean;
    title: string;
    description: string;
    image?: string;
    author?: string;
    categoryIds: string[];
    verses: number[];
    reference: {
        book: string;
        chapter: number;
        verse?: number;
        endVerse?: number;
    };
}

export interface ContentChapterRecord {
    schemaVersion: 1;
    book: string;
    chapter: number;
    updatedAt: number;
    entries: ContentChapterEntry[];
}

export function toReference(
    passage: Passage,
    source: ContentReference['source'],
    confidence = 1
): ContentReference {
    return {
        book: passage.book,
        chapter: passage.chapter,
        ...(passage.endChapter !== undefined
            ? { endChapter: passage.endChapter }
            : {}),
        ...(passage.verse !== undefined ? { verse: passage.verse } : {}),
        ...(passage.endVerse !== undefined
            ? { endVerse: passage.endVerse }
            : {}),
        source,
        confidence,
    };
}

// --- Links ---

const TRACKING_PARAMS = new Set(['fbclid', 'gclid', 'mc_cid', 'mc_eid', 'si']);
const YOUTUBE_HOSTS = new Set([
    'youtube.com',
    'm.youtube.com',
    'music.youtube.com',
]);

function youTubeVideoId(url: URL, host: string): string | null {
    if (host === 'youtu.be') {
        return url.pathname.slice(1).split('/')[0] || null;
    }
    if (!YOUTUBE_HOSTS.has(host)) return null;
    if (url.pathname === '/watch') return url.searchParams.get('v');
    const match = url.pathname.match(/^\/(?:shorts|embed|live)\/([\w-]+)/);
    return match?.[1] ?? null;
}

/**
 * A key that's the same for two links to the same page, used to skip a
 * link already in the library: ignores the scheme, `www.`, a trailing
 * slash, the fragment and tracking parameters, and gives every form of a
 * YouTube video link one key. Null for anything that isn't http(s).
 */
export function normalizeContentUrl(raw: string): string | null {
    let url: URL;
    try {
        url = new URL(raw.trim());
    } catch {
        return null;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    const videoId = youTubeVideoId(url, host);
    if (videoId) return `youtube:${videoId}`;
    for (const name of [...url.searchParams.keys()]) {
        if (name.startsWith('utm_') || TRACKING_PARAMS.has(name)) {
            url.searchParams.delete(name);
        }
    }
    const path =
        url.pathname.length > 1 ? url.pathname.replace(/\/+$/, '') : '';
    const search = url.searchParams.toString();
    return `${host}${url.port ? `:${url.port}` : ''}${path}${search ? `?${search}` : ''}`;
}

const VIDEO_FILE_EXTENSIONS = ['.mp4', '.m4v', '.webm', '.ogv', '.ogg', '.mov'];

/** How readers are shown a link: a site's video player, a video file, or a page. */
export function linkMediaKind(rawUrl: string): ContentMediaKind {
    let url: URL;
    try {
        url = new URL(rawUrl);
    } catch {
        return 'link';
    }
    const host = url.hostname.replace(/^www\./, '').toLowerCase();
    const videoId =
        youTubeVideoId(url, host) ??
        (YOUTUBE_HOSTS.has(host)
            ? (url.pathname.match(/^\/v\/([^/]+)/)?.[1] ?? null)
            : null);
    if (videoId && /^[\w-]+$/.test(videoId)) return 'embed';
    if (host === 'vimeo.com') {
        const [id] = url.pathname.split('/').filter(Boolean);
        if (id && /^\d+$/.test(id)) return 'embed';
    }
    if (host === 'player.vimeo.com') return 'embed';
    const path = url.pathname.toLowerCase();
    if (VIDEO_FILE_EXTENSIONS.some((ext) => path.endsWith(ext))) {
        return 'video';
    }
    return 'link';
}

// --- Chapters ---

export const CHAPTER_ENTRY_DESCRIPTION_LENGTH = 300;
/** Most bytes one chapter page may take; CasualOS refuses big entries. */
export const CHAPTER_PAGE_BYTES = 200_000;

interface ChapterSlice {
    book: string;
    chapter: number;
    verses: number[];
}

function range(from: number, to: number): number[] {
    const verses: number[] = [];
    for (let verse = from; verse <= to; verse++) verses.push(verse);
    return verses;
}

/**
 * The chapters a reference touches. A range across chapters (Acts
 * 1:13–2:4) covers the rest of its first chapter, every chapter between,
 * and the start of its last one.
 */
export function sliceReferenceByChapter(
    reference: Pick<
        ContentReference,
        'book' | 'chapter' | 'endChapter' | 'verse' | 'endVerse'
    >
): ChapterSlice[] {
    const { book, chapter, verse, endVerse } = reference;
    const lastChapterInBook = getBookChapterCount(book);
    let endChapter = Math.max(reference.endChapter ?? chapter, chapter);
    if (lastChapterInBook !== undefined) {
        endChapter = Math.min(endChapter, lastChapterInBook);
    }
    if (endChapter === chapter) {
        if (verse === undefined) return [{ book, chapter, verses: [] }];
        return [
            {
                book,
                chapter,
                verses: range(verse, Math.max(endVerse ?? verse, verse)),
            },
        ];
    }
    const slices: ChapterSlice[] = [];
    for (let current = chapter; current <= endChapter; current++) {
        let verses: number[] = [];
        if (current === chapter && verse !== undefined) {
            const lastVerse = getChapterVerseCount(book, current);
            verses = lastVerse === undefined ? [] : range(verse, lastVerse);
        } else if (current === endChapter && endVerse !== undefined) {
            verses = range(1, endVerse);
        }
        slices.push({ book, chapter: current, verses });
    }
    return slices;
}

function mergeVerses(a: number[], b: number[]): number[] {
    if (a.length === 0 || b.length === 0) return [];
    return [...new Set([...a, ...b])].sort((x, y) => x - y);
}

/** Every chapter a published item appears on, keyed like `"JHN.3"`. */
export function publishedChapterKeys(
    item: ContentItem | undefined
): Set<string> {
    const keys = new Set<string>();
    if (!item || item.status !== 'published') return keys;
    for (const reference of item.references) {
        for (const slice of sliceReferenceByChapter(reference)) {
            keys.add(contentChapterKey(slice.book, slice.chapter));
        }
    }
    return keys;
}

/** The chapters to rebuild after an item changes: where it was and where it is. */
export function affectedChapterKeys(
    before: ContentItem | undefined,
    after: ContentItem | undefined
): Set<string> {
    return new Set([
        ...publishedChapterKeys(before),
        ...publishedChapterKeys(after),
    ]);
}

function itemsByChapter(
    items: readonly ContentItem[]
): Map<string, ContentItem[]> {
    const groups = new Map<string, ContentItem[]>();
    for (const item of items) {
        for (const key of publishedChapterKeys(item)) {
            const group = groups.get(key);
            if (group) group.push(item);
            else groups.set(key, [item]);
        }
    }
    return groups;
}

function trimDescription(description: string): string {
    const trimmed = description.trim();
    if (trimmed.length <= CHAPTER_ENTRY_DESCRIPTION_LENGTH) return trimmed;
    return `${trimmed.slice(0, CHAPTER_ENTRY_DESCRIPTION_LENGTH - 1).trimEnd()}…`;
}

function versesInChapter(
    item: ContentItem,
    book: string,
    chapter: number
): number[] | null {
    let verses: number[] | null = null;
    for (const reference of item.references) {
        for (const slice of sliceReferenceByChapter(reference)) {
            if (slice.book === book && slice.chapter === chapter) {
                verses =
                    verses === null
                        ? slice.verses
                        : mergeVerses(verses, slice.verses);
            }
        }
    }
    return verses;
}

/**
 * The record readers see for one chapter, from every published item on
 * it. Null when nothing is published there, so the record is erased.
 */
export function buildChapterRecord(
    items: readonly ContentItem[],
    book: string,
    chapter: number,
    now: number,
    defaultAuthor?: string
): ContentChapterRecord | null {
    const entries: ContentChapterEntry[] = [];
    for (const item of items) {
        if (item.status !== 'published') continue;
        const verses = versesInChapter(item, book, chapter);
        if (verses === null) continue;
        const author = item.author?.trim() || defaultAuthor?.trim();
        entries.push({
            itemId: item.id,
            url: item.url,
            ...(item.mediaUrl ? { mediaUrl: item.mediaUrl } : {}),
            mediaKind: linkMediaKind(item.mediaUrl ?? item.url),
            ...(item.playInline === false ? { playInline: false } : {}),
            title: item.title,
            description: trimDescription(item.description),
            ...(item.image ? { image: item.image } : {}),
            ...(author ? { author } : {}),
            categoryIds: item.categoryIds,
            verses,
            reference:
                verses.length === 0
                    ? { book, chapter }
                    : verses.length === 1
                      ? { book, chapter, verse: verses[0]! }
                      : {
                            book,
                            chapter,
                            verse: verses[0]!,
                            endVerse: verses[verses.length - 1]!,
                        },
        });
    }
    if (entries.length === 0) return null;
    // Whole-chapter items first, then by where in the chapter they start.
    entries.sort(
        (a, b) =>
            (a.verses[0] ?? 0) - (b.verses[0] ?? 0) ||
            a.title.localeCompare(b.title)
    );
    return { schemaVersion: 1, book, chapter, updatedAt: now, entries };
}

const encoder = new TextEncoder();
function byteLength(value: unknown): number {
    return encoder.encode(JSON.stringify(value)).length;
}

/** Splits a chapter record into pages of at most `maxBytes`, keeping order. */
export function paginateChapterRecord(
    record: ContentChapterRecord,
    maxBytes = CHAPTER_PAGE_BYTES
): ContentChapterRecord[] {
    const empty = byteLength({ ...record, entries: [] });
    const pages: ContentChapterRecord[] = [];
    let entries: ContentChapterEntry[] = [];
    let size = empty;
    for (const entry of record.entries) {
        const entrySize = byteLength(entry) + 1;
        if (entries.length > 0 && size + entrySize > maxBytes) {
            pages.push({ ...record, entries });
            entries = [];
            size = empty;
        }
        entries.push(entry);
        size += entrySize;
    }
    pages.push({ ...record, entries });
    return pages;
}

export function countPublishedChapters(
    items: readonly ContentItem[]
): Record<string, number> {
    const counts: Record<string, number> = {};
    for (const item of items) {
        for (const key of publishedChapterKeys(item)) {
            counts[key] = (counts[key] ?? 0) + 1;
        }
    }
    return counts;
}

/** How many of the Bible's 1,189 chapters have published content. */
export function chapterCoverage(chapters: Readonly<Record<string, number>>): {
    covered: number;
    total: number;
} {
    let covered = 0;
    let total = 0;
    for (const [book, verseCounts] of Object.entries(
        BOOK_CHAPTER_VERSE_COUNTS
    )) {
        for (let i = 1; i <= verseCounts.length; i++) {
            total++;
            if (chapters[contentChapterKey(book, i)]) covered++;
        }
    }
    return { covered, total };
}

// --- Publishing ---

export type StoreResult =
    | { success: true; data?: unknown }
    | { success: false; errorCode: string; errorMessage?: string };

/** The CasualOS data calls publishing needs. */
export interface ContentRecordStore {
    getData(recordName: string, address: string): Promise<StoreResult>;
    recordData(
        recordName: string,
        address: string,
        data: unknown,
        marker: string
    ): Promise<StoreResult>;
    eraseData(recordName: string, address: string): Promise<StoreResult>;
    listByMarker(
        recordName: string,
        marker: string
    ): Promise<{ address: string; data: unknown }[]>;
}

export class ContentLibraryError extends Error {
    constructor(
        readonly code: string,
        message: string
    ) {
        super(message);
        this.name = 'ContentLibraryError';
    }
}

function assertStored(result: StoreResult, what: string): void {
    if (!result.success) {
        throw new ContentLibraryError(
            result.errorCode,
            `Failed to ${what}: ${result.errorMessage ?? result.errorCode}`
        );
    }
}

export async function readChapterIndex(
    store: ContentRecordStore,
    recordName: string
): Promise<ContentChapterIndex> {
    const result = await store.getData(
        recordName,
        CONTENT_CHAPTER_INDEX_ADDRESS
    );
    if (!result.success) {
        if (result.errorCode === 'data_not_found') {
            return { schemaVersion: 1, chapters: {}, updatedAt: 0 };
        }
        throw new ContentLibraryError(
            result.errorCode,
            "The content library's chapter index could not be read."
        );
    }
    const parsed = contentChapterIndexSchema.safeParse(result.data);
    if (!parsed.success) {
        throw new ContentLibraryError(
            'invalid_library',
            "The content library's chapter index is invalid."
        );
    }
    return parsed.data;
}

const PARALLEL_CHAPTER_WRITES = 4;

async function inParallel<T>(
    values: readonly T[],
    limit: number,
    run: (value: T) => Promise<void>
): Promise<void> {
    let next = 0;
    let failure: { error: unknown } | null = null;
    const lane = async (): Promise<void> => {
        while (!failure && next < values.length) {
            const value = values[next++]!;
            try {
                await run(value);
            } catch (error) {
                failure ??= { error };
            }
        }
    };
    await Promise.all(
        Array.from({ length: Math.min(limit, values.length) }, lane)
    );
    if (failure) throw (failure as { error: unknown }).error;
}

/**
 * Rewrites the given chapters from `items` (every item in the library),
 * then the chapter index, and returns the saved index. `full` rewrites
 * every chapter that has a record now or should have one, which also
 * clears records nothing points at any more.
 */
export async function publishChapters(
    store: ContentRecordStore,
    recordName: string,
    options: {
        items: readonly ContentItem[];
        keys?: Iterable<string>;
        full?: boolean;
        defaultAuthor?: string;
        now?: number;
    }
): Promise<ContentChapterIndex> {
    const now = options.now ?? Date.now();
    const { items, defaultAuthor } = options;
    const keys = new Set(options.keys ?? []);
    const storedPages = new Map<string, number>();
    let pages: Record<string, number> = {};
    if (options.full) {
        const existing = await store.listByMarker(
            recordName,
            CONTENT_CHAPTER_MARKER
        );
        for (const entry of existing) {
            const parsed = parseContentChapterAddress(entry.address);
            if (parsed) {
                keys.add(parsed.key);
                storedPages.set(
                    parsed.key,
                    Math.max(storedPages.get(parsed.key) ?? 1, parsed.page)
                );
            }
        }
        for (const item of items) {
            for (const key of publishedChapterKeys(item)) keys.add(key);
        }
    } else {
        pages = { ...(await readChapterIndex(store, recordName)).pages };
    }

    const byChapter = itemsByChapter(items);
    const rebuild = async (key: string): Promise<void> => {
        const chapter = parseContentChapterKey(key);
        if (!chapter) return;
        const built = buildChapterRecord(
            byChapter.get(key) ?? [],
            chapter.book,
            chapter.chapter,
            now,
            defaultAuthor
        );
        const written = built ? paginateChapterRecord(built) : [];
        for (const [position, page] of written.entries()) {
            assertStored(
                await store.recordData(
                    recordName,
                    contentChapterAddress(
                        chapter.book,
                        chapter.chapter,
                        position + 1
                    ),
                    page,
                    CONTENT_CHAPTER_MARKER
                ),
                `update ${key}`
            );
        }
        const before = Math.max(storedPages.get(key) ?? 1, pages[key] ?? 1);
        for (let page = written.length + 1; page <= before; page++) {
            const erased = await store.eraseData(
                recordName,
                contentChapterAddress(chapter.book, chapter.chapter, page)
            );
            if (!erased.success && erased.errorCode !== 'data_not_found') {
                assertStored(erased, `clear ${key}`);
            }
        }
        if (written.length > 1) pages[key] = written.length;
        else delete pages[key];
    };
    await inParallel([...keys], PARALLEL_CHAPTER_WRITES, rebuild);

    const chapters = countPublishedChapters(items);
    const pagedChapters = Object.fromEntries(
        Object.entries(pages).filter(([key]) => chapters[key])
    );
    const index: ContentChapterIndex = {
        schemaVersion: 1,
        chapters,
        ...(Object.keys(pagedChapters).length > 0
            ? { pages: pagedChapters }
            : {}),
        updatedAt: now,
    };
    assertStored(
        await store.recordData(
            recordName,
            CONTENT_CHAPTER_INDEX_ADDRESS,
            index,
            CONTENT_LIBRARY_MARKER
        ),
        'save the chapter index'
    );
    return index;
}
