import { createHash, createHmac } from 'node:crypto';
import {
    S3FetchUploader,
    S3FetchUploaderOptions,
    buildDeleteObjectsXml,
    encodeKey,
    parseDeleteObjectsErrors,
} from './s3-fetch-uploader.js';

const credentials = {
    accessKeyId: 'AKIDEXAMPLE',
    secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
};

interface RecordedRequest {
    method: string;
    url: URL;
    headers: Headers;
    body: string;
}

/**
 * Checks a request's AWS Signature Version 4 independently of aws4fetch,
 * following https://docs.aws.amazon.com/IAM/latest/UserGuide/create-signed-request.html.
 */
function expectValidSignature(request: RecordedRequest, region = 'us-east-1') {
    const auth = request.headers.get('authorization') ?? '';
    const match =
        /^AWS4-HMAC-SHA256 Credential=([^/]+)\/(\d{8})\/([^/]+)\/s3\/aws4_request, SignedHeaders=([^,]+), Signature=([0-9a-f]{64})$/.exec(
            auth
        );
    expect(match).not.toBeNull();
    const [, accessKeyId, date, signedRegion, signedHeaders, signature] =
        match!;
    expect(accessKeyId).toBe(credentials.accessKeyId);
    expect(signedRegion).toBe(region);

    const payloadHash = createHash('sha256').update(request.body).digest('hex');
    expect(request.headers.get('x-amz-content-sha256')).toBe(payloadHash);

    const query = [...request.url.searchParams]
        .map(([k, v]) => [encodeKey(k), encodeKey(v)])
        .sort(([a], [b]) => (a! < b! ? -1 : 1))
        .map(([k, v]) => `${k}=${v}`)
        .join('&');
    const headerNames = signedHeaders!.split(';');
    expect(headerNames).toEqual(
        expect.arrayContaining(['host', 'x-amz-content-sha256', 'x-amz-date'])
    );
    const canonicalHeaders = headerNames
        .map((name) => {
            const value =
                name === 'host'
                    ? request.url.host
                    : (request.headers.get(name) ?? '');
            return `${name}:${value.trim()}\n`;
        })
        .join('');
    const canonicalRequest = [
        request.method,
        request.url.pathname,
        query,
        canonicalHeaders,
        signedHeaders,
        payloadHash,
    ].join('\n');

    const datetime = request.headers.get('x-amz-date')!;
    const scope = `${date}/${region}/s3/aws4_request`;
    const stringToSign = [
        'AWS4-HMAC-SHA256',
        datetime,
        scope,
        createHash('sha256').update(canonicalRequest).digest('hex'),
    ].join('\n');
    const hmac = (key: string | Buffer, data: string) =>
        createHmac('sha256', key).update(data).digest();
    const signingKey = hmac(
        hmac(
            hmac(hmac(`AWS4${credentials.secretAccessKey}`, date!), region),
            's3'
        ),
        'aws4_request'
    );
    expect(
        createHmac('sha256', signingKey).update(stringToSign).digest('hex')
    ).toBe(signature);
}

/**
 * A fake S3 bucket that answers HEAD, PUT and DeleteObjects requests.
 */
class FakeBucket {
    objects = new Map<string, { body: string; checksum: string | null }>();
    requests: RecordedRequest[] = [];
    /**
     * Responses (or errors) to return instead of handling the next requests.
     */
    queued: (Response | Error)[] = [];
    headStatusForMissing = 404;
    deleteResponseBody: string | null = null;

