import {
    buildKey,
    decodeCore,
    manifestKey,
    type Core,
    type Manifest,
} from './format.js';
import { parseQuery } from './query.js';
import { gunzip, search, type IndexStorage } from './search.js';

/**
 * The parts of the R2 bucket binding that are used.
 */
interface Bucket {
    get(
        key: string,
        options?: { range: { offset: number; length: number } }
    ): Promise<{ arrayBuffer(): Promise<ArrayBuffer> } | null>;
}

export interface Env {
    SEARCH_INDEX: Bucket;
}

interface Context {
    waitUntil(promise: Promise<unknown>): void;
}

const MAX_QUERY_LENGTH = 200;
const MAX_TERMS = 32;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const MIN_WILDCARD_LENGTH = 2;

/**
 * How long a new build can take to be noticed.
 */
const MANIFEST_TTL_MS = 60_000;

/**
 * How many bytes of vocabularies to keep in memory. An isolate has 128 MB in total.
 */
const MAX_CORE_BYTES = 40_000_000;

// These hold values, never promises: a request that waits for I/O which another request started
// can hang on Workers.
const manifests = new Map<string, { value: Manifest; expires: number }>();
const cores = new Map<string, { core: Core; bytes: number }>();

class HttpError extends Error {
    constructor(
        readonly status: number,
        message: string
    ) {
        super(message);
    }
}

function bucketStorage(bucket: Bucket): IndexStorage {
    return {
        async get(key) {
            const object = await bucket.get(key);
            return object ? await object.arrayBuffer() : null;
        },
        async getRange(key, offset, length) {
            const object = await bucket.get(key, { range: { offset, length } });
            if (!object) {
                throw new Error(`Missing index file: ${key}`);
            }
            return await object.arrayBuffer();
        },
    };
}

async function getManifest(
    storage: IndexStorage,
    translation: string
): Promise<Manifest> {
    const cached = manifests.get(translation);
    if (cached && cached.expires > Date.now()) {
        return cached.value;
    }
    const data = await storage.get(manifestKey(translation));
    if (!data) {
        manifests.delete(translation);
        throw new HttpError(
            404,
            `The translation "${translation}" was not found or can't be searched.`
        );
    }
    const value: Manifest = JSON.parse(new TextDecoder().decode(data));
    manifests.set(translation, {
        value,
        expires: Date.now() + MANIFEST_TTL_MS,
    });
    return value;
}

async function getCore(
    storage: IndexStorage,
    translation: string,
    build: string
): Promise<Core> {
    const key = buildKey(translation, build, 'core.bin');
    const cached = cores.get(key);
    if (cached) {
        // Move it to the end, so the least recently used one is always first.
        cores.delete(key);
        cores.set(key, cached);
        return cached.core;
    }

    const data = await storage.get(key);
    if (!data) {
        throw new Error(`Missing index file: ${key}`);
    }
    const buffer = await gunzip(data);
    const core = decodeCore(buffer);
    cores.set(key, { core, bytes: buffer.byteLength });

    let total = 0;
    for (const { bytes } of cores.values()) {
        total += bytes;
    }
    for (const [oldKey, { bytes }] of cores) {
        if (total <= MAX_CORE_BYTES || oldKey === key) {
            break;
        }
        cores.delete(oldKey);
        total -= bytes;
    }
    return core;
}

function parseInteger(
    params: URLSearchParams,
    name: string,
    fallback: number,
    min: number,
    max: number
): number {
    const value = params.get(name);
    if (value === null) {
        return fallback;
    }
    const number = /^\d{1,6}$/.test(value) ? Number(value) : NaN;
    if (!(number >= min && number <= max)) {
        throw new HttpError(
            400,
            `"${name}" must be a whole number from ${min} to ${max}.`
        );
    }
    return number;
}

function json(body: unknown, status: number, cacheControl: string): Response {
    return new Response(JSON.stringify(body), {
        status,
        headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': cacheControl,
            'Access-Control-Allow-Origin': '*',
        },
    });
}

async function handleSearch(
    url: URL,
    translation: string,
    env: Env,
    ctx: Context
): Promise<Response> {
    const query = (url.searchParams.get('q') ?? '').trim();
    if (!query) {
        throw new HttpError(400, 'The "q" parameter is required.');
    }
    if (query.length > MAX_QUERY_LENGTH) {
        throw new HttpError(
            400,
            `"q" can't be longer than ${MAX_QUERY_LENGTH} characters.`
        );
    }
    const limit = parseInteger(
        url.searchParams,
        'limit',
        DEFAULT_LIMIT,
        1,
        MAX_LIMIT
    );
    const offset = parseInteger(url.searchParams, 'offset', 0, 0, 100_000);
    const bookId = url.searchParams.get('book')?.toUpperCase();

    const clauses = parseQuery(query);
    const terms = clauses.flatMap((c) => c.terms);
    if (terms.length === 0) {
        throw new HttpError(400, '"q" has no letters or numbers.');
    }
    if (terms.length > MAX_TERMS) {
        throw new HttpError(
            400,
            `"q" can't have more than ${MAX_TERMS} terms.`
        );
    }
    if (
        query.includes('*') &&
        terms.some(
            (t) =>
                t.prefix &&
                /^[\p{Script=Latin}\p{N}]/u.test(t.term) &&
                t.term.length < MIN_WILDCARD_LENGTH
        )
    ) {
        throw new HttpError(
            400,
            `"*" needs at least ${MIN_WILDCARD_LENGTH} letters before it.`
        );
    }

    const storage = bucketStorage(env.SEARCH_INDEX);
    const { build } = await getManifest(storage, translation);

    // The build is part of the key, so a new build is never served old results.
    const cacheKey = new URL(`/search/${translation}`, url.origin);
    cacheKey.search = new URLSearchParams({
        build,
        q: query,
        limit: String(limit),
        offset: String(offset),
        book: bookId ?? '',
    }).toString();
    const cache = (caches as unknown as { default: Cache }).default;
    const cached = await cache.match(cacheKey);
    if (cached) {
        return cached;
    }

    const core = await getCore(storage, translation, build);
    let book: number | undefined;
    if (bookId) {
        book = core.books.findIndex((b) => b.id === bookId);
        if (book < 0) {
            throw new HttpError(
                400,
                `The book "${bookId}" is not in this translation.`
            );
        }
    }

    const { total, results } = await search(storage, core, build, {
        clauses,
        book,
        limit,
        offset,
    });
    const response = json(
        {
            translation: core.translation,
            query,
            total,
            limit,
            offset,
            results: results.map((r) => ({
                ...r,
                chapterApiLink: `https://bible.helloao.org/api/${translation}/${r.book}/${r.chapter}.json`,
            })),
        },
        200,
        'public, max-age=3600'
    );
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
    return response;
}

export default {
    async fetch(request: Request, env: Env, ctx: Context): Promise<Response> {
        try {
            if (request.method !== 'GET') {
                throw new HttpError(405, 'Only GET requests are supported.');
            }
            const url = new URL(request.url);
            const match = /^\/search\/([A-Za-z0-9_-]{1,64})$/.exec(
                url.pathname
            );
            if (!match) {
                throw new HttpError(404, 'Use /search/{translation}?q={query}');
            }
            return await handleSearch(url, match[1], env, ctx);
        } catch (err) {
            if (err instanceof HttpError) {
                return json({ error: err.message }, err.status, 'no-store');
            }
            console.error(err);
            return json({ error: 'Internal error.' }, 500, 'no-store');
        }
    },
};
