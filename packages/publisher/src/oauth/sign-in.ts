import { z } from '@hono/zod-openapi';
import { PublisherError } from '../errors.js';

const SessionSchema = z.object({ access_token: z.string() });

/** Signs someone in with Supabase. Returns their access token, or null if the email address or password is wrong. */
export async function signInWithPassword(
    env: Pick<Env, 'SUPABASE_URL' | 'SUPABASE_PUBLISHABLE_KEY'>,
    email: string,
    password: string
): Promise<string | null> {
    const response = await fetch(
        `${env.SUPABASE_URL}/auth/v1/token?grant_type=password`,
        {
            method: 'POST',
            headers: {
                apikey: env.SUPABASE_PUBLISHABLE_KEY,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ email, password }),
        }
    ).catch((error: unknown) => {
        console.error('Supabase could not be reached', error);
        throw new PublisherError({ code: 'auth_unavailable' });
    });
    if (response.ok) {
        return SessionSchema.parse(await response.json()).access_token;
    }
    const text = await response.text();
    if (response.status === 400) {
        // Also for addresses that weren't confirmed. Saying which would tell strangers who has an account.
        return null;
    }
    console.error('Supabase refused to sign in', response.status, text);
    throw new PublisherError({
        code: response.status === 429 ? 'rate_limited' : 'auth_unavailable',
    });
}
