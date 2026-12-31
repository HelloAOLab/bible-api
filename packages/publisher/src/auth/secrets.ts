import { Sha256Schema, type Sha256 } from '../ids.js';

export const TOKEN_PREFIX = 'fubp_';
export const INVITE_PREFIX = 'fubi_';

/** Makes a new secret: the prefix and 32 random bytes as base64url. */
export function createSecret(prefix: string): string {
    const bytes = crypto.getRandomValues(new Uint8Array(32));
    return (
        prefix +
        btoa(String.fromCharCode(...bytes))
            .replaceAll('+', '-')
            .replaceAll('/', '_')
            .replaceAll('=', '')
    );
}

/** Secrets are random, so a plain hash is enough to store them safely. */
export async function hashSecret(secret: string): Promise<Sha256> {
    const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(secret)
    );
    return Sha256Schema.parse(
        Array.from(new Uint8Array(digest), (b) =>
            b.toString(16).padStart(2, '0')
        ).join('')
    );
}
