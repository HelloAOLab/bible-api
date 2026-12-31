import { exports } from 'cloudflare:workers';
import { expect } from 'vitest';
import { fakes, type TestUser } from './publisher.js';

export const ORIGIN = 'https://publisher.test';
const REDIRECT = 'https://client.example/callback';

/** Just enough of a browser: it keeps cookies, and says where forms are sent from. */
export class Browser {
    readonly cookies = new Map<string, string>();

    /** Sign-ins are limited by address, so each test needs its own. */
    constructor(private readonly address: string = crypto.randomUUID()) {}

    async open(
        url: string,
        form?: Record<string, string | string[]>,
        origin = new URL(url).origin
    ): Promise<Response> {
        const headers = new Headers({
            'CF-Connecting-IP': this.address,
            Cookie: [...this.cookies].map((c) => c.join('=')).join('; '),
        });
        const body = new URLSearchParams();
        for (const [name, values] of Object.entries(form ?? {})) {
            for (const value of [values].flat()) {
                body.append(name, value);
            }
        }
        if (form) {
            headers.set('Origin', origin);
        }
        const response = await exports.default.fetch(
            new Request(url, {
                method: form ? 'POST' : 'GET',
                headers,
                redirect: 'manual',
                ...(form && { body }),
            })
        );
        for (const cookie of response.headers.getSetCookie()) {
            const [, name = '', value = ''] =
                /^([^=]+)=([^;]*)/.exec(cookie) ?? [];
            expect(cookie).toMatch(/HttpOnly/i);
            expect(cookie).toMatch(/Secure/i);
            if (value && !/Max-Age=0/i.test(cookie)) {
                this.cookies.set(name, value);
            } else {
                this.cookies.delete(name);
            }
        }
        return response;
    }
}

const base64Url = (bytes: ArrayBuffer | Uint8Array) =>
    btoa(String.fromCharCode(...new Uint8Array(bytes)))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replaceAll('=', '');

async function getJson<T>(url: string): Promise<T> {
    const response = await exports.default.fetch(new Request(url));
    expect(response.status).toBe(200);
    return await response.json<T>();
}

/** What an MCP client does before it opens a browser. */
export async function startClient(
    name = 'Test app',
    scope?: string,
    origin = ORIGIN
) {
    const resource = await getJson<{
        resource: string;
        authorization_servers: string[];
    }>(`${origin}/.well-known/oauth-protected-resource/mcp`);
    expect(resource).toMatchObject({
        resource: `${origin}/mcp`,
        authorization_servers: [origin],
    });
    const server = await getJson<{
        registration_endpoint: string;
        authorization_endpoint: string;
        token_endpoint: string;
        code_challenge_methods_supported: string[];
    }>(`${origin}/.well-known/oauth-authorization-server`);
    expect(server.code_challenge_methods_supported).toContain('S256');

    const registered = await exports.default.fetch(
        new Request(server.registration_endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                client_name: name,
                redirect_uris: [REDIRECT],
                token_endpoint_auth_method: 'none',
                grant_types: ['authorization_code', 'refresh_token'],
            }),
        })
    );
    expect(registered.status).toBe(201);
    const { client_id } = await registered.json<{ client_id: string }>();

    const verifier = base64Url(crypto.getRandomValues(new Uint8Array(32)));
    const challenge = base64Url(
        await crypto.subtle.digest(
            'SHA-256',
            new TextEncoder().encode(verifier)
        )
    );
    const url = new URL(server.authorization_endpoint);
    url.search = new URLSearchParams({
        response_type: 'code',
        client_id,
        redirect_uri: REDIRECT,
        state: 'the state',
        code_challenge: challenge,
        code_challenge_method: 'S256',
        resource: resource.resource,
        ...(scope && { scope }),
    }).toString();

    const requestTokens = async (values: Record<string, string>) =>
        await exports.default.fetch(
            new Request(server.token_endpoint, {
                method: 'POST',
                body: new URLSearchParams({ client_id, ...values }),
            })
        );
    return {
        url: url.href,
        requestTokens,
        redeem: (code: string) =>
            requestTokens({
                grant_type: 'authorization_code',
                code,
                redirect_uri: REDIRECT,
                code_verifier: verifier,
            }),
    };
}

export function withPassword(user: TestUser) {
    fakes.passwords.set(user.email, { password: 'correct', jwt: user.jwt });
    return { action: 'sign-in', email: user.email, password: 'correct' };
}

export const handleIn = (page: string) =>
    /name="handle" value="([^"]+)"/.exec(page)?.[1] ?? '';
export async function signIn(browser: Browser, url: string, user: TestUser) {
    const response = await browser.open(url, withPassword(user));
    expect(response.status).toBe(303);
    return await (
        await browser.open(response.headers.get('Location') ?? '')
    ).text();
}

/** Goes through the whole flow. */
export async function connectApp(
    user: TestUser,
    choices: Record<string, string | string[]>,
    origin = ORIGIN
) {
    const client = await startClient(undefined, undefined, origin);
    const browser = new Browser();
    const page = await signIn(browser, client.url, user);
    const allowed = await browser.open(client.url, {
        action: 'allow',
        handle: handleIn(page),
        ...choices,
    });
    expect(allowed.status).toBe(302);
    const target = new URL(allowed.headers.get('Location') ?? '');
    expect(target.origin + target.pathname).toBe(REDIRECT);
    expect(target.searchParams.get('state')).toBe('the state');
    const code = target.searchParams.get('code') ?? '';
    const response = await client.redeem(code);
    expect(response.status).toBe(200);
    const tokens = await response.json<{
        access_token: string;
        refresh_token: string;
    }>();
    return { client, code, tokens };
}
