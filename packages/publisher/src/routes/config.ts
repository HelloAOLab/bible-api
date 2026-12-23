import { createRoute } from '@hono/zod-openapi';
import { ConfigSchema } from '../api-schemas.js';
import { MCP_PATH } from '../mcp/path.js';
import { json, type App } from './common.js';

/** Everyone can read it, because the dashboard needs it before people can sign in. */
export function registerConfigRoute(app: App) {
    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/config',
            operationId: 'getConfig',
            summary: 'Get how to sign in, and where the MCP server is',
            responses: { 200: json(ConfigSchema, 'The settings') },
        }),
        (c) =>
            c.json(
                {
                    supabaseUrl: c.env.SUPABASE_URL,
                    supabasePublishableKey: c.env.SUPABASE_PUBLISHABLE_KEY,
                    mcpUrl: `${c.env.PUBLISHER_URL}${MCP_PATH}`,
                },
                200
            )
    );
}
