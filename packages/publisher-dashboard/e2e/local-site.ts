import type { Page } from '@playwright/test';
import { TextReader, Uint8ArrayWriter, ZipWriter } from '@zip.js/zip.js';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import postgres from 'postgres';
import { createTestHarness } from 'wrangler';

// Runs the publisher that was built with `pnpm build` in packages/publisher, with a real Postgres server. Supabase, S3 and
// SES are replaced.

const PUBLISHER = path.resolve(import.meta.dirname, '../../publisher');
const SERVER_URL =
    process.env.TEST_DATABASE_URL ??
    'postgres://postgres:postgres@127.0.0.1:5432/postgres';
const SUPABASE_URL = 'https://e2e.supabase.co';
const ISSUER = `${SUPABASE_URL}/auth/v1`;
const API_KEY = 'sb_publishable_e2e';

/** The parts of a new Supabase project that the migrations need. The same as in the publisher's test/global-setup.ts. */
const SUPABASE_SQL = `
    DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END $$;
    DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END $$;
    GRANT USAGE ON SCHEMA public TO anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (
        id uuid PRIMARY KEY,
        email varchar(255),
        email_confirmed_at timestamptz
    );
`;

export interface Account {
    id: string;
    email: string;
    password: string;
}

export type LocalSite = Awaited<ReturnType<typeof startLocalSite>>;

export async function startLocalSite() {
    const database = await createDatabase();
    const { sql } = database;
    const supabase = await fakeSupabase(sql);
    /** What was published, by path. */
    const published = new Map<string, { text: string; hash: string }>();
    const privatelyPublished = new Map<
        string,
        { text: string; hash: string }
    >();
    /** What other websites have, by address. */
    const websites = new Map<string, string | Uint8Array<ArrayBuffer>>();
    /** The invites. */
    const emails: { to: string; text: string }[] = [];

    process.env.CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE =
        database.appUrl;
    process.env.WRANGLER_SEND_METRICS = 'false';

    // The Worker's own requests end up here.
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
        const request = new Request(input, init);
        const { hostname } = new URL(request.url);
        if (request.url.startsWith(SUPABASE_URL)) {
            return await supabase.respond(request);
        }
        if (hostname === 'e2e-api.s3.us-east-1.amazonaws.com') {
            return await respondAsS3(request, published);
        }
        if (hostname === 'e2e-private.s3.us-east-1.amazonaws.com') {
            return await respondAsS3(request, privatelyPublished);
        }
        if (hostname === 'email.us-east-1.amazonaws.com') {
            const body = (await request.json()) as {
                Destination: { ToAddresses: string[] };
                Content: { Simple: { Body: { Text: { Data: string } } } };
            };
            emails.push({
                to: body.Destination.ToAddresses[0] ?? '',
                text: body.Content.Simple.Body.Text.Data,
            });
            return Response.json({ MessageId: 'sent' });
        }
        if (hostname === '127.0.0.1' || hostname === 'localhost') {
            return await realFetch(request);
        }
        const website = websites.get(request.url);
        if (website !== undefined) {
            return new Response(website);
        }
        return new Response(`Unexpected request to ${request.url}`, {
            status: 502,
        });
    };

    // The address is only known once it runs, and invites need it.
    const address = 'https://dashboard.test';
    const server = createTestHarness({
        root: PUBLISHER,
        workers: [
            {
                configPath: './wrangler.jsonc',
                prebuiltWorkerDir: './dist',
                vars: {
                    SUPABASE_URL,
                    SUPABASE_PUBLISHABLE_KEY: API_KEY,
                    PUBLISHER_URL: address,
                    DASHBOARD_URL: address,
                    SES_REGION: 'us-east-1',
                    S3_BUCKET: 'e2e-api',
                    S3_REGION: 'us-east-1',
                    API_URL: 'https://api.test',
                    CLOUDFRONT_DISTRIBUTION_ID: '',
                    R2_ACCOUNT_ID: 'e2e',
                    R2_STAGING_BUCKET_NAME: 'staging',
                },
                secrets: {
                    PRIVATE_S3_BUCKET: 'e2e-private',
                    PRIVATE_API_URL: 'https://private.test',
                    PRIVATE_CLOUDFRONT_DISTRIBUTION_ID: '',
                    SES_ACCESS_KEY_ID: 'e2e',
                    SES_SECRET_ACCESS_KEY: 'e2e',
                    S3_ACCESS_KEY_ID: 'e2e',
                    S3_SECRET_ACCESS_KEY: 'e2e',
                    R2_ACCESS_KEY_ID: 'e2e',
                    R2_SECRET_ACCESS_KEY: 'e2e',
                },
            },
        ],
    });
    const { url } = await server.listen();

    return {
        url: url.origin,
        sql,
        emails,
        published,
        privatelyPublished,
        websites,
        /** Does what otherwise happens at certain times. */
        async runSchedule(cron: string) {
            await server.getWorker().scheduled({ cron });
        },
        signUp: supabase.signUp,
        confirmations: supabase.confirmations,
        /** Turns the address in an email into the one that the tests use. */
        localUrl: (link: string) => link.replace(address, url.origin),

        /** Lets a page use the replaced services too. */
        async connect(page: Page) {
            await page.route('https://seedbible.org/**', (route) =>
                route.fulfill({
                    contentType: 'text/html; charset=utf-8',
                    body: SEED_BIBLE,
                })
            );
            // Links to previews have the public address of the publisher.
            await page.route(`${address}/preview/**`, async (route) => {
                const path = route.request().url().slice(address.length);
                const response = await realFetch(`${url.origin}${path}`);
                await route.fulfill({
                    status: response.status,
                    headers: Object.fromEntries(response.headers),
                    body: await response.text(),
                });
            });
            await page.route(`${SUPABASE_URL}/**`, async (route) => {
                const request = route.request();
                const response = await supabase.respond(
                    new Request(request.url(), {
                        method: request.method(),
                        headers: request.headers(),
                        body: request.postData(),
                    })
                );
                await route.fulfill({
                    status: response.status,
                    contentType: 'application/json',
                    headers: { 'Access-Control-Allow-Origin': '*' },
                    body: await response.text(),
                });
            });
            await page.route(
                'https://*.r2.cloudflarestorage.com/**',
                async (route) => {
                    const request = route.request();
                    const [, bucketName, ...key] = decodeURIComponent(
                        new URL(request.url()).pathname
                    ).split('/');
                    const size = request.postDataBuffer() ?? Buffer.alloc(0);
                    // The browser must not add a type, because the publisher didn't sign one.
                    const isValid =
                        request.method() === 'PUT' &&
                        bucketName === 'staging' &&
                        request.headers()['content-type'] === undefined;
                    if (isValid) {
                        const env = await server
                            .getWorker<{ STAGING_BUCKET: TestBucket }>()
                            .getEnv();
                        await env.STAGING_BUCKET.put(
                            key.join('/'),
                            new Uint8Array(size)
                        );
                    }
                    await route.fulfill({
                        status: isValid ? 200 : 403,
                        headers: { 'Access-Control-Allow-Origin': '*' },
                    });
                }
            );
        },

        async close() {
            await server.close();
            globalThis.fetch = realFetch;
            await database.drop();
        },
    };
}

