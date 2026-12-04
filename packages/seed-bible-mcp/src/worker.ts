// Cloudflare Workers entrypoint.
import { handleRequest } from './handler.js';

export interface Env {
    /** Optional override for the Free Use Bible API base URL. */
    BIBLE_API_BASE?: string;
    /**
     * Secret that seals Seed Bible sign-ins (set with `wrangler secret put
     * AUTH_SECRET`). Without it, the account endpoint (/account/mcp) is off.
     */
    AUTH_SECRET?: string;
    /** Optional override for Seed Bible's accounts and records server. */
    SEED_BIBLE_RECORDS_ENDPOINT?: string;
    /**
     * The web origin sent to the records server, which only answers origins
     * it allows. Defaults to https://seedbible.org
     */
    SEED_BIBLE_ORIGIN?: string;
    /**
     * Seed Bible's content import service (the seed-bible-content-import
     * worker). With it, big link imports and YouTube playlists run there,
     * and publishing goes through its single writer.
     */
    CONTENT_IMPORT_URL?: string;
    /**
     * A YouTube Data API key, for reading playlists when there's no
     * content import service (set with `wrangler secret put YOUTUBE_API_KEY`).
     */
    YOUTUBE_API_KEY?: string;
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        return handleRequest(request, {
            apiBase: env.BIBLE_API_BASE,
            authSecret: env.AUTH_SECRET,
            recordsEndpoint: env.SEED_BIBLE_RECORDS_ENDPOINT,
            seedBibleOrigin: env.SEED_BIBLE_ORIGIN,
            contentImportUrl: env.CONTENT_IMPORT_URL,
            youtubeApiKey: env.YOUTUBE_API_KEY,
        });
    },
};
