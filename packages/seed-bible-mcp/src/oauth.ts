// OAuth 2.1 for the account MCP endpoint, so MCP clients (Claude, ChatGPT,
// VS Code, ...) can sign people in with their Seed Bible account.
//
// Signing in works like it does in Seed Bible: the person enters their email,
// Seed Bible emails them a code, and they enter it. This server then holds a
// Seed Bible session for them, sealed inside the OAuth tokens it gives the
// client (see sealed.ts), so it needs no database:
//
// - Clients register dynamically (RFC 7591). The client id is the sealed
//   registration itself.
// - The sign-in in progress, the authorization code, and the access and
//   refresh tokens are all sealed tokens with their own expiry.
// - PKCE (S256) is required.
//
// Because nothing is stored, an authorization code can't be marked as used;
// it expires after 5 minutes instead, and is useless without its PKCE
// verifier. Signing out of Seed Bible (or the session expiring) ends access
// for every token made from that session.
import { escapeHtml } from './website.js';
import {
    RecordsClient,
    DEFAULT_SEED_BIBLE_RECORDS_ENDPOINT,
} from './seed-bible-records.js';
import { base64UrlEncode, seal, unseal } from './sealed.js';

export const SCOPE = 'brandings';

const AUTHORIZE_REQUEST_TTL = 30 * 60 * 1000;
const LOGIN_TTL = 15 * 60 * 1000;
const CODE_TTL = 5 * 60 * 1000;
const ACCESS_TOKEN_TTL = 60 * 60 * 1000;
/** How long a refresh token lasts when the Seed Bible session doesn't expire. */
const MAX_REFRESH_TTL = 180 * 24 * 60 * 60 * 1000;
/** A session expiring sooner than this is swapped for a new one on refresh. */
const SESSION_RENEW_WINDOW = 7 * 24 * 60 * 60 * 1000;

export interface OAuthOptions {
    /** Secret that seals tokens. Tokens stop working when it changes. */
    secret: string;
    /** Path of the account MCP endpoint, e.g. /account/mcp */
    accountEndpoint: string;
    /** Seed Bible's accounts and records server. */
    recordsEndpoint?: string;
    /** The web origin calls to the records server are sent from. */
    seedBibleOrigin?: string;
    fetchImpl?: typeof fetch;
    now?: () => number;
}

/** A signed-in person, from a valid access token. */
export interface AccountSession {
    userId: string;
    sessionKey: string;
}

interface RegisteredClient {
    /** Redirect URIs. */
    r: string[];
    /** Client name. */
    n?: string;
}

interface AuthorizeRequest {
    clientId: string;
    clientName?: string;
    redirectUri: string;
    codeChallenge: string;
    state?: string;
    scope?: string;
    resource?: string;
}

interface LoginInProgress extends AuthorizeRequest {
    email: string;
    userId: string;
    requestId: string;
}

interface CodeData {
    clientId: string;
    redirectUri: string;
    codeChallenge: string;
    scope: string;
    userId: string;
    sessionKey: string;
    sessionExpireTimeMs: number | null;
}

interface AccessData {
    u: string;
    k: string;
}

interface RefreshData {
    c: string;
    u: string;
    k: string;
    x: number | null;
    s: string;
}

const NO_STORE = {
    'Cache-Control': 'no-store',
    Pragma: 'no-cache',
};

const PAGE_SECURITY_HEADERS = {
    'Content-Type': 'text/html; charset=utf-8',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy':
        "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    'Referrer-Policy': 'no-referrer',
    ...NO_STORE,
};

function jsonResponse(body: unknown, status = 200, headers = {}) {
    return Response.json(body, { status, headers: { ...headers } });
}

function oauthError(error: string, description: string, status = 400) {
    return jsonResponse(
        { error, error_description: description },
        status,
        NO_STORE
    );
}

export function resourceUrl(origin: string, options: OAuthOptions): string {
    return new URL(options.accountEndpoint, origin).toString();
}

