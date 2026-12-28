import { createRoute, z } from '@hono/zod-openapi';
import {
    CreateRevisionSchema,
    CreateUploadUrlsSchema,
    ImportUrlSchema,
    JobSchema,
    RevisionDetailsSchema,
    BookDiffSchema,
    BookIdSchema,
    DiffAgainstSchema,
    RevisionDiffSchema,
    RevisionFileSchema,
    RevisionSchema,
    RevisionSummarySchema,
    toJson,
    toRevision,
    toRevisionSummary,
    UpdateRevisionSchema,
    UploadUrlsSchema,
} from '../api-schemas.js';
import { JobIdSchema, RevisionIdSchema } from '../ids.js';
import { LIMITS } from '../limits.js';
import { diffRevision, diffRevisionBook } from '../services/diff.js';
import { getJob } from '../services/jobs.js';
import {
    createRevision,
    createUploadUrls,
    deleteRevisionFile,
    getRevision,
    importFromUrl,
    listRevisions,
    putRevisionFile,
    readRevisionFile,
    submitRevision,
    updateRevision,
} from '../services/revisions.js';
import {
    body,
    CONFLICT,
    downloadHeaders,
    ERRORS,
    file,
    GONE,
    json,
    NO_CONTENT,
    NOT_FOUND,
    resourceParams,
    security,
    TOO_LARGE,
    type App,
} from './common.js';

const revisionParams = z.object({ revisionId: RevisionIdSchema });
const diffQuery = z.object({ against: DiffAgainstSchema });
const fileParams = revisionParams.extend({
    path: z.string().openapi({
        description: 'The path of the file. Encode slashes as %2F',
        example: 'GEN.usfm',
    }),
});

