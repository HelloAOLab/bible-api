import { env, exports } from 'cloudflare:workers';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { introspectWorkflow } from 'cloudflare:test';
import { afterAll, beforeAll, onTestFinished, vi } from 'vitest';
import {
    createSecret,
    hashSecret,
    TOKEN_PREFIX,
} from '../../src/auth/secrets.js';
import {
    apiTokens,
    groupMembers,
    groups,
    profiles,
    resources,
    type GroupRole,
    type ResourceKind,
    type Scope,
} from '../../src/db/schema.js';
import {
    GroupIdSchema,
    ResourceIdSchema,
    UserIdSchema,
    type GroupId,
    type TokenId,
    type UserId,
} from '../../src/ids.js';
import { UPSTREAM_PROVIDERS } from '../../src/upstreams/types.js';

// Spec files run at the same time and share the database, so each one publishes to its own destination.
Object.assign(env, {
    S3_BUCKET: `test-${crypto.randomUUID()}`,
    PRIVATE_S3_BUCKET: `private-${crypto.randomUUID()}`,
});

/** A bucket that an API is served from. */
export class FakeBucket {
    readonly url: string;
    readonly host: string;

    constructor(
        name: string,
        readonly distributionId: string
    ) {
        this.url = `s3://${name}`;
        this.host = `${name}.s3.${env.S3_REGION}.amazonaws.com`;
    }

    readonly files = new Map<string, { text: string; hash: string }>();
    /** Every change, in order. */
    readonly log: { method: 'PUT' | 'DELETE' | 'CLEAR'; path: string }[] = [];
    /** The Cache-Control header of each file. */
    readonly cacheControl = new Map<string, string | null>();
    /** The Content-Type header of each file. */
    readonly contentType = new Map<string, string | null>();
    /** What CloudFront responds with, if it doesn't work. */
    cdnFailure: (() => Response) | null = null;
    /** Can make a request fail. */
    intercept: (method: string, path: string) => Response | null = () => null;

    json(path: string): unknown {
        return JSON.parse(this.files.get(path)?.text ?? 'null');
    }

    /** The paths of the files that are in the folder. */
    paths(folder: string): string[] {
        return [...this.files.keys()].filter((p) => p.startsWith(folder));
    }

    /** CloudFront, which clears its cache. */
    async clearCache(request: Request): Promise<Response> {
        const text = await request.text();
        if (
            request.method !== 'POST' ||
            !request.headers
                .get('Authorization')
                ?.includes('/us-east-1/cloudfront/aws4_request')
        ) {
            return new Response(null, { status: 403 });
        }
        if (this.cdnFailure) {
            return this.cdnFailure();
        }
        for (const [, path = ''] of text.matchAll(/<Path>([^<]*)<\/Path>/g)) {
            this.log.push({ method: 'CLEAR', path });
        }
        return new Response('<Invalidation></Invalidation>', { status: 201 });
    }

    async respond(request: Request): Promise<Response> {
        const url = new URL(request.url);
        const path = decodeURIComponent(url.pathname);
        const { method } = request;
        if (!request.headers.get('Authorization')?.includes('s3-key-id')) {
            return new Response(null, { status: 401 });
        }
        const failure = this.intercept(method, path);
        if (failure) {
            return failure;
        }
        if (method === 'HEAD') {
            const file = this.files.get(path);
            return new Response(null, {
                status: file ? 200 : 404,
                headers: { 'x-amz-checksum-sha256': file?.hash ?? '' },
            });
        }
        const bytes = await request.arrayBuffer();
        const text = new TextDecoder().decode(bytes);
        if (method === 'PUT') {
            const digest = await crypto.subtle.digest('SHA-256', bytes);
            const hash = btoa(String.fromCharCode(...new Uint8Array(digest)));
            if (request.headers.get('x-amz-checksum-sha256') !== hash) {
                return new Response('BadDigest', { status: 400 });
            }
            this.files.set(path, { text, hash });
            this.cacheControl.set(path, request.headers.get('Cache-Control'));
            this.contentType.set(path, request.headers.get('Content-Type'));
            this.log.push({ method, path });
            return new Response();
        }
        if (method === 'POST' && url.search.startsWith('?delete')) {
            for (const [, key] of text.matchAll(/<Key>([^<]*)<\/Key>/g)) {
                this.files.delete(`/${key ?? ''}`);
                this.log.push({ method: 'DELETE', path: `/${key ?? ''}` });
            }
            return new Response('<DeleteResult></DeleteResult>');
        }
        return new Response(null, { status: 405 });
    }
}
export const bucket = new FakeBucket(env.S3_BUCKET, 'TESTDISTRIBUTION');
export const privateBucket = new FakeBucket(
    env.PRIVATE_S3_BUCKET,
    'PRIVATEDISTRIBUTION'
);
const BUCKETS = [bucket, privateBucket];