function resourceMetadataUrl(origin: string, options: OAuthOptions): string {
    return new URL(
        `/.well-known/oauth-protected-resource${options.accountEndpoint}`,
        origin
    ).toString();
}

/** The 401 that tells an MCP client to sign the person in. */
export function unauthorized(
    origin: string,
    options: OAuthOptions,
    error?: { code: string; description: string }
): Response {
    const params = [
        `realm="Seed Bible"`,
        `resource_metadata="${resourceMetadataUrl(origin, options)}"`,
        `scope="${SCOPE}"`,
    ];
    if (error) {
        params.push(`error="${error.code}"`);
        params.push(`error_description="${error.description}"`);
    }
    return jsonResponse(
        {
            jsonrpc: '2.0',
            error: {
                code: -32001,
                message:
                    error?.description ??
                    'Sign in with your Seed Bible account to use this server.',
            },
            id: null,
        },
        401,
        { 'WWW-Authenticate': `Bearer ${params.join(', ')}` }
    );
}

/** The signed-in person for a request's bearer token, or null. */
export async function authenticate(
    request: Request,
    options: OAuthOptions
): Promise<AccountSession | null> {
    const header = request.headers.get('Authorization') ?? '';
    const match = header.match(/^Bearer\s+(\S+)$/i);
    if (!match) return null;
    const data = await unseal<AccessData>(
        options.secret,
        'access',
        match[1],
        options.now?.()
    );
    return data ? { userId: data.u, sessionKey: data.k } : null;
}

function authorizationServerMetadata(origin: string) {
    return {
        issuer: origin,
        authorization_endpoint: `${origin}/oauth/authorize`,
        token_endpoint: `${origin}/oauth/token`,
        registration_endpoint: `${origin}/oauth/register`,
        response_types_supported: ['code'],
        response_modes_supported: ['query'],
        grant_types_supported: ['authorization_code', 'refresh_token'],
        token_endpoint_auth_methods_supported: ['none'],
        code_challenge_methods_supported: ['S256'],
        scopes_supported: [SCOPE],
        service_documentation:
            'https://github.com/HelloAOLab/bible-api/tree/main/packages/seed-bible-mcp',
    };
}

/**
 * Handles the OAuth routes. Returns null for any other path, so the caller
 * can route it elsewhere.
 */
export async function handleOAuthRequest(
    request: Request,
    options: OAuthOptions
): Promise<Response | null> {
    const url = new URL(request.url);
    const origin = url.origin;
    const path = url.pathname;

    if (
        path === '/.well-known/oauth-protected-resource' ||
        path ===
            `/.well-known/oauth-protected-resource${options.accountEndpoint}`
    ) {
        return jsonResponse({
            resource: resourceUrl(origin, options),
            authorization_servers: [origin],
            scopes_supported: [SCOPE],
            bearer_methods_supported: ['header'],
            resource_name: 'Seed Bible',
            resource_documentation:
                'https://github.com/HelloAOLab/bible-api/tree/main/packages/seed-bible-mcp',
        });
    }
    if (
        path === '/.well-known/oauth-authorization-server' ||
        path ===
            `/.well-known/oauth-authorization-server${options.accountEndpoint}` ||
        path === '/.well-known/openid-configuration'
    ) {
        return jsonResponse(authorizationServerMetadata(origin));
    }
    if (path === '/oauth/register') {
        if (request.method !== 'POST') {
            return oauthError('invalid_request', 'Use POST.', 405);
        }
        return register(request, options);
    }
    if (path === '/oauth/authorize') {
        if (request.method === 'GET') return startAuthorize(url, options);
        if (request.method === 'POST')
            return continueAuthorize(request, options);
        return new Response('Method Not Allowed', { status: 405 });
    }
    if (path === '/oauth/token') {
        if (request.method !== 'POST') {
            return oauthError('invalid_request', 'Use POST.', 405);
        }
        return token(request, options);
    }
    return null;
}

// Registration ---------------------------------------------------------------

