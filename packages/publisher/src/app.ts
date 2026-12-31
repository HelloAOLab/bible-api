import { OpenAPIHono } from '@hono/zod-openapi';
import type { MiddlewareHandler } from 'hono';
import { authenticate, touchToken } from './auth/authenticate.js';
import { connect } from './db/client.js';
import { errorBody, toPublisherError } from './error-body.js';
import { HTTP_STATUS, PublisherError } from './errors.js';
import { limitRate } from './limit-rate.js';
import { registerConfigRoute } from './routes/config.js';
import { registerDownloadRoute } from './routes/downloads.js';
import type { AppEnv } from './routes/common.js';
import { registerGroupRoutes } from './routes/groups.js';
import { registerHealthRoute } from './routes/health.js';
import {
    registerPreviewLinkRoute,
    registerPreviewRoute,
} from './routes/previews.js';
import { registerProposalRoutes } from './routes/proposals.js';
import { registerPublishingRoutes } from './routes/publishing.js';
import { registerResourceRoutes } from './routes/resources.js';
import { registerRevisionRoutes } from './routes/revisions.js';
import { registerSourceRoutes } from './routes/sources.js';
import { registerSystemRoutes } from './routes/system.js';
import { registerUpstreamRoutes } from './routes/upstreams.js';
import { registerUserRoutes } from './routes/users.js';
import { createService } from './services/create.js';
import { SourceRepository } from './storage/source-repository.js';

const FILE_UPLOAD = /^\/v1\/(revisions|proposals)\/[^/]+\/files\//;
/** The CLI sends one of these for each of its translations. */
const SYNC = /^\/v1\/system\/publications\//;
/** What people can read without signing in, if the resource's group allows it. */
const SOURCES = /^\/v1\/resources\/[^/]+\/[^/]+\/sources(\/|$)/;

function limiterFor(env: Env, method: string, path: string): RateLimit {
    if (method === 'GET' || method === 'HEAD') {
        return env.READ_LIMITER;
    }
    if (SYNC.test(path)) {
        return env.SYNC_LIMITER;
    }
    return method === 'PUT' && FILE_UPLOAD.test(path)
        ? env.UPLOAD_LIMITER
        : env.WRITE_LIMITER;
}

/** Connects to the database and authenticates every request to the API. */
const withService: MiddlewareHandler<AppEnv> = async (c, next) => {
    const { env } = c;
    const { method, path } = c.req;
    const authorization = c.req.header('Authorization');
    const limiter = limiterFor(env, method, path);
    const db = connect(env.HYPERDRIVE.connectionString);
    const sources = new SourceRepository(
        db,
        env.SOURCES_BUCKET,
        env.STAGING_BUCKET
    );

    if (!authorization && method === 'GET' && SOURCES.test(path)) {
        const address = c.req.header('CF-Connecting-IP') ?? 'unknown';
        await limitRate(limiter, `ip:${address}`);
        c.set('reader', { db, principal: null, sources });
        await next();
        return;
    }

    const principal = await authenticate(db, authorization, env.SUPABASE_URL);
    c.executionCtx.waitUntil(
        touchToken(db, principal).catch((error: unknown) => {
            console.error('Could not record the use of a token', error);
        })
    );
    await limitRate(limiter, principal.userId);
    const service = createService(env, { db, principal, sources });
    c.set('service', service);
    c.set('reader', service);
    await next();
};

const OPENAPI_PATH = '/v1/openapi.json';

export function createApp() {
    const app = new OpenAPIHono<AppEnv>({
        defaultHook: (result) => {
            if (!result.success) {
                throw new PublisherError({
                    code: 'validation_failed',
                    issues: result.error.issues.map((issue) => ({
                        path: issue.path.join('.') || result.target,
                        message: issue.message,
                    })),
                });
            }
        },
    });

    app.onError((error, c) => {
        const publisherError = toPublisherError(error);
        return c.json(
            errorBody(publisherError),
            HTTP_STATUS[publisherError.info.code]
        );
    });
    app.notFound((c) =>
        c.json(
            errorBody(new PublisherError({ code: 'not_found', what: 'page' })),
            404
        )
    );

    registerHealthRoute(app);
    app.openAPIRegistry.registerComponent('securitySchemes', 'bearer', {
        type: 'http',
        scheme: 'bearer',
        description:
            'A Supabase access token, or a personal access token (fubp_…)',
    });
    app.doc31(OPENAPI_PATH, OPENAPI_INFO);

    registerConfigRoute(app);
    registerDownloadRoute(app);
    registerPreviewLinkRoute(app);

    // Everything after this needs a credential.
    app.use('/v1/*', withService);
    app.use('/preview/*', withService);
    registerUserRoutes(app);
    registerGroupRoutes(app);
    registerResourceRoutes(app);
    registerRevisionRoutes(app);
    registerSourceRoutes(app);
    registerPublishingRoutes(app);
    registerProposalRoutes(app);
    registerUpstreamRoutes(app);
    registerSystemRoutes(app);
    registerPreviewRoute(app);
    return app;
}

export const OPENAPI_INFO = {
    openapi: '3.1.0',
    info: {
        title: 'Free Use Bible API publisher',
        version: '1',
        description:
            'Manages the translations, commentaries, datasets and authors of the Free Use Bible API.',
    },
};
