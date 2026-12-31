import { AwsClient } from 'aws4fetch';
import { sha256Base64, sha256Hex } from './hash.js';
import type { UploadableFile, Uploader } from './uploader.js';

/**
 * A file that the S3 fetch uploader can upload.
 */
export type S3UploadFile = (S3ContentFile | S3StreamFile) & {
    /**
     * The `Content-Type`. Defaults to `application/json`, which almost all files of the API are.
     */
    readonly contentType?: string | undefined;
};

/**
 * A file that is in memory.
 */
export interface S3ContentFile extends UploadableFile {
    readonly content: string | Uint8Array;
}

/**
 * A file that is too large to hold in memory.
 */
export interface S3StreamFile extends UploadableFile {
    /**
     * Opens the file. Called for every attempt, because a stream can only be read once.
     * The runtime has to know the length of the stream (in Workers, use a `FixedLengthStream`),
     * because S3 doesn't accept uploads without a `Content-Length`.
     */
    readonly open: () => Promise<ReadableStream<Uint8Array>>;

    /**
     * The hash can't be computed from a stream that is still to be sent, so it has to be known.
     */
    sha256(): string;
}

/**
 * AWS credentials for S3.
 */
export interface S3Credentials {
    readonly accessKeyId: string;
    readonly secretAccessKey: string;
    readonly sessionToken?: string | undefined;
}

/**
 * The options for the S3 fetch uploader.
 */
export interface S3FetchUploaderOptions {
    /**
     * The name of the bucket.
     */
    readonly bucket: string;

    /**
     * The region of the bucket, such as `us-east-1`.
     */
    readonly region: string;

    readonly credentials: S3Credentials;

    /**
     * The prefix that every key gets, without a trailing slash (e.g. `staging`). Defaults to none.
     */
    readonly keyPrefix?: string | undefined;

    /**
     * The URL that addresses the bucket. Defaults to `https://{bucket}.s3.{region}.amazonaws.com`.
     * Set it for S3-compatible services or path-style access (e.g. `https://s3.us-east-1.amazonaws.com/{bucket}`).
     */
    readonly endpoint?: string | undefined;

    /**
     * The `Cache-Control` header for uploaded files, or a function that gets it for a path.
     * Defaults to none, like the CLI's S3 uploader.
     */
    readonly cacheControl?:
        string | ((path: string) => string | undefined) | undefined;

    /**
     * How many times a request is retried after a network error, a 5xx response or a 429 response. Defaults to 5.
     */
    readonly retries?: number | undefined;

    /**
     * The delay before the first retry. Each further retry waits twice as long. Defaults to 1000 ms.
     */
    readonly initialRetryDelayMs?: number | undefined;

    /**
     * The number of files to upload at a time. Defaults to 50.
     */
    readonly batchSize?: number | undefined;

    /**
     * The fetch function to send requests with. Defaults to the global `fetch`.
     */
    readonly fetch?: ((request: Request) => Promise<Response>) | undefined;

    /**
     * The function used to wait between retries. Defaults to `setTimeout`.
     */
    readonly sleep?: ((ms: number) => Promise<void>) | undefined;
}

/**
 * S3's limit on the number of keys in one DeleteObjects request.
 */
const MAX_KEYS_PER_DELETE = 1000;

/**
 * Uploads files to S3 with `fetch` and AWS Signature Version 4 (through aws4fetch),
 * so it runs anywhere `fetch` and Web Crypto exist, including Cloudflare Workers.
 *
 * It behaves like the CLI's AWS SDK uploader: files whose SHA-256 checksum matches the object
 * that is already in the bucket are skipped, uploads store the checksum, and deletes are batched.
 */
export class S3FetchUploader implements Uploader<S3UploadFile> {
    private readonly _client: AwsClient;
    private readonly _baseUrl: string;
    private readonly _keyPrefix: string;
    private readonly _cacheControl: S3FetchUploaderOptions['cacheControl'];
    private readonly _retries: number;
    private readonly _initialRetryDelayMs: number;
    private readonly _batchSize: number;
    private readonly _fetch: (request: Request) => Promise<Response>;
    private readonly _sleep: (ms: number) => Promise<void>;

    get idealBatchSize(): number {
        return this._batchSize;
    }