const FORBIDDEN_SCHEMES = new Set([
    'javascript:',
    'data:',
    'file:',
    'vbscript:',
    'blob:',
    'about:',
]);

/** Whether `uri` may be a redirect URI: https, http to this computer, or an app's own scheme. */
export function isAllowedRedirectUri(uri: string): boolean {
    let parsed: URL;
    try {
        parsed = new URL(uri);
    } catch {
        return false;
    }
    if (parsed.hash) return false;
    if (FORBIDDEN_SCHEMES.has(parsed.protocol)) return false;
    if (parsed.protocol === 'https:') return true;
    if (parsed.protocol === 'http:') {
        return ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname);
    }
    return /^[a-z][a-z0-9+.-]*:$/i.test(parsed.protocol);
}

async function readParams(
    request: Request
): Promise<Record<string, unknown> | null> {
    const type = request.headers.get('Content-Type') ?? '';
    try {
        if (type.includes('application/json')) {
            const body = await request.json();
            return body && typeof body === 'object'
                ? (body as Record<string, unknown>)
                : null;
        }
        const form = new URLSearchParams(await request.text());
        return Object.fromEntries(form.entries());
    } catch {
        return null;
    }
}

async function register(
    request: Request,
    options: OAuthOptions
): Promise<Response> {
    let body: Record<string, unknown>;
    try {
        body = (await request.json()) as Record<string, unknown>;
    } catch {
        return oauthError(
            'invalid_client_metadata',
            'The registration must be JSON.'
        );
    }
    const redirectUris = body?.redirect_uris;
    if (
        !Array.isArray(redirectUris) ||
        redirectUris.length === 0 ||
        redirectUris.length > 10 ||
        !redirectUris.every((u) => typeof u === 'string' && u.length <= 2000)
    ) {
        return oauthError(
            'invalid_redirect_uri',
            'redirect_uris must list 1 to 10 URIs.'
        );
    }
    const bad = (redirectUris as string[]).find(
        (u) => !isAllowedRedirectUri(u)
    );
    if (bad) {
        return oauthError(
            'invalid_redirect_uri',
            `${bad} can't be a redirect URI. Use https, http://localhost, or an app's own scheme.`
        );
    }
    const authMethod = body.token_endpoint_auth_method;
    if (authMethod !== undefined && authMethod !== 'none') {
        return oauthError(
            'invalid_client_metadata',
            'Only public clients (token_endpoint_auth_method "none") are supported.'
        );
    }
    const name =
        typeof body.client_name === 'string'
            ? body.client_name.trim().slice(0, 100)
            : undefined;
    const client: RegisteredClient = { r: redirectUris as string[] };
    if (name) client.n = name;
    const clientId = await seal(options.secret, 'client', client, 0);
    const now = options.now?.() ?? Date.now();
    return jsonResponse(
        {
            client_id: clientId,
            client_id_issued_at: Math.floor(now / 1000),
            redirect_uris: client.r,
            ...(name ? { client_name: name } : {}),
            token_endpoint_auth_method: 'none',
            grant_types: ['authorization_code', 'refresh_token'],
            response_types: ['code'],
            scope: SCOPE,
        },
        201,
        NO_STORE
    );
}

// Authorization ----------------------------------------------------------------

function redirectWith(
    redirectUri: string,
    params: Record<string, string | undefined>
): Response {
    const target = new URL(redirectUri);
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined) target.searchParams.set(key, value);
    }
    return new Response(null, {
        status: 302,
        headers: { Location: target.toString(), ...NO_STORE },
    });
}

