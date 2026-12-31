import { createRoute, z } from '@hono/zod-openapi';
import {
    AuditEntrySchema,
    CreateResourceSchema,
    JobSchema,
    MoveResourceSchema,
    ResourceKindSchema,
    ResourceSchema,
    ResourceStatusSchema,
    toJson,
    UpdateResourceSchema,
} from '../api-schemas.js';
import { GroupIdSchema } from '../ids.js';
import { listAudit } from '../services/audit.js';
import { resourceTarget } from '../services/context.js';
import { deleteResource } from '../services/publishing.js';
import {
    createResource,
    getResource,
    listResources,
    moveResource,
    updateResource,
} from '../services/resources.js';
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

const limit = z.coerce.number().int().min(1).max(200).default(50);

/** The key of the last resource of a page, such as "translation/eng_kjv". */
const ResourceCursorSchema = z
    .string()
    .transform((cursor, ctx) => {
        const [kind, id, ...rest] = cursor.split('/');
        const key = resourceParams.safeParse({ kind, id });
        if (!key.success || rest.length > 0) {
            ctx.addIssue({ code: 'custom', message: 'Not a cursor' });
            return z.NEVER;
        }
        return key.data;
    })
    .openapi({
        type: 'string',
        description: 'The `next` of the previous page',
    });

export function registerResourceRoutes(app: App) {
    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/resources',
            operationId: 'listResources',
            summary:
                "List the resources of the Free Use Bible API, and all of your groups' resources",
            security,
            request: {
                query: z.object({
                    group: GroupIdSchema.optional(),
                    kind: ResourceKindSchema.optional(),
                    status: ResourceStatusSchema.optional(),
                    q: z.string().max(100).optional().openapi({
                        description: 'Part of the ID',
                    }),
                    cursor: ResourceCursorSchema.optional(),
                    limit,
                }),
            },
            responses: {
                200: json(
                    z.object({
                        resources: z.array(ResourceSchema),
                        next: z.string().nullable(),
                    }),
                    'A page of resources'
                ),
                ...ERRORS,
            },
        }),
        async (c) => {
            const { group, kind, status, q, cursor, limit } =
                c.req.valid('query');
            const { resources, next } = await listResources(c.var.service, {
                groupId: group,
                kind,
                status,
                query: q,
                after: cursor,
                limit,
            });
            return c.json(
                {
                    resources: resources.map(toJson),
                    next: next && resourceTarget(next.kind, next.id),
                },
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/resources',
            operationId: 'createResource',
            summary: 'Create a draft resource in a group',
            security,
            request: { body: body(CreateResourceSchema) },
            responses: {
                201: json(ResourceSchema, 'The new resource'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
                ...UNAVAILABLE,
            },
        }),
        async (c) =>
            c.json(
                toJson(
                    await createResource(c.var.service, c.req.valid('json'))
                ),
                201
            )
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/resources/{kind}/{id}',
            operationId: 'getResource',
            summary: 'Get a resource',
            security,
            request: { params: resourceParams },
            responses: {
                200: json(ResourceSchema, 'The resource'),
                ...ERRORS,
                ...NOT_FOUND,
            },
        }),
        async (c) =>
            c.json(
                toJson(await getResource(c.var.service, c.req.valid('param'))),
                200
            )
    );

    app.openapi(
        createRoute({
            method: 'patch',
            path: '/v1/resources/{kind}/{id}',
            operationId: 'updateResource',
            summary:
                "Change a resource's settings. The ID only until it's published",
            security,
            request: {
                params: resourceParams,
                body: body(UpdateResourceSchema),
            },
            responses: {
                200: json(ResourceSchema, 'The changed resource'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) =>
            c.json(
                toJson(
                    await updateResource(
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
            path: '/v1/resources/{kind}/{id}',
            operationId: 'deleteResource',
            summary:
                "Delete a resource. Its ID can't be reused. If it's published, a job unpublishes it first",
            security,
            request: { params: resourceParams },
            responses: {
                202: json(JobSchema, 'The job that deletes it'),
                ...NO_CONTENT,
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            const job = await deleteResource(
                c.var.service,
                c.req.valid('param')
            );
            return job ? c.json(toJson(job), 202) : c.body(null, 204);
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/resources/{kind}/{id}/move',
            operationId: 'moveResource',
            summary: 'Move a resource to another group (admins only)',
            security,
            request: {
                params: resourceParams,
                body: body(MoveResourceSchema),
            },
            responses: {
                200: json(ResourceSchema, 'The moved resource'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) =>
            c.json(
                toJson(
                    await moveResource(
                        c.var.service,
                        c.req.valid('param'),
                        c.req.valid('json').groupId
                    )
                ),
                200
            )
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/audit',
            operationId: 'listAudit',
            summary: 'Read the audit log, newest first',
            security,
            request: {
                query: z.object({
                    group: GroupIdSchema.optional().openapi({
                        description: 'Only admins can leave this out',
                    }),
                    target: z.string().max(200).optional().openapi({
                        example: 'translation/eng_kjv',
                    }),
                    before: z.coerce.number().int().positive().optional(),
                    limit,
                }),
            },
            responses: {
                200: json(
                    z.object({
                        entries: z.array(AuditEntrySchema),
                        next: z.number().int().nullable().openapi({
                            description: 'The `before` of the next page',
                        }),
                    }),
                    'A page of entries'
                ),
                ...ERRORS,
            },
        }),
        async (c) => {
            const { group, ...input } = c.req.valid('query');
            const { entries, next } = await listAudit(c.var.service, {
                groupId: group,
                ...input,
            });
            return c.json({ entries: entries.map(toJson), next }, 200);
        }
    );
}
