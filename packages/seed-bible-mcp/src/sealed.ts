// Sealed tokens: JSON encrypted and authenticated with AES-GCM under a key
// derived from the server's secret. They let the OAuth flow carry its state
// (a sign-in in progress, an authorization code, an access token) through the
// client instead of a database, so the server stays stateless and runs on
// Cloudflare Workers without storage.

export type TokenPurpose =
    | 'client'
    | 'authorize'
    | 'login'
    | 'code'
    | 'access'
    | 'refresh';

interface Envelope<T> {
    /** What the token is for, so one kind can't be used as another. */
    p: TokenPurpose;
    /** Expiry, in ms since the epoch. 0 means it never expires. */
    e: number;
    d: T;
}

const keyCache = new Map<string, Promise<CryptoKey>>();

function deriveKey(secret: string): Promise<CryptoKey> {
    let key = keyCache.get(secret);
    if (!key) {
        key = (async () => {
            const material = await crypto.subtle.digest(
                'SHA-256',
                new TextEncoder().encode(`seed-bible-mcp:v1:${secret}`)
            );
            return crypto.subtle.importKey(
                'raw',
                material,
                { name: 'AES-GCM' },
                false,
                ['encrypt', 'decrypt']
            );
        })();
        keyCache.set(secret, key);
    }
    return key;
}

export function base64UrlEncode(bytes: Uint8Array): string {
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary)
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
}

export function base64UrlDecode(text: string): Uint8Array | null {
    if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
    const padded = text.replace(/-/g, '+').replace(/_/g, '/');
    try {
        const binary = atob(padded + '='.repeat((4 - (padded.length % 4)) % 4));
        return Uint8Array.from(binary, (c) => c.charCodeAt(0));
    } catch {
        return null;
    }
}

/**
 * Seals `data` for `purpose`. `ttlMs` of 0 makes a token that never expires
 * (used for registered clients, which are just a signed description).
 */
export async function seal<T>(
    secret: string,
    purpose: TokenPurpose,
    data: T,
    ttlMs: number,
    now: number = Date.now()
): Promise<string> {
    const envelope: Envelope<T> = {
        p: purpose,
        e: ttlMs > 0 ? now + ttlMs : 0,
        d: data,
    };
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plaintext = new TextEncoder().encode(JSON.stringify(envelope));
    const ciphertext = new Uint8Array(
        await crypto.subtle.encrypt(
            { name: 'AES-GCM', iv },
            await deriveKey(secret),
            plaintext
        )
    );
    const out = new Uint8Array(iv.length + ciphertext.length);
    out.set(iv);
    out.set(ciphertext, iv.length);
    return base64UrlEncode(out);
}

/**
 * Opens a token made by `seal()` for the same purpose. Null when the token
 * was tampered with, made with another secret or for another purpose, or has
 * expired.
 */
export async function unseal<T>(
    secret: string,
    purpose: TokenPurpose,
    token: string | null | undefined,
    now: number = Date.now()
): Promise<T | null> {
    if (!token) return null;
    const bytes = base64UrlDecode(token);
    if (!bytes || bytes.length < 13) return null;
    let plaintext: ArrayBuffer;
    try {
        plaintext = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: bytes.slice(0, 12) },
            await deriveKey(secret),
            bytes.slice(12)
        );
    } catch {
        return null;
    }
    let envelope: Envelope<T>;
    try {
        envelope = JSON.parse(new TextDecoder().decode(plaintext));
    } catch {
        return null;
    }
    if (envelope.p !== purpose) return null;
    if (envelope.e !== 0 && envelope.e <= now) return null;
    return envelope.d;
}
