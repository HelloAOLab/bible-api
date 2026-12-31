import { log } from '@helloao/tools';
import {
    createPublisherClient,
    type PublisherSchemas,
} from '@helloao/publisher-client';
import type { SyncItem } from './sync.js';

/**
 * The publisher (packages/publisher) that uploads to the same destination as the sync.
 */
export interface PublisherConfig {
    /**
     * The URL of the publisher.
     */
    url: string;

    /**
     * The environment variable that has an access token of an admin, with the "admin" scope.
     * Defaults to PUBLISHER_TOKEN.
     */
    tokenEnv?: string;
}

/**
 * What the sync has uploaded for an item.
 */
export interface ItemPublication {
    sha256: string;
    generatorVersion: string;
    files: string[];
    merged: Record<string, unknown>;
}

/**
 * A connection to the publisher, for one destination.
 */
export interface Publisher {
    /**
     * The keys ("{kind}:{id}") of the items that are managed by the publisher. The sync must not touch them.
     */
    owned: Set<string>;

    /**
     * Tells the publisher which items the sync has uploaded, and waits until the merged files list exactly
     * those and the publisher's own. Only sends what the publisher doesn't know yet.
     */
    register(
        items: (SyncItem &
            Pick<ItemPublication, 'sha256' | 'generatorVersion'>)[],
        load: (item: SyncItem) => ItemPublication
    ): Promise<void>;

    /**
     * Gets everything that the publisher has published itself.
     */
    exportOwned(): Promise<(SyncItem & ItemPublication)[]>;
}

const ATTEMPTS = 6;
const CONCURRENCY = 5;

/**
 * Sends a request again if the publisher is busy or can't be reached. Every request that the sync makes can be repeated.
 */
export async function fetchWithRetries(request: Request): Promise<Response> {
    for (let attempt = 1; ; attempt++) {
        let failure: unknown;
        let wait = 1000 * 2 ** (attempt - 1);
        try {
            const response = await fetch(request.clone());
            if (response.status !== 429 && response.status < 500) {
                return response;
            }
            if (attempt >= ATTEMPTS || (await isPermanent(response))) {
                return response;
            }
            const retryAfter = Number(response.headers.get('Retry-After'));
            if (retryAfter > 0) {
                wait = Math.min(retryAfter, 60) * 1000;
            }
        } catch (err) {
            failure = err;
        }
        if (failure && attempt >= ATTEMPTS) {
            throw new Error(
                `Could not reach the publisher: ${(failure as Error)?.message ?? failure}`
            );
        }
        await new Promise((resolve) => setTimeout(resolve, wait));
    }
}

/**
 * Whether trying again doesn't help, because the publisher isn't set up for it.
 */
async function isPermanent(response: Response): Promise<boolean> {
    return (
        response.status === 503 &&
        /"code":"(uploads|publishing)_unavailable"/.test(
            await response.clone().text()
        )
    );
}

export const keyOf = (item: SyncItem) => `${item.kind}:${item.id}`;

/**
 * A client of the publisher's API, and a function that gets the data of its responses.
 */
export interface PublisherClient {
    client: ReturnType<typeof createPublisherClient>;

    /**
     * Returns the data of a response. Throws if the request failed.
     */
    check<T>(result: {
        data?: T;
        error?: PublisherSchemas['Error'];
        response: Response;
    }): T;
}

/**
 * Creates a client that signs in with the token from the environment.
 * @param config The publisher.
 */
export function createClient(config: PublisherConfig): PublisherClient {
    const tokenEnv = config.tokenEnv ?? 'PUBLISHER_TOKEN';
    const token = process.env[tokenEnv];
    if (!token) {
        throw new Error(
            `The environment variable ${tokenEnv} has no access token for the publisher.`
        );
    }
    return {
        client: createPublisherClient({
            baseUrl: config.url.replace(/\/+$/, ''),
            token,
            fetch: fetchWithRetries as typeof fetch,
        }),
        check(result) {
            if (!result.response.ok) {
                throw new Error(
                    `The publisher responded with ${result.response.status}: ${result.error?.error?.message ?? 'no details'}`
                );
            }
            return result.data!;
        },
    };
}

/**
 * Connects to the publisher. Throws if it can't be reached, or if it uploads to another destination.
 * @param config The publisher.
 * @param destination The URL of the destination.
 */
export async function connectPublisher(
    config: PublisherConfig,
    destination: string
): Promise<Publisher> {
    const logger = log.getLogger();
    const { client, check } = createClient(config);

    const query = { destination };
    const { publications } = check(
        await client.GET('/v1/system/publications', { params: { query } })
    );
    const { resources } = check(await client.GET('/v1/system/owned-ids'));

    return {
        owned: new Set(resources.map(keyOf)),

        async register(items, load) {
            const known = new Map(
                publications
                    .filter((p) => p.origin === 'cli')
                    .map((p) => [keyOf(p), p])
            );
            const changed = items.filter((item) => {
                const other = known.get(keyOf(item));
                return (
                    other?.sha256 !== item.sha256 ||
                    other?.generatorVersion !== item.generatorVersion
                );
            });
            const present = new Set(items.map(keyOf));
            const removed = [...known.values()].filter(
                (p) => !present.has(keyOf(p))
            );
            logger.log(
                `Telling the publisher about ${changed.length} new or changed items and ${removed.length} removed items`
            );

            await forEach(changed, async (item) => {
                check(
                    await client.PUT('/v1/system/publications/{kind}/{id}', {
                        params: { path: { kind: item.kind, id: item.id } },
                        body: { destination, ...load(item) },
                    })
                );
            });
            await forEach(removed, async ({ kind, id }) => {
                check(
                    await client.DELETE('/v1/system/publications/{kind}/{id}', {
                        params: { path: { kind, id }, query },
                    })
                );
            });

            const { uploaded } = check(
                await client.POST(
                    '/v1/system/destinations/{destination}/rebuild',
                    { params: { path: { destination } } }
                )
            );
            logger.log(
                uploaded.length > 0
                    ? `The publisher rebuilt ${uploaded.join(', ')}`
                    : 'The merged files are up to date.'
            );
        },

        async exportOwned() {
            const result: (SyncItem & ItemPublication)[] = [];
            await forEach(
                publications.filter((p) => p.origin === 'publisher'),
                async ({ kind, id }) => {
                    const { sha256, generatorVersion, files, merged } = check(
                        await client.GET(
                            '/v1/system/publications/{kind}/{id}',
                            { params: { path: { kind, id }, query } }
                        )
                    );
                    result.push({
                        kind,
                        id,
                        sha256,
                        generatorVersion,
                        files,
                        merged,
                    });
                }
            );
            return result;
        },
    };
}

/**
 * Runs the task for every item, a few at a time.
 */
export async function forEach<T>(
    items: readonly T[],
    task: (item: T) => Promise<void>
): Promise<void> {
    const queue = items.values();
    await Promise.all(
        Array.from({ length: CONCURRENCY }, async () => {
            for (const item of queue) {
                await task(item);
            }
        })
    );
}
