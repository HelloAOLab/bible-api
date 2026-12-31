import createClient, { type Client, type Middleware } from 'openapi-fetch';
import type { components, paths } from './schema.js';

export type { components, paths };
export type PublisherSchemas = components['schemas'];
export type PublisherClient = Client<paths>;

export interface PublisherClientOptions {
    /** The URL of the publisher, without a path. */
    baseUrl: string;
    /**
     * A personal access token, or a function that gets the current Supabase access token.
     * It's called for every request, because access tokens expire. Null sends the request without one.
     */
    token: string | (() => string | null | Promise<string | null>);
    fetch?: typeof globalThis.fetch;
}

/**
 * Creates a client for the publisher's REST API. Its paths, parameters and responses are typed.
 *
 * @example
 * const publisher = createPublisherClient({ baseUrl, token });
 * const { data, error } = await publisher.GET('/v1/groups/{groupId}', { params: { path: { groupId } } });
 */
export function createPublisherClient({
    baseUrl,
    token,
    fetch,
}: PublisherClientOptions): PublisherClient {
    const client = createClient<paths>({ baseUrl, ...(fetch && { fetch }) });
    const authorize: Middleware = {
        async onRequest({ request }) {
            const value = typeof token === 'string' ? token : await token();
            if (value !== null) {
                request.headers.set('Authorization', `Bearer ${value}`);
            }
            return request;
        },
    };
    client.use(authorize);
    return client;
}
