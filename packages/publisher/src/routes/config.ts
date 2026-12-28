import { createRoute } from '@hono/zod-openapi';
import { ConfigSchema } from '../api-schemas.js';
import { MCP_PATH } from '../mcp/path.js';
import { publisherUrlFor } from '../publisher-url.js';
import { listTargets } from '../publishing/destination.js';
import { json, type App } from './common.js';

/** Everyone can read it, because the dashboard needs it before people can sign in. */
export function registerConfigRoute(app: App) {
    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/config',
            operationId: 'getConfig',
            summary:
                'Get how to sign in, and where the MCP server and the API are',
            responses: { 200: json(ConfigSchema, 'The settings') },
        }),
        (c) =>
            c.json(
                {
                    supabaseUrl: c.env.SUPABASE_URL,
                    supabasePublishableKey: c.env.SUPABASE_PUBLISHABLE_KEY,
                    mcpUrl: `${publisherUrlFor(c.env, c.req.url)}${MCP_PATH}`,
                    apiUrl: c.env.API_URL,
                    // Not their addresses, because the private one isn't for everyone.
                    targets: listTargets(c.env).map((t) => t.target),
                },
                200
            )
    );
}