async function startAuthorize(
    url: URL,
    options: OAuthOptions
): Promise<Response> {
    const params = url.searchParams;
    const clientId = params.get('client_id') ?? '';
    const client = await unseal<RegisteredClient>(
        options.secret,
        'client',
        clientId
    );
    if (!client) {
        return page(
            'This app isn’t registered',
            '<p>The app that sent you here isn’t registered with this server, or registered with an older version of it. Go back to the app and connect Seed Bible again.</p>',
            400
        );
    }
    const requested = params.get('redirect_uri');
    const redirectUri =
        requested ?? (client.r.length === 1 ? client.r[0] : undefined);
    if (!redirectUri || !client.r.includes(redirectUri)) {
        return page(
            'Something’s wrong with this sign-in link',
            '<p>The app sent you here with a return address it didn’t register. Go back to the app and connect Seed Bible again.</p>',
            400
        );
    }
    const state = params.get('state') ?? undefined;
    if (params.get('response_type') !== 'code') {
        return redirectWith(redirectUri, {
            error: 'unsupported_response_type',
            error_description: 'Only response_type=code is supported.',
            state,
        });
    }
    const codeChallenge = params.get('code_challenge');
    if (
        !codeChallenge ||
        !/^[A-Za-z0-9_-]{43}$/.test(codeChallenge) ||
        params.get('code_challenge_method') !== 'S256'
    ) {
        return redirectWith(redirectUri, {
            error: 'invalid_request',
            error_description:
                'PKCE with code_challenge_method=S256 is required.',
            state,
        });
    }
    const authorize: AuthorizeRequest = {
        clientId,
        clientName: client.n,
        redirectUri,
        codeChallenge,
        state,
        scope: params.get('scope') ?? undefined,
        resource: params.get('resource') ?? undefined,
    };
    const token = await seal(
        options.secret,
        'authorize',
        authorize,
        AUTHORIZE_REQUEST_TTL,
        options.now?.()
    );
    return emailPage(authorize, token);
}

async function continueAuthorize(
    request: Request,
    options: OAuthOptions
): Promise<Response> {
    const form = await readParams(request);
    if (!form) return page('Something went wrong', '<p>Try again.</p>', 400);
    const field = (name: string) =>
        typeof form[name] === 'string' ? (form[name] as string) : '';
    const now = options.now?.();
    const records = new RecordsClient(
        options.recordsEndpoint ?? DEFAULT_SEED_BIBLE_RECORDS_ENDPOINT,
        null,
        options.fetchImpl,
        options.seedBibleOrigin
    );
    const expired = () =>
        page(
            'This sign-in expired',
            '<p>Signing in took too long. Go back to the app and connect Seed Bible again.</p>',
            400
        );

    if (field('step') === 'email') {
        const token = field('request');
        const authorize = await unseal<AuthorizeRequest>(
            options.secret,
            'authorize',
            token,
            now
        );
        if (!authorize) return expired();
        if (field('action') === 'cancel') {
            return redirectWith(authorize.redirectUri, {
                error: 'access_denied',
                error_description: 'The person cancelled signing in.',
                state: authorize.state,
            });
        }
        const email = field('email').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return emailPage(
                authorize,
                token,
                'Enter your email address.',
                email
            );
        }
        const result = await records.requestLogin(email);
        if (!result.success) {
            return emailPage(
                authorize,
                token,
                result.errorCode === 'unacceptable_address'
                    ? 'That email address doesn’t look right.'
                    : `Seed Bible couldn’t send a code: ${result.errorMessage}`,
                email
            );
        }
        const login: LoginInProgress = {
            ...authorize,
            email,
            userId: result.userId,
            requestId: result.requestId,
        };
        const loginToken = await seal(
            options.secret,
            'login',
            login,
            LOGIN_TTL,
            now
        );
        return codePage(login, loginToken, token);
    }

    if (field('step') === 'code') {
        const loginToken = field('login');
        const login = await unseal<LoginInProgress>(
            options.secret,
            'login',
            loginToken,
            now
        );
        if (!login) return expired();
        const authorizeToken = field('request');
        if (field('action') === 'cancel') {
            return redirectWith(login.redirectUri, {
                error: 'access_denied',
                error_description: 'The person cancelled signing in.',
                state: login.state,
            });
        }
        const code = field('code').replace(/\s+/g, '');
        if (!code) {
            return codePage(
                login,
                loginToken,
                authorizeToken,
                'Enter the code from the email.'
            );
        }
        const result = await records.completeLogin(
            login.userId,
            login.requestId,
            code
        );
        if (!result.success) {
            const message =
                result.errorCode === 'invalid_code'
                    ? 'That code isn’t right. Check the email and try again.'
                    : result.errorCode === 'invalid_request'
                      ? 'This code has expired or was already used. Use a different email or send a new code.'
                      : `Seed Bible couldn’t sign you in: ${result.errorMessage}`;
            return codePage(login, loginToken, authorizeToken, message);
        }
        const codeData: CodeData = {
            clientId: login.clientId,
            redirectUri: login.redirectUri,
            codeChallenge: login.codeChallenge,
            scope: SCOPE,
            userId: result.userId,
            sessionKey: result.sessionKey,
            sessionExpireTimeMs: result.expireTimeMs ?? null,
        };
        const authorizationCode = await seal(
            options.secret,
            'code',
            codeData,
            CODE_TTL,
            now
        );
        return redirectWith(login.redirectUri, {
            code: authorizationCode,
            state: login.state,
        });
    }

    return page('Something went wrong', '<p>Try again.</p>', 400);
}

