import { OpenAPIHono } from '@hono/zod-openapi';
import type { MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { z } from 'zod';
import type { ErrorSchema } from './api-schemas.js';
import { authenticate, touchToken } from './auth/authenticate.js';
import { connect } from './db/client.js';
import { HTTP_STATUS, PublisherError } from './errors.js';
import { getWorkflows, startJob } from './maintenance/jobs.js';
import { CODE_HASHES } from './processor-version.js';
import { getDestination } from './publishing/destination.js';
import type { AppEnv } from './routes/common.js';
import { registerGroupRoutes } from './routes/groups.js';
import { registerHealthRoute } from './routes/health.js';
import { registerPreviewRoute } from './routes/previews.js';
import { registerPublishingRoutes } from './routes/publishing.js';
import { registerResourceRoutes } from './routes/resources.js';
import { registerRevisionRoutes } from './routes/revisions.js';
import { registerSourceRoutes } from './routes/sources.js';
import { registerSystemRoutes } from './routes/system.js';
import { registerUserRoutes } from './routes/users.js';
import type { ServiceContext } from './services/context.js';
import { createMailer } from './services/mailer.js';
import { SourceRepository } from './storage/source-repository.js';
import { UploadSigner } from './storage/upload-signer.js';

function errorBody(error: PublisherError): z.input<typeof ErrorSchema> {
    const { info } = error;
    return {
        error: {
            code: info.code,
            message: error.message,
            ...('issues' in info && { issues: info.issues }),
            ...('requiredScope' in info && {
                requiredScope: info.requiredScope,
            }),
            ...('limit' in info && { limit: info.limit }),
            ...('jobId' in info && { jobId: info.jobId }),
            ...('paths' in info && { paths: info.paths }),
        },
    };
}

function toPublisherError(error: Error): PublisherError {
    if (error instanceof PublisherError) {
        return error;
    }
    // Thrown by Hono for a body that isn't JSON.
    if (error instanceof HTTPException && error.status < 500) {
        return new PublisherError({ code: 'bad_request' });
    }
    console.error('Unexpected error', error);
    return new PublisherError({ code: 'internal' });
}

const FILE_UPLOAD = /^\/v1\/revisions\/[^/]+\/files\//;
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

/** Limits how many requests each user can make, whichever credentials they use. */
async function limitRate(limiter: RateLimit, key: string) {
    const { success } = await limiter.limit({ key });
    if (!success) {
        throw new PublisherError({ code: 'rate_limited' });
    }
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
    const service: ServiceContext = {
        db,
        principal,
        sources,
        staging: env.STAGING_BUCKET,
        uploadSigner: UploadSigner.create({
            accountId: env.R2_ACCOUNT_ID,
            bucket: env.R2_STAGING_BUCKET_NAME,
            accessKeyId: env.R2_ACCESS_KEY_ID,
            secretAccessKey: env.R2_SECRET_ACCESS_KEY,
        }),
        startJob: (job) => startJob(getWorkflows(env), job),
        getDestination: (signal) => getDestination(env, signal),
        codeHashes: CODE_HASHES,
        mailer: createMailer({
            from: env.INVITE_FROM,
            region: env.SES_REGION,
            accessKeyId: env.SES_ACCESS_KEY_ID,
            secretAccessKey: env.SES_SECRET_ACCESS_KEY,
        }),
        dashboardUrl: env.DASHBOARD_URL,
    };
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

    // Everything after this needs a credential.
    app.use('/v1/*', withService);
    app.use('/preview/*', withService);
    registerUserRoutes(app);
    registerGroupRoutes(app);
    registerResourceRoutes(app);
    registerRevisionRoutes(app);
    registerSourceRoutes(app);
    registerPublishingRoutes(app);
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
            'Manages the translations, commentaries and datasets of the Free Use Bible API.',
    },
};
