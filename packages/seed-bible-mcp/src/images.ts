// Loads images given to the branding tools, from a URL or as base64 or text,
// and checks they're what they claim to be before they're uploaded.

export class ImageInputError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ImageInputError';
    }
}

export const LOGO_MIME_TYPES = [
    'image/png',
    'image/jpeg',
    'image/webp',
    'image/gif',
    'image/svg+xml',
] as const;

export interface LoadedImage {
    bytes: Uint8Array;
    mimeType: string;
}

/** The image type the bytes start with, or null when they aren't a known image. */
export function sniffImageType(bytes: Uint8Array): string | null {
    const startsWith = (...sig: number[]) =>
        sig.every((b, i) => bytes[i] === b);
    if (startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) {
        return 'image/png';
    }
    if (startsWith(0xff, 0xd8, 0xff)) return 'image/jpeg';
    if (startsWith(0x47, 0x49, 0x46, 0x38)) return 'image/gif';
    if (
        startsWith(0x52, 0x49, 0x46, 0x46) &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
    ) {
        return 'image/webp';
    }
    if (isSvg(bytes)) return 'image/svg+xml';
    return null;
}

function isSvg(bytes: Uint8Array): boolean {
    const head = new TextDecoder()
        .decode(bytes.slice(0, 4096))
        .replace(/^﻿/, '')
        .trimStart();
    if (
        !/^(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!DOCTYPE[^>]*>\s*)?<svg[\s>]/i.test(
            head
        )
    ) {
        return false;
    }
    return true;
}

/**
 * Whether `hostname` is one that must never be fetched on a person's
 * behalf: loopback, private networks, link-local and similar.
 */
export function isPrivateHost(hostname: string): boolean {
    const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
    if (
        host === 'localhost' ||
        host.endsWith('.localhost') ||
        host.endsWith('.local') ||
        host.endsWith('.internal') ||
        (!host.includes('.') && !host.includes(':'))
    ) {
        return true;
    }
    const v4 = host.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
    if (v4) {
        const [a, b] = [Number(v4[1]), Number(v4[2])];
        return (
            a === 0 ||
            a === 10 ||
            a === 127 ||
            (a === 100 && b >= 64 && b <= 127) ||
            (a === 169 && b === 254) ||
            (a === 172 && b >= 16 && b <= 31) ||
            (a === 192 && b === 168) ||
            a >= 224
        );
    }
    if (host.includes(':')) {
        return (
            host === '::' ||
            host === '::1' ||
            host.startsWith('fc') ||
            host.startsWith('fd') ||
            host.startsWith('fe80') ||
            host.startsWith('::ffff:')
        );
    }
    return false;
}

async function readLimited(
    response: Response,
    maxBytes: number
): Promise<Uint8Array> {
    const length = Number(response.headers.get('Content-Length'));
    if (length > maxBytes) {
        throw new ImageInputError(
            `The image is too large (${formatBytes(length)}); the limit is ${formatBytes(maxBytes)}.`
        );
    }
    if (!response.body) return new Uint8Array(await response.arrayBuffer());
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        total += value.byteLength;
        if (total > maxBytes) {
            await reader.cancel();
            throw new ImageInputError(
                `The image is too large; the limit is ${formatBytes(maxBytes)}.`
            );
        }
        chunks.push(value);
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
        out.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return out;
}

export function formatBytes(bytes: number): string {
    return bytes >= 1024 * 1024
        ? `${(bytes / 1024 / 1024).toFixed(1).replace(/\.0$/, '')} MB`
        : `${Math.ceil(bytes / 1024)} KB`;
}

export async function fetchImageBytes(
    url: string,
    maxBytes: number,
    fetchImpl: typeof fetch = (input, init) => fetch(input, init)
): Promise<Uint8Array> {
    let current: URL;
    try {
        current = new URL(url);
    } catch {
        throw new ImageInputError(`"${url}" isn't a valid URL.`);
    }
    // Redirects are followed by hand so every hop gets the same checks.
    for (let hop = 0; hop < 5; hop++) {
        if (current.protocol !== 'https:' && current.protocol !== 'http:') {
            throw new ImageInputError('Image URLs must start with https://.');
        }
        if (isPrivateHost(current.hostname)) {
            throw new ImageInputError(
                `Can't download images from ${current.hostname}. Use a public URL, or pass the image as base64.`
            );
        }
        let response: Response;
        try {
            response = await fetchImpl(current.toString(), {
                redirect: 'manual',
                headers: { Accept: 'image/*' },
            });
        } catch (err) {
            throw new ImageInputError(
                `Couldn't download the image: ${err instanceof Error ? err.message : String(err)}`
            );
        }
        if (response.status >= 300 && response.status < 400) {
            const location = response.headers.get('Location');
            if (!location) break;
            current = new URL(location, current);
            continue;
        }
        if (!response.ok) {
            throw new ImageInputError(
                `Couldn't download the image (HTTP ${response.status}).`
            );
        }
        return readLimited(response, maxBytes);
    }
    throw new ImageInputError('The image URL redirected too many times.');
}

export function decodeBase64(data: string): Uint8Array {
    const clean = data
        .replace(/^data:[^,]*,/, '')
        .replace(/\s+/g, '')
        .replace(/-/g, '+')
        .replace(/_/g, '/');
    try {
        const binary = atob(clean);
        return Uint8Array.from(binary, (c) => c.charCodeAt(0));
    } catch {
        throw new ImageInputError("The image data isn't valid base64.");
    }
}

/**
 * Loads an image from exactly one of a URL, base64 data or SVG markup, and
 * checks its real type is one of `allowedTypes`.
 */
export async function loadImage(
    input: { url?: string; base64?: string; svg?: string },
    options: {
        maxBytes: number;
        allowedTypes: readonly string[];
        fetchImpl?: typeof fetch;
    }
): Promise<LoadedImage> {
    const given = [input.url, input.base64, input.svg].filter(
        (v) => v !== undefined && v !== ''
    );
    if (given.length !== 1) {
        throw new ImageInputError(
            'Give exactly one image source: a URL or the image data.'
        );
    }
    let bytes: Uint8Array;
    if (input.url) {
        bytes = await fetchImageBytes(
            input.url,
            options.maxBytes,
            options.fetchImpl
        );
    } else if (input.base64) {
        bytes = decodeBase64(input.base64);
    } else {
        bytes = new TextEncoder().encode(input.svg!);
    }
    if (bytes.byteLength === 0) {
        throw new ImageInputError('The image is empty.');
    }
    if (bytes.byteLength > options.maxBytes) {
        throw new ImageInputError(
            `The image is too large (${formatBytes(bytes.byteLength)}); the limit is ${formatBytes(options.maxBytes)}.`
        );
    }
    const mimeType = sniffImageType(bytes);
    if (!mimeType || !options.allowedTypes.includes(mimeType)) {
        const allowed = options.allowedTypes
            .map((t) =>
                t.replace('image/', '').replace('+xml', '').toUpperCase()
            )
            .join(', ');
        throw new ImageInputError(
            mimeType
                ? `This image is ${mimeType}, but only ${allowed} can be used here.`
                : `This isn't an image Seed Bible can use. Use ${allowed}.`
        );
    }
    return { bytes, mimeType };
}
