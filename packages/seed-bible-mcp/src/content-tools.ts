// MCP tools for a Custom Branding's content library: listing what's in it,
// adding and editing items, publishing them beside the passages they're
// about, and importing links and YouTube playlists.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { SeedBibleError } from './branding-service.js';
import {
    ACTIVE_IMPORT_STATUSES,
    MAX_IMPORT_ITEMS,
    parsePlaylistId,
    type ImportItemInput,
    type ImportProgress,
} from './content-import.js';
import {
    CONTENT_ITEM_STATUSES,
    MAX_AUTHOR_LENGTH,
    MAX_CATEGORY_NAME_LENGTH,
    MAX_CONTENT_DESCRIPTION_LENGTH,
    MAX_CONTENT_TITLE_LENGTH,
    MAX_CONTENT_URL_LENGTH,
    chapterCoverage,
    countPublishedChapters,
    normalizeContentUrl,
    sliceReferenceByChapter,
    toReference,
    type ContentCategory,
    type ContentItem,
    type ContentItemStatus,
    type ContentLibraryManifest,
    type ContentReference,
} from './content-library.js';
import type { ContentService, OpenLibrary } from './content-service.js';
import {
    findPassagesInText,
    findTitlePassages,
    formatPassage,
    parsePassage,
    parsePassages,
    singleBookNamed,
    type Passage,
} from './scripture.js';

function json(value: unknown) {
    return {
        content: [{ type: 'text' as const, text: JSON.stringify(value) }],
    };
}

function error(message: string) {
    return {
        content: [{ type: 'text' as const, text: message }],
        isError: true,
    };
}

/** Thrown for a request that can't be done as asked. */
class ContentInputError extends Error {}

async function run(body: () => Promise<unknown>) {
    try {
        return json(await body());
    } catch (err) {
        if (err instanceof SeedBibleError || err instanceof ContentInputError) {
            return error(err.message);
        }
        console.error('Content tool failed:', err);
        return error(
            `Something went wrong: ${err instanceof Error ? err.message : String(err)}`
        );
    }
}

/** Links added here at once; more go to the import service. */
export const DIRECT_LINK_LIMIT = 25;
/** Playlist videos added here at once; more go to the import service. */
export const DIRECT_PLAYLIST_LIMIT = 200;
/** Link previews fetched at once. */
const PARALLEL_PREVIEWS = 4;

const brandingParam = z
    .string()
    .min(1)
    .describe(
        'The Custom Branding’s id (from listCustomBrandings), e.g. "customization_…". Its exact name also works.'
    );

const passagesParam = z
    .array(z.string())
    .describe(
        'Bible passages the content is about, e.g. ["John 3:16-21", "Romans 8", "Acts 1:13-2:4"]. Whole chapters and verse ranges both work. The item is shown beside these passages in Seed Bible.'
    );

const categoriesParam = z
    .array(z.string())
    .describe(
        'Categories by name or id (from getContentLibrary). The first is the item’s main category. Unknown names are reported, not created; add categories with updateContentLibrary().'
    );

const itemIdsParam = z
    .array(z.string().min(1))
    .min(1)
    .max(500)
    .describe('Item ids, from listContent().');

// --- Describing things ---

function formatReference(reference: ContentReference): string {
    return formatPassage(reference);
}

function categoryNames(
    manifest: ContentLibraryManifest,
    ids: readonly string[]
): string[] {
    return ids.map(
        (id) => manifest.categories.find((c) => c.id === id)?.name ?? id
    );
}

function describeItem(item: ContentItem, manifest: ContentLibraryManifest) {
    return {
        id: item.id,
        title: item.title,
        url: item.url,
        status: item.status,
        passages: item.references.map(formatReference),
        categories: categoryNames(manifest, item.categoryIds),
        ...(item.author ? { author: item.author } : {}),
        updatedAt: new Date(item.updatedAt).toISOString(),
    };
}

function describeItemInFull(
    item: ContentItem,
    manifest: ContentLibraryManifest
) {
    return {
        ...describeItem(item, manifest),
        description: item.description,
        ...(item.image ? { image: item.image } : {}),
        ...(item.mediaUrl ? { mediaUrl: item.mediaUrl } : {}),
        ...(item.playInline === false ? { playInline: false } : {}),
        passageDetails: item.references.map((r) => ({
            passage: formatReference(r),
            source: r.source,
            confidence: r.confidence,
        })),
        categoryIds: item.categoryIds,
        ...(item.origin ? { origin: item.origin } : {}),
        ...(item.error ? { error: item.error } : {}),
        ...(item.classification?.suggestedCategories?.length
            ? {
                  suggestedCategories: item.classification.suggestedCategories,
              }
            : {}),
        createdAt: new Date(item.createdAt).toISOString(),
    };
}

function describeCategory(category: ContentCategory) {
    return {
        id: category.id,
        name: category.name,
        ...(category.description ? { description: category.description } : {}),
        ...(category.hiddenByDefault ? { hiddenByDefault: true } : {}),
    };
}

function describeImport(progress: ImportProgress | null) {
    if (!progress) return null;
    return {
        id: progress.id,
        status: progress.status,
        active: ACTIVE_IMPORT_STATUSES.has(progress.status),
        total: progress.total,
        waiting: progress.queued,
        working: progress.running,
        done: progress.done,
        failed: progress.failed,
        skipped: progress.skipped,
        startedAt: new Date(progress.createdAt).toISOString(),
        updatedAt: new Date(progress.updatedAt).toISOString(),
    };
}

function statusCounts(items: readonly ContentItem[]) {
    const counts = Object.fromEntries(
        CONTENT_ITEM_STATUSES.map((status) => [status, 0])
    ) as Record<ContentItemStatus, number>;
    for (const item of items) counts[item.status]++;
    return counts;
}

/** Where a published item now shows, as passages. */
function publishedPassages(items: readonly ContentItem[]): string[] {
    return [
        ...new Set(
            items
                .filter((item) => item.status === 'published')
                .flatMap((item) => item.references.map(formatReference))
        ),
    ];
}

// --- Reading input ---

function resolveCategories(
    manifest: ContentLibraryManifest,
    given: readonly string[] | undefined
): { ids: string[]; unknown: string[] } {
    const ids: string[] = [];
    const unknown: string[] = [];
    for (const raw of given ?? []) {
        const name = raw.trim();
        if (!name) continue;
        const category =
            manifest.categories.find((c) => c.id === name) ??
            manifest.categories.find(
                (c) => c.name.toLowerCase() === name.toLowerCase()
            );
        if (!category) unknown.push(name);
        else if (!ids.includes(category.id)) ids.push(category.id);
    }
    return { ids, unknown };
}