/** Reads a translation from the address in the link, like Seed Bible. Its files come from another website. */
const SEED_BIBLE = `<!doctype html>
<html lang="en">
    <title>Seed Bible</title>
    <main><h1>Seed Bible</h1><article></article></main>
    <script type="module">
        const params = new URL(location.href).searchParams;
        const books = params.get('translation');
        const read = async (path) => (await fetch(new URL(path, books))).json();
        const { translation, books: [first] } = await read(books);
        const { book, chapter } = await read(first.firstChapterApiLink);
        document.querySelector('h1').textContent = translation.name + ', ' + book.name + ' ' + chapter.number;
        document.querySelector('article').textContent = chapter.content
            .flatMap((c) => c.content ?? [])
            .map((c) => c.text ?? c)
            .filter((c) => typeof c === 'string')
            .join(' ');
    </script>
</html>`;

interface TestBucket {
    put(key: string, value: Uint8Array): Promise<unknown>;
}

async function createDatabase() {
    const name = `publisher_e2e_${randomUUID().replaceAll('-', '')}`;
    const server = postgres(SERVER_URL, { onnotice: () => undefined });
    await server.unsafe(`CREATE DATABASE ${name}`);
    const url = new URL(SERVER_URL);
    url.pathname = `/${name}`;
    const sql = postgres(url.href, { onnotice: () => undefined });
    // Roles belong to the whole server, and another worker may be making them too.
    const lock = await server.reserve();
    await lock`select pg_advisory_lock(7301)`;
    await sql.unsafe(SUPABASE_SQL);
    await migrate(drizzle({ client: sql }), {
        migrationsFolder: path.join(PUBLISHER, 'migrations'),
    });
    await server.unsafe(
        "ALTER ROLE publisher_app LOGIN PASSWORD 'publisher_app'"
    );
    await lock`select pg_advisory_unlock(7301)`;
    lock.release();
    url.username = 'publisher_app';
    url.password = 'publisher_app';
    return {
        sql,
        appUrl: url.href,
        async drop() {
            await sql.end();
            await server.unsafe(`DROP DATABASE ${name} WITH (FORCE)`);
            await server.end();
        },
    };
}