/** The parts that tests need of a real Supabase project and of Amazon SES. */
export interface SentEmail {
    from: string;
    to: string[];
    subject: string;
    text: string;
    authorization: string | null;
}

interface SesRequest {
    FromEmailAddress: string;
    Destination: { ToAddresses: string[] };
    Content: {
        Simple: { Subject: { Data: string }; Body: { Text: { Data: string } } };
    };
}

export interface TestUser {
    userId: UserId;
    email: string;
    jwt: string;
}

const ISSUER = `${env.SUPABASE_URL}/auth/v1`;

/** A connection that isn't limited to what the Worker can do. */
export const client = postgres(env.TEST_ADMIN_DB.connectionString, {
    fetch_types: false,
});
export const db = drizzle({ client });

export const emails: SentEmail[] = [];
export const fakes = {
    jwksWorks: true,
    emailWorks: true,
    /** The passwords of people who can sign in on the page for MCP clients, by email address. */
    passwords: new Map<string, { password: string; jwt: string }>(),
    /** What other websites respond with, by URL. */
    websites: new Map<string, () => Response | Promise<Response>>(),
};

const signing = await generateKeyPair('ES256');
const unknown = await generateKeyPair('ES256');

/** Replaces the services that the Worker calls. Call it once in each spec file. */
export function useFakeServices() {
    beforeAll(async () => {
        const jwk = await exportJWK(signing.publicKey);
        const jwks = { keys: [{ ...jwk, kid: 'test', alg: 'ES256' }] };
        vi.spyOn(globalThis, 'fetch').mockImplementation(
            async (input, init) => {
                const request = new Request(input, init);
                if (request.url === `${ISSUER}/.well-known/jwks.json`) {
                    return fakes.jwksWorks
                        ? Response.json(jwks)
                        : new Response(null, { status: 500 });
                }
                if (
                    request.url ===
                    'https://email.eu-west-1.amazonaws.com/v2/email/outbound-emails'
                ) {
                    if (!fakes.emailWorks) {
                        return new Response(null, { status: 500 });
                    }
                    const body = await request.json<SesRequest>();
                    emails.push({
                        from: body.FromEmailAddress,
                        to: body.Destination.ToAddresses,
                        subject: body.Content.Simple.Subject.Data,
                        text: body.Content.Simple.Body.Text.Data,
                        authorization: request.headers.get('Authorization'),
                    });
                    return Response.json({ MessageId: 'sent' });
                }
                if (
                    request.url === `${ISSUER}/token?grant_type=password` &&
                    request.headers.get('apikey') === 'sb_publishable_test'
                ) {
                    const { email, password } = await request.json<{
                        email: string;
                        password: string;
                    }>();
                    const user = fakes.passwords.get(email);
                    return user?.password === password
                        ? Response.json({ access_token: user.jwt })
                        : Response.json(
                              { error_code: 'invalid_credentials' },
                              { status: 400 }
                          );
                }
                for (const b of BUCKETS) {
                    if (new URL(request.url).host === b.host) {
                        return await b.respond(request);
                    }
                    if (
                        request.url ===
                        `https://cloudfront.amazonaws.com/2020-05-31/distribution/${b.distributionId}/invalidation`
                    ) {
                        return await b.clearCache(request);
                    }
                }
                const website = fakes.websites.get(request.url);
                if (website) {
                    return await website();
                }
                throw new Error(`Unexpected request to ${request.url}`);
            }
        );
    });
    afterAll(() => {
        vi.restoreAllMocks();
    });
}

export interface JwtOptions {
    audience?: string;
    issuer?: string;
    expiresAt?: number;
    key?: 'signing' | 'unknown';
    claims?: Record<string, unknown>;
}

export async function signJwt(
    userId: string,
    options: JwtOptions = {}
): Promise<string> {
    const now = Math.floor(Date.now() / 1000);
    return await new SignJWT({ role: 'authenticated', ...options.claims })
        .setProtectedHeader({ alg: 'ES256', kid: 'test' })
        .setSubject(userId)
        .setIssuer(options.issuer ?? ISSUER)
        .setAudience(options.audience ?? 'authenticated')
        .setIssuedAt(now - 60)
        .setExpirationTime(options.expiresAt ?? now + 3600)
        .sign((options.key === 'unknown' ? unknown : signing).privateKey);
}