    fetch = async (request: Request): Promise<Response> => {
        const recorded: RecordedRequest = {
            method: request.method,
            url: new URL(request.url),
            headers: new Headers(request.headers),
            body: request.method === 'HEAD' ? '' : await request.text(),
        };
        this.requests.push(recorded);
        const next = this.queued.shift();
        if (next instanceof Error) {
            throw next;
        } else if (next) {
            return next;
        }

        const key = decodeURIComponent(recorded.url.pathname.substring(1));
        if (recorded.method === 'HEAD') {
            const object = this.objects.get(key);
            if (!object) {
                return new Response(null, {
                    status: this.headStatusForMissing,
                });
            }
            const headers = new Headers();
            if (object.checksum) {
                headers.set('x-amz-checksum-sha256', object.checksum);
            }
            return new Response(null, { status: 200, headers });
        } else if (recorded.method === 'PUT') {
            this.objects.set(key, {
                body: recorded.body,
                checksum: recorded.headers.get('x-amz-checksum-sha256'),
            });
            return new Response(null, { status: 200 });
        } else if (
            recorded.method === 'POST' &&
            recorded.url.searchParams.has('delete')
        ) {
            for (const m of recorded.body.matchAll(/<Key>(.*?)<\/Key>/g)) {
                this.objects.delete(m[1]!.replace(/&amp;/g, '&'));
            }
            return new Response(
                this.deleteResponseBody ??
                    '<?xml version="1.0" encoding="UTF-8"?><DeleteResult></DeleteResult>',
                { status: 200 }
            );
        }
        return new Response(null, { status: 400 });
    };
}

function sha256Base64(text: string) {
    return createHash('sha256').update(text, 'utf8').digest('base64');
}

