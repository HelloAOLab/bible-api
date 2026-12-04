// Node.js entrypoint. Serves the same web-standard handler as the Worker.
import { randomBytes } from 'node:crypto';
import { serve } from '@hono/node-server';
import { handleRequest } from './handler.js';

const port = parseInt(process.env.PORT ?? '8000', 10);
const apiBase = process.env.BIBLE_API_BASE;
const recordsEndpoint = process.env.SEED_BIBLE_RECORDS_ENDPOINT;
const seedBibleOrigin = process.env.SEED_BIBLE_ORIGIN;
const contentImportUrl = process.env.CONTENT_IMPORT_URL;
const youtubeApiKey = process.env.YOUTUBE_API_KEY;
let authSecret = process.env.AUTH_SECRET;
if (!authSecret) {
    // Fine for trying it out; set AUTH_SECRET so sign-ins survive a restart.
    authSecret = randomBytes(32).toString('base64url');
    console.warn(
        'AUTH_SECRET is not set, so a random one is used: Seed Bible sign-ins will stop working when the server restarts.'
    );
}

serve(
    {
        fetch: (req) =>
            handleRequest(req, {
                apiBase,
                authSecret,
                recordsEndpoint,
                seedBibleOrigin,
                contentImportUrl,
                youtubeApiKey,
            }),
        port,
    },
    (info) => {
        console.log(
            `Bible MCP server listening on http://localhost:${info.port}/mcp`
        );
        console.log(
            `Seed Bible account endpoint (sign-in, Custom Brandings, content libraries): http://localhost:${info.port}/account/mcp`
        );
    }
);