function readPassages(texts: readonly string[]): {
    references: ContentReference[];
    unrecognized: string[];
} {
    const { passages, unrecognized } = parsePassages(texts);
    return {
        references: passages.map((p) => toReference(p, 'owner')),
        unrecognized,
    };
}

function checkUrl(raw: string): string {
    const url = raw.trim();
    if (!normalizeContentUrl(url)) {
        throw new ContentInputError(
            `"${raw}" isn't a link. Content links must start with http:// or https://.`
        );
    }
    if (url.length > MAX_CONTENT_URL_LENGTH) {
        throw new ContentInputError(
            `The link is too long (the limit is ${MAX_CONTENT_URL_LENGTH} characters).`
        );
    }
    return url;
}

function checkImage(raw: string): string {
    const image = raw.trim();
    if (!/^https:\/\//i.test(image) || image.length > MAX_CONTENT_URL_LENGTH) {
        throw new ContentInputError(
            'Images must be https:// links to an image.'
        );
    }
    return image;
}

function findItems(
    items: readonly ContentItem[],
    ids: readonly string[]
): { found: ContentItem[]; missing: string[] } {
    const found: ContentItem[] = [];
    const missing: string[] = [];
    for (const id of new Set(ids)) {
        const item = items.find((i) => i.id === id);
        if (item) found.push(item);
        else missing.push(id);
    }
    return { found, missing };
}

function findItem(items: readonly ContentItem[], id: string): ContentItem {
    const item = items.find((i) => i.id === id);
    if (!item) {
        throw new ContentInputError(
            `This library has no item with id "${id}". Use listContent() to find item ids.`
        );
    }
    return item;
}

/** Whether an item covers any part of `passage`. */
function coversPassage(item: ContentItem, passage: Passage): boolean {
    const wanted = sliceReferenceByChapter(passage);
    return item.references.some((reference) =>
        sliceReferenceByChapter(reference).some((slice) =>
            wanted.some(
                (w) =>
                    w.book === slice.book &&
                    w.chapter === slice.chapter &&
                    (w.verses.length === 0 ||
                        slice.verses.length === 0 ||
                        w.verses.some((v) => slice.verses.includes(v)))
            )
        )
    );
}

/** A link's title when its page offers none: its address, without the scheme. */
function titleFromUrl(url: string): string {
    return url
        .replace(/^https?:\/\/(www\.)?/i, '')
        .replace(/\/$/, '')
        .slice(0, MAX_CONTENT_TITLE_LENGTH);
}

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

export interface ContentToolsOptions {
    service: ContentService;
}