    constructor(options: S3FetchUploaderOptions) {
        this._client = new AwsClient({
            accessKeyId: options.credentials.accessKeyId,
            secretAccessKey: options.credentials.secretAccessKey,
            ...(options.credentials.sessionToken
                ? { sessionToken: options.credentials.sessionToken }
                : {}),
            service: 's3',
            region: options.region,
            // Retries are done by this class, so that each attempt is signed again.
            retries: 0,
        });
        const endpoint =
            options.endpoint ??
            `https://${options.bucket}.s3.${options.region}.amazonaws.com`;
        this._baseUrl = endpoint.endsWith('/') ? endpoint : `${endpoint}/`;
        this._keyPrefix = options.keyPrefix ?? '';
        this._cacheControl = options.cacheControl;
        this._retries = options.retries ?? 5;
        this._initialRetryDelayMs = options.initialRetryDelayMs ?? 1000;
        this._batchSize = options.batchSize ?? 50;
        this._fetch = options.fetch ?? ((request) => fetch(request));
        this._sleep =
            options.sleep ??
            ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    }

    /**
     * Uploads the given file, unless the bucket already has it with the same SHA-256 checksum.
     * An object with a different checksum (or none) is always replaced, whatever `_overwrite` says,
     * which is what the CLI's AWS SDK uploader does too.
     */
    async upload(file: S3UploadFile, _overwrite: boolean): Promise<boolean> {
        const url = this._objectUrl(file.path);
        const hash =
            'open' in file
                ? file.sha256()
                : (file.sha256?.() ?? sha256Base64(file.content));

        const head = await this._send(url, {
            method: 'HEAD',
            headers: { 'x-amz-checksum-mode': 'ENABLED' },
        });
        if (head.ok) {
            const existing = head.headers.get('x-amz-checksum-sha256');
            if (existing === hash) {
                // The file is already uploaded and matches the checksum.
                return false;
            }
            // Otherwise the file is already uploaded, but its content differs or has no checksum.
        } else if (head.status !== 404 && head.status !== 403) {
            // A HEAD for a missing key returns 403 instead of 404 when the credentials
            // can't list the bucket, which the publisher's credentials can't.
            throw await s3Error('HEAD', url, head);
        }

        const headers: Record<string, string> = {
            'content-type': file.contentType ?? 'application/json',
            'x-amz-checksum-sha256': hash,
        };
        const cacheControl =
            typeof this._cacheControl === 'function'
                ? this._cacheControl(file.path)
                : this._cacheControl;
        if (cacheControl) {
            headers['cache-control'] = cacheControl;
        }
        const put = await this._send(url, {
            method: 'PUT',
            headers,
            ...('open' in file
                ? { open: file.open, payloadHash: base64ToHex(hash) }
                : { body: file.content }),
        });
        if (!put.ok) {
            throw await s3Error('PUT', url, put);
        }
        return true;
    }

    /**
     * Whether the bucket has a file at the path. If the credentials can't list the bucket,
     * S3 doesn't say why it refuses, so a file that they can't read counts as missing.
     */
    async exists(path: string): Promise<boolean> {
        const url = this._objectUrl(path);
        const head = await this._send(url, { method: 'HEAD', headers: {} });
        if (!head.ok && head.status !== 404 && head.status !== 403) {
            throw await s3Error('HEAD', url, head);
        }
        return head.ok;
    }

    async delete(paths: string[]): Promise<void> {
        for (let i = 0; i < paths.length; i += MAX_KEYS_PER_DELETE) {
            const keys = paths
                .slice(i, i + MAX_KEYS_PER_DELETE)
                .map((p) => this._getKey(p));
            const body = buildDeleteObjectsXml(keys);
            const url = `${this._baseUrl}?delete`;
            const response = await this._send(url, {
                method: 'POST',
                headers: {
                    'content-type': 'application/xml',
                    'x-amz-sdk-checksum-algorithm': 'SHA256',
                    'x-amz-checksum-sha256': sha256Base64(body),
                },
                body,
            });
            if (!response.ok) {
                throw await s3Error('POST', url, response);
            }

            const errors = parseDeleteObjectsErrors(await response.text());
            const first = errors[0];
            if (first) {
                throw new Error(
                    `[s3] Failed to delete ${errors.length} objects. First error: ${first.key}: ${first.code} ${first.message}`
                );
            }
        }
    }

    private _getKey(filePath: string): string {
        const path = filePath.startsWith('/')
            ? filePath.substring(1)
            : filePath;
        return this._keyPrefix ? `${this._keyPrefix}/${path}` : path;
    }

    private _objectUrl(filePath: string): string {
        return `${this._baseUrl}${encodeKey(this._getKey(filePath))}`;
    }