// Tokens -----------------------------------------------------------------------

async function pkceChallenge(verifier: string): Promise<string> {
    const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(verifier)
    );
    return base64UrlEncode(new Uint8Array(digest));
}

async function issueTokens(
    options: OAuthOptions,
    data: {
        clientId: string;
        userId: string;
        sessionKey: string;
        sessionExpireTimeMs: number | null;
        scope: string;
    }
): Promise<Response> {
    const now = options.now?.() ?? Date.now();
    const sessionLeft =
        data.sessionExpireTimeMs === null
            ? Infinity
            : data.sessionExpireTimeMs - now;
    if (sessionLeft <= 0) {
        return oauthError(
            'invalid_grant',
            'The Seed Bible session has expired. Sign in again.'
        );
    }
    const accessTtl = Math.min(ACCESS_TOKEN_TTL, sessionLeft);
    const refreshTtl = Math.min(MAX_REFRESH_TTL, sessionLeft);
    const access: AccessData = { u: data.userId, k: data.sessionKey };
    const refresh: RefreshData = {
        c: data.clientId,
        u: data.userId,
        k: data.sessionKey,
        x: data.sessionExpireTimeMs,
        s: data.scope,
    };
    return jsonResponse(
        {
            access_token: await seal(
                options.secret,
                'access',
                access,
                accessTtl,
                now
            ),
            token_type: 'Bearer',
            expires_in: Math.floor(accessTtl / 1000),
            refresh_token: await seal(
                options.secret,
                'refresh',
                refresh,
                refreshTtl,
                now
            ),
            scope: data.scope,
        },
        200,
        NO_STORE
    );
}

