import hash from 'hash.js';

/**
 * SHA-256 helpers that work in every JavaScript runtime the publishing code runs in
 * (Node.js for the CLI, Cloudflare Workers for the publisher).
 *
 * They are synchronous, unlike `crypto.subtle.digest()`, because serialized files expose
 * their hash through a synchronous `sha256()` method, and because version hashes are
 * computed in synchronous code. Strings are hashed as UTF-8.
 */

/**
 * Gets the SHA-256 digest of the given UTF-8 string or bytes.
 */
export function sha256Bytes(data: string | Uint8Array): Uint8Array {
    return Uint8Array.from(hash.sha256().update(data).digest());
}

/**
 * Gets the lowercase hex SHA-256 digest of the given UTF-8 string or bytes.
 */
export function sha256Hex(data: string | Uint8Array): string {
    let hex = '';
    for (const byte of sha256Bytes(data)) {
        hex += byte.toString(16).padStart(2, '0');
    }
    return hex;
}

/**
 * Gets the base64-encoded SHA-256 digest of the given UTF-8 string or bytes.
 * This is the format that S3 uses for `x-amz-checksum-sha256`.
 */
export function sha256Base64(data: string | Uint8Array): string {
    return bytesToBase64(sha256Bytes(data));
}

/**
 * Encodes the given bytes as standard base64 (with padding).
 */
export function bytesToBase64(bytes: Uint8Array): string {
    let binary = '';
    for (const byte of bytes) {
        binary += String.fromCharCode(byte);
    }
    return btoa(binary);
}