    /**
     * Signs (including the payload) and sends a request, retrying network errors,
     * 5xx responses and 429 responses with exponential backoff.
     */
    private async _send(
        url: string,
        init: {
            method: string;
            headers: Record<string, string>;
            body?: string | Uint8Array;
            open?: () => Promise<ReadableStream<Uint8Array>>;
            /** The hex SHA-256 of what `open` returns. */
            payloadHash?: string;
        }
    ): Promise<Response> {
        const payloadHash = init.payloadHash ?? sha256Hex(init.body ?? '');
        let lastError: unknown = null;
        for (let attempt = 0; attempt <= this._retries; attempt++) {
            if (attempt > 0) {
                await this._sleep(
                    this._initialRetryDelayMs * Math.pow(2, attempt - 1)
                );
            }
            const signed = await this._client.sign(url, {
                method: init.method,
                headers: {
                    ...init.headers,
                    // Sign the payload. Without this header, aws4fetch sends S3 requests
                    // with UNSIGNED-PAYLOAD, which leaves the body out of the signature.
                    'x-amz-content-sha256': payloadHash,
                },
                ...(init.body === undefined ? {} : { body: toBody(init.body) }),
            });
            let response: Response;
            try {
                response = await this._fetch(
                    init.open
                        ? new Request(signed, {
                              body: await init.open(),
                              // Node.js needs this for streams. It isn't in the DOM types.
                              duplex: 'half',
                          } as RequestInit)
                        : signed
                );
            } catch (err) {
                lastError = err;
                continue;
            }
            if (response.status < 500 && response.status !== 429) {
                return response;
            }
            lastError = await s3Error(init.method, url, response);
        }
        throw lastError;
    }
}

/**
 * Converts a body to a type that `fetch` accepts in every runtime.
 */
function toBody(body: string | Uint8Array): string | ArrayBuffer {
    if (typeof body === 'string') {
        return body;
    }
    const copy = new Uint8Array(body.byteLength);
    copy.set(body);
    return copy.buffer;
}

function base64ToHex(base64: string): string {
    return Array.from(atob(base64), (c) =>
        c.charCodeAt(0).toString(16).padStart(2, '0')
    ).join('');
}

/**
 * Encodes an S3 key for a URL path the way that SigV4 canonicalizes it (RFC 3986, slashes kept).
 */
export function encodeKey(key: string): string {
    return key
        .split('/')
        .map((segment) =>
            encodeURIComponent(segment).replace(
                /[!'()*]/g,
                (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`
            )
        )
        .join('/');
}

/**
 * Builds the body of an S3 DeleteObjects request in quiet mode (only errors are reported).
 */
export function buildDeleteObjectsXml(keys: readonly string[]): string {
    const objects = keys
        .map((key) => `<Object><Key>${escapeXml(key)}</Key></Object>`)
        .join('');
    return `<?xml version="1.0" encoding="UTF-8"?><Delete xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Quiet>true</Quiet>${objects}</Delete>`;
}

/**
 * An error that S3 reported for one key in a DeleteObjects response.
 */
export interface DeleteObjectsError {
    readonly key: string;
    readonly code: string;
    readonly message: string;
}

/**
 * Gets the errors from an S3 DeleteObjects response body.
 * The response has a fixed, simple shape, so it is read with regular expressions
 * instead of an XML parser (Workers have no DOMParser).
 */
export function parseDeleteObjectsErrors(xml: string): DeleteObjectsError[] {
    const errors: DeleteObjectsError[] = [];
    for (const match of xml.matchAll(/<Error>([\s\S]*?)<\/Error>/g)) {
        const body = match[1] ?? '';
        const field = (name: string): string => {
            const value = new RegExp(`<${name}>([\\s\\S]*?)</${name}>`).exec(
                body
            )?.[1];
            return value === undefined ? '' : unescapeXml(value);
        };
        errors.push({
            key: field('Key'),
            code: field('Code'),
            message: field('Message'),
        });
    }
    return errors;
}

function escapeXml(value: string): string {
    return value
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function unescapeXml(value: string): string {
    return value
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&apos;/g, "'")
        .replace(/&#(\d+);/g, (_, code: string) =>
            String.fromCodePoint(Number(code))
        )
        .replace(/&amp;/g, '&');
}

async function s3Error(
    method: string,
    url: string,
    response: Response
): Promise<Error> {
    let body = '';
    try {
        body = await response.text();
    } catch {
        // The body couldn't be read. The status is enough.
    }
    return new Error(
        `[s3] ${method} ${url} failed with ${response.status} ${response.statusText}${body ? `: ${body.slice(0, 500)}` : ''}`
    );
}
