import { createRoute, z } from '@hono/zod-openapi';
import {
    CliPublicationSchema,
    DestinationQuerySchema,
    PublicationSchema,
    PublicationSummarySchema,
    ResourceKeySchema,
} from '../api-schemas.js';
import {
    getPublication,
    listOwnedIds,
    listPublications,
    putCliPublication,
    rebuildDestination,
    removeCliPublication,
} from '../services/system.js';
import {
    body,
    CONFLICT,
    ERRORS,
    json,
    NO_CONTENT,
    NOT_FOUND,
    resourceParams,
    security,
    UNAVAILABLE,
    type App,
} from './common.js';

/** What the CLI uses when it syncs to the same bucket. Admins only. */
export function registerSystemRoutes(app: App) {
    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/system/owned-ids',
            operationId: 'listOwnedIds',
            summary: 'List the resources that the CLI has to leave alone',
            security,
            responses: {
                200: json(
                    z.object({ resources: z.array(ResourceKeySchema) }),
                    'The resources'
                ),
                ...ERRORS,
            },
        }),
        async (c) =>
            c.json({ resources: await listOwnedIds(c.var.service) }, 200)
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/system/publications',
            operationId: 'listPublications',
            summary: 'List everything that is in the destination',
            security,
            request: { query: DestinationQuerySchema },
            responses: {
                200: json(
                    z.object({
                        publications: z.array(PublicationSummarySchema),
                    }),
                    'The publications'
                ),
                ...ERRORS,
                ...UNAVAILABLE,
            },
        }),
        async (c) => {
            const publications = await listPublications(
                c.var.service,
                c.req.valid('query').destination
            );
            return c.json({ publications }, 200);
        }
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/system/publications/{kind}/{id}',
            operationId: 'getPublication',
            summary:
                'Get a publication with its files and its parts of the merged files',
            security,
            request: { params: resourceParams, query: DestinationQuerySchema },
            responses: {
                200: json(PublicationSchema, 'The publication'),
                ...ERRORS,
                ...NOT_FOUND,
                ...UNAVAILABLE,
            },
        }),
        async (c) =>
            c.json(
                await getPublication(
                    c.var.service,
                    c.req.valid('param'),
                    c.req.valid('query').destination
                ),
                200
            )
    );

    app.openapi(
        createRoute({
            method: 'put',
            path: '/v1/system/publications/{kind}/{id}',
            operationId: 'putCliPublication',
            summary: 'Record what the CLI has uploaded for a resource',
            security,
            request: {
                params: resourceParams,
                body: body(CliPublicationSchema),
            },
            responses: {
                ...NO_CONTENT,
                ...ERRORS,
                ...CONFLICT,
                ...UNAVAILABLE,
            },
        }),
        async (c) => {
            await putCliPublication(
                c.var.service,
                c.req.valid('param'),
                c.req.valid('json')
            );
            return c.body(null, 204);
        }
    );

    app.openapi(
        createRoute({
            method: 'delete',
            path: '/v1/system/publications/{kind}/{id}',
            operationId: 'removeCliPublication',
            summary:
                'Record that the CLI removes a resource. Rebuild before deleting its files',
            security,
            request: { params: resourceParams, query: DestinationQuerySchema },
            responses: {
                ...NO_CONTENT,
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
                ...UNAVAILABLE,
            },
        }),
        async (c) => {
            await removeCliPublication(
                c.var.service,
                c.req.valid('param'),
                c.req.valid('query').destination
            );
            return c.body(null, 204);
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/system/destinations/{destination}/rebuild',
            operationId: 'rebuildDestination',
            summary:
                'Rebuild the merged files, such as available_translations.json, and wait until it is done',
            security,
            request: { params: DestinationQuerySchema },
            responses: {
                200: json(
                    z.object({
                        uploaded: z.array(z.string()).openapi({
                            description: 'The files that changed',
                        }),
                    }),
                    'It is done'
                ),
                ...ERRORS,
                ...UNAVAILABLE,
            },
        }),
        async (c) => {
            const uploaded = await rebuildDestination(
                c.var.service,
                c.req.valid('param').destination
            );
            return c.json({ uploaded }, 200);
        }
    );
}
