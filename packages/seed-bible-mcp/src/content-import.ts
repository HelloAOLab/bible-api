// Seed Bible's content import service (the seed-bible-content-import worker),
// and reading YouTube playlists.
//
// The import service fetches and classifies links in the background, looks
// playlists up with its own YouTube key, and is the single writer that
// rebuilds a library's chapters. It's optional here: without it, links are
// added directly and chapters are rebuilt by this server.

import { z } from 'zod';
import {
    ContentLibraryError,
    contentChapterIndexSchema,
    type ContentChapterIndex,
    type ContentReference,
} from './content-library.js';

export const MAX_IMPORT_ITEMS = 10_000;
export const MAX_PLAYLIST_VIDEOS = 1000;

export interface ImportItemInput {
    url: string;
    title?: string;
    description?: string;
    author?: string;
    categoryIds?: string[];
    references?: ContentReference[];
    image?: string;
    playlist?: { playlistId: string };
}

export const importProgressSchema = z.object({
    id: z.string(),
    contentRecordName: z.string(),
    kind: z.enum(['links', 'site']).default('links'),
    status: z.string(),
    total: z.number(),
    queued: z.number(),
    running: z.number(),
    done: z.number(),
    failed: z.number(),
    skipped: z.number(),
    createdAt: z.number(),
    updatedAt: z.number(),
});

export type ImportProgress = z.infer<typeof importProgressSchema>;

export const ACTIVE_IMPORT_STATUSES = new Set([
    'listing',
    'awaiting_pick',
    'running',
    'paused_signin',
]);

const playlistVideoSchema = z.object({
    videoId: z.string(),
    url: z.string(),
    title: z.string(),
    description: z.string(),
    position: z.number(),
    thumbnail: z.string().optional(),
    channelTitle: z.string().optional(),
});

export type PlaylistVideo = z.infer<typeof playlistVideoSchema>;

const playlistLookupSchema = z.object({
    id: z.string(),
    title: z.string(),
    description: z.string(),
    channelTitle: z.string().optional(),
    videos: z.array(playlistVideoSchema),
    capped: z.boolean(),
});

export type PlaylistLookup = z.infer<typeof playlistLookupSchema>;

const errorSchema = z.object({
    error: z.string(),
    message: z.string().optional(),
});

export class ContentImportClient {
    private readonly root: string;

    constructor(
        baseUrl: string,
        private readonly sessionKey: string,
        private readonly fetchImpl: typeof fetch = (input, init) =>
            fetch(input, init)
    ) {
        this.root = baseUrl.replace(/\/+$/, '');
    }

    private async call(
        method: 'GET' | 'POST',
        path: string,
        body?: unknown
    ): Promise<unknown> {
        let response: Response;
        try {
            response = await this.fetchImpl(`${this.root}${path}`, {
                method,
                headers: {
                    Authorization: `Bearer ${this.sessionKey}`,
                    ...(body === undefined
                        ? {}
                        : { 'Content-Type': 'application/json' }),
                },
                body: body === undefined ? undefined : JSON.stringify(body),
            });
        } catch (error) {
            throw new ContentLibraryError(
                'network_error',
                `Seed Bible's import service couldn't be reached: ${error instanceof Error ? error.message : String(error)}`
            );
        }
        const json: unknown = await response.json().catch(() => null);
        if (!response.ok) {
            const parsed = errorSchema.safeParse(json);
            throw new ContentLibraryError(
                parsed.success ? parsed.data.error : `http_${response.status}`,
                parsed.success
                    ? (parsed.data.message ?? parsed.data.error)
                    : `Seed Bible's import service answered with HTTP ${response.status}.`
            );
        }
        return json;
    }

    private parse<T>(
        schema: z.ZodType<T, z.ZodTypeDef, unknown>,
        json: unknown
    ): T {
        const parsed = schema.safeParse(json);
        if (!parsed.success) {
            throw new ContentLibraryError(
                'invalid_response',
                "Seed Bible's import service sent an unexpected answer."
            );
        }
        return parsed.data;
    }

    async startImport(
        contentRecordName: string,
        items: ImportItemInput[]
    ): Promise<ImportProgress> {
        return this.parse(
            importProgressSchema,
            await this.call('POST', '/imports', { contentRecordName, items })
        );
    }

    async getImport(id: string): Promise<ImportProgress> {
        return this.parse(
            importProgressSchema,
            await this.call('GET', `/imports/${encodeURIComponent(id)}`)
        );
    }

    async findActiveImport(
        contentRecordName: string
    ): Promise<ImportProgress | null> {
        const json = await this.call(
            'GET',
            `/imports?contentRecordName=${encodeURIComponent(contentRecordName)}`
        );
        return json === null ? null : this.parse(importProgressSchema, json);
    }

    async cancelImport(id: string): Promise<ImportProgress> {
        return this.parse(
            importProgressSchema,
            await this.call('POST', `/imports/${encodeURIComponent(id)}/cancel`)
        );
    }

    async resumeImport(id: string): Promise<ImportProgress> {
        return this.parse(
            importProgressSchema,
            await this.call('POST', `/imports/${encodeURIComponent(id)}/resume`)
        );
    }

    async publish(
        contentRecordName: string,
        options: { keys?: string[]; full?: boolean }
    ): Promise<ContentChapterIndex> {
        return this.parse(
            contentChapterIndexSchema,
            await this.call('POST', '/publish', {
                contentRecordName,
                ...options,
            })
        );
    }

