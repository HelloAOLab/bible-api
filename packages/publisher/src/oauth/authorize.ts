import {
    AuthorizationError,
    CimdFetchError,
    type AuthRequest,
} from '@cloudflare/workers-oauth-provider';
import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { ScopeSchema } from '../api-schemas.js';
import { authenticate } from '../auth/authenticate.js';
import { connect } from '../db/client.js';
import { tokenScope, type Scope } from '../db/schema.js';
import { toPublisherError } from '../error-body.js';
import { HTTP_STATUS, PublisherError } from '../errors.js';
import { GroupIdSchema, type GroupId } from '../ids.js';
import { limitRate } from '../limit-rate.js';
import type { GrantProps } from '../mcp/handler.js';
import type { App, AppEnv } from '../routes/common.js';
import { recordConnection } from '../services/connections.js';
import { createService } from '../services/create.js';
import { listGroups } from '../services/groups.js';
import { getMe } from '../services/users.js';
import { SourceRepository } from '../storage/source-repository.js';
import type { Principal } from '../principal.js';
import { consentPage, messagePage, signInPage, STYLE } from './pages.js';
import { AUTHORIZE_PATH } from './provider.js';
import { signInWithPassword } from './sign-in.js';

type PageContext = Context<AppEnv>;

/** Has the Supabase access token. It's only used on this page, never for the API. */
const SESSION_COOKIE = '__Host-publisher-session';
const COOKIE_OPTIONS = {
    path: '/',
    secure: true,
    httpOnly: true,
    sameSite: 'Lax',
} as const;

/** Few people are in more groups. Admins, who see all of them, can still allow all groups. */
const MAX_GROUPS = 100;

/** The page where people sign in, and decide what an MCP client can do on their behalf. */
export function registerAuthorizePage(app: App) {
    app.get('/oauth/style.css', (c) =>
        c.body(STYLE, 200, {
            'Content-Type': 'text/css; charset=utf-8',
            'Cache-Control': 'public, max-age=300',
        })
    );
    app.on(['GET', 'POST'], AUTHORIZE_PATH, async (c) => {
        try {
            // Without the type, it's always the value in wrangler.jsonc.
            const key: string = c.env.SUPABASE_PUBLISHABLE_KEY;
            if (!key) {
                return await showMessage(
                    c,
                    503,
                    'Not set up yet',
                    'Signing in is not set up here. Use a personal access token instead.'
                );
            }
            // Checks who the app is, and where it wants people to be sent back to.
            const request = await c.env.OAUTH_PROVIDER.parseAuthRequest(
                new Request(c.req.url, { headers: c.req.raw.headers })
            );
            return c.req.method === 'POST'
                ? await handleForm(c, request)
                : await showPage(c, request);
        } catch (error) {
            return await showError(c, error);
        }
    });
}

function showError(
    c: PageContext,
    error: unknown
): Response | Promise<Response> {
    if (error instanceof AuthorizationError) {
        return error.redirectTo
            ? c.redirect(error.redirectTo)
            : showMessage(
                  c,
                  400,
                  "The app can't be connected",
                  `${error.description} Go back to the app, and start again.`
              );
    }
    if (error instanceof CimdFetchError) {
        console.warn('Could not look up an app', error.reason, error.detail);
        return showMessage(
            c,
            400,
            "The app can't be connected",
            "Its description couldn't be loaded, so it's not clear who it is from. Try again later."
        );
    }
    const known = toPublisherError(error as Error);
    return showMessage(
        c,
        HTTP_STATUS[known.info.code],
        "That didn't work",
        known.message
    );
}

function showMessage(
    c: PageContext,
    status: number,
    title: string,
    message: string
): Response | Promise<Response> {
    setSecurityHeaders(c, null);
    return c.html(messagePage(title, message), status as 400);
}

/** Only the publisher's own styles and icon can be loaded into the page, and it can't be shown inside of another one. */
function setSecurityHeaders(c: PageContext, redirectUri: string | null) {
    // Browsers also check where a form's response redirects to, which is the app.
    const target = redirectUri && new URL(redirectUri);
    const app = target
        ? target.protocol === 'https:'
            ? target.origin
            : target.protocol
        : '';
    c.header(
        'Content-Security-Policy',
        `default-src 'none'; style-src 'self'; img-src 'self'; form-action 'self' ${app}; base-uri 'none'; frame-ancestors 'none'`
    );
    c.header('X-Frame-Options', 'DENY');
    // Other websites aren't told the address. With `no-referrer`, browsers don't say where the forms are sent from either.
    c.header('Referrer-Policy', 'same-origin');
    c.header('Cache-Control', 'no-store');
}

/** Gets who is signed in on this page, if anyone is. */
async function getUser(c: PageContext) {
    const token = getCookie(c, SESSION_COOKIE);
    if (!token) {
        return null;
    }
    const { env } = c;
    const db = connect(env.HYPERDRIVE.connectionString);
    try {
        const principal = await authenticate(
            db,
            `Bearer ${token}`,
            env.SUPABASE_URL
        );
        return { db, principal };
    } catch (error) {
        if (
            error instanceof PublisherError &&
            HTTP_STATUS[error.info.code] === 401
        ) {
            // The session is over.
            return null;
        }
        throw error;
    }
}