export function registerContentTools(
    server: McpServer,
    options: ContentToolsOptions
): void {
    const { service } = options;
    const hasImportService = !!service.importClient;

    /** Saves changed items, then rebuilds the chapters they're on. */
    const saveAndPublish = async (
        library: OpenLibrary,
        items: ContentItem[],
        changes: [ContentItem | undefined, ContentItem][]
    ) => {
        const saved = changes.map(
            ([before, after]) =>
                [before, service.withDefaultAuthor(library, after)] as [
                    ContentItem | undefined,
                    ContentItem,
                ]
        );
        await service.writeItems(
            library.recordName,
            saved.map(([, after]) => after)
        );
        const all = items
            .filter((item) => !saved.some(([, after]) => after.id === item.id))
            .concat(saved.map(([, after]) => after));
        const index = await service.publish(library, {
            items: all,
            changes: saved,
        });
        return { saved: saved.map(([, after]) => after), all, index };
    };

    server.registerTool(
        'getContentLibrary',
        {
            description:
                'Show a Custom Branding’s content library: its settings, categories, how many items it has in each status, and how much of the Bible its published content covers. ' +
                'A content library holds links (sermons, videos, articles, podcasts) tied to Bible passages; Seed Bible shows published items to readers beside those passages.',
            inputSchema: { branding: brandingParam },
            annotations: { readOnlyHint: true },
        },
        ({ branding }) =>
            run(async () => {
                const library = await service.open(branding);
                const [items, active] = await Promise.all([
                    service.loadItems(library.recordName),
                    service.activeImport(library.recordName),
                ]);
                const chapters = countPublishedChapters(items);
                const coverage = chapterCoverage(chapters);
                const { manifest } = library;
                return {
                    branding: {
                        id: library.located.customization.id,
                        name: library.located.customization.name,
                    },
                    name: manifest.name,
                    defaultAuthor: manifest.defaultAuthor ?? null,
                    autoPublish: manifest.autoPublish ?? false,
                    categories: manifest.categories.map(describeCategory),
                    items: {
                        total: items.length,
                        byStatus: statusCounts(items),
                    },
                    published: {
                        chaptersWithContent: coverage.covered,
                        chaptersInBible: coverage.total,
                        mostCoveredChapters: Object.entries(chapters)
                            .sort((a, b) => b[1] - a[1])
                            .slice(0, 10)
                            .map(([key, count]) => ({
                                chapter: formatPassage({
                                    book: key.slice(0, key.lastIndexOf('.')),
                                    chapter: Number(
                                        key.slice(key.lastIndexOf('.') + 1)
                                    ),
                                }),
                                items: count,
                            })),
                    },
                    ...(hasImportService
                        ? { currentImport: describeImport(active) }
                        : {}),
                    canImportPlaylists: service.canReadPlaylists,
                };
            })
    );

    server.registerTool(
        'createContentLibrary',
        {
            description:
                'Create a content library for a Custom Branding that has none, so content can be added to it. Only the branding’s owner or a team admin can.',
            inputSchema: {
                branding: brandingParam,
                name: z
                    .string()
                    .max(200)
                    .optional()
                    .describe(
                        'The library’s name. Defaults to the branding’s name.'
                    ),
                defaultAuthor: z
                    .string()
                    .max(MAX_AUTHOR_LENGTH)
                    .optional()
                    .describe(
                        'Who published content is credited to when an item names no author, e.g. the church’s name.'
                    ),
                categories: z
                    .array(z.string().min(1).max(MAX_CATEGORY_NAME_LENGTH))
                    .max(50)
                    .optional()
                    .describe(
                        'Categories to start with, e.g. ["Sermons", "Bible Studies", "Worship"]. Readers can filter content by category.'
                    ),
            },
        },
        ({ branding, name, defaultAuthor, categories }) =>
            run(async () => {
                const library = await service.create(branding, {
                    name,
                    defaultAuthor,
                    categories,
                });
                return {
                    created: true,
                    branding: {
                        id: library.located.customization.id,
                        name: library.located.customization.name,
                    },
                    name: library.manifest.name,
                    categories:
                        library.manifest.categories.map(describeCategory),
                };
            })
    );

    server.registerTool(
        'updateContentLibrary',
        {
            description:
                'Change a content library’s settings and categories: its name, default author, whether imports publish themselves, and adding, renaming or removing categories. Removing a category takes it off every item.',
            inputSchema: {
                branding: brandingParam,
                name: z.string().min(1).max(200).optional(),
                defaultAuthor: z
                    .string()
                    .max(MAX_AUTHOR_LENGTH)
                    .nullable()
                    .optional()
                    .describe(
                        'Who published items are credited to when they name no author. null clears it.'
                    ),
                autoPublish: z
                    .boolean()
                    .optional()
                    .describe(
                        'Whether background imports publish items without review when every passage found for them is confident.'
                    ),
                addCategories: z
                    .array(
                        z.object({
                            name: z
                                .string()
                                .min(1)
                                .max(MAX_CATEGORY_NAME_LENGTH),
                            description: z.string().max(500).optional(),
                            hiddenByDefault: z
                                .boolean()
                                .optional()
                                .describe(
                                    'Hide this category’s items until a reader turns it on.'
                                ),
                        })
                    )
                    .max(50)
                    .optional(),
                updateCategories: z
                    .array(
                        z.object({
                            category: z
                                .string()
                                .describe('The category’s id or current name.'),
                            name: z
                                .string()
                                .min(1)
                                .max(MAX_CATEGORY_NAME_LENGTH)
                                .optional(),
                            description: z
                                .string()
                                .max(500)
                                .nullable()
                                .optional(),
                            hiddenByDefault: z.boolean().optional(),
                        })
                    )
                    .max(50)
                    .optional(),
                removeCategories: z
                    .array(z.string())
                    .max(50)
                    .optional()
                    .describe('Categories to remove, by id or name.'),
            },
        },
        (input) =>
            run(async () => {
                const library = await service.open(input.branding);
                const manifest: ContentLibraryManifest = {
                    ...library.manifest,
                    categories: [...library.manifest.categories],
                };
                if (input.name !== undefined) manifest.name = input.name.trim();
                if (input.defaultAuthor !== undefined) {
                    const author = input.defaultAuthor?.trim();
                    if (author) manifest.defaultAuthor = author;
                    else delete manifest.defaultAuthor;
                }
                if (input.autoPublish !== undefined) {
                    if (input.autoPublish) manifest.autoPublish = true;
                    else delete manifest.autoPublish;
                }
                const find = (ref: string) => {
                    const category =
                        manifest.categories.find((c) => c.id === ref) ??
                        manifest.categories.find(
                            (c) =>
                                c.name.toLowerCase() ===
                                ref.trim().toLowerCase()
                        );
                    if (!category) {
                        throw new ContentInputError(
                            `This library has no category "${ref}".`
                        );
                    }
                    return category;
                };
                const nameTaken = (name: string, except?: string) =>
                    manifest.categories.some(
                        (c) =>
                            c.id !== except &&
                            c.name.toLowerCase() === name.trim().toLowerCase()
                    );
                for (const change of input.updateCategories ?? []) {
                    const category = find(change.category);
                    const updated: ContentCategory = { ...category };
                    if (change.name !== undefined) {
                        if (nameTaken(change.name, category.id)) {
                            throw new ContentInputError(
                                `There's already a category named "${change.name}".`
                            );
                        }
                        updated.name = change.name.trim();
                    }
                    if (change.description !== undefined) {
                        if (change.description?.trim()) {
                            updated.description = change.description.trim();
                        } else delete updated.description;
                    }
                    if (change.hiddenByDefault !== undefined) {
                        if (change.hiddenByDefault)
                            updated.hiddenByDefault = true;
                        else delete updated.hiddenByDefault;
                    }
                    manifest.categories = manifest.categories.map((c) =>
                        c.id === category.id ? updated : c
                    );
                }
                for (const add of input.addCategories ?? []) {
                    if (nameTaken(add.name)) {
                        throw new ContentInputError(
                            `There's already a category named "${add.name}".`
                        );
                    }
                    manifest.categories.push({
                        id: service.newId('cat'),
                        name: add.name.trim(),
                        ...(add.description?.trim()
                            ? { description: add.description.trim() }
                            : {}),
                        ...(add.hiddenByDefault
                            ? { hiddenByDefault: true }
                            : {}),
                    });
                }
                const removed = (input.removeCategories ?? []).map(find);
                const removedIds = new Set(removed.map((c) => c.id));
                manifest.categories = manifest.categories.filter(
                    (c) => !removedIds.has(c.id)
                );
                manifest.updatedAt = service.now();

                let itemsChanged = 0;
                if (removedIds.size > 0) {
                    const items = await service.loadItems(library.recordName);
                    const changes: [ContentItem, ContentItem][] = items
                        .filter((item) =>
                            item.categoryIds.some((id) => removedIds.has(id))
                        )
                        .map((item) => [
                            item,
                            {
                                ...item,
                                categoryIds: item.categoryIds.filter(
                                    (id) => !removedIds.has(id)
                                ),
                                updatedAt: manifest.updatedAt,
                            },
                        ]);
                    // Items first, so no item is left naming a missing category.
                    if (changes.length > 0) {
                        await saveAndPublish(
                            { ...library, manifest },
                            items,
                            changes
                        );
                    }
                    itemsChanged = changes.length;
                }
                await service.writeManifest(library.recordName, manifest);
                return {
                    saved: true,
                    name: manifest.name,
                    defaultAuthor: manifest.defaultAuthor ?? null,
                    autoPublish: manifest.autoPublish ?? false,
                    categories: manifest.categories.map(describeCategory),
                    ...(removedIds.size > 0
                        ? { itemsTakenOffRemovedCategories: itemsChanged }
                        : {}),
                };
            })
    );

    server.registerTool(
        'listContent',
        {
            description:
                'List the items in a content library, newest first, optionally only those in a status or category, about a passage, or matching a search.',
            inputSchema: {
                branding: brandingParam,
                status: z
                    .enum(CONTENT_ITEM_STATUSES)
                    .optional()
                    .describe(
                        'Only items in this status. published: readers see it. needs_review: imported and waiting for someone to check its passages and publish it. draft: added but not published. pending: still being imported. failed: the import couldn’t read it.'
                    ),
                category: z
                    .string()
                    .optional()
                    .describe('Only items in this category (id or name).'),
                passage: z
                    .string()
                    .optional()
                    .describe(
                        'Only items about this passage or any part of it, e.g. "John 3" or "Romans 8:28".'
                    ),
                search: z
                    .string()
                    .optional()
                    .describe(
                        'Only items whose title, link, author or description contain this.'
                    ),
                limit: z
                    .number()
                    .int()
                    .min(1)
                    .max(200)
                    .optional()
                    .describe('Defaults to 50.'),
                offset: z.number().int().min(0).optional(),
            },
            annotations: { readOnlyHint: true },
        },
        ({ branding, status, category, passage, search, limit, offset }) =>
            run(async () => {
                const library = await service.open(branding);
                const items = await service.loadItems(library.recordName);
                let matches = items;
                if (status)
                    matches = matches.filter((i) => i.status === status);
                if (category) {
                    const { ids, unknown } = resolveCategories(
                        library.manifest,
                        [category]
                    );
                    if (unknown.length > 0) {
                        throw new ContentInputError(
                            `This library has no category "${category}".`
                        );
                    }
                    matches = matches.filter((i) =>
                        i.categoryIds.includes(ids[0]!)
                    );
                }
                if (passage) {
                    const wanted = parsePassage(passage);
                    if (!wanted) {
                        throw new ContentInputError(
                            `"${passage}" isn't a Bible passage this server recognizes. Try a form like "John 3" or "Romans 8:28".`
                        );
                    }
                    matches = matches.filter((i) => coversPassage(i, wanted));
                }
                if (search?.trim()) {
                    const needle = search.trim().toLowerCase();
                    matches = matches.filter((i) =>
                        [i.title, i.url, i.author ?? '', i.description].some(
                            (text) => text.toLowerCase().includes(needle)
                        )
                    );
                }
                const start = offset ?? 0;
                const page = matches.slice(start, start + (limit ?? 50));
                return {
                    total: matches.length,
                    offset: start,
                    items: page.map((item) =>
                        describeItem(item, library.manifest)
                    ),
                    ...(start + page.length < matches.length
                        ? { nextOffset: start + page.length }
                        : {}),
                };
            })
    );

    server.registerTool(
        'getContentItem',
        {
            description:
                'Show everything about one content library item: its description, image, passages (and how each was found), categories, where it came from, and any import error.',
            inputSchema: {
                branding: brandingParam,
                itemId: z
                    .string()
                    .min(1)
                    .describe('The item’s id, from listContent().'),
            },
            annotations: { readOnlyHint: true },
        },
        ({ branding, itemId }) =>
            run(async () => {
                const library = await service.open(branding);
                const items = await service.loadItems(library.recordName);
                return describeItemInFull(
                    findItem(items, itemId),
                    library.manifest
                );
            })
    );

    server.registerTool(
        'addContent',
        {
            description:
                'Add one link (a sermon, video, article, podcast…) to a content library, tied to the passages it’s about. ' +
                'Anything not given (title, description, image, author) is read from the page’s link preview. Without passages, the ones its title and description name are used. ' +
                'It’s saved as a draft unless publish is true. Published items are public: readers see them beside their passages.',
            inputSchema: {
                branding: brandingParam,
                url: z
                    .string()
                    .min(1)
                    .describe('The link, starting with https://.'),
                title: z.string().max(MAX_CONTENT_TITLE_LENGTH).optional(),
                description: z
                    .string()
                    .max(MAX_CONTENT_DESCRIPTION_LENGTH)
                    .optional(),
                image: z
                    .string()
                    .optional()
                    .describe('An https:// link to a thumbnail image.'),
                author: z
                    .string()
                    .max(MAX_AUTHOR_LENGTH)
                    .optional()
                    .describe('Who made it, e.g. the preacher.'),
                passages: passagesParam.optional(),
                categories: categoriesParam.optional(),
                playInline: z
                    .boolean()
                    .optional()
                    .describe(
                        'For videos: false opens them in a pop-up instead of playing them in the reader.'
                    ),
                publish: z
                    .boolean()
                    .optional()
                    .describe('Publish it now. Defaults to false (a draft).'),
                allowDuplicate: z
                    .boolean()
                    .optional()
                    .describe(
                        'Add it even when the library already has this link.'
                    ),
            },
        },
        (input) =>
            run(async () => {
                const library = await service.open(input.branding);
                const url = checkUrl(input.url);
                const items = await service.loadItems(library.recordName);
                const key = normalizeContentUrl(url);
                const existing = items.find(
                    (i) => normalizeContentUrl(i.url) === key
                );
                if (existing && !input.allowDuplicate) {
                    throw new ContentInputError(
                        `This library already has this link, as item "${existing.id}" ("${existing.title}"). Change it with updateContent(), or pass allowDuplicate to add it again.`
                    );
                }
                const passages = readPassages(input.passages ?? []);
                if (passages.unrecognized.length > 0) {
                    throw new ContentInputError(
                        `These aren't Bible passages this server recognizes: ${passages.unrecognized.join('; ')}. Write them like "John 3:16-18" or "Psalm 23".`
                    );
                }
                const categories = resolveCategories(
                    library.manifest,
                    input.categories
                );
                const preview =
                    input.title &&
                    input.description &&
                    input.image !== undefined
                        ? null
                        : await service.linkPreview(url);
                const title =
                    input.title?.trim() || preview?.title || titleFromUrl(url);
                const description = (
                    input.description?.trim() ??
                    preview?.description ??
                    ''
                ).slice(0, MAX_CONTENT_DESCRIPTION_LENGTH);
                const image = input.image?.trim()
                    ? checkImage(input.image)
                    : preview?.image;
                const author = input.author?.trim() || preview?.author;
                const references =
                    passages.references.length > 0
                        ? passages.references
                        : findPassagesInText(`${title}\n${description}`).map(
                              (p) => toReference(p, 'explicit')
                          );
                const publish = !!input.publish && references.length > 0;
                const now = service.now();
                const item: ContentItem = {
                    id: service.newId('item'),
                    url,
                    status: publish ? 'published' : 'draft',
                    title: title.slice(0, MAX_CONTENT_TITLE_LENGTH),
                    description,
                    ...(image ? { image } : {}),
                    ...(author
                        ? { author: author.slice(0, MAX_AUTHOR_LENGTH) }
                        : {}),
                    categoryIds: categories.ids,
                    references,
                    ...(input.playInline === false
                        ? { playInline: false }
                        : {}),
                    createdAt: now,
                    updatedAt: now,
                };
                const { saved } = await saveAndPublish(library, items, [
                    [undefined, item],
                ]);
                return {
                    added: describeItemInFull(saved[0]!, library.manifest),
                    ...(input.publish && !publish
                        ? {
                              notPublished:
                                  'No passages were given or found, so it was saved as a draft. Add passages with updateContent(), then publish it.',
                          }
                        : {}),
                    ...(categories.unknown.length > 0
                        ? { unknownCategories: categories.unknown }
                        : {}),
                };
            })
    );

    server.registerTool(
        'updateContent',
        {
            description:
                'Change a content library item: its link, title, description, image, author, passages, categories, or status. ' +
                'Changes to a published item show to readers right away; setting status to "published" or "draft" publishes or unpublishes it.',
            inputSchema: {
                branding: brandingParam,
                itemId: z
                    .string()
                    .min(1)
                    .describe('The item’s id, from listContent().'),
                url: z.string().optional(),
                title: z.string().max(MAX_CONTENT_TITLE_LENGTH).optional(),
                description: z
                    .string()
                    .max(MAX_CONTENT_DESCRIPTION_LENGTH)
                    .optional(),
                image: z
                    .string()
                    .nullable()
                    .optional()
                    .describe('An https:// image link, or null to remove it.'),
                author: z
                    .string()
                    .max(MAX_AUTHOR_LENGTH)
                    .nullable()
                    .optional()
                    .describe('null removes it.'),
                passages: passagesParam
                    .optional()
                    .describe(
                        'Replaces all of the item’s passages, e.g. ["John 3:16-21"].'
                    ),
                addPassages: z
                    .array(z.string())
                    .optional()
                    .describe('Passages to add to the ones it has.'),
                removePassages: z
                    .array(z.string())
                    .optional()
                    .describe(
                        'Passages to take off, written as listContent() shows them.'
                    ),
                categories: categoriesParam
                    .optional()
                    .describe(
                        'Replaces the item’s categories. The first is its main one.'
                    ),
                playInline: z.boolean().optional(),
                status: z
                    .enum(['published', 'draft', 'needs_review'])
                    .optional()
                    .describe(
                        'published shows it to readers; draft or needs_review hides it.'
                    ),
            },
        },
        (input) =>
            run(async () => {
                const library = await service.open(input.branding);
                const items = await service.loadItems(library.recordName);
                const before = findItem(items, input.itemId);
                const after: ContentItem = {
                    ...before,
                    updatedAt: service.now(),
                };
                if (input.url !== undefined) {
                    after.url = checkUrl(input.url);
                    if (after.url !== before.url) {
                        // The embedded video and pop-up choice belonged to the old link.
                        delete after.mediaUrl;
                        delete after.playInline;
                    }
                }
                if (input.title !== undefined) {
                    if (!input.title.trim()) {
                        throw new ContentInputError(
                            'The title can’t be empty.'
                        );
                    }
                    after.title = input.title.trim();
                }
                if (input.description !== undefined) {
                    after.description = input.description.trim();
                }
                if (input.image !== undefined) {
                    if (input.image?.trim())
                        after.image = checkImage(input.image);
                    else delete after.image;
                }
                if (input.author !== undefined) {
                    if (input.author?.trim())
                        after.author = input.author.trim();
                    else delete after.author;
                }
                const unrecognized: string[] = [];
                if (input.passages !== undefined) {
                    const read = readPassages(input.passages);
                    unrecognized.push(...read.unrecognized);
                    after.references = read.references;
                }
                if (input.removePassages?.length) {
                    const remove = new Set(
                        input.removePassages.map((text) => {
                            const passage = parsePassage(text);
                            if (!passage) unrecognized.push(text);
                            return passage ? formatPassage(passage) : text;
                        })
                    );
                    after.references = after.references.filter(
                        (r) => !remove.has(formatReference(r))
                    );
                }
                if (input.addPassages?.length) {
                    const read = readPassages(input.addPassages);
                    unrecognized.push(...read.unrecognized);
                    const have = new Set(after.references.map(formatReference));
                    for (const reference of read.references) {
                        if (!have.has(formatReference(reference))) {
                            after.references = [...after.references, reference];
                            have.add(formatReference(reference));
                        }
                    }
                }
                if (unrecognized.length > 0) {
                    throw new ContentInputError(
                        `These aren't Bible passages this server recognizes: ${unrecognized.join('; ')}. Write them like "John 3:16-18" or "Psalm 23". Nothing was changed.`
                    );
                }
                let unknownCategories: string[] = [];
                if (input.categories !== undefined) {
                    const resolved = resolveCategories(
                        library.manifest,
                        input.categories
                    );
                    after.categoryIds = resolved.ids;
                    unknownCategories = resolved.unknown;
                }
                if (input.playInline !== undefined) {
                    if (input.playInline) delete after.playInline;
                    else after.playInline = false;
                }
                if (input.status !== undefined) after.status = input.status;
                if (
                    after.status === 'published' &&
                    after.references.length === 0
                ) {
                    throw new ContentInputError(
                        'A published item needs at least one passage, or readers would never see it. Give it passages, or unpublish it. Nothing was changed.'
                    );
                }
                if (after.status === 'published') delete after.error;
                const { saved } = await saveAndPublish(library, items, [
                    [before, after],
                ]);
                return {
                    updated: describeItemInFull(saved[0]!, library.manifest),
                    ...(unknownCategories.length > 0
                        ? { unknownCategories }
                        : {}),
                };
            })
    );

    server.registerTool(
        'publishContent',
        {
            description:
                'Publish content library items so readers see them beside their passages. Give item ids, or allNeedingReview to publish every imported item waiting for review. ' +
                'Items without passages are skipped. rebuildAll rewrites everything readers see from the library, which repairs it if it ever looks wrong.',
            inputSchema: {
                branding: brandingParam,
                itemIds: itemIdsParam.optional(),
                allNeedingReview: z
                    .boolean()
                    .optional()
                    .describe(
                        'Publish every item in "needs_review" that has passages. Check them with listContent() first.'
                    ),
                rebuildAll: z.boolean().optional(),
            },
        },
        ({ branding, itemIds, allNeedingReview, rebuildAll }) =>
            run(async () => {
                if (!itemIds?.length && !allNeedingReview && !rebuildAll) {
                    throw new ContentInputError(
                        'Say what to publish: itemIds, allNeedingReview or rebuildAll.'
                    );
                }
                const library = await service.open(branding);
                const items = await service.loadItems(library.recordName);
                const { found, missing } = findItems(items, itemIds ?? []);
                if (allNeedingReview) {
                    for (const item of items) {
                        if (
                            item.status === 'needs_review' &&
                            !found.includes(item)
                        ) {
                            found.push(item);
                        }
                    }
                }
                const noPassages = found.filter(
                    (i) => i.references.length === 0
                );
                const toPublish = found.filter(
                    (i) => i.references.length > 0 && i.status !== 'published'
                );
                const now = service.now();
                const changes = toPublish.map(
                    (item): [ContentItem, ContentItem] => {
                        const after: ContentItem = {
                            ...item,
                            status: 'published',
                            updatedAt: now,
                        };
                        delete after.error;
                        return [item, after];
                    }
                );
                let all = items;
                if (changes.length > 0) {
                    ({ all } = await saveAndPublish(library, items, changes));
                }
                if (rebuildAll) {
                    await service.publish(library, { items: all, full: true });
                }
                return {
                    published: changes.map(([, after]) =>
                        describeItem(after, library.manifest)
                    ),
                    alreadyPublished: found
                        .filter((i) => i.status === 'published')
                        .map((i) => i.id),
                    ...(noPassages.length > 0
                        ? {
                              skippedWithoutPassages: noPassages.map((i) =>
                                  describeItem(i, library.manifest)
                              ),
                          }
                        : {}),
                    ...(missing.length > 0 ? { notFound: missing } : {}),
                    ...(rebuildAll ? { rebuiltEverything: true } : {}),
                };
            })
    );

    server.registerTool(
        'unpublishContent',
        {
            description:
                'Take content library items off Seed Bible, so readers no longer see them. They stay in the library as drafts.',
            inputSchema: { branding: brandingParam, itemIds: itemIdsParam },
        },
        ({ branding, itemIds }) =>
            run(async () => {
                const library = await service.open(branding);
                const items = await service.loadItems(library.recordName);
                const { found, missing } = findItems(items, itemIds);
                const now = service.now();
                const changes = found
                    .filter((i) => i.status === 'published')
                    .map((item): [ContentItem, ContentItem] => [
                        item,
                        { ...item, status: 'draft', updatedAt: now },
                    ]);
                if (changes.length > 0) {
                    await saveAndPublish(library, items, changes);
                }
                return {
                    unpublished: changes.map(([, after]) => after.id),
                    ...(missing.length > 0 ? { notFound: missing } : {}),
                };
            })
    );

    server.registerTool(
        'deleteContent',
        {
            description:
                'Delete items from a content library for good. Published ones disappear from Seed Bible too. Confirm with the user first.',
            inputSchema: {
                branding: brandingParam,
                itemIds: itemIdsParam,
            },
            annotations: { destructiveHint: true },
        },
        ({ branding, itemIds }) =>
            run(async () => {
                const library = await service.open(branding);
                const items = await service.loadItems(library.recordName);
                const { found, missing } = findItems(items, itemIds);
                const deleted: string[] = [];
                for (const item of found) {
                    await service.eraseItem(library.recordName, item.id);
                    deleted.push(item.id);
                }
                const remaining = items.filter((i) => !deleted.includes(i.id));
                await service.publish(library, {
                    items: remaining,
                    changes: found.map((item) => [item, undefined]),
                });
                return {
                    deleted,
                    ...(missing.length > 0 ? { notFound: missing } : {}),
                };
            })
    );

    const linkParam = z.object({
        url: z.string().min(1),
        title: z.string().max(MAX_CONTENT_TITLE_LENGTH).optional(),
        description: z.string().max(MAX_CONTENT_DESCRIPTION_LENGTH).optional(),
        author: z.string().max(MAX_AUTHOR_LENGTH).optional(),
        passages: passagesParam.optional(),
        categories: categoriesParam.optional(),
    });

    server.registerTool(
        'addContentFromLinks',
        {
            description:
                'Add many links to a content library at once, e.g. a church’s sermon pages. Each link’s title, description, image and author come from its page unless given. ' +
                'Give passages for each link when you know them; otherwise the passages its title and description name are used. Links already in the library are skipped. ' +
                `Up to ${DIRECT_LINK_LIMIT} links are added right away, for review ("needs_review") unless publish is true.` +
                (hasImportService
                    ? ` More are imported in the background by Seed Bible (up to ${MAX_IMPORT_ITEMS}), which also reads each page to suggest passages; follow it with getContentImportStatus().`
                    : ''),
            inputSchema: {
                branding: brandingParam,
                links: z
                    .array(linkParam)
                    .min(1)
                    .max(
                        hasImportService ? MAX_IMPORT_ITEMS : DIRECT_LINK_LIMIT
                    ),
                categories: categoriesParam
                    .optional()
                    .describe(
                        'Categories for every link that names none of its own.'
                    ),
                author: z
                    .string()
                    .max(MAX_AUTHOR_LENGTH)
                    .optional()
                    .describe(
                        'Author for every link that names none and whose page names none.'
                    ),
                publish: z
                    .boolean()
                    .optional()
                    .describe(
                        'Publish the links that have passages right away, instead of leaving them for review.'
                    ),
                ...(hasImportService
                    ? {
                          inBackground: z
                              .boolean()
                              .optional()
                              .describe(
                                  `Import in the background even with ${DIRECT_LINK_LIMIT} links or fewer, so Seed Bible reads each page to suggest passages.`
                              ),
                      }
                    : {}),
            },
        },
        (input) =>
            run(async () => {
                const library = await service.open(input.branding);
                const items = await service.loadItems(library.recordName);
                const inLibrary = new Set(
                    items.map((i) => normalizeContentUrl(i.url)).filter(Boolean)
                );
                const invalid: string[] = [];
                const unrecognizedPassages: string[] = [];
                const unknownCategories = new Set<string>();
                let alreadyInLibrary = 0;
                let duplicates = 0;
                const seen = new Set<string>();
                const entries: {
                    link: z.infer<typeof linkParam>;
                    url: string;
                    categoryIds: string[];
                    references: ContentReference[];
                }[] = [];
                for (const link of input.links) {
                    const url = link.url.trim();
                    const key = normalizeContentUrl(url);
                    if (!key || url.length > MAX_CONTENT_URL_LENGTH) {
                        invalid.push(link.url);
                        continue;
                    }
                    if (inLibrary.has(key)) {
                        alreadyInLibrary++;
                        continue;
                    }
                    if (seen.has(key)) {
                        duplicates++;
                        continue;
                    }
                    seen.add(key);
                    const categories = resolveCategories(
                        library.manifest,
                        link.categories?.length
                            ? link.categories
                            : input.categories
                    );
                    categories.unknown.forEach((c) => unknownCategories.add(c));
                    const passages = readPassages(link.passages ?? []);
                    unrecognizedPassages.push(...passages.unrecognized);
                    entries.push({
                        link,
                        url,
                        categoryIds: categories.ids,
                        references: passages.references,
                    });
                }
                const report = {
                    ...(alreadyInLibrary > 0 ? { alreadyInLibrary } : {}),
                    ...(duplicates > 0
                        ? { duplicatesInRequest: duplicates }
                        : {}),
                    ...(invalid.length > 0 ? { invalidLinks: invalid } : {}),
                    ...(unrecognizedPassages.length > 0
                        ? { unrecognizedPassages }
                        : {}),
                    ...(unknownCategories.size > 0
                        ? { unknownCategories: [...unknownCategories] }
                        : {}),
                };
                if (entries.length === 0) {
                    return { added: 0, ...report };
                }

                const inBackground =
                    hasImportService &&
                    (('inBackground' in input && input.inBackground === true) ||
                        entries.length > DIRECT_LINK_LIMIT);
                if (inBackground) {
                    const author = input.author?.trim();
                    const inputs: ImportItemInput[] = entries.map((e) => ({
                        url: e.url,
                        ...(e.link.title?.trim()
                            ? { title: e.link.title.trim() }
                            : {}),
                        ...(e.link.description?.trim()
                            ? { description: e.link.description.trim() }
                            : {}),
                        ...(e.link.author?.trim() || author
                            ? { author: (e.link.author?.trim() || author)! }
                            : {}),
                        ...(e.categoryIds.length
                            ? { categoryIds: e.categoryIds }
                            : {}),
                        ...(e.references.length
                            ? { references: e.references.slice(0, 50) }
                            : {}),
                    }));
                    const progress = await service.startImport(
                        library.recordName,
                        inputs
                    );
                    return {
                        importStarted: describeImport(progress),
                        queued: inputs.length,
                        note: 'Seed Bible is importing these in the background. Imported items arrive for review ("needs_review"), unless the library publishes imports automatically. Check progress with getContentImportStatus(), then review them with listContent({status: "needs_review"}) and publish them with publishContent().',
                        ...report,
                    };
                }

                const previews = await inParallel(
                    entries,
                    PARALLEL_PREVIEWS,
                    async (e) =>
                        e.link.title && e.link.description
                            ? null
                            : await service.linkPreview(e.url)
                );
                const now = service.now();
                const created = entries.map((e, i): ContentItem => {
                    const preview = previews[i];
                    const title = (
                        e.link.title?.trim() ||
                        preview?.title ||
                        titleFromUrl(e.url)
                    ).slice(0, MAX_CONTENT_TITLE_LENGTH);
                    const description = (
                        e.link.description?.trim() ??
                        preview?.description ??
                        ''
                    ).slice(0, MAX_CONTENT_DESCRIPTION_LENGTH);
                    const references =
                        e.references.length > 0
                            ? e.references
                            : findPassagesInText(
                                  `${title}\n${description}`
                              ).map((p) => toReference(p, 'explicit'));
                    const author =
                        e.link.author?.trim() ||
                        preview?.author ||
                        input.author?.trim();
                    return {
                        id: service.newId('item'),
                        url: e.url,
                        status:
                            input.publish && references.length > 0
                                ? 'published'
                                : 'needs_review',
                        title,
                        description,
                        ...(preview?.image ? { image: preview.image } : {}),
                        ...(author
                            ? { author: author.slice(0, MAX_AUTHOR_LENGTH) }
                            : {}),
                        categoryIds: e.categoryIds,
                        references,
                        origin: { kind: 'links' },
                        ...(references.length > 0
                            ? { classification: { status: 'done', at: now } }
                            : {}),
                        createdAt: now,
                        updatedAt: now,
                    };
                });
                const { saved } = await saveAndPublish(
                    library,
                    items,
                    created.map((item) => [undefined, item])
                );
                const withoutPassages = saved.filter(
                    (i) => i.references.length === 0
                );
                return {
                    added: saved.length,
                    published: saved.filter((i) => i.status === 'published')
                        .length,
                    items: saved.map((i) => describeItem(i, library.manifest)),
                    ...(withoutPassages.length > 0
                        ? {
                              needPassages: withoutPassages.map((i) => i.id),
                              note: 'Some items have no passages yet. Add them with updateContent() before publishing; readers only find items through their passages.',
                          }
                        : {}),
                    ...report,
                };
            })
    );

    server.registerTool(
        'importYouTubePlaylist',
        {
            description:
                'Add a YouTube playlist’s videos to a content library, each tied to the passage its title names ("Romans 8", "Gospel of Mark - Chapter 3"; a title like "Chapter 3" takes the book the playlist’s title names). ' +
                'Run it with preview: true first to see each video’s passages, then import, giving passages for videos whose titles name none. Videos already in the library are skipped.',
            inputSchema: {
                branding: brandingParam,
                playlist: z
                    .string()
                    .min(1)
                    .describe(
                        'A link to the playlist (youtube.com/playlist?list=…, or a video watched in it), or its id.'
                    ),
                preview: z
                    .boolean()
                    .optional()
                    .describe(
                        'Only list the videos and the passages found for them; add nothing.'
                    ),
                passages: z
                    .record(z.string(), z.array(z.string()))
                    .optional()
                    .describe(
                        'Passages for particular videos, by video id (from the preview), replacing the ones found in their titles. e.g. {"dQw4w9WgXcQ": ["John 1:1-18"]}'
                    ),
                skipVideosWithoutPassages: z
                    .boolean()
                    .optional()
                    .describe(
                        'Leave out videos with no passages, instead of adding them for review.'
                    ),
                categories: categoriesParam
                    .optional()
                    .describe('Categories for every video.'),
                publish: z
                    .boolean()
                    .optional()
                    .describe(
                        'Publish the videos that have passages right away, instead of leaving them for review.'
                    ),
            },
        },
        (input) =>
            run(async () => {
                const playlistId = parsePlaylistId(input.playlist);
                if (!playlistId) {
                    throw new ContentInputError(
                        'That isn’t a link to a YouTube playlist. Use a link like https://www.youtube.com/playlist?list=PL….'
                    );
                }
                const library = await service.open(input.branding);
                const [playlist, items] = await Promise.all([
                    service.getPlaylist(playlistId),
                    service.loadItems(library.recordName),
                ]);
                const inLibrary = new Set(
                    items.map((i) => normalizeContentUrl(i.url)).filter(Boolean)
                );
                const playlistBook = singleBookNamed(playlist.title);
                const unrecognizedPassages: string[] = [];
                const videos = playlist.videos.map((video) => {
                    const given =
                        input.passages?.[video.videoId] ??
                        input.passages?.[video.url];
                    let references: ContentReference[];
                    let source: 'given' | 'title' | 'none';
                    if (given) {
                        const read = readPassages(given);
                        unrecognizedPassages.push(...read.unrecognized);
                        references = read.references;
                        source = 'given';
                    } else {
                        references = findTitlePassages(
                            video.title,
                            playlistBook
                        ).map((p) => toReference(p, 'explicit'));
                        source = references.length > 0 ? 'title' : 'none';
                    }
                    return {
                        video,
                        references,
                        source,
                        inLibrary: inLibrary.has(
                            normalizeContentUrl(video.url)
                        ),
                    };
                });
                const header = {
                    playlist: {
                        id: playlist.id,
                        title: playlist.title,
                        ...(playlist.channelTitle
                            ? { channel: playlist.channelTitle }
                            : {}),
                        videos: playlist.videos.length,
                        ...(playlist.capped
                            ? { note: 'Only the first 1,000 videos are read.' }
                            : {}),
                    },
                };
                if (input.preview) {
                    return {
                        ...header,
                        withPassages: videos.filter(
                            (v) => v.references.length > 0
                        ).length,
                        withoutPassages: videos.filter(
                            (v) => v.references.length === 0
                        ).length,
                        alreadyInLibrary: videos.filter((v) => v.inLibrary)
                            .length,
                        videos: videos.map((v) => ({
                            videoId: v.video.videoId,
                            title: v.video.title,
                            passages: v.references.map(formatReference),
                            ...(v.inLibrary ? { alreadyInLibrary: true } : {}),
                        })),
                    };
                }
                if (unrecognizedPassages.length > 0) {
                    throw new ContentInputError(
                        `These aren't Bible passages this server recognizes: ${unrecognizedPassages.join('; ')}. Nothing was added.`
                    );
                }
                const categories = resolveCategories(
                    library.manifest,
                    input.categories
                );
                const toAdd = videos.filter(
                    (v) =>
                        !v.inLibrary &&
                        (v.references.length > 0 ||
                            !input.skipVideosWithoutPassages)
                );
                const report = {
                    ...header,
                    alreadyInLibrary: videos.filter((v) => v.inLibrary).length,
                    ...(input.skipVideosWithoutPassages
                        ? {
                              skippedWithoutPassages: videos.filter(
                                  (v) =>
                                      !v.inLibrary && v.references.length === 0
                              ).length,
                          }
                        : {}),
                    ...(categories.unknown.length > 0
                        ? { unknownCategories: categories.unknown }
                        : {}),
                };
                if (toAdd.length === 0) return { added: 0, ...report };

                const toInput = (
                    v: (typeof videos)[number]
                ): ImportItemInput => {
                    const title = v.video.title
                        .trim()
                        .slice(0, MAX_CONTENT_TITLE_LENGTH);
                    const description = v.video.description.slice(
                        0,
                        MAX_CONTENT_DESCRIPTION_LENGTH
                    );
                    return {
                        url: v.video.url,
                        playlist: { playlistId: playlist.id },
                        ...(title ? { title } : {}),
                        ...(description ? { description } : {}),
                        ...(v.video.thumbnail
                            ? { image: v.video.thumbnail }
                            : {}),
                        ...(v.video.channelTitle
                            ? {
                                  author: v.video.channelTitle.slice(
                                      0,
                                      MAX_AUTHOR_LENGTH
                                  ),
                              }
                            : {}),
                        ...(categories.ids.length
                            ? { categoryIds: categories.ids }
                            : {}),
                        ...(v.references.length
                            ? { references: v.references.slice(0, 50) }
                            : {}),
                    };
                };

                if (toAdd.length > DIRECT_PLAYLIST_LIMIT && hasImportService) {
                    const progress = await service.startImport(
                        library.recordName,
                        toAdd.map(toInput)
                    );
                    return {
                        importStarted: describeImport(progress),
                        queued: toAdd.length,
                        note: 'Seed Bible is importing these videos in the background, for review. Check progress with getContentImportStatus(), then publish them with publishContent().',
                        ...report,
                    };
                }

                const batch = toAdd.slice(0, DIRECT_PLAYLIST_LIMIT);
                const now = service.now();
                const created = batch.map((v): ContentItem => {
                    const fields = toInput(v);
                    return {
                        id: service.newId('item'),
                        url: fields.url,
                        status:
                            input.publish && v.references.length > 0
                                ? 'published'
                                : 'needs_review',
                        title: fields.title ?? titleFromUrl(fields.url),
                        description: fields.description ?? '',
                        ...(fields.image ? { image: fields.image } : {}),
                        ...(fields.author ? { author: fields.author } : {}),
                        categoryIds: fields.categoryIds ?? [],
                        references: v.references,
                        origin: { kind: 'playlist', playlistId: playlist.id },
                        ...(v.references.length > 0
                            ? { classification: { status: 'done', at: now } }
                            : {}),
                        createdAt: now,
                        updatedAt: now,
                    };
                });
                const { saved } = await saveAndPublish(
                    library,
                    items,
                    created.map((item) => [undefined, item])
                );
                return {
                    added: saved.length,
                    published: saved.filter((i) => i.status === 'published')
                        .length,
                    needPassages: saved
                        .filter((i) => i.references.length === 0)
                        .map((i) => ({ id: i.id, title: i.title })),
                    publishedPassages: publishedPassages(saved),
                    ...(toAdd.length > batch.length
                        ? {
                              notAddedYet: toAdd.length - batch.length,
                              note: `Only ${DIRECT_PLAYLIST_LIMIT} videos are added at a time. Run this again to add the rest; videos already added are skipped.`,
                          }
                        : {}),
                    ...report,
                };
            })
    );

    if (hasImportService) {
        server.registerTool(
            'getContentImportStatus',
            {
                description:
                    'Show how a content library’s background import is going: how many links are waiting, done, failed or skipped.',
                inputSchema: { branding: brandingParam },
                annotations: { readOnlyHint: true },
            },
            ({ branding }) =>
                run(async () => {
                    const library = await service.open(branding);
                    const active = await service.activeImport(
                        library.recordName
                    );
                    if (!active) {
                        const items = await service.loadItems(
                            library.recordName
                        );
                        return {
                            importRunning: false,
                            items: statusCounts(items),
                        };
                    }
                    return {
                        importRunning: true,
                        import: describeImport(active),
                    };
                })
        );

        server.registerTool(
            'cancelContentImport',
            {
                description:
                    'Stop a content library’s background import. Items already imported stay in the library.',
                inputSchema: { branding: brandingParam },
            },
            ({ branding }) =>
                run(async () => {
                    const library = await service.open(branding);
                    const active = await service.activeImport(
                        library.recordName
                    );
                    if (!active) {
                        throw new ContentInputError(
                            'This library has no import running.'
                        );
                    }
                    return {
                        cancelled: true,
                        import: describeImport(
                            await service.cancelImport(active.id)
                        ),
                    };
                })
        );
    }
}