async function token(
    request: Request,
    options: OAuthOptions
): Promise<Response> {
    const params = await readParams(request);
    if (!params) {
        return oauthError('invalid_request', 'The request body is unreadable.');
    }
    const field = (name: string) =>
        typeof params[name] === 'string' ? (params[name] as string) : '';
    const now = options.now?.();
    const grantType = field('grant_type');

    if (grantType === 'authorization_code') {
        const code = await unseal<CodeData>(
            options.secret,
            'code',
            field('code'),
            now
        );
        if (!code) {
            return oauthError(
                'invalid_grant',
                'The authorization code is invalid or has expired.'
            );
        }
        const clientId = field('client_id');
        if (clientId && clientId !== code.clientId) {
            return oauthError(
                'invalid_grant',
                'The authorization code was issued to another client.'
            );
        }
        if (
            field('redirect_uri') &&
            field('redirect_uri') !== code.redirectUri
        ) {
            return oauthError('invalid_grant', 'redirect_uri doesn’t match.');
        }
        const verifier = field('code_verifier');
        if (
            !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier) ||
            (await pkceChallenge(verifier)) !== code.codeChallenge
        ) {
            return oauthError(
                'invalid_grant',
                'The PKCE code_verifier is wrong.'
            );
        }
        return issueTokens(options, {
            clientId: code.clientId,
            userId: code.userId,
            sessionKey: code.sessionKey,
            sessionExpireTimeMs: code.sessionExpireTimeMs,
            scope: code.scope,
        });
    }

    if (grantType === 'refresh_token') {
        const refresh = await unseal<RefreshData>(
            options.secret,
            'refresh',
            field('refresh_token'),
            now
        );
        if (!refresh) {
            return oauthError(
                'invalid_grant',
                'The refresh token is invalid or has expired. Sign in again.'
            );
        }
        const clientId = field('client_id');
        if (clientId && clientId !== refresh.c) {
            return oauthError(
                'invalid_grant',
                'The refresh token was issued to another client.'
            );
        }
        let sessionKey = refresh.k;
        let expireTimeMs = refresh.x;
        const current = now ?? Date.now();
        if (
            expireTimeMs !== null &&
            expireTimeMs - current < SESSION_RENEW_WINDOW
        ) {
            const renewed = await new RecordsClient(
                options.recordsEndpoint ?? DEFAULT_SEED_BIBLE_RECORDS_ENDPOINT,
                sessionKey,
                options.fetchImpl,
                options.seedBibleOrigin
            ).replaceSession();
            if (renewed.success) {
                sessionKey = renewed.sessionKey;
                expireTimeMs = renewed.expireTimeMs ?? null;
            }
        }
        return issueTokens(options, {
            clientId: refresh.c,
            userId: refresh.u,
            sessionKey,
            sessionExpireTimeMs: expireTimeMs,
            scope: refresh.s,
        });
    }

    return oauthError(
        'unsupported_grant_type',
        'Use authorization_code or refresh_token.'
    );
}

// Pages ------------------------------------------------------------------------

function appName(request: AuthorizeRequest): string {
    return request.clientName || 'An app';
}

function returnHost(request: AuthorizeRequest): string {
    try {
        const url = new URL(request.redirectUri);
        return url.host || url.protocol.replace(/:$/, '');
    } catch {
        return request.redirectUri;
    }
}

function consentIntro(request: AuthorizeRequest): string {
    return `<p class="lead"><strong>${escapeHtml(appName(request))}</strong> wants to use your Seed Bible account.</p>
<ul class="perms">
  <li>See your Custom Brandings and the ones shared with you</li>
  <li>Create Custom Brandings, and change their names, logos, icons, themes and default translations</li>
  <li>See, add, change, publish and delete content in your brandings’ content libraries</li>
</ul>
<p class="muted">After you sign in, you’ll go back to <strong>${escapeHtml(returnHost(request))}</strong>. Only continue if you started connecting Seed Bible there.</p>`;
}

function emailPage(
    request: AuthorizeRequest,
    token: string,
    errorMessage?: string,
    email = ''
): Response {
    return page(
        'Sign in to Seed Bible',
        `${consentIntro(request)}
<form method="post" action="/oauth/authorize">
  <input type="hidden" name="step" value="email">
  <input type="hidden" name="request" value="${escapeHtml(token)}">
  <label for="email">Email</label>
  <input id="email" name="email" type="email" autocomplete="email" required autofocus value="${escapeHtml(email)}"${errorMessage ? ' aria-describedby="error" aria-invalid="true"' : ''}>
  ${errorMessage ? `<p class="error" id="error" role="alert">${escapeHtml(errorMessage)}</p>` : ''}
  <p class="muted">We’ll email you a code. No account yet? Entering your email creates one.</p>
  <div class="actions">
    <button type="submit" name="action" value="continue">Email me a code</button>
    <button type="submit" name="action" value="cancel" class="secondary" formnovalidate>Cancel</button>
  </div>
</form>`,
        errorMessage ? 400 : 200
    );
}

