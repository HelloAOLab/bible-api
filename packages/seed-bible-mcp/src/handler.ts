// Web-standard (Request -> Response) MCP handler.
// Used directly by the Cloudflare Worker and adapted for Node.js in node.ts.
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import {
    createBibleMcpServer,
    type BibleMcpOptions,
    type SignedInAccount,
} from './mcp.js';
import {
    authenticate,
    handleOAuthRequest,
    unauthorized,
    type OAuthOptions,
} from './oauth.js';
import { renderWebsite } from './website.js';

export interface HandlerOptions extends BibleMcpOptions {
    /** Path the MCP endpoint is served from. Defaults to /mcp */
    endpoint?: string;
    /**
     * Path of the MCP endpoint that signs people in with their Seed Bible
     * account and adds the Custom Branding tools. Defaults to /account/mcp
     */
    accountEndpoint?: string;
    /**
     * Secret that seals the sign-in tokens. Without it, the account endpoint
     * is turned off. Changing it signs everyone out.
     */
    authSecret?: string;
}

const CORS_HEADERS: Record<string, string> = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
    'Access-Control-Allow-Headers':
        'Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
    'Access-Control-Expose-Headers':
        'Mcp-Session-Id, Mcp-Protocol-Version, WWW-Authenticate',
};

/**
 * Whether a person opened the URL in a browser. MCP clients never ask for
 * text/html (their GET asks for text/event-stream), so people who paste the
 * /mcp URL into a browser get the setup page instead of a protocol error.
 */
function isBrowserPageRequest(request: Request): boolean {
    if (request.method !== 'GET') return false;
    const accept = request.headers.get('Accept') ?? '';
    return (
        accept.includes('text/html') && !accept.includes('text/event-stream')
    );
}

function withCors(res: Response): Response {
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(CORS_HEADERS)) headers.set(k, v);
    return new Response(res.body, {
        status: res.status,
        statusText: res.statusText,
        headers,
    });
}

/**
 * Handle a single HTTP request.
 *
 * The server runs in stateless mode: every request gets a fresh MCP server and
 * transport, so no state needs to survive between requests. This is what
 * allows it to run on Cloudflare Workers, where requests may land on any
 * isolate.
 */
export async function handleRequest(
    request: Request,
    options: HandlerOptions = {}
): Promise<Response> {
    const endpoint = options.endpoint ?? '/mcp';
    const accountEndpoint = options.accountEndpoint ?? '/account/mcp';
    const url = new URL(request.url);
    const oauth: OAuthOptions | null = options.authSecret
        ? {
              secret: options.authSecret,
              accountEndpoint,
              recordsEndpoint: options.recordsEndpoint,
              seedBibleOrigin: options.seedBibleOrigin,
              fetchImpl: options.fetch,
          }
        : null;

    if (request.method === 'OPTIONS') {
        return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    if (
        (url.pathname === '/' ||
            url.pathname === endpoint ||
            url.pathname === accountEndpoint) &&
        isBrowserPageRequest(request)
    ) {
        const endpointUrl = new URL(endpoint, url.origin).toString();
        const accountEndpointUrl = oauth
            ? new URL(accountEndpoint, url.origin).toString()
            : undefined;
        return withCors(
            new Response(renderWebsite({ endpointUrl, accountEndpointUrl }), {
                headers: { 'Content-Type': 'text/html; charset=utf-8' },
            })
        );
    }

    if (url.pathname === '/' || url.pathname === '/health') {
        return withCors(
            Response.json({
                status: 'ok',
                mcpEndpoint: endpoint,
                ...(oauth ? { accountMcpEndpoint: accountEndpoint } : {}),
            })
        );
    }

    let account: SignedInAccount | undefined;
    if (url.pathname === accountEndpoint) {
        if (!oauth) {
            return withCors(
                Response.json(
                    {
                        jsonrpc: '2.0',
                        error: {
                            code: -32603,
                            message:
                                'Signing in with Seed Bible isn’t set up on this server (it has no AUTH_SECRET).',
                        },
                        id: null,
                    },
                    { status: 503 }
                )
            );
        }
        const session = await authenticate(request, oauth);
        if (!session) {
            return withCors(
                unauthorized(
                    url.origin,
                    oauth,
                    request.headers.has('Authorization')
                        ? {
                              code: 'invalid_token',
                              description:
                                  'The sign-in has expired. Sign in to Seed Bible again.',
                          }
                        : undefined
                )
            );
        }
        account = session;
    } else if (url.pathname !== endpoint) {
        const handled = oauth ? await handleOAuthRequest(request, oauth) : null;
        return withCors(handled ?? new Response('Not Found', { status: 404 }));
    }

    const server = createBibleMcpServer(options, account);
    const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
    });

    try {
        await server.connect(transport);
        return withCors(await transport.handleRequest(request));
    } catch (err) {
        console.error('Error handling MCP request:', err);
        return withCors(
            Response.json(
                {
                    jsonrpc: '2.0',
                    error: { code: -32603, message: 'Internal server error' },
                    id: null,
                },
                { status: 500 }
            )
        );
    }
}
