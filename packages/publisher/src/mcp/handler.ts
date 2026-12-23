import { createMcpHandler } from '@modelcontextprotocol/server';
import { z } from '@hono/zod-openapi';
import { ScopeSchema } from '../api-schemas.js';
import { authenticateGrant } from '../auth/authenticate.js';
import { connect } from '../db/client.js';
import { errorBody, toPublisherError } from '../error-body.js';
import { HTTP_STATUS } from '../errors.js';
import { limitRate } from '../limit-rate.js';
import type { Principal } from '../principal.js';
import type { RequestEnv } from '../routes/common.js';
import type { ConnectionMetadata } from '../services/connections.js';
import { createService } from '../services/create.js';
import type { UserId } from '../ids.js';
import { SourceRepository } from '../storage/source-repository.js';
import { createServer } from './server.js';

/** Stored along with a grant, encrypted with its tokens. The scopes are the ones of the token, which can have fewer. */
export type GrantProps = ConnectionMetadata & { type: 'grant'; userId: UserId };

/** Who a request is from, once the OAuth provider has checked its token. */
export type McpProps =
    | GrantProps
    /** Someone with a personal access token. */
    | { type: 'token'; principal: Principal };

/** A file of 5 MB as base64, and some more. */
const MAX_BODY_BYTES = 8 * 1024 * 1024;

/** Answers one request of an MCP client. Nothing is kept between requests. */
export async function handleMcp(
    request: Request,
    env: RequestEnv,
    ctx: ExecutionContext & { auth?: { scope: string[] } },
    props: McpProps
): Promise<Response> {
    const response = await respond(request, env, ctx, props);
    if (!response.ok && request.method === 'POST') {
        // Apps rarely show why something was refused. The body of the response only says what went wrong.
        console.warn('Refused an MCP request', {
            status: response.status,
            clientName:
                props.type === 'grant'
                    ? props.clientName
                    : props.principal.clientName,
            method: request.headers.get('Mcp-Method'),
            protocolVersion: request.headers.get('MCP-Protocol-Version'),
            body: (await response.clone().text()).slice(0, 1000),
        });
    }
    return response;
}

async function respond(
    request: Request,
    env: RequestEnv,
    ctx: ExecutionContext & { auth?: { scope: string[] } },
    props: McpProps
): Promise<Response> {
    try {
        const db = connect(env.HYPERDRIVE.connectionString);
        const principal =
            props.type === 'token'
                ? props.principal
                : await authenticateGrant(db, {
                      ...props,
                      scopes: z.array(ScopeSchema).parse(ctx.auth?.scope),
                  });
        await limitRate(env.READ_LIMITER, principal.userId);
        const service = createService(env, {
            db,
            principal,
            sources: new SourceRepository(
                db,
                env.SOURCES_BUCKET,
                env.STAGING_BUCKET
            ),
        });
        const handler = createMcpHandler(() => createServer(service, env), {
            maxRequestBodySize: MAX_BODY_BYTES,
            onerror: (error) => {
                console.warn('MCP request failed', error);
            },
        });
        return await handler.fetch(request);
    } catch (error) {
        const known = toPublisherError(error as Error);
        return Response.json(errorBody(known), {
            status: HTTP_STATUS[known.info.code],
        });
    }
}
