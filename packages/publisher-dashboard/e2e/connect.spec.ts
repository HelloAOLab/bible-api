import { createHash, randomBytes } from 'node:crypto';
import { createGroup, expect, test } from './fixtures.js';

// Nothing answers there, but it's enough to see where people are sent.
const REDIRECT_URI = 'https://app.test/callback';

// Browsers decide what they send with the forms, which the publisher checks.
test('an app can be connected to an account', async ({ page, local }) => {
    const member = await local.signUp('boaz@example.org');
    await createGroup(local, 'Threshing Floor', member);

    const registration = await page.request.post('/oauth/register', {
        data: {
            client_name: 'Test app',
            redirect_uris: [REDIRECT_URI],
            token_endpoint_auth_method: 'none',
        },
    });
    expect(registration.status()).toBe(201);
    const { client_id: clientId } = (await registration.json()) as {
        client_id: string;
    };
    const verifier = randomBytes(32).toString('base64url');
    const query = new URLSearchParams({
        response_type: 'code',
        client_id: clientId,
        redirect_uri: REDIRECT_URI,
        scope: 'read write publish',
        state: 'state',
        code_challenge: createHash('sha256')
            .update(verifier)
            .digest('base64url'),
        code_challenge_method: 'S256',
    });

    await page.goto(`/oauth/authorize?${query.toString()}`);
    await page.getByLabel('Email address').fill(member.email);
    await page.getByLabel('Password').fill(member.password);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(
        page.getByRole('heading', { name: 'Let Test app use your account?' })
    ).toBeVisible();

    const sentBack = page.waitForRequest((request) =>
        request.url().startsWith(REDIRECT_URI)
    );
    await page.getByRole('button', { name: 'Allow', exact: true }).click();
    const callback = await sentBack;
    // The address of the page has the state of the app, which is nobody else's business.
    expect(callback.headers().referer).toBeUndefined();
    const { searchParams } = new URL(callback.url());
    expect(searchParams.get('state')).toBe('state');

    const response = await page.request.post('/oauth/token', {
        form: {
            grant_type: 'authorization_code',
            code: searchParams.get('code') ?? '',
            client_id: clientId,
            redirect_uri: REDIRECT_URI,
            code_verifier: verifier,
        },
    });
    expect(response.status()).toBe(200);
    // It's for the address in the settings, which isn't the one here. The publisher's own tests use one.
    expect(await response.json()).toHaveProperty('access_token');
});
