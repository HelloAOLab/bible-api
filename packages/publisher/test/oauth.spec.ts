import { exports } from 'cloudflare:workers';
import { describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import type { ConnectionSchema } from '../src/api-schemas.js';
import {
    Browser,
    connectApp,
    ORIGIN,
    handleIn,
    signIn,
    startClient,
    withPassword,
} from './helpers/oauth.js';
import { callTool, connectMcp, expectTool } from './helpers/mcp.js';
import {
    api,
    createTestGroup,
    createTestToken,
    createUser,
    signJwt,
    useFakeServices,
    type TestUser,
} from './helpers/publisher.js';
import { expectOk } from './helpers/sources.js';

useFakeServices();

const checkedIn = (page: string) =>
    [...page.matchAll(/<input[^>]*>/g)]
        .map(([tag]) => tag)
        .filter((tag) => tag.includes('name="scope"') && /\schecked/.test(tag))
        .map((tag) => /value="(\w+)"/.exec(tag)?.[1]);

describe('connecting an MCP client', () => {
    it('signs people in, asks them, and gives the client what they allowed', async () => {
        const { groupId, editor } = await createTestGroup();
        const { client, tokens } = await connectApp(editor, {
            scope: ['write'],
            'all-groups': 'yes',
        });
        const mcp = await connectMcp(tokens.access_token);
        expect(await expectTool(mcp, 'whoami')).toMatchObject({
            userId: editor.userId,
            via: 'mcp',
            scopes: ['read', 'write'],
            tokenGroupIds: null,
            groups: [{ id: groupId }],
        });
        // Tokens of MCP clients don't work for the REST API.
        expect((await api(tokens.access_token, 'GET', '/v1/me')).status).toBe(
            401
        );

        const refreshed = await client.requestTokens({
            grant_type: 'refresh_token',
            refresh_token: tokens.refresh_token,
        });
        const { access_token } = await refreshed.json<{
            access_token: string;
        }>();
        await expectTool(await connectMcp(access_token), 'whoami');
    });

    it('records the name of the client', async () => {
        const { groupId, owner } = await createTestGroup();
        const { tokens } = await connectApp(owner, {
            scope: ['members'],
            'all-groups': 'yes',
        });
        const mcp = await connectMcp(tokens.access_token);
        await expectTool(mcp, 'update_group', { groupId, name: 'New' });
        const { entries } = await expectTool<{ entries: object[] }>(
            mcp,
            'list_audit_log',
            { groupId }
        );
        expect(entries[0]).toMatchObject({
            action: 'group.update',
            via: 'mcp',
            clientName: 'Test app',
            tokenId: null,
            actorUserId: owner.userId,
        });
    });

    it('can be limited to groups', async () => {
        const [one, two] = await Promise.all([
            createTestGroup(),
            createTestGroup(),
        ]);
        const admin = await createUser({ admin: true });
        const { tokens } = await connectApp(admin, {
            scope: ['write', 'admin'],
            group: one.groupId,
            // Left ticked by mistake.
            'all-groups': 'yes',
        });
        const mcp = await connectMcp(tokens.access_token);
        await expectTool(mcp, 'get_group', { groupId: one.groupId });
        expect(
            (await callTool(mcp, 'get_group', { groupId: two.groupId })).code
        ).toBe('forbidden');
    });

    it('works at each address of the publisher, but only at the one it was made for', async () => {
        const user = await createUser();
        const dashboard = 'https://dashboard.test';
        const { tokens } = await connectApp(
            user,
            { 'all-groups': 'yes' },
            dashboard
        );
        const mcp = await connectMcp(tokens.access_token, dashboard);
        expect(await expectTool(mcp, 'whoami')).toMatchObject({
            userId: user.userId,
        });
        await expect(connectMcp(tokens.access_token)).rejects.toThrow();

        // The dashboard shows the address that it was opened at.
        const config = await exports.default.fetch(
            new Request(`${dashboard}/v1/config`)
        );
        expect(await config.json()).toMatchObject({
            mcpUrl: `${dashboard}/mcp`,
        });
        // An address that isn't in the settings doesn't become one.
        const other = await exports.default.fetch(
            new Request('https://other.test/v1/config')
        );
        expect(await other.json()).toMatchObject({ mcpUrl: `${ORIGIN}/mcp` });
    });

    it('ends when the user disconnects it', async () => {
        const user = await createUser();
        const { tokens, client } = await connectApp(user, {
            'all-groups': 'yes',
        });
        const list = async () =>
            (
                await expectOk(
                    api<{ connections: z.infer<typeof ConnectionSchema>[] }>(
                        user,
                        'GET',
                        '/v1/connections'
                    )
                )
            ).connections;
        const [connection] = await list();
        expect(connection).toMatchObject({
            clientName: 'Test app',
            scopes: ['read'],
            groupIds: null,
        });
        const path = `/v1/connections/${connection?.id ?? ''}`;
        // Not by a token, and not by someone else.
        const { secret } = await createTestToken(user, ['read']);
        expect((await api(secret, 'DELETE', path)).code).toBe(
            'session_required'
        );
        expect((await api(await createUser(), 'DELETE', path)).status).toBe(
            404
        );
        expect((await api(user, 'DELETE', path)).status).toBe(204);
        expect(await list()).toEqual([]);
        await expect(connectMcp(tokens.access_token)).rejects.toThrow();
        const warn = vi.spyOn(console, 'warn');
        const refreshed = await client.requestTokens({
            grant_type: 'refresh_token',
            refresh_token: tokens.refresh_token,
        });
        expect(refreshed.status).toBe(400);
        // The log says why, but not the token.
        const logged = JSON.stringify(warn.mock.calls);
        warn.mockRestore();
        expect(logged).toContain('grant_not_found');
        expect(logged).not.toContain(tokens.refresh_token);
    });
});

describe('the page', () => {
    it('only offers being an admin to admins, and never by default', async () => {
        const all = 'read write publish members admin';
        const pageFor = async (user: TestUser, scope?: string) => {
            const { url } = await startClient('App', scope);
            return await signIn(new Browser(), url, user);
        };
        const admin = await createUser({ admin: true });
        const asAdmin = await pageFor(admin, all);
        expect(asAdmin).toContain('value="admin"');
        expect(checkedIn(asAdmin)).toEqual([
            'read',
            'write',
            'publish',
            'members',
        ]);
        const user = await createUser();
        expect(await pageFor(user, all)).not.toContain('value="admin"');
        expect(checkedIn(await pageFor(user, 'write'))).toEqual([
            'read',
            'write',
        ]);
    });

    it('shows what the app says about itself, but never as HTML', async () => {
        const { url } = await startClient('<img src=x onerror=alert(1)>');
        const browser = new Browser();
        const response = await browser.open(url);
        const signInPage = await response.text();
        const page = await signIn(browser, url, await createUser());
        for (const text of [signInPage, page]) {
            expect(text).not.toContain('<img');
            expect(text).toContain('&lt;img');
        }
        expect(page).toContain('client.example');
        expect(response.headers.get('Content-Security-Policy')).toContain(
            "default-src 'none'"
        );
        expect(response.headers.get('X-Frame-Options')).toBe('DENY');
        const consent = await browser.open(url);
        expect(consent.headers.get('Content-Security-Policy')).toContain(
            "form-action 'self' https://client.example;"
        );
    });

    it('refuses wrong passwords, and too many of them', async () => {
        const user = await createUser();
        const { url } = await startClient();
        const form = { ...withPassword(user), password: 'wrong' };
        const browser = new Browser();
        const first = await browser.open(url, form);
        expect(first.status).toBe(401);
        expect(await first.text()).toContain('role="alert"');
        expect(browser.cookies.size).toBe(0);
        const statuses: number[] = [];
        for (let i = 0; i < 24; i++) {
            statuses.push((await new Browser().open(url, form)).status);
        }
        expect(statuses).toContain(429);
    });

    it('asks to sign in again once the session is over', async () => {
        const user = await createUser();
        const { url } = await startClient();
        const browser = new Browser();
        browser.cookies.set(
            '__Host-publisher-session',
            await signJwt(user.userId, { expiresAt: 1000 })
        );
        expect(await (await browser.open(url)).text()).toContain(
            'name="password"'
        );
    });

    it('ignores forms from other websites and other browsers', async () => {
        const user = await createUser();
        const { url } = await startClient();
        const browser = new Browser();
        browser.cookies.set('__Host-publisher-session', user.jwt);
        const page = await (await browser.open(url)).text();
        const form = {
            action: 'allow',
            handle: handleIn(page),
            'all-groups': 'yes',
        };
        expect(
            (await browser.open(url, form, 'https://evil.example')).status
        ).toBe(403);
        const stranger = new Browser();
        stranger.cookies.set('__Host-publisher-session', user.jwt);
        expect((await stranger.open(url, form)).status).toBe(400);
        // It works once.
        expect((await browser.open(url, form)).status).toBe(302);
        expect((await browser.open(url, form)).status).toBe(400);
    });

    it('sends people back if they say no, and lets them change their account', async () => {
        const user = await createUser();
        const { url } = await startClient();
        const browser = new Browser();
        browser.cookies.set('__Host-publisher-session', user.jwt);
        const page = await (await browser.open(url)).text();
        const denied = await browser.open(url, {
            action: 'deny',
            handle: handleIn(page),
        });
        const target = new URL(denied.headers.get('Location') ?? '');
        expect(target.origin).toBe('https://client.example');
        expect(target.searchParams.get('error')).toBe('access_denied');

        await browser.open(url, { action: 'sign-out' });
        expect(browser.cookies.has('__Host-publisher-session')).toBe(false);
        expect(await (await browser.open(url)).text()).toContain(
            'name="password"'
        );
    });

    it('needs a group if not all are allowed', async () => {
        const user = await createUser();
        const { url } = await startClient();
        const browser = new Browser();
        const page = await signIn(browser, url, user);
        const response = await browser.open(url, {
            action: 'allow',
            handle: handleIn(page),
        });
        expect(response.status).toBe(400);
        expect(await response.text()).toContain('Choose a group');
    });

    it('never sends people to an address that the app did not register', async () => {
        const { url } = await startClient();
        const changed = new URL(url);
        changed.searchParams.set('redirect_uri', 'https://evil.example/');
        const response = await new Browser().open(changed.href);
        expect(response.status).toBe(400);
        expect(response.headers.get('Location')).toBeNull();
    });
});
