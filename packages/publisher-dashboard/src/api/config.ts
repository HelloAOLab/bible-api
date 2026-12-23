import { createPublisherClient } from '@helloao/publisher-client';
import type { Config } from '../auth/session.js';
import { unwrap } from './errors.js';

/** Gets the settings of the publisher that serves the dashboard, before anyone is signed in. */
export async function loadConfig(): Promise<Config> {
    const client = createPublisherClient({
        baseUrl: window.location.origin,
        token: () => null,
    });
    return unwrap(await client.GET('/v1/config'));
}

/** The ways to sign in with another account, such as "google". They are turned on in Supabase. */
export async function loadProviders(config: Config): Promise<string[]> {
    const response = await fetch(`${config.supabaseUrl}/auth/v1/settings`, {
        headers: { apikey: config.supabasePublishableKey },
    });
    const { external = {} } = (await response.json()) as {
        external?: Record<string, boolean>;
    };
    return Object.keys(external).filter(
        (name) => external[name] && name in PROVIDERS
    );
}

export const PROVIDERS = {
    apple: 'Apple',
    azure: 'Microsoft',
    facebook: 'Facebook',
    github: 'GitHub',
    gitlab: 'GitLab',
    google: 'Google',
} as const;
export type Provider = keyof typeof PROVIDERS;