function serviceFor(
    { env }: PageContext,
    { db, principal }: { db: ReturnType<typeof connect>; principal: Principal }
) {
    return createService(env, {
        db,
        principal,
        sources: new SourceRepository(
            db,
            env.SOURCES_BUCKET,
            env.STAGING_BUCKET
        ),
    });
}

async function showPage(
    c: PageContext,
    request: AuthRequest,
    signInError?: string
): Promise<Response> {
    const oauth = c.env.OAUTH_PROVIDER;
    const app = await oauth.describeConsent(request);
    const user = signInError ? null : await getUser(c);
    if (!user) {
        setSecurityHeaders(c, null);
        return c.html(signInPage(app, signInError), signInError ? 401 : 200);
    }
    const service = serviceFor(c, user);
    const [me, groups] = await Promise.all([
        getMe(service),
        listGroups(service),
    ]);
    const { handle, headers } = await oauth.beginConsent(request);
    for (const cookie of headers.getSetCookie()) {
        c.header('Set-Cookie', cookie, { append: true });
    }
    setSecurityHeaders(c, request.redirectUri);
    return c.html(
        consentPage({
            app,
            handle,
            me,
            scopes: offeredScopes(user.principal, request.scope),
            groups: groups.slice(0, MAX_GROUPS),
        })
    );
}

/** Apps often ask for everything, so being an admin always has to be chosen. */
function offeredScopes(principal: Principal, requested: readonly string[]) {
    const known = requested.filter((s) => ScopeSchema.safeParse(s).success);
    return tokenScope.enumValues
        .filter((scope) => scope !== 'admin' || principal.isAdmin)
        .map((scope) => ({
            scope,
            checked:
                scope === 'read' ||
                (scope !== 'admin' &&
                    (known.length === 0 || known.includes(scope))),
        }));
}

async function handleForm(
    c: PageContext,
    request: AuthRequest
): Promise<Response> {
    // Browsers always say where a form was sent from. Other websites can't sign people in to someone else's account.
    if (c.req.header('Origin') !== new URL(c.req.url).origin) {
        throw new PublisherError({ code: 'forbidden' });
    }
    const form = await c.req.formData();
    const text = (name: string) => {
        const value = form.get(name);
        return typeof value === 'string' ? value : '';
    };
    const again = () => c.redirect(c.req.url, 303);

    switch (text('action')) {
        case 'sign-in': {
            const email = text('email').trim().toLowerCase();
            const address = c.req.header('CF-Connecting-IP') ?? 'unknown';
            await limitRate(c.env.SIGN_IN_LIMITER, `ip:${address}`);
            await limitRate(c.env.SIGN_IN_LIMITER, `email:${email}`);
            const token = await signInWithPassword(
                c.env,
                email,
                text('password')
            );
            if (!token) {
                return await showPage(
                    c,
                    request,
                    'The email address or the password is wrong, or the address was never confirmed.'
                );
            }
            setCookie(c, SESSION_COOKIE, token, {
                ...COOKIE_OPTIONS,
                maxAge: 3600,
            });
            return again();
        }
        case 'sign-out':
            deleteCookie(c, SESSION_COOKIE, COOKIE_OPTIONS);
            return again();
        case 'allow':
            return await allow(c, form, text('handle'));
        default: {
            const { headers } = await c.env.OAUTH_PROVIDER.denyConsent(
                c.req.raw,
                text('handle')
            );
            return new Response(null, { status: 302, headers });
        }
    }
}

async function allow(
    c: PageContext,
    form: FormData,
    handle: string
): Promise<Response> {
    const user = await getUser(c);
    if (!user) {
        return c.redirect(c.req.url, 303);
    }
    const { db, principal } = user;
    const groups = form.getAll('group').map((id) => GroupIdSchema.parse(id));
    // Whoever ticks a group and forgets to untick "all of them" only wants that group.
    const groupIds: GroupId[] | null = groups.length > 0 ? groups : null;
    if (!groupIds && !form.has('all-groups')) {
        return showMessage(
            c,
            400,
            'Choose a group',
            'The app could do nothing without one. Go back, and choose at least one group.'
        );
    }
    // The page can't send it, because it can't be unticked.
    const chosen = new Set<Scope>(['read']);
    for (const scope of form.getAll('scope')) {
        chosen.add(ScopeSchema.parse(scope));
    }

    const oauth = c.env.OAUTH_PROVIDER;
    // Only works once, and only in the browser that the page was made for.
    const approved = await oauth.approveConsent(c.req.raw, handle, {
        scope: [...chosen],
    });
    const { clientName } = await oauth.describeConsent(approved.request);
    const metadata = { clientName: clientName.slice(0, 200), groupIds };
    await recordConnection(db, principal, approved.request.clientId, {
        ...metadata,
        scopes: [...chosen],
    });
    const { redirectTo } = await oauth.completeAuthorization({
        request: approved.request,
        userId: principal.userId,
        scope: approved.request.scope,
        metadata,
        props: {
            type: 'grant',
            userId: principal.userId,
            ...metadata,
        } satisfies GrantProps,
    });
    const { headers } = approved;
    headers.set('Location', redirectTo);
    return new Response(null, { status: 302, headers });
}