/** Someone who signed up with Supabase, but never used the publisher. */
export async function signUp({ verified = true } = {}): Promise<TestUser> {
    const userId = UserIdSchema.parse(crypto.randomUUID());
    const email = `${userId}@example.org`;
    await client`insert into auth.users (id, email, email_confirmed_at)
        values (${userId}, ${email}, ${verified ? new Date().toISOString() : null})`;
    return { userId, email, jwt: await signJwt(userId) };
}

export async function createUser({ admin = false } = {}): Promise<TestUser> {
    const user = await signUp();
    await db.insert(profiles).values({ userId: user.userId, isAdmin: admin });
    return user;
}

export async function addMember(
    groupId: GroupId,
    user: TestUser,
    role: GroupRole
) {
    await db.insert(groupMembers).values({
        groupId,
        userId: user.userId,
        role,
        addedBy: user.userId,
    });
}

/** A group with an owner and an editor. */
export async function createTestGroup() {
    const [owner, editor] = await Promise.all([createUser(), createUser()]);
    const groupId = GroupIdSchema.parse(crypto.randomUUID());
    await db.insert(groups).values({
        id: groupId,
        slug: groupId,
        name: 'Test group',
        createdBy: owner.userId,
    });
    await addMember(groupId, owner, 'owner');
    await addMember(groupId, editor, 'editor');
    return { groupId, owner, editor };
}

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';

export function newTranslationId(): string {
    const random = crypto.getRandomValues(new Uint8Array(12));
    return `eng_${Array.from(random, (b) => LETTERS[b % 26]).join('')}`;
}

export async function createTestResource(
    groupId: GroupId,
    user: TestUser,
    values: Partial<typeof resources.$inferInsert> = {}
) {
    const kind: ResourceKind = values.kind ?? 'translation';
    const id = values.id ?? ResourceIdSchema.parse(newTranslationId());
    await db.insert(resources).values({
        targets: ['free'],
        liveTargets: values.status === 'published' ? ['free'] : [],
        ...values,
        kind,
        id,
        groupId,
        createdBy: user.userId,
    });
    return { kind, id, path: `/v1/resources/${kind}/${id}` };
}

/** Creates a token directly in the database. */
export async function createTestToken(
    user: TestUser,
    scopes: Scope[],
    values: Partial<typeof apiTokens.$inferInsert> = {}
): Promise<{ id: TokenId; secret: string }> {
    const secret = createSecret(TOKEN_PREFIX);
    const [token] = await db
        .insert(apiTokens)
        .values({
            name: 'test',
            prefix: secret.slice(0, 9),
            ...values,
            userId: user.userId,
            scopes,
            tokenHash: await hashSecret(secret),
        })
        .returning({ id: apiTokens.id });
    if (!token) {
        throw new Error('No token was created');
    }
    return { id: token.id, secret };
}

export interface ApiResponse<T> {
    status: number;
    body: T;
    /** The error code, if it's an error. */
    code: string | undefined;
}

/** Sends a request to the Worker, with an access token or a personal access token. */
export async function send(
    credential: TestUser | string | null,
    method: string,
    path: string,
    body?: BodyInit
): Promise<Response> {
    const headers = new Headers();
    if (credential) {
        const token =
            typeof credential === 'string' ? credential : credential.jwt;
        headers.set('Authorization', `Bearer ${token}`);
    }
    if (typeof body === 'string') {
        headers.set('Content-Type', 'application/json');
    }
    return await exports.default.fetch(
        new Request(`https://publisher.test${path}`, {
            method,
            headers,
            ...(body !== undefined && { body }),
        })
    );
}

/** Sends a request with a JSON body, or with bytes, and reads the JSON response. */
export async function api<T = unknown>(
    credential: TestUser | string | null,
    method: string,
    path: string,
    body?: unknown
): Promise<ApiResponse<T>> {
    const response = await send(
        credential,
        method,
        path,
        body === undefined ||
            typeof body === 'string' ||
            body instanceof Uint8Array
            ? body
            : JSON.stringify(body)
    );
    const text = await response.text();
    const json: unknown = text ? JSON.parse(text) : null;
    return {
        status: response.status,
        body: json as T,
        code: (json as { error?: { code?: string } } | null)?.error?.code,
    };
}

/** Starts looking for updates in name only. The database has the translations of other spec files too. */
export async function mockUpdates() {
    const workflow = await introspectWorkflow(env.UPDATE_WORKFLOW);
    onTestFinished(() => workflow.dispose());
    await workflow.modifyAll(async (m) => {
        for (const name of [
            'pull',
            ...UPSTREAM_PROVIDERS.map((p) => `catalog:${p}`),
        ]) {
            await m.mockStepResult({ name }, null);
        }
        await m.mockStepResult({ name: 'drafts' }, 0);
        await m.mockStepResult({ name: 'list-due' }, []);
    });
}
