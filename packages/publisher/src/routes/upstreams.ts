import { createRoute, z } from '@hono/zod-openapi';
import {
    ChangeModesSchema,
    ConfigureProviderSchema,
    ConnectedResourceSchema,
    ConnectMatchingSchema,
    ConnectUpstreamSchema,
    ProviderSchema,
    toJson,
    UpstreamDetailsSchema,
    UpstreamProviderSchema,
    UpstreamSchema,
    UpstreamStateSchema,
    UpstreamTranslationSchema,
} from '../api-schemas.js';
import { ResourceIdSchema } from '../ids.js';
import {
    changeModes,
    checkUpstream,
    configureProvider,
    connectMatching,
    connectUpstream,
    disconnectUpstream,
    dismissUpdate,
    getUpstream,
    listProviders,
    listUpstreams,
    listUpstreamTranslations,
    refreshUpstreams,
} from '../services/upstreams.js';
import {
    body,
    CONFLICT,
    ERRORS,
    json,
    NO_CONTENT,
    NOT_FOUND,
    resourceParams,
    security,
    type App,
} from './common.js';

const PATH = '/v1/resources/{kind}/{id}/upstream';
const limit = z.coerce.number().int().min(1).max(200).default(50);
const STARTED = { 202: { description: 'It has started' } } as const;

/** The last translation of a page, such as "ebible/engwebp". */
export const UpstreamCursorSchema = z
    .string()
    .max(200)
    .transform((cursor, ctx) => {
        const [provider, ...rest] = cursor.split('/');
        const parsed = UpstreamProviderSchema.safeParse(provider);
        if (!parsed.success) {
            ctx.addIssue({ code: 'custom', message: 'Not a cursor' });
            return z.NEVER;
        }
        return { provider: parsed.data, sourceId: rest.join('/') };
    })
    .openapi({
        type: 'string',
        description: 'The `next` of the previous page',
    });

