import { createRoute, z } from '@hono/zod-openapi';
import { cors } from 'hono/cors';
import { PreviewLinkSchema, toJson } from '../api-schemas.js';
import { connect } from '../db/client.js';
import { PublisherError } from '../errors.js';
import { RevisionIdSchema } from '../ids.js';
import { isRecording } from '../imports/audio-paths.js';
import { limitRate } from '../limit-rate.js';
import { createService } from '../services/create.js';
import { openLinkToken } from '../services/links.js';
import {
    createPreviewLink,
    PREVIEW_LINK,
    readLinkedPreview,
    readLinkedRecording,
    readPreview,
    readPreviewRecording,
    type PreviewRecording,
} from '../services/previews.js';
import { SourceRepository } from '../storage/source-repository.js';
import {
    CONFLICT,
    ERRORS,
    json,
    NOT_FOUND,
    security,
    type App,
} from './common.js';

const HEADERS = {
    'Content-Type': 'application/json',
    // The text comes from users, so no browser should ever take it for a page or a script.
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cache-Control': 'private, no-store',
};

function toRecordingResponse({ body, size, range }: PreviewRecording) {
    return new Response(body, {
        status: range ? 206 : 200,
        headers: {
            ...HEADERS,
            'Content-Type': 'audio/mpeg',
            'Accept-Ranges': 'bytes',
            'Content-Length': String(range?.length ?? size),
            ...(range && {
                'Content-Range': `bytes ${range.offset}-${range.offset + range.length - 1}/${size}`,
            }),
        },
    });
}

/**
 * Serves the preview of a revision. It isn't in the OpenAPI document, because its files are the ones of the public API.
 */
export function registerPreviewRoute(app: App) {
    app.get('/preview/:revisionId/api/*', async (c) => {
        const revisionId = RevisionIdSchema.safeParse(
            c.req.param('revisionId')
        );
        if (!revisionId.success) {
            throw new PublisherError({ code: 'not_found', what: 'revision' });
        }
        if (isRecording(c.req.path)) {
            return toRecordingResponse(
                await readPreviewRecording(
                    c.var.service,
                    revisionId.data,
                    c.req.path,
                    c.req.header('Range')
                )
            );
        }
        const file = await readPreview(
            c.var.service,
            revisionId.data,
            c.req.path
        );
        return c.body(file, 200, HEADERS);
    });

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/revisions/{revisionId}/preview-link',
            operationId: 'createPreviewLink',
            summary:
                'Make a link to the preview that works without signing in, for a week',
            description:
                'Everyone who has the link can read the revision until it expires, or until the user who made it can no longer read it.',
            security,
            request: { params: z.object({ revisionId: RevisionIdSchema }) },
            responses: {
                201: json(PreviewLinkSchema, 'The link'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) =>
            c.json(
                toJson(
                    await createPreviewLink(
                        c.var.service,
                        c.req.valid('param').revisionId
                    )
                ),
                201
            )
    );
}

/** Serves the links that `createPreviewLink()` makes. Apps on other websites can use them, like the public API. */
export function registerPreviewLinkRoute(app: App) {
    const path = `/preview/:token{${PREVIEW_LINK.prefix}[^/]+}/api/*` as const;
    app.use(path, cors());
    app.get(path, async (c) => {
        const { env } = c;
        const address = c.req.header('CF-Connecting-IP') ?? 'unknown';
        await limitRate(env.READ_LIMITER, `ip:${address}`);
        const token = c.req.param('token');
        const db = connect(env.HYPERDRIVE.connectionString);
        const { principal, target } = await openLinkToken(
            db,
            env.OAUTH_KV,
            PREVIEW_LINK,
            token
        );
        const sources = new SourceRepository(
            db,
            env.SOURCES_BUCKET,
            env.STAGING_BUCKET
        );
        const service = createService(env, { db, principal, sources });
        const { revisionId } = target;
        if (isRecording(c.req.path)) {
            return toRecordingResponse(
                await readLinkedRecording(
                    service,
                    revisionId,
                    token,
                    c.req.path,
                    c.req.header('Range')
                )
            );
        }
        const file = await readLinkedPreview(
            service,
            revisionId,
            token,
            c.req.path
        );
        return c.body(file, 200, HEADERS);
    });
}
