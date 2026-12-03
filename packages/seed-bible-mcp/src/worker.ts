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
}

export default {
    async fetch(request: Request, env: Env): Promise<Response> {
        return handleRequest(request, {
            apiBase: env.BIBLE_API_BASE,
            authSecret: env.AUTH_SECRET,
            recordsEndpoint: env.SEED_BIBLE_RECORDS_ENDPOINT,
        });
    },
};
