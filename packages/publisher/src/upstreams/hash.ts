import type { Sha256 } from '../ids.js';

export async function hashBytes(
    bytes: Uint8Array<ArrayBuffer>
): Promise<Sha256> {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, '0')
    ).join('') as Sha256;
}

/** The compiler doesn't know that this never shares its memory. */
export const encode = (text: string) =>
    new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>;

/** JSON that doesn't depend on the order of the keys, because the database doesn't keep it. */
export const stableJson = (value: unknown): string =>
    JSON.stringify(value, (_, v: unknown) =>
        typeof v === 'object' && v !== null && !Array.isArray(v)
            ? Object.fromEntries(
                  Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1))
              )
            : v
    );

export const hashJson = async (value: unknown): Promise<Sha256> =>
    await hashBytes(encode(stableJson(value)));