export function registerRevisionRoutes(app: App) {
    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/resources/{kind}/{id}/revisions',
            operationId: 'listRevisions',
            summary: 'List the revisions of a resource, newest first',
            security,
            request: { params: resourceParams },
            responses: {
                200: json(
                    z.object({ revisions: z.array(RevisionSummarySchema) }),
                    'The revisions'
                ),
                ...ERRORS,
                ...NOT_FOUND,
            },
        }),
        async (c) => {
            const revisions = await listRevisions(
                c.var.service,
                c.req.valid('param')
            );
            return c.json({ revisions: revisions.map(toRevisionSummary) }, 200);
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/resources/{kind}/{id}/revisions',
            operationId: 'createRevision',
            summary: 'Start a new revision. Upload its files, then submit it',
            security,
            request: {
                params: resourceParams,
                body: body(CreateRevisionSchema),
            },
            responses: {
                201: json(RevisionSchema, 'The new revision'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
                ...GONE,
            },
        }),
        async (c) =>
            c.json(
                toRevision(
                    await createRevision(
                        c.var.service,
                        c.req.valid('param'),
                        c.req.valid('json')
                    )
                ),
                201
            )
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/revisions/{revisionId}',
            operationId: 'getRevision',
            summary: 'Get a revision, with its files and its import report',
            security,
            request: { params: revisionParams },
            responses: {
                200: json(RevisionDetailsSchema, 'The revision'),
                ...ERRORS,
                ...NOT_FOUND,
            },
        }),
        async (c) => {
            const { revision, files, job } = await getRevision(
                c.var.service,
                c.req.valid('param').revisionId
            );
            return c.json(
                {
                    revision: toRevision(revision),
                    files,
                    job: job && toJson(job),
                },
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: 'patch',
            path: '/v1/revisions/{revisionId}',
            operationId: 'updateRevision',
            summary:
                'Change what a revision says about its changes, until it is submitted',
            security,
            request: {
                params: revisionParams,
                body: body(UpdateRevisionSchema),
            },
            responses: {
                200: json(RevisionSchema, 'The revision'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) =>
            c.json(
                toRevision(
                    await updateRevision(
                        c.var.service,
                        c.req.valid('param').revisionId,
                        c.req.valid('json')
                    )
                ),
                200
            )
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/revisions/{revisionId}/diff',
            operationId: 'diffRevision',
            summary:
                'Get what publishing the revision would change, or what is different from the version before it',
            security,
            request: { params: revisionParams, query: diffQuery },
            responses: {
                200: json(RevisionDiffSchema, 'The changes'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) =>
            c.json(
                await diffRevision(
                    c.var.service,
                    c.req.valid('param').revisionId,
                    c.req.valid('query').against
                ),
                200
            )
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/revisions/{revisionId}/diff/{bookId}',
            operationId: 'diffRevisionBook',
            summary:
                'Get every difference in one book: verses, headings, footnotes and formatting',
            security,
            request: {
                params: revisionParams.extend({ bookId: BookIdSchema }),
                query: diffQuery,
            },
            responses: {
                200: json(BookDiffSchema, 'The changes'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            const { revisionId, bookId } = c.req.valid('param');
            const { against } = c.req.valid('query');
            return c.json(
                await diffRevisionBook(
                    c.var.service,
                    revisionId,
                    bookId,
                    against
                ),
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: 'put',
            path: '/v1/revisions/{revisionId}/files/{path}',
            operationId: 'putRevisionFile',
            summary: 'Add or replace a file of a revision',
            description: `The body is the file. It can have at most ${LIMITS.inline_file_size} bytes. Use upload URLs for larger ones.`,
            security,
            request: {
                params: fileParams,
                body: {
                    required: true,
                    content: file('', 'application/octet-stream').content,
                },
            },
            responses: {
                200: json(RevisionFileSchema, 'The file'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
                ...TOO_LARGE,
            },
        }),
        async (c) => {
            const { revisionId, path } = c.req.valid('param');
            return c.json(
                await putRevisionFile(
                    c.var.service,
                    revisionId,
                    path,
                    c.req.raw.body
                ),
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/revisions/{revisionId}/files/{path}',
            operationId: 'getRevisionFile',
            summary: 'Read a file of a revision that was not submitted yet',
            description:
                'The files of a submitted revision are the ones of the source version with the same number.',
            security,
            request: { params: fileParams },
            responses: {
                200: file('The file', 'application/octet-stream'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            const { revisionId, path } = c.req.valid('param');
            const { file, body } = await readRevisionFile(
                c.var.service,
                revisionId,
                path
            );
            return c.body(body, 200, {
                ...downloadHeaders(
                    path.split('/').at(-1) ?? path,
                    'application/octet-stream'
                ),
                'Content-Length': String(file.size),
                'Cache-Control': 'private, no-store',
            });
        }
    );
    app.openapi(
        createRoute({
            method: 'delete',
            path: '/v1/revisions/{revisionId}/files/{path}',
            operationId: 'deleteRevisionFile',
            summary: 'Remove a file from a revision',
            description:
                'If the path ends with "/", such as "audio/hays/", everything in that folder is removed.',
            security,
            request: { params: fileParams },
            responses: {
                ...NO_CONTENT,
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            const { revisionId, path } = c.req.valid('param');
            await deleteRevisionFile(c.var.service, revisionId, path);
            return c.body(null, 204);
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/revisions/{revisionId}/upload-urls',
            operationId: 'createUploadUrls',
            summary:
                'Get URLs to upload files to, which are valid for 15 minutes',
            security,
            request: {
                params: revisionParams,
                body: body(CreateUploadUrlsSchema),
            },
            responses: {
                200: json(UploadUrlsSchema, 'A URL for each file'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
                ...TOO_LARGE,
                503: { ...ERRORS[422], description: 'Not set up' },
            },
        }),
        async (c) => {
            const { uploads, expiresAt } = await createUploadUrls(
                c.var.service,
                c.req.valid('param').revisionId,
                c.req.valid('json').files
            );
            return c.json({ uploads, expiresAt: expiresAt.toISOString() }, 200);
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/revisions/{revisionId}/import-url',
            operationId: 'importUrl',
            summary: 'Add the files of a zip from a website, or a single file',
            security,
            request: { params: revisionParams, body: body(ImportUrlSchema) },
            responses: {
                200: json(
                    z.object({ files: z.array(RevisionFileSchema) }),
                    'The files that were added'
                ),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
                ...TOO_LARGE,
            },
        }),
        async (c) =>
            c.json(
                {
                    files: await importFromUrl(
                        c.var.service,
                        c.req.valid('param').revisionId,
                        c.req.valid('json')
                    ),
                },
                200
            )
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/revisions/{revisionId}/submit',
            operationId: 'submitRevision',
            summary: 'Store the files permanently, and check them',
            description:
                "The revision's files can't be changed afterwards. The job ends when the revision is ready or failed.",
            security,
            request: { params: revisionParams },
            responses: {
                202: json(JobSchema, 'The job that imports the revision'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) =>
            c.json(
                toJson(
                    await submitRevision(
                        c.var.service,
                        c.req.valid('param').revisionId
                    )
                ),
                202
            )
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/jobs/{jobId}',
            operationId: 'getJob',
            summary: 'Get the state of a job',
            security,
            request: { params: z.object({ jobId: JobIdSchema }) },
            responses: {
                200: json(JobSchema, 'The job'),
                ...ERRORS,
                ...NOT_FOUND,
            },
        }),
        async (c) =>
            c.json(
                toJson(await getJob(c.var.service, c.req.valid('param').jobId)),
                200
            )
    );
}
