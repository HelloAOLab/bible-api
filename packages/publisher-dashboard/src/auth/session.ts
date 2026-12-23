import { AuthClient, type Session } from '@supabase/auth-js';
import { useSyncExternalStore } from 'react';
import type { PublisherSchemas } from '@helloao/publisher-client';

// Signing in happens with Supabase. The publisher only gets the access token.

type Auth = InstanceType<typeof AuthClient>;
let client: Auth | null = null;
let session: Session | null = null;
const listeners = new Set<() => void>();

export type Config = PublisherSchemas['Config'];

/**
 * Restores the session, or finishes signing in if a link from an email or another website led here.
 * Returns what went wrong with that, if anything did.
 */
export async function startAuth(config: Config): Promise<string | null> {
    if (!config.supabasePublishableKey) {
        return 'Signing in is not set up here yet.';
    }
    client = new AuthClient({
        url: `${config.supabaseUrl}/auth/v1`,
        headers: { apikey: config.supabasePublishableKey },
        storageKey: 'publisher-session',
        flowType: 'pkce',
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: true,
    });
    const { error } = await client.initialize();
    ({
        data: { session },
    } = await client.getSession());
    client.onAuthStateChange((_, changed) => {
        session = changed;
        listeners.forEach((listener) => {
            listener();
        });
    });
    if (!error) {
        return null;
    }
    return error.name === 'AuthPKCECodeVerifierMissingError'
        ? 'That link only signs you in with the browser that you asked for it with. If it was to confirm your email address, that worked, and you can sign in now.'
        : `That link did not work: ${error.message}`;
}

export function getAuth(): Auth {
    if (!client) {
        throw new Error('Signing in is not set up here yet.');
    }
    return client;
}

export const isSignedIn = () => session !== null;

/** Gets the access token, which is renewed first if it's about to expire. */
export async function getAccessToken(): Promise<string | null> {
    const { data } = (await client?.getSession()) ?? {};
    return data?.session?.access_token ?? null;
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export const useSession = () => useSyncExternalStore(subscribe, () => session);
