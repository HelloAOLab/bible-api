import type { OpenAPIHono } from '@hono/zod-openapi';
import { ErrorSchema } from '../api-schemas.js';
import type { ServiceContext } from '../services/context.js';

export interface AppEnv {
    Bindings: Env;
    Variables: { service: ServiceContext };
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
export const GONE = { 410: error('It has expired') } as const;
export const NO_CONTENT = { 204: { description: 'Done' } } as const;

export const security = [{ bearer: [] }];
