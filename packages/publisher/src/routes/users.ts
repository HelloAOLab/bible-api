import { createRoute, z } from '@hono/zod-openapi';
import {
    AdminSchema,
    ConnectionSchema,
    CreatedTokenSchema,
    CreateTokenSchema,
    MeSchema,
    toJson,
    TokenSchema,
} from '../api-schemas.js';
import { TokenIdSchema, UserIdSchema } from '../ids.js';
import { listConnections, revokeConnection } from '../services/connections.js';
import { createToken, listTokens, revokeToken } from '../services/tokens.js';
import { getMe, listAdmins, setAdmin } from '../services/users.js';
import {
    body,
    CONFLICT,
    ERRORS,
    json,
    NO_CONTENT,
    NOT_FOUND,
    security,
    type App,
} from './common.js';

const userParams = z.object({ userId: UserIdSchema });

export function registerUserRoutes(app: App) {
    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/me',
            operationId: 'getMe',
            summary:
                'Get the current user, their groups and what the credential allows',
            security,
            responses: { 200: json(MeSchema, 'The user'), ...ERRORS },
        }),
        async (c) => c.json(await getMe(c.var.service), 200)
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/tokens',
            operationId: 'listTokens',
            summary: 'List your personal access tokens',
            security,
            responses: {
                200: json(
                    z.object({ tokens: z.array(TokenSchema) }),
                    'The tokens that have not been revoked'
                ),
                ...ERRORS,
            },
        }),
        async (c) =>
            c.json(
                { tokens: (await listTokens(c.var.service)).map(toJson) },
                200
            )
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/tokens',
            operationId: 'createToken',
            summary: 'Create a personal access token (only while signed in)',
            security,
            request: { body: body(CreateTokenSchema) },
            responses: {
                201: json(CreatedTokenSchema, 'The token and its secret'),
                ...ERRORS,
            },
        }),
        async (c) => {
            const { expiresAt, ...input } = c.req.valid('json');
            const { token, secret } = await createToken(c.var.service, {
                ...input,
                expiresAt:
                    expiresAt === undefined ? undefined : new Date(expiresAt),
            });
            return c.json({ token: toJson(token), secret }, 201);
        }
    );

    app.openapi(
        createRoute({
            method: 'delete',
            path: '/v1/tokens/{tokenId}',
            operationId: 'revokeToken',
            summary: 'Revoke a personal access token (only while signed in)',
            security,
            request: { params: z.object({ tokenId: TokenIdSchema }) },
            responses: { ...NO_CONTENT, ...ERRORS, ...NOT_FOUND },
        }),
        async (c) => {
            await revokeToken(c.var.service, c.req.valid('param').tokenId);
            return c.body(null, 204);
        }
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/connections',
            operationId: 'listConnections',
            summary: 'List the apps that you let use your account through MCP',
            security,
            responses: {
                200: json(
                    z.object({ connections: z.array(ConnectionSchema) }),
                    'The connected apps'
                ),
                ...ERRORS,
            },
        }),
        async (c) =>
            c.json({ connections: await listConnections(c.var.service) }, 200)
    );

    app.openapi(
        createRoute({
            method: 'delete',
            path: '/v1/connections/{connectionId}',
            operationId: 'revokeConnection',
            summary: 'Disconnect an app (only while signed in)',
            security,
            request: {
                params: z.object({ connectionId: z.string().min(1).max(100) }),
            },
            responses: { ...NO_CONTENT, ...ERRORS, ...NOT_FOUND },
        }),
        async (c) => {
            await revokeConnection(
                c.var.service,
                c.req.valid('param').connectionId
            );
            return c.body(null, 204);
        }
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/admins',
            operationId: 'listAdmins',
            summary: 'List the admins (admins only)',
            security,
            responses: {
                200: json(
                    z.object({ admins: z.array(AdminSchema) }),
                    'The admins'
                ),
                ...ERRORS,
            },
        }),
        async (c) => c.json({ admins: await listAdmins(c.var.service) }, 200)
    );

    app.openapi(
        createRoute({
            method: 'put',
            path: '/v1/admins/{userId}',
            operationId: 'grantAdmin',
            summary: 'Make someone an admin (admins only)',
            security,
            request: { params: userParams },
            responses: { ...NO_CONTENT, ...ERRORS, ...NOT_FOUND },
        }),
        async (c) => {
            await setAdmin(c.var.service, c.req.valid('param').userId, true);
            return c.body(null, 204);
        }
    );

    app.openapi(
        createRoute({
            method: 'delete',
            path: '/v1/admins/{userId}',
            operationId: 'revokeAdmin',
            summary: "Remove someone's admin access (admins only)",
            security,
            request: { params: userParams },
            responses: {
                ...NO_CONTENT,
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            await setAdmin(c.var.service, c.req.valid('param').userId, false);
            return c.body(null, 204);
        }
    );
}
