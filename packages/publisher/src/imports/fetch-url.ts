import { PublisherError } from '../errors.js';
import { DOWNLOAD_TIMEOUT_MS } from '../limits.js';

const MAX_REDIRECTS = 5;

/**
 * Downloads from a URL that a user gave. Every redirect is checked as well.
 * The caller has to limit how much it reads, and gets a TimeoutError if that takes too long.
 */
export async function fetchPublicUrl(
    input: string,
    timeout = DOWNLOAD_TIMEOUT_MS
): Promise<{
    url: URL;
    headers: Headers;
    body: ReadableStream<Uint8Array>;
}> {
    const signal = AbortSignal.timeout(timeout);
    let url = checkUrl(input);
    for (let i = 0; i <= MAX_REDIRECTS; i++) {
        let response: Response;
        try {
            response = await fetch(url.href, { redirect: 'manual', signal });
        } catch (error) {
            throw toDownloadError(error, timeout);
        }
        const location = response.headers.get('Location');
        if (response.status >= 300 && response.status < 400 && location) {
            await response.body?.cancel();
            url = checkUrl(location, url);
            continue;
        }
        if (!response.ok || !response.body) {
            await response.body?.cancel();
            throw new PublisherError({
                code: 'download_failed',
                reason: `the server responded with ${response.status}`,
            });
        }
        return {
            url,
            headers: response.headers,
            body: response.body as ReadableStream<Uint8Array>,
        };
    }
    throw new PublisherError({
        code: 'download_failed',
        reason: 'there were too many redirects',
    });
}

export function toDownloadError(
    error: unknown,
    timeout = DOWNLOAD_TIMEOUT_MS
): PublisherError {
    if (error instanceof PublisherError) {
        return error;
    }
    const timedOut = error instanceof Error && error.name === 'TimeoutError';
    return new PublisherError({
        code: 'download_failed',
        reason: timedOut
            ? `it took longer than ${timeout / 1000} seconds`
            : 'the connection failed',
    });
}

/** Only allows URLs of public websites. */
export function checkUrl(input: string, base?: URL): URL {
    const url = URL.parse(input, base?.href);
    const reason = url ? findProblem(url) : 'it is not a URL';
    if (!url || reason) {
        throw new PublisherError({
            code: 'url_not_allowed',
            reason: reason ?? '',
        });
    }
    return url;
}

function findProblem(url: URL): string | null {
    // Parsing has turned every way of writing an IPv4 address into the usual one.
    const host = url.hostname.replace(/\.$/, '');
    if (url.protocol !== 'https:') {
        return 'it has to start with https://';
    }
    if (host.startsWith('[') || /^\d+(\.\d+){3}$/.test(host)) {
        return 'the host has to be a name, not an IP address';
    }
    if (!host.includes('.') || /\.(localhost|local|internal)$/.test(host)) {
        return 'the host is not public';
    }
    if (url.username || url.password) {
        return "it can't have a user name or password";
    }
    return null;
}
