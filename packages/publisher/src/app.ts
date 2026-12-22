import { OpenAPIHono } from '@hono/zod-openapi';
import type { MiddlewareHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import type { z } from 'zod';
import type { ErrorSchema } from './api-schemas.js';
import { authenticate, touchToken } from './auth/authenticate.js';
import { connect } from './db/client.js';
import { HTTP_STATUS, PublisherError } from './errors.js';
import type { Principal } from './principal.js';
import type { AppEnv } from './routes/common.js';
import { registerGroupRoutes } from './routes/groups.js';
import { registerHealthRoute } from './routes/health.js';
import { registerResourceRoutes } from './routes/resources.js';
import { registerUserRoutes } from './routes/users.js';
import { createMailer } from './services/mailer.js';

function errorBody(error: PublisherError): z.input<typeof ErrorSchema> {
    const { info } = error;
    return {
        error: {
            code: info.code,
            message: error.message,
            ...(info.code === 'validation_failed' && { issues: info.issues }),
            ...(info.code === 'insufficient_scope' && {
                requiredScope: info.requiredScope,
            }),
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

/** Limits how many requests each user can make, whichever credentials they use. */
async function limitRate(env: Env, method: string, principal: Principal) {
    const limiter =
        method === 'GET' || method === 'HEAD'
            ? env.READ_LIMITER
            : env.WRITE_LIMITER;
    const { success } = await limiter.limit({ key: principal.userId });
    if (!success) {
        throw new PublisherError({ code: 'rate_limited' });
    }
}

/** Connects to the database and authenticates every request to the API. */
const withService: MiddlewareHandler<AppEnv> = async (c, next) => {
    const db = connect(c.env.HYPERDRIVE.connectionString);
    const principal = await authenticate(
        db,
        c.req.header('Authorization'),
        c.env.SUPABASE_URL
    );
    c.executionCtx.waitUntil(
        touchToken(db, principal).catch((error: unknown) => {
            console.error('Could not record the use of a token', error);
        })
    );
    await limitRate(c.env, c.req.method, principal);
    c.set('service', {
        db,
        principal,
        mailer: createMailer(c.env.RESEND_API_KEY, c.env.INVITE_FROM),
        dashboardUrl: c.env.DASHBOARD_URL,
    });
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
    registerUserRoutes(app);
    registerGroupRoutes(app);
    registerResourceRoutes(app);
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
