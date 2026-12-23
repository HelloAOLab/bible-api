import type { OAuthHelpers } from '@cloudflare/workers-oauth-provider';
import { z, type OpenAPIHono } from '@hono/zod-openapi';
import { ErrorSchema, ResourceKindSchema } from '../api-schemas.js';
import { ResourceIdSchema } from '../ids.js';
import type { ReadContext, ServiceContext } from '../services/context.js';

/** What handlers of requests get. The OAuth provider adds its helpers (see src/index.ts). */
export interface RequestEnv extends Env {
    OAUTH_PROVIDER: OAuthHelpers;
}

export interface AppEnv {
    Bindings: RequestEnv;
    Variables: {
        /** Only set if someone is signed in. That's always the case, except for the routes that use `reader`. */
        service: ServiceContext;
        reader: ReadContext;
    };
}
export type App = OpenAPIHono<AppEnv>;

export function json<T>(schema: T, description: string) {
    return { description, content: { 'application/json': { schema } } };
}

export function body<T>(schema: T) {
    return {
        required: true,
        content: { 'application/json': { schema } },
    } as const;
}

const error = (description: string) => json(ErrorSchema, description);

/** The errors that every route can respond with. The codes are in the body. */
export const ERRORS = {
    401: error('The credential is missing, expired, revoked or not valid'),
    403: error('Not allowed for this user or token'),
    422: error('The request is not valid'),
    429: error('Too many requests'),
} as const;

export const NOT_FOUND = { 404: error('It does not exist') } as const;
export const CONFLICT = {
    409: error('It conflicts with the current state'),
} as const;
export const TOO_LARGE = {
    413: error('It exceeds a limit, which the response names'),
} as const;
export const GONE = {
    410: error("It has expired, or isn't available any more"),
} as const;
export const UNAVAILABLE = {
    503: error('A service that it needs is not set up, or is busy'),
} as const;
export const NO_CONTENT = { 204: { description: 'Done' } } as const;

export const security = [{ bearer: [] }];

/** For routes that can also be used without signing in. */
export const optionalSecurity = [{ bearer: [] }, {}];

export const resourceParams = z.object({
    kind: ResourceKindSchema,
    id: ResourceIdSchema,
});

export function file(description: string, type: string) {
    return {
        description,
        content: {
            [type]: { schema: z.string().openapi({ format: 'binary' }) },
        },
    };
}

/** For downloads. The browser must never show them as a page, because anyone in a group can upload anything. */
export function downloadHeaders(
    name: string,
    type: string
): Record<string, string> {
    return {
        'Content-Type': type,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
        'X-Content-Type-Options': 'nosniff',
    };
}