export function registerUpstreamRoutes(app: App) {
    app.openapi(
        createRoute({
            method: 'get',
            path: PATH,
            operationId: 'getResourceUpstream',
            summary: 'See where a translation gets its updates from',
            security,
            request: { params: resourceParams },
            responses: {
                200: json(UpstreamDetailsSchema, 'The source'),
                ...ERRORS,
                ...NOT_FOUND,
            },
        }),
        async (c) => {
            const { upstream, suggestions } = await getUpstream(
                c.var.service,
                c.req.valid('param')
            );
            return c.json(
                { upstream: upstream && toJson(upstream), suggestions },
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: 'put',
            path: PATH,
            operationId: 'connectResourceUpstream',
            summary: 'Keep a translation up to date with a source',
            description:
                'The source is checked every night. Changes that were made here are kept, unless the source has changed the same files. Updates are made on behalf of the user who has set this last.',
            security,
            request: {
                params: resourceParams,
                body: body(ConnectUpstreamSchema),
            },
            responses: {
                200: json(UpstreamSchema, 'The source'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) =>
            c.json(
                toJson(
                    await connectUpstream(
                        c.var.service,
                        c.req.valid('param'),
                        c.req.valid('json')
                    )
                ),
                200
            )
    );

    app.openapi(
        createRoute({
            method: 'delete',
            path: PATH,
            operationId: 'disconnectResourceUpstream',
            summary: 'Stop updating a translation. Its revisions stay',
            security,
            request: { params: resourceParams },
            responses: {
                ...NO_CONTENT,
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            await disconnectUpstream(c.var.service, c.req.valid('param'));
            return c.body(null, 204);
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: `${PATH}/check`,
            operationId: 'checkResourceUpstream',
            summary: 'Look for an update now, instead of in the next night',
            security,
            request: { params: resourceParams },
            responses: {
                ...STARTED,
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            await checkUpstream(c.var.service, c.req.valid('param'));
            return c.body(null, 202);
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: `${PATH}/dismiss`,
            operationId: 'dismissResourceUpdate',
            summary: 'Decide against an update',
            description:
                'The next one is only made once the source has changed again.',
            security,
            request: { params: resourceParams },
            responses: {
                ...NO_CONTENT,
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            await dismissUpdate(c.var.service, c.req.valid('param'));
            return c.body(null, 204);
        }
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/upstreams',
            operationId: 'listUpstreams',
            summary: 'List the translations of your groups that get updates',
            security,
            request: {
                query: z.object({
                    state: UpstreamStateSchema.optional(),
                    provider: UpstreamProviderSchema.optional(),
                    cursor: ResourceIdSchema.optional().openapi({
                        description: 'The `next` of the previous page',
                    }),
                    limit,
                }),
            },
            responses: {
                200: json(
                    z.object({
                        upstreams: z.array(ConnectedResourceSchema),
                        next: z.string().nullable(),
                    }),
                    'The translations'
                ),
                ...ERRORS,
            },
        }),
        async (c) => {
            const { cursor, ...query } = c.req.valid('query');
            const { upstreams, next } = await listUpstreams(c.var.service, {
                ...query,
                after: cursor,
            });
            return c.json({ upstreams: upstreams.map(toJson), next }, 200);
        }
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/upstreams/translations',
            operationId: 'listUpstreamTranslations',
            summary: 'List the translations that the sources have',
            security,
            request: {
                query: z.object({
                    provider: UpstreamProviderSchema.optional(),
                    q: z.string().max(100).optional().openapi({
                        description:
                            'Part of the ID or name, or a language code',
                    }),
                    missing: z
                        .stringbool()
                        .default(false)
                        .openapi({
                            type: 'string',
                            enum: ['true', 'false'],
                            description: 'Only the ones that are not here yet',
                        }),
                    cursor: UpstreamCursorSchema.optional(),
                    limit,
                }),
            },
            responses: {
                200: json(
                    z.object({
                        translations: z.array(UpstreamTranslationSchema),
                        next: z.string().nullable(),
                    }),
                    'The translations'
                ),
                ...ERRORS,
            },
        }),
        async (c) => {
            const { cursor, q, missing, ...query } = c.req.valid('query');
            const { translations, next } = await listUpstreamTranslations(
                c.var.service,
                { ...query, query: q, isMissing: missing, after: cursor }
            );
            return c.json(
                {
                    translations: translations.map(toJson),
                    next: next && `${next.provider}/${next.sourceId}`,
                },
                200
            );
        }
    );

    const providers = z.object({ providers: z.array(ProviderSchema) });

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/upstreams/providers',
            operationId: 'listUpstreamProviders',
            summary: 'List the sources (admins only)',
            security,
            responses: { 200: json(providers, 'The sources'), ...ERRORS },
        }),
        async (c) =>
            c.json(
                { providers: (await listProviders(c.var.service)).map(toJson) },
                200
            )
    );

    app.openapi(
        createRoute({
            method: 'put',
            path: '/v1/upstreams/providers/{provider}',
            operationId: 'configureUpstreamProvider',
            summary:
                'Choose the group that gets drafts of what is new at a source (admins only)',
            security,
            request: {
                params: z.object({ provider: UpstreamProviderSchema }),
                body: body(ConfigureProviderSchema),
            },
            responses: {
                200: json(providers, 'The sources'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            const all = await configureProvider(
                c.var.service,
                c.req.valid('param').provider,
                c.req.valid('json').newGroupId
            );
            return c.json({ providers: all.map(toJson) }, 200);
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/upstreams/refresh',
            operationId: 'refreshUpstreams',
            summary:
                'Look for updates of everything now, instead of in the next night (admins only)',
            security,
            responses: { ...STARTED, ...ERRORS },
        }),
        async (c) => {
            await refreshUpstreams(c.var.service);
            return c.body(null, 202);
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/upstreams/connect',
            operationId: 'connectMatchingUpstreams',
            summary:
                'Connect the published translations of a group with their sources (admins only)',
            description:
                'Only the ones that have the ID and the website that a source has, and that are not connected yet.',
            security,
            request: { body: body(ConnectMatchingSchema) },
            responses: {
                200: json(
                    z.object({ connected: z.number().int() }),
                    'How many were connected'
                ),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            const { groupId, mode } = c.req.valid('json');
            return c.json(
                await connectMatching(c.var.service, groupId, mode),
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/upstreams/mode',
            operationId: 'changeUpstreamModes',
            summary:
                'Change what happens to the updates of a whole group (admins only)',
            description:
                'Updates that are waiting without a reason are published soon after the mode was changed to "publish".',
            security,
            request: { body: body(ChangeModesSchema) },
            responses: {
                200: json(
                    z.object({ changed: z.number().int() }),
                    'How many were changed'
                ),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            const { groupId, mode, includeOff } = c.req.valid('json');
            return c.json(
                await changeModes(c.var.service, groupId, mode, { includeOff }),
                200
            );
        }
    );
}
