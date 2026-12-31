import { z } from '@hono/zod-openapi';
import { createRemoteJWKSet, errors, jwtVerify } from 'jose';
import { PublisherError } from '../errors.js';
import { UserIdSchema } from '../ids.js';

const ClaimsSchema = z.object({
    sub: UserIdSchema,
    role: z.literal('authenticated'),
    is_anonymous: z.literal(false).optional(),
    // People can edit this themselves, so it's only used for their display name.
    user_metadata: z
        .object({
            full_name: z.string().optional().catch(undefined),
            name: z.string().optional().catch(undefined),
        })
        .optional()
        .catch(undefined),
});
export type SupabaseClaims = z.infer<typeof ClaimsSchema>;

/** Kept between requests, so the keys are only fetched now and then. */
const keySets = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

function keySetFor(issuer: string) {
    let keySet = keySets.get(issuer);
    if (!keySet) {
        keySet = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`));
        keySets.set(issuer, keySet);
    }
    return keySet;
}

/**
 * Verifies a Supabase access token. Nothing in it is trusted for permissions, only for who the user is.
 */
export async function verifySupabaseJwt(
    token: string,
    supabaseUrl: string
): Promise<SupabaseClaims> {
    const issuer = `${supabaseUrl}/auth/v1`;
    let payload: unknown;
    try {
        ({ payload } = await jwtVerify(token, keySetFor(issuer), {
            issuer,
            audience: 'authenticated',
            // Only asymmetric keys. The legacy shared secret (HS256) isn't supported.
            algorithms: ['ES256', 'RS256', 'EdDSA'],
            requiredClaims: ['exp', 'sub'],
        }));
    } catch (error) {
        if (error instanceof errors.JWTExpired) {
            throw new PublisherError({ code: 'token_expired' });
        }
        if (
            error instanceof errors.JWTClaimValidationFailed ||
            error instanceof errors.JWTInvalid ||
            error instanceof errors.JWSInvalid ||
            error instanceof errors.JWSSignatureVerificationFailed ||
            error instanceof errors.JOSEAlgNotAllowed ||
            error instanceof errors.JOSENotSupported ||
            error instanceof errors.JWKSNoMatchingKey ||
            error instanceof errors.JWKSMultipleMatchingKeys
        ) {
            throw new PublisherError({ code: 'token_invalid' });
        }
        // The token may be fine, but the keys couldn't be loaded.
        console.error('Could not load the JWKS', error);
        throw new PublisherError({ code: 'auth_unavailable' });
    }

    const claims = ClaimsSchema.safeParse(payload);
    if (!claims.success) {
        throw new PublisherError({ code: 'token_invalid' });
    }
    return claims.data;
}
