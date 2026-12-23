import {
    ExternalTokenError,
    OAuthProvider,
    type OAuthProviderOptions,
} from '@cloudflare/workers-oauth-provider';
import { authenticate, touchToken } from '../auth/authenticate.js';
import { TOKEN_PREFIX } from '../auth/secrets.js';
import { connect } from '../db/client.js';
import { tokenScope } from '../db/schema.js';
import { HTTP_STATUS, PublisherError } from '../errors.js';
import { handleMcp, type McpProps } from '../mcp/handler.js';
import { MCP_PATH } from '../mcp/path.js';
import type { RequestEnv } from '../routes/common.js';

export const AUTHORIZE_PATH = '/oauth/authorize';

const DAY_S = 24 * 60 * 60;

/**
 * Lets MCP clients sign people in. It handles the OAuth endpoints, and only lets requests to /mcp through that have a
 * valid token. Everything else goes to the app, including the page that asks people for their consent.
 *
 * Each address of the publisher has its own, because tokens only work at the address that they were made for.
 */
export function createOAuthProvider(
    url: string,
    app: OAuthProviderOptions<Env>['defaultHandler']
): OAuthProvider<Env> {
    return new OAuthProvider<Env>({
        apiRoute: MCP_PATH,
        apiHandler: {
            fetch: (request, env, ctx) =>
                handleMcp(
                    request,
                    env as RequestEnv,
                    ctx,
                    (ctx as ExecutionContext<McpProps>).props
                ),
        },
        defaultHandler: app,
        authorizeEndpoint: AUTHORIZE_PATH,
        tokenEndpoint: '/oauth/token',
        clientRegistrationEndpoint: '/oauth/register',
        clientIdMetadataDocumentEnabled: true,
        scopesSupported: [...tokenScope.enumValues],
        resourceMetadata: {
            resource: `${url}${MCP_PATH}`,
            authorization_servers: [url],
            resource_name: 'Free Use Bible API publisher',
        },
        // Apps stay connected for as long as they are used at least once in this time.
        refreshTokenTTL: 30 * DAY_S,
        refreshTokenIdleTTL: 30 * DAY_S,
        // Apps rarely show why they couldn't connect.
        onError: ({ code, description, status, internal }) => {
            console.warn('Refused an OAuth or MCP request', {
                status,
                code,
                description,
                reason: internal.reason,
            });
        },
        resolveExternalToken: async ({ token, env }) => {
            // Supabase's tokens aren't meant for MCP clients, so only personal access tokens work here.
            if (!token.startsWith(TOKEN_PREFIX)) {
                return null;
            }
            const db = connect(env.HYPERDRIVE.connectionString);
            try {
                const principal = await authenticate(
                    db,
                    `Bearer ${token}`,
                    env.SUPABASE_URL
                );
                await touchToken(db, principal).catch((error: unknown) => {
                    console.error('Could not record the use of a token', error);
                });
                return {
                    props: {
                        type: 'token',
                        principal: { ...principal, via: 'mcp' },
                    } satisfies McpProps,
                    audience: `${url}${MCP_PATH}`,
                };
            } catch (error) {
                // Only credentials that are wrong. If they couldn't be checked, the client should keep them.
                if (
                    error instanceof PublisherError &&
                    HTTP_STATUS[error.info.code] === 401
                ) {
                    throw new ExternalTokenError('invalid_token', {
                        description: error.message,
                        statusCode: 401,
                    });
                }
                throw error;
            }
        },
    });
}
