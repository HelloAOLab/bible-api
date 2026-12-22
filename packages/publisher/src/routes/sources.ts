import { createRoute, z } from '@hono/zod-openapi';
import {
    PurgeSourceSchema,
    SourceDetailsSchema,
    SourceVersionSchema,
    toJson,
} from '../api-schemas.js';
import {
    getSource,
    getSourceFile,
    getSourceZip,
    listSources,
    purgeSource,
} from '../services/sources.js';
import {
    body,
    CONFLICT,
    ERRORS,
    file,
    GONE,
    json,
    NOT_FOUND,
    optionalSecurity,
    resourceParams,
    security,
    type App,
} from './common.js';

const versionParams = resourceParams.extend({
    number: z.coerce
        .number()
        .int()
        .positive()
        .max(2 ** 31 - 1),
});

/** For downloads. The browser must never show them as a page, because anyone in a group can upload anything. */
function downloadHeaders(name: string, type: string): Record<string, string> {
    return {
        'Content-Type': type,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
        'X-Content-Type-Options': 'nosniff',
    };
}

export function registerSourceRoutes(app: App) {
    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/resources/{kind}/{id}/sources',
            operationId: 'listSources',
            summary: 'List every version of the sources, newest first',
            security: optionalSecurity,
            request: { params: resourceParams },
            responses: {
                200: json(
                    z.object({ versions: z.array(SourceVersionSchema) }),
                    'The versions'
                ),
                ...ERRORS,
                ...NOT_FOUND,
            },
        }),
        async (c) => {
            const versions = await listSources(
                c.var.reader,
                c.req.valid('param')
            );
            return c.json({ versions: versions.map(toJson) }, 200);
        }
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/resources/{kind}/{id}/sources/{number}',
            operationId: 'getSource',
            summary: 'Get a version of the sources, with its files',
            security: optionalSecurity,
            request: { params: versionParams },
            responses: {
                200: json(SourceDetailsSchema, 'The version'),
                ...ERRORS,
                ...NOT_FOUND,
            },
        }),
        async (c) => {
            const { number, ...key } = c.req.valid('param');
            const { version, files } = await getSource(
                c.var.reader,
                key,
                number
            );
            return c.json({ version: toJson(version), files }, 200);
        }
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/resources/{kind}/{id}/sources/{number}/files/{path}',
            operationId: 'getSourceFile',
            summary: 'Download one file of a version',
            security: optionalSecurity,
            request: {
                params: versionParams.extend({
                    path: z.string().openapi({
                        description:
                            'The path of the file. Encode slashes as %2F',
                    }),
                }),
            },
            responses: {
                200: file('The file', 'application/octet-stream'),
                ...ERRORS,
                ...NOT_FOUND,
                ...GONE,
            },
        }),
        async (c) => {
            const { number, path, ...key } = c.req.valid('param');
            const { file, body } = await getSourceFile(
                c.var.reader,
                key,
                number,
                path
            );
            return c.body(body, 200, {
                ...downloadHeaders(
                    path.split('/').at(-1) ?? path,
                    'application/octet-stream'
                ),
                'Content-Length': String(file.size),
                ETag: `"${file.sha256}"`,
            });
        }
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/resources/{kind}/{id}/sources/{number}/zip',
            operationId: 'getSourceZip',
            summary: 'Download a version as a zip',
            security: optionalSecurity,
            request: { params: versionParams },
            responses: {
                200: file('The zip', 'application/zip'),
                ...ERRORS,
                ...NOT_FOUND,
                ...GONE,
            },
        }),
        async (c) => {
            const { number, ...key } = c.req.valid('param');
            const { stream, done } = await getSourceZip(
                c.var.reader,
                key,
                number
            );
            c.executionCtx.waitUntil(
                done.catch((error: unknown) => {
                    console.error('Could not send a zip', key, number, error);
                })
            );
            return c.body(
                stream,
                200,
                downloadHeaders(`${key.id}-v${number}.zip`, 'application/zip')
            );
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/resources/{kind}/{id}/sources/{number}/purge',
            operationId: 'purgeSource',
            summary: 'Remove the files of a version for good (admins only)',
            security,
            request: { params: versionParams, body: body(PurgeSourceSchema) },
            responses: {
                200: json(SourceVersionSchema, 'The purged version'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
                ...GONE,
            },
        }),
        async (c) => {
            const { number, ...key } = c.req.valid('param');
            return c.json(
                toJson(
                    await purgeSource(
                        c.var.service,
                        key,
                        number,
                        c.req.valid('json').reason
                    )
                ),
                200
            );
        }
    );
}