/** The parts of Supabase Auth that the dashboard and the publisher use. */
async function fakeSupabase(sql: postgres.Sql) {
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'e2e', alg: 'ES256' };
    const accounts = new Map<string, Account>();
    const refreshTokens = new Map<string, Account>();
    /** The links to confirm an email address, by address. */
    const confirmations = new Map<string, string>();
    const codes = new Map<string, Account>();

    const signUp = async (email: string, password = 'correct horse') => {
        const account = { id: randomUUID(), email, password };
        accounts.set(email, account);
        await sql`insert into auth.users (id, email, email_confirmed_at)
            values (${account.id}, ${email}, now())`;
        return account;
    };

    const startSession = async (account: Account) => {
        const token = await new SignJWT({ role: 'authenticated' })
            .setProtectedHeader({ alg: 'ES256', kid: 'e2e' })
            .setSubject(account.id)
            .setIssuer(ISSUER)
            .setAudience('authenticated')
            .setIssuedAt()
            .setExpirationTime('1h')
            .sign(privateKey);
        const refreshToken = randomUUID();
        refreshTokens.set(refreshToken, account);
        return Response.json({
            access_token: token,
            token_type: 'bearer',
            expires_in: 3600,
            refresh_token: refreshToken,
            user: toUser(account),
        });
    };
    const toUser = ({ id, email }: Account) => ({
        id,
        email,
        aud: 'authenticated',
        app_metadata: {},
        user_metadata: {},
        created_at: new Date().toISOString(),
    });
    const refuse = (code: string, message: string) =>
        Response.json(
            { code: 400, error_code: code, msg: message },
            {
                status: 400,
            }
        );

    const findAccount = (
        grantType: string,
        body: Partial<Record<string, string>>
    ) => {
        switch (grantType) {
            case 'password': {
                const account = accounts.get(body.email ?? '');
                return account?.password === body.password
                    ? account
                    : undefined;
            }
            case 'refresh_token':
                return refreshTokens.get(body.refresh_token ?? '');
            case 'pkce':
                return body.code_verifier
                    ? codes.get(body.auth_code ?? '')
                    : undefined;
            default:
                return undefined;
        }
    };

    const respond = async (request: Request): Promise<Response> => {
        const url = new URL(request.url);
        const { pathname } = url;
        if (pathname === '/auth/v1/.well-known/jwks.json') {
            return Response.json({ keys: [jwk] });
        }
        if (request.headers.get('apikey') !== API_KEY) {
            return new Response(null, { status: 401 });
        }
        const body =
            request.method === 'POST'
                ? ((await request.json().catch(() => ({}))) as Partial<
                      Record<string, string>
                  >)
                : {};
        const email = body.email ?? '';
        switch (pathname) {
            case '/auth/v1/settings':
                return Response.json({
                    external: { email: true, google: true, github: false },
                });
            case '/auth/v1/logout':
                return new Response(null, { status: 204 });
            case '/auth/v1/signup': {
                const account = await signUp(email, body.password);
                const code = randomUUID();
                codes.set(code, account);
                const link = new URL(url.searchParams.get('redirect_to') ?? '');
                link.searchParams.set('code', code);
                confirmations.set(email, link.href);
                return Response.json(toUser(account));
            }
            case '/auth/v1/token': {
                const account = findAccount(
                    url.searchParams.get('grant_type') ?? '',
                    body
                );
                return account
                    ? await startSession(account)
                    : refuse(
                          'invalid_credentials',
                          'Invalid login credentials'
                      );
            }
            default:
                return new Response(null, { status: 404 });
        }
    };
    return { respond, signUp, confirmations };
}

async function respondAsS3(
    request: Request,
    files: Map<string, { text: string; hash: string }>
): Promise<Response> {
    const url = new URL(request.url);
    const key = decodeURIComponent(url.pathname);
    const text = await request.text();
    switch (request.method) {
        case 'HEAD': {
            const file = files.get(key);
            return new Response(null, {
                status: file ? 200 : 404,
                headers: { 'x-amz-checksum-sha256': file?.hash ?? '' },
            });
        }
        case 'PUT':
            files.set(key, {
                text,
                hash: createHash('sha256').update(text).digest('base64'),
            });
            return new Response();
        case 'POST':
            for (const [, deleted] of text.matchAll(/<Key>([^<]*)<\/Key>/g)) {
                files.delete(`/${deleted ?? ''}`);
            }
            return new Response('<DeleteResult></DeleteResult>');
        default:
            return new Response(null, { status: 405 });
    }
}

/** Makes a zip file with one text file. */
export async function zip(
    name: string,
    text: string
): Promise<Uint8Array<ArrayBuffer>> {
    const writer = new ZipWriter(new Uint8ArrayWriter());
    await writer.add(name, new TextReader(text));
    return await writer.close();
}