describe('S3FetchUploader', () => {
    let bucket: FakeBucket;
    let sleeps: number[];

    function createUploader(options: Partial<S3FetchUploaderOptions> = {}) {
        return new S3FetchUploader({
            bucket: 'ao-bible-api',
            region: 'us-east-1',
            credentials,
            fetch: bucket.fetch,
            sleep: async (ms) => {
                sleeps.push(ms);
            },
            ...options,
        });
    }

    beforeEach(() => {
        bucket = new FakeBucket();
        sleeps = [];
    });

    describe('upload()', () => {
        it('should upload a new file with a signed PUT that stores its checksum', async () => {
            const uploader = createUploader();
            const content = '{"translation":{"id":"heb_gld","name":"בראשית"}}';

            const uploaded = await uploader.upload(
                { path: '/api/heb_gld/books.json', content },
                true
            );

            expect(uploaded).toBe(true);
            expect(bucket.requests.map((r) => r.method)).toEqual([
                'HEAD',
                'PUT',
            ]);
            const [head, put] = bucket.requests;
            expect(head!.url.href).toBe(
                'https://ao-bible-api.s3.us-east-1.amazonaws.com/api/heb_gld/books.json'
            );
            expect(head!.headers.get('x-amz-checksum-mode')).toBe('ENABLED');
            expect(put!.headers.get('content-type')).toBe('application/json');
            expect(put!.headers.get('x-amz-checksum-sha256')).toBe(
                sha256Base64(content)
            );
            expect(put!.headers.get('cache-control')).toBeNull();
            expect(put!.body).toBe(content);
            expectValidSignature(head!);
            expectValidSignature(put!);
            expect(bucket.objects.get('api/heb_gld/books.json')?.body).toBe(
                content
            );
        });

        it('should use the hash that the file provides', async () => {
            const uploader = createUploader();
            await uploader.upload(
                { path: '/a.json', content: '{}', sha256: () => 'provided' },
                true
            );
            expect(
                bucket.requests[1]!.headers.get('x-amz-checksum-sha256')
            ).toBe('provided');
        });

        it('should upload bytes', async () => {
            const uploader = createUploader();
            const bytes = new TextEncoder().encode('{"a":1}');
            await uploader.upload({ path: '/a.json', content: bytes }, true);
            const put = bucket.requests[1]!;
            expect(put.body).toBe('{"a":1}');
            expect(put.headers.get('x-amz-checksum-sha256')).toBe(
                sha256Base64('{"a":1}')
            );
            expectValidSignature(put);
        });

        it('should upload a stream, opened again for every attempt', async () => {
            const uploader = createUploader();
            const content = '{"name":"בראשית"}';
            const open = jest.fn(
                async () => new Blob([content]).stream() as ReadableStream
            );
            const file = {
                path: '/complete.json',
                open,
                sha256: () => sha256Base64(content),
            };
            const missing = new Response(null, { status: 404 });
            bucket.queued = [missing, new Response('', { status: 503 })];

            expect(await uploader.upload(file, true)).toBe(true);
            expect(bucket.requests.map((r) => r.method)).toEqual([
                'HEAD',
                'PUT',
                'PUT',
            ]);
            expect(open).toHaveBeenCalledTimes(2);
            for (const put of bucket.requests.slice(1)) {
                expect(put.body).toBe(content);
                expectValidSignature(put);
            }

            // It isn't opened when the bucket has it already.
            expect(await uploader.upload(file, true)).toBe(false);
            expect(open).toHaveBeenCalledTimes(2);
        });

        it('should skip a file whose checksum matches the object in the bucket', async () => {
            const uploader = createUploader();
            await uploader.upload(
                { path: '/a.json', content: '{"a":1}' },
                true
            );
            bucket.requests = [];

            const uploaded = await uploader.upload(
                { path: '/a.json', content: '{"a":1}' },
                true
            );

            expect(uploaded).toBe(false);
            expect(bucket.requests.map((r) => r.method)).toEqual(['HEAD']);
        });

        it.each([true, false])(
            'should replace an object whose checksum differs (overwrite: %s)',
            async (overwrite) => {
                const uploader = createUploader();
                bucket.objects.set('a.json', {
                    body: 'old',
                    checksum: 'other',
                });

                const uploaded = await uploader.upload(
                    { path: '/a.json', content: 'new' },
                    overwrite
                );

                expect(uploaded).toBe(true);
                expect(bucket.objects.get('a.json')?.body).toBe('new');
            }
        );

        it('should replace an object that has no checksum', async () => {
            const uploader = createUploader();
            bucket.objects.set('a.json', { body: 'old', checksum: null });
            expect(
                await uploader.upload(
                    { path: '/a.json', content: 'new' },
                    false
                )
            ).toBe(true);
        });

        it('should treat a 403 for a missing object as not found', async () => {
            bucket.headStatusForMissing = 403;
            const uploader = createUploader();
            expect(
                await uploader.upload({ path: '/a.json', content: '{}' }, true)
            ).toBe(true);
        });

        it('should fail when the HEAD request fails for another reason', async () => {
            const uploader = createUploader();
            bucket.queued.push(new Response('bad', { status: 400 }));
            await expect(
                uploader.upload({ path: '/a.json', content: '{}' }, true)
            ).rejects.toThrow(/HEAD .* failed with 400/);
        });

        it('should add the key prefix, encode the key and use the given endpoint', async () => {
            const uploader = createUploader({
                keyPrefix: 'staging',
                endpoint: 'https://s3.us-east-1.amazonaws.com/ao-bible-api',
            });
            await uploader.upload(
                { path: "/api/x (y)/a b+c'd.json", content: '{}' },
                true
            );
            const put = bucket.requests[1]!;
            expect(put.url.href).toBe(
                'https://s3.us-east-1.amazonaws.com/ao-bible-api/staging/api/x%20%28y%29/a%20b%2Bc%27d.json'
            );
            expectValidSignature(put);
        });

        it('should set the Cache-Control header when configured', async () => {
            const uploader = createUploader({ cacheControl: 'max-age=300' });
            await uploader.upload({ path: '/a.json', content: '{}' }, true);
            const put = bucket.requests[1]!;
            expect(put.headers.get('cache-control')).toBe('max-age=300');
            expectValidSignature(put);
        });

        it('should get the Cache-Control header for each path', async () => {
            const uploader = createUploader({
                cacheControl: (path) =>
                    path === '/a.json' ? 'max-age=300' : undefined,
            });
            await uploader.upload({ path: '/a.json', content: '{}' }, true);
            await uploader.upload({ path: '/b.json', content: '{}' }, true);
            expect(
                bucket.requests
                    .filter((r) => r.method === 'PUT')
                    .map((r) => r.headers.get('cache-control'))
            ).toEqual(['max-age=300', null]);
        });

        it('should retry 5xx and 429 responses and network errors with exponential backoff', async () => {
            const uploader = createUploader();
            bucket.queued.push(
                new Response(null, { status: 503 }),
                new Error('connection reset'),
                new Response(null, { status: 429 })
            );

            const uploaded = await uploader.upload(
                { path: '/a.json', content: '{}' },
                true
            );

            expect(uploaded).toBe(true);
            expect(sleeps).toEqual([1000, 2000, 4000]);
            expect(bucket.requests.map((r) => r.method)).toEqual([
                'HEAD',
                'HEAD',
                'HEAD',
                'HEAD',
                'PUT',
            ]);
        });

        it('should give up after the configured number of retries', async () => {
            const uploader = createUploader({
                retries: 2,
                initialRetryDelayMs: 10,
            });
            bucket.queued.push(
                new Response(null, { status: 500 }),
                new Response(null, { status: 500 }),
                new Response(null, { status: 500 })
            );
            await expect(
                uploader.upload({ path: '/a.json', content: '{}' }, true)
            ).rejects.toThrow(/failed with 500/);
            expect(sleeps).toEqual([10, 20]);
        });

        it('should report the ideal batch size', () => {
            expect(createUploader().idealBatchSize).toBe(50);
            expect(createUploader({ batchSize: 6 }).idealBatchSize).toBe(6);
        });
    });

    describe('exists()', () => {
        it('should tell whether the bucket has the file', async () => {
            const uploader = createUploader();
            expect(await uploader.exists('/a.json')).toBe(false);
            bucket.headStatusForMissing = 403;
            expect(await uploader.exists('/a.json')).toBe(false);
            await uploader.upload({ path: '/a.json', content: '{}' }, true);
            expect(await uploader.exists('/a.json')).toBe(true);
            expectValidSignature(bucket.requests.at(-1)!);
        });

        it('should fail when S3 gives another error', async () => {
            bucket.queued = [new Response(null, { status: 400 })];
            await expect(createUploader().exists('/a.json')).rejects.toThrow();
        });
    });

    describe('delete()', () => {
        it('should delete keys in signed batches of 1,000 with a checksum', async () => {
            const uploader = createUploader({ keyPrefix: 'staging' });
            const paths = Array.from(
                { length: 2500 },
                (_, i) => `/api/x/${i}.json`
            );
            for (const p of paths) {
                bucket.objects.set(`staging${p}`, {
                    body: '{}',
                    checksum: null,
                });
            }

            await uploader.delete(paths);

            expect(bucket.requests).toHaveLength(3);
            const counts = bucket.requests.map(
                (r) => [...r.body.matchAll(/<Key>/g)].length
            );
            expect(counts).toEqual([1000, 1000, 500]);
            for (const request of bucket.requests) {
                expect(request.method).toBe('POST');
                expect(request.url.href).toBe(
                    'https://ao-bible-api.s3.us-east-1.amazonaws.com/?delete'
                );
                expect(request.body).toContain('<Quiet>true</Quiet>');
                expect(
                    request.headers.get('x-amz-sdk-checksum-algorithm')
                ).toBe('SHA256');
                expect(request.headers.get('x-amz-checksum-sha256')).toBe(
                    sha256Base64(request.body)
                );
                expectValidSignature(request);
            }
            expect(bucket.objects.size).toBe(0);
        });

        it('should fail when S3 reports errors for some keys', async () => {
            const uploader = createUploader();
            bucket.deleteResponseBody =
                '<?xml version="1.0" encoding="UTF-8"?><DeleteResult><Error><Key>api/a&amp;b.json</Key><Code>AccessDenied</Code><Message>Access Denied</Message></Error><Error><Key>api/c.json</Key><Code>InternalError</Code><Message>Oops</Message></Error></DeleteResult>';
            await expect(
                uploader.delete(['/api/a&b.json', '/api/c.json'])
            ).rejects.toThrow(
                'Failed to delete 2 objects. First error: api/a&b.json: AccessDenied Access Denied'
            );
        });

        it('should do nothing for no paths', async () => {
            await createUploader().delete([]);
            expect(bucket.requests).toEqual([]);
        });
    });

    describe('buildDeleteObjectsXml()', () => {
        it('should escape keys', () => {
            expect(buildDeleteObjectsXml(['a&b<c>"\'.json'])).toBe(
                '<?xml version="1.0" encoding="UTF-8"?><Delete xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Quiet>true</Quiet><Object><Key>a&amp;b&lt;c&gt;&quot;&apos;.json</Key></Object></Delete>'
            );
        });
    });

    describe('parseDeleteObjectsErrors()', () => {
        it('should return no errors for a successful quiet response', () => {
            expect(
                parseDeleteObjectsErrors(
                    '<?xml version="1.0" encoding="UTF-8"?>\n<DeleteResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"></DeleteResult>'
                )
            ).toEqual([]);
        });
    });
});