    async getPlaylist(playlistId: string): Promise<PlaylistLookup> {
        return this.parse(
            playlistLookupSchema,
            await this.call(
                'GET',
                `/playlists/${encodeURIComponent(playlistId)}`
            )
        );
    }
}

// --- YouTube playlists ---

const PLAYLIST_ID = /^[\w-]{10,64}$/;
/** Bare ids accepted: playlists people made, or a channel's uploads. */
const BARE_PLAYLIST_ID = /^(?:PL|OL|UU|FL)[\w-]{8,62}$/;
const YOUTUBE_PLAYLIST_HOSTS = new Set([
    'youtube.com',
    'm.youtube.com',
    'music.youtube.com',
    'youtu.be',
]);

/**
 * The playlist id in a YouTube link (`youtube.com/playlist?list=PL…`, or a
 * video watched in a playlist), or a bare id. Null for anything else.
 */
export function parsePlaylistId(input: string): string | null {
    const trimmed = input.trim();
    if (BARE_PLAYLIST_ID.test(trimmed)) return trimmed;
    let url: URL;
    try {
        url = new URL(
            /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed)
                ? trimmed
                : `https://${trimmed}`
        );
    } catch {
        return null;
    }
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    if (!YOUTUBE_PLAYLIST_HOSTS.has(host)) return null;
    const id = url.searchParams.get('list');
    return id && PLAYLIST_ID.test(id) ? id : null;
}

const YOUTUBE_API = 'https://www.googleapis.com/youtube/v3';

type Thumbnails = Record<string, { url?: string } | undefined>;

function bestThumbnail(thumbnails: Thumbnails | undefined): string | undefined {
    for (const size of ['high', 'medium', 'standard', 'default']) {
        const url = thumbnails?.[size]?.url;
        if (url?.startsWith('https://')) return url;
    }
    return undefined;
}

/**
 * Reads a playlist with the YouTube Data API, the way the import service
 * does: public videos only, each once, at most 1,000.
 */
export async function fetchYouTubePlaylist(
    playlistId: string,
    apiKey: string,
    fetchImpl: typeof fetch = (input, init) => fetch(input, init)
): Promise<PlaylistLookup> {
    const get = async <T>(
        path: string,
        params: Record<string, string>
    ): Promise<T> => {
        const url = new URL(`${YOUTUBE_API}/${path}`);
        for (const [name, value] of Object.entries(params)) {
            url.searchParams.set(name, value);
        }
        url.searchParams.set('key', apiKey);
        let response: Response;
        try {
            response = await fetchImpl(url.toString());
        } catch {
            throw new ContentLibraryError(
                'youtube_unavailable',
                "YouTube couldn't be reached."
            );
        }
        const json = (await response.json().catch(() => null)) as
            | (T & { error?: { errors?: { reason?: string }[] } })
            | null;
        if (!response.ok || !json) {
            const reason = json?.error?.errors?.[0]?.reason;
            if (response.status === 404 || reason === 'playlistNotFound') {
                throw new ContentLibraryError(
                    'playlist_not_found',
                    "That playlist doesn't exist, or it's private."
                );
            }
            throw new ContentLibraryError(
                'youtube_unavailable',
                `YouTube didn't answer as expected (HTTP ${response.status}).`
            );
        }
        return json;
    };

    const playlist = await get<{
        items?: {
            snippet?: {
                title?: string;
                description?: string;
                channelTitle?: string;
            };
        }[];
    }>('playlists', { part: 'snippet', id: playlistId });
    const snippet = playlist.items?.[0]?.snippet;
    if (!snippet) {
        throw new ContentLibraryError(
            'playlist_not_found',
            "That playlist doesn't exist, or it's private."
        );
    }

    const videos: PlaylistVideo[] = [];
    const seen = new Set<string>();
    let capped = false;
    let pageToken: string | undefined;
    do {
        const page = await get<{
            nextPageToken?: string;
            items?: {
                snippet?: {
                    title?: string;
                    description?: string;
                    position?: number;
                    videoOwnerChannelTitle?: string;
                    thumbnails?: Thumbnails;
                    resourceId?: { videoId?: string };
                };
                status?: { privacyStatus?: string };
            }[];
        }>('playlistItems', {
            part: 'snippet,status',
            playlistId,
            maxResults: '50',
            ...(pageToken ? { pageToken } : {}),
        });
        for (const item of page.items ?? []) {
            const video = item.snippet;
            const videoId = video?.resourceId?.videoId;
            // Private and deleted videos stay listed, with no channel.
            if (
                !video ||
                !videoId ||
                !/^[\w-]+$/.test(videoId) ||
                item.status?.privacyStatus === 'private' ||
                !video.videoOwnerChannelTitle ||
                seen.has(videoId)
            ) {
                continue;
            }
            if (videos.length >= MAX_PLAYLIST_VIDEOS) {
                capped = true;
                break;
            }
            seen.add(videoId);
            const thumbnail = bestThumbnail(video.thumbnails);
            videos.push({
                videoId,
                url: `https://www.youtube.com/watch?v=${videoId}`,
                title: video.title ?? '',
                description: video.description ?? '',
                position: video.position ?? videos.length,
                ...(thumbnail ? { thumbnail } : {}),
                channelTitle: video.videoOwnerChannelTitle,
            });
        }
        pageToken = page.nextPageToken;
    } while (pageToken && !capped);

    return {
        id: playlistId,
        title: snippet.title ?? '',
        description: snippet.description ?? '',
        ...(snippet.channelTitle ? { channelTitle: snippet.channelTitle } : {}),
        videos: videos.sort((a, b) => a.position - b.position),
        capped,
    };
}