function codePage(
    login: LoginInProgress,
    loginToken: string,
    authorizeToken: string,
    errorMessage?: string
): Response {
    return page(
        'Check your email',
        `<p class="lead">We sent a sign-in code to <strong>${escapeHtml(login.email)}</strong>. Enter it here to connect <strong>${escapeHtml(appName(login))}</strong> to your Seed Bible account.</p>
<form method="post" action="/oauth/authorize">
  <input type="hidden" name="step" value="code">
  <input type="hidden" name="login" value="${escapeHtml(loginToken)}">
  <input type="hidden" name="request" value="${escapeHtml(authorizeToken)}">
  <label for="code">Code</label>
  <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" required autofocus${errorMessage ? ' aria-describedby="error" aria-invalid="true"' : ''}>
  ${errorMessage ? `<p class="error" id="error" role="alert">${escapeHtml(errorMessage)}</p>` : ''}
  <div class="actions">
    <button type="submit" name="action" value="continue">Sign in</button>
    <button type="submit" name="action" value="cancel" class="secondary" formnovalidate>Cancel</button>
  </div>
</form>
${
    authorizeToken
        ? `<form method="post" action="/oauth/authorize" class="alt">
  <input type="hidden" name="step" value="email">
  <input type="hidden" name="request" value="${escapeHtml(authorizeToken)}">
  <input type="hidden" name="email" value="${escapeHtml(login.email)}">
  <button type="submit" name="action" value="continue" class="link">Send a new code</button>
</form>`
        : ''
}`,
        errorMessage ? 400 : 200
    );
}

function page(title: string, body: string, status = 200): Response {
    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${escapeHtml(title)} · Seed Bible</title>
<style>
:root {
  --bg: #fdfaf6; --surface: #ffffff; --text: #1f1a17; --muted: #6b625c;
  --border: #e8e0d8; --accent: #c8602f; --accent-text: #ffffff; --error: #b42318;
  color-scheme: light dark;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #171412; --surface: #211d1a; --text: #f2ece6; --muted: #a89e96;
    --border: #3a332e; --accent: #f0905f; --accent-text: #1f1a17; --error: #ff8a80;
  }
}
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--text); font: 16px/1.5 system-ui, -apple-system, "Segoe UI", sans-serif; }
main { max-width: 440px; margin: 0 auto; padding: 48px 16px; }
.card { background: var(--surface); border: 1px solid var(--border); border-radius: 16px; padding: 28px 24px; }
.eyebrow { color: var(--accent); font-weight: 600; font-size: 14px; letter-spacing: .02em; }
h1 { font-size: 24px; line-height: 1.25; margin: 4px 0 16px; }
.lead { margin: 0 0 12px; }
.muted { color: var(--muted); font-size: 14px; }
.perms { margin: 0 0 12px; padding-left: 20px; }
.perms li { margin: 4px 0; }
label { display: block; font-weight: 600; margin: 16px 0 6px; }
input[type=email], input:not([type]), input[inputmode] { width: 100%; font: inherit; padding: 10px 12px; border: 1px solid var(--border); border-radius: 10px; background: var(--bg); color: var(--text); }
input:focus-visible, button:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
.actions { display: flex; gap: 8px; margin-top: 20px; flex-wrap: wrap; }
button { font: inherit; font-weight: 600; padding: 10px 18px; border-radius: 10px; border: 1px solid var(--accent); background: var(--accent); color: var(--accent-text); cursor: pointer; }
button.secondary { background: transparent; color: var(--text); border-color: var(--border); }
button.link { background: none; border: none; padding: 0; color: var(--accent); font-weight: 500; text-decoration: underline; }
.alt { margin-top: 16px; }
.error { color: var(--error); margin: 8px 0 0; }
footer { margin-top: 20px; text-align: center; }
footer a { color: var(--muted); }
</style>
</head>
<body>
<main>
  <div class="card">
    <div class="eyebrow">Seed Bible</div>
    <h1>${escapeHtml(title)}</h1>
    ${body}
  </div>
  <footer class="muted"><a href="https://seedbible.org">seedbible.org</a></footer>
</main>
</body>
</html>`;
    return new Response(html, { status, headers: PAGE_SECURITY_HEADERS });
}
