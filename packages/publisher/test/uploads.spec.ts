import { env } from 'cloudflare:workers';
import { and, count, eq, inArray } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
    jobs,
    revisionFiles,
    resources,
    sourceBlobs,
    sourceVersionFiles,
} from '../src/db/schema.js';
import { checkUrl } from '../src/imports/fetch-url.js';
import { LIMITS, type LimitName } from '../src/limits.js';
import { SourceRepository } from '../src/storage/source-repository.js';
import { JobIdSchema, type Sha256 } from '../src/ids.js';
import {
    api,
    createTestToken,
    createUser,
    db,
    fakes,
    send,
    useFakeServices,
} from './helpers/publisher.js';
import {
    bsbFiles,
    createTranslation,
    encode,
    expectOk,
    importFiles,
    importRevision,
    metadataFile,
    newRevision,
    putFiles,
    sha256,
    submit,
    unzip,
    usfm,
    waitForJob,
    zip,
    type Files,
    type SourceDetails,
} from './helpers/sources.js';

useFakeServices();

/** Lets the tests exceed limits without huge files. */
const limits = LIMITS as Record<LimitName, number>;
const defaults = { ...LIMITS };
beforeEach(() => {
    Object.assign(limits, defaults);
    fakes.websites.clear();
});

async function hmac(key: Uint8Array<ArrayBuffer>, data: string) {
    const imported = await crypto.subtle.importKey(
        'raw',
        key,
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign']
    );
    return new Uint8Array(
        await crypto.subtle.sign('HMAC', imported, encode(data))
    );
}

/** Uploads a file to a presigned URL, the way that R2 would accept it. Checks the signature independently of the signer. */
async function putToSignedUrl(input: string, bytes: Uint8Array<ArrayBuffer>) {
    const url = new URL(input);
    const query = url.searchParams;
    const signature = query.get('X-Amz-Signature');
    const date = query.get('X-Amz-Date') ?? '';
    const scope = `${date.slice(0, 8)}/auto/s3/aws4_request`;
    expect(url.host).toBe('test-account.r2.cloudflarestorage.com');
    expect(query.get('X-Amz-Expires')).toBe('900');
    expect(query.get('X-Amz-Credential')).toBe(`r2-key-id/${scope}`);
    query.delete('X-Amz-Signature');
    query.sort();
    const canonical = [
        'PUT',
        url.pathname,
        [...query]
            .map((pair) => pair.map(encodeURIComponent).join('='))
            .join('&'),
        `content-length:${bytes.byteLength}`,
        `host:${url.host}`,
        '',
        'content-length;host',
        'UNSIGNED-PAYLOAD',
    ].join('\n');
    let key = encode('AWS4r2-secret');
    for (const part of scope.split('/')) {
        key = await hmac(key, part);
    }
    const signed = await hmac(
        key,
        ['AWS4-HMAC-SHA256', date, scope, await sha256(encode(canonical))].join(
            '\n'
        )
    );
    const expected = Array.from(signed, (b) =>
        b.toString(16).padStart(2, '0')
    ).join('');
    if (signature !== expected) {
        return false;
    }
    const [, bucket, ...path] = url.pathname.split('/');
    expect(bucket).toBe('fubapi-publisher-staging');
    await env.STAGING_BUCKET.put(path.join('/'), bytes);
    return true;
}

async function getSource(
    ...[user, path, number]: [Parameters<typeof api>[0], string, number]
): Promise<SourceDetails> {
    return await expectOk(api(user, 'GET', `${path}/sources/${number}`));
}

async function expectNoUploads(revisionId: string) {
    const { objects } = await env.STAGING_BUCKET.list({
        prefix: `uploads/${revisionId}/`,
    });
    expect(objects).toEqual([]);
}

it(
    'gives the same version for each way of uploading',
    { timeout: 100_000 },
    async () => {
        const { id, path, editor } = await createTranslation();
        const files = bsbFiles(id);
        const names = Object.keys(files);
        expect(names).toHaveLength(67);

        const inline = await newRevision(editor, path);
        await putFiles(editor, inline.id, files);

        const presigned = await newRevision(editor, path);
        const { uploads } = await expectOk(
            api<{ uploads: { path: string; url: string }[] }>(
                editor,
                'POST',
                `/v1/revisions/${presigned.id}/upload-urls`,
                {
                    files: names.map((name) => ({
                        path: name,
                        size: files[name]?.byteLength,
                    })),
                }
            )
        );
        for (const { path: name, url } of uploads) {
            expect(
                await putToSignedUrl(url, files[name] ?? new Uint8Array())
            ).toBe(true);
        }

        const imported = await newRevision(editor, path);
        const archive = await zip(files);
        fakes.websites.set(
            'https://example.org/bsb.zip',
            () => new Response(archive)
        );
        await expectOk(
            api(editor, 'POST', `/v1/revisions/${imported.id}/import-url`, {
                url: 'https://example.org/bsb.zip',
            })
        );

        const expected = await Promise.all(
            names.sort().map(async (name) => ({
                path: name,
                sha256: await sha256(files[name] ?? new Uint8Array()),
                size: files[name]?.byteLength,
            }))
        );
        for (const revision of [inline, presigned, imported]) {
            const { revision: result } = await importRevision(
                editor,
                revision.id
            );
            expect(result.state).toBe('ready');
            const source = await getSource(editor, path, revision.number);
            expect(source.files).toEqual(expected);
            await expectNoUploads(revision.id);
        }
    }
);

describe('upload URLs', () => {
    it('only accept the announced size', async () => {
        const { path, editor } = await createTranslation();
        const revision = await newRevision(editor, path);
        const { uploads } = await expectOk(
            api<{ uploads: { url: string }[] }>(
                editor,
                'POST',
                `/v1/revisions/${revision.id}/upload-urls`,
                { files: [{ path: 'GEN.usfm', size: 10 }] }
            )
        );
        const url = uploads[0]?.url ?? '';
        expect(await putToSignedUrl(url, new Uint8Array(11))).toBe(false);

        // It also can't be submitted before the upload is there.
        expect(
            await api(editor, 'POST', `/v1/revisions/${revision.id}/submit`)
        ).toMatchObject({
            status: 409,
            code: 'upload_missing',
            body: { error: { paths: ['GEN.usfm'] } },
        });
        expect(await putToSignedUrl(url, new Uint8Array(10))).toBe(true);
        await submit(editor, revision.id);
    });
});

describe('new versions', () => {
    it('only store the files that changed', async () => {
        const translation = await createTranslation();
        const { id, path, editor } = translation;
        const { revision: first } = await importFiles(translation, {
            'metadata.json': metadataFile(id),
            'GEN.usfm': usfm('GEN'),
            'EXO.usfm': usfm('EXO'),
        });
        const before = await getSource(editor, path, 1);
        const blobs = async () => {
            const { objects } = await env.SOURCES_BUCKET.list({
                prefix: 'blobs/',
            });
            const keys = objects.map((o) => o.key).sort();
            const rows = await db
                .select({ sha256: sourceBlobs.sha256 })
                .from(sourceBlobs)
                .where(
                    inArray(
                        sourceBlobs.sha256,
                        objects.map((o) => o.key.split('/').at(-1) as Sha256)
                    )
                );
            return { keys, rows: rows.map((r) => r.sha256).sort() };
        };
        const stored = await blobs();

        const replacement = usfm('EXO', 'New');
        const { revision } = await importFiles(
            translation,
            { 'EXO.usfm': replacement },
            { fromVersion: 1, message: 'Fix Exodus' }
        );
        expect(revision).toMatchObject({
            state: 'ready',
            number: 2,
            fromVersion: 1,
            message: 'Fix Exodus',
        });
        // Only the hash of the changed book is different.
        const hash = (r: typeof first, book: string) =>
            r.report?.books.find((b) => b.id === book)?.sha256;
        expect(hash(revision, 'GEN')).toBe(hash(first, 'GEN'));
        expect(hash(revision, 'EXO')).not.toBe(hash(first, 'EXO'));

        const added = await sha256(replacement);
        const now = await blobs();
        expect(now.keys).toEqual(
            [...stored.keys, SourceRepository.blobKey(added as Sha256)].sort()
        );
        expect(now.rows).toEqual([...stored.rows, added].sort());
        const after = await getSource(editor, path, 2);
        expect(after.files).toEqual(
            before.files.map((f) =>
                f.path === 'EXO.usfm'
                    ? { ...f, sha256: added, size: replacement.byteLength }
                    : f
            )
        );
    });

    it('can leave out files, and say if nothing changed', async () => {
        const translation = await createTranslation();
        const { id, path, editor } = translation;
        const { revision: first } = await importFiles(translation, {
            'metadata.json': metadataFile(id),
            'GEN.usfm': usfm('GEN'),
            'notes.txt': encode(id),
        });
        await db
            .update(resources)
            .set({ liveRevisionId: first.id })
            .where(eq(resources.id, id));

        const second = await newRevision(editor, path, { fromVersion: 1 });
        const file = `/v1/revisions/${second.id}/files/notes.txt`;
        expect((await api(editor, 'DELETE', file)).status).toBe(204);
        expect((await api(editor, 'DELETE', file)).status).toBe(404);
        const { revision } = await importRevision(editor, second.id);
        expect(revision).toMatchObject({
            state: 'ready',
            unchanged: true,
            contentSha256: first.contentSha256,
        });
        const { files } = await getSource(editor, path, 2);
        expect(files.map((f) => f.path)).toEqual(['GEN.usfm', 'metadata.json']);
    });

    it('can only start from versions that exist', async () => {
        const { path, editor } = await createTranslation();
        expect(
            await api(editor, 'POST', `${path}/revisions`, { fromVersion: 1 })
        ).toMatchObject({ status: 404 });
    });
});

describe('reading files before they are submitted', () => {
    const url = (id: string, path: string) =>
        `/v1/revisions/${id}/files/${encodeURIComponent(path)}`;

    it('has the uploaded files, and the ones of the earlier version', async () => {
        const translation = await createTranslation();
        const { editor, path, id } = translation;
        const old = usfm('GEN');
        await importFiles(translation, {
            'metadata.json': metadataFile(id),
            'GEN.usfm': old,
        });
        const revision = await newRevision(editor, path, { fromVersion: 1 });
        const added = metadataFile(id, { name: 'Changed' });
        await putFiles(editor, revision.id, { 'metadata.json': added });

        for (const [file, bytes] of [
            ['metadata.json', added],
            ['GEN.usfm', old],
        ] as const) {
            const response = await send(editor, 'GET', url(revision.id, file));
            expect(response.status).toBe(200);
            expect(response.headers.get('Content-Disposition')).toContain(
                'attachment'
            );
            expect(await response.bytes()).toEqual(bytes);
        }
        await importRevision(editor, revision.id);
        expect(
            (await api(editor, 'GET', url(revision.id, 'GEN.usfm'))).code
        ).toBe('revision_not_open');
    });

    it('refuses strangers, and files that are not there', async () => {
        const { editor, path } = await createTranslation();
        const { id } = await newRevision(editor, path);
        await putFiles(editor, id, { 'GEN.usfm': usfm('GEN') });
        const { uploads } = await expectOk(
            api<{ uploads: unknown[] }>(
                editor,
                'POST',
                `/v1/revisions/${id}/upload-urls`,
                { files: [{ path: 'EXO.usfm', size: 10 }] }
            )
        );
        expect(uploads).toHaveLength(1);

        const stranger = await createUser();
        const codeFor = async (user: typeof editor, file: string) =>
            (await api(user, 'GET', url(id, file))).code;
        expect(await codeFor(stranger, 'GEN.usfm')).toBe('forbidden');
        expect(await codeFor(editor, 'LEV.usfm')).toBe('not_found');
        expect(await codeFor(editor, 'EXO.usfm')).toBe('upload_missing');
    });
});

describe('submitting', () => {
    it('freezes the files', async () => {
        const { id, path, editor } = await createTranslation();
        const revision = await newRevision(editor, path);
        const url = `/v1/revisions/${revision.id}`;
        await putFiles(editor, revision.id, {
            'metadata.json': metadataFile(id),
            'GEN.usfm': usfm('GEN'),
        });
        const note = (message: string) =>
            api(editor, 'PATCH', url, { message });
        expect(await note('x'.repeat(2001))).toMatchObject({ status: 422 });
        await expectOk(note('First'));
        expect(await expectOk(note(' Fixed typos '))).toMatchObject({
            message: 'Fixed typos',
            state: 'open',
        });
        const stranger = await createUser();
        expect(
            await api(stranger, 'PATCH', url, { message: 'x' })
        ).toMatchObject({ status: 403 });
        const job = await submit(editor, revision.id);
        const changes = [
            ['PATCH', url, { message: 'x' }],
            ['PUT', `${url}/files/GEN.usfm`, usfm('GEN')],
            ['DELETE', `${url}/files/GEN.usfm`, undefined],
            ['POST', `${url}/upload-urls`, { files: [{ path: 'x', size: 1 }] }],
            ['POST', `${url}/import-url`, { url: 'https://example.org/x' }],
            ['POST', `${url}/submit`, undefined],
        ] as const;
        for (const state of ['during', 'after']) {
            if (state === 'after') {
                await waitForJob(job.id);
            }
            for (const [method, target, body] of changes) {
                expect(
                    await api(editor, method, target, body),
                    `${method} ${target} ${state}`
                ).toMatchObject({ status: 409, code: 'revision_not_open' });
            }
        }
        const { revisions } = await expectOk(
            api<{ revisions: { message: string }[] }>(
                editor,
                'GET',
                `${path}/revisions`
            )
        );
        expect(revisions.map((r) => r.message)).toEqual(['Fixed typos']);
    });

    it('needs files', async () => {
        const { path, editor } = await createTranslation();
        const { id } = await newRevision(editor, path);
        expect(
            await api(editor, 'POST', `/v1/revisions/${id}/submit`)
        ).toMatchObject({ status: 422, code: 'no_files' });
    });

    it('allows one job per resource, and says which one is running', async () => {
        const { id, path, editor } = await createTranslation();
        // At the same moment, too, they get different numbers.
        const revisions = await Promise.all(
            Array.from({ length: 4 }, () => newRevision(editor, path))
        );
        expect(revisions.map((r) => r.number).sort()).toEqual([1, 2, 3, 4]);
        const files = (n: number): Files => ({
            'metadata.json': metadataFile(id),
            'GEN.usfm': usfm('GEN', `Text ${n}`),
        });
        for (const { id, number } of revisions) {
            await putFiles(editor, id, files(number));
        }

        let waiting = revisions.map((r) => r.id);
        while (waiting.length > 0) {
            const responses = await Promise.all(
                waiting.map((revisionId) =>
                    api<{ id: string; error?: { jobId: string } }>(
                        editor,
                        'POST',
                        `/v1/revisions/${revisionId}/submit`
                    )
                )
            );
            const accepted = responses.filter((r) => r.status === 202);
            expect(accepted).toHaveLength(1);
            const jobId = accepted[0]?.body.id ?? '';
            for (const other of responses.filter((r) => r.status !== 202)) {
                expect(other).toMatchObject({
                    status: 409,
                    code: 'job_in_progress',
                    body: { error: { jobId } },
                });
            }
            waiting = waiting.filter((_, i) => responses[i]?.status !== 202);
            await waitForJob(jobId);
        }

        // Each one has all of its files.
        const rows = await db
            .select({ number: sourceVersionFiles.number, files: count() })
            .from(sourceVersionFiles)
            .where(eq(sourceVersionFiles.resourceId, id))
            .groupBy(sourceVersionFiles.number)
            .orderBy(sourceVersionFiles.number);
        expect(rows).toEqual(
            [1, 2, 3, 4].map((number) => ({ number, files: 2 }))
        );
    });

    it('works for renamed drafts, and imports from before are out of date', async () => {
        const translation = await createTranslation();
        const { id, path, editor } = translation;
        const { revision } = await importFiles(translation, {
            'metadata.json': metadataFile(id),
            'GEN.usfm': usfm('GEN'),
        });
        const newId = id.replace(/.$/, '9');
        await expectOk(api(editor, 'PATCH', path, { id: newId }));
        const newPath = path.replace(id, newId);
        const { revisions } = await expectOk(
            api<{ revisions: object[] }>(editor, 'GET', `${newPath}/revisions`)
        );
        expect(revisions).toMatchObject([
            { id: revision.id, resourceId: newId, state: 'superseded' },
        ]);
        expect((await getSource(editor, newPath, 1)).files).toHaveLength(2);
    });
});

describe('reading sources', () => {
    it('is for the group, until the sources are made public', async () => {
        const translation = await createTranslation();
        const { id, path, editor } = translation;
        const files = {
            'metadata.json': metadataFile(id),
            'GEN.usfm': usfm('GEN'),
            'notes/read me é.txt': encode(id),
        };
        const { revision, job } = await importFiles(translation, files);
        const stranger = await createUser();
        const paths = [
            `${path}/sources`,
            `${path}/sources/1`,
            `${path}/sources/1/files/GEN.usfm`,
            `${path}/sources/1/zip`,
        ];
        const read = async (user: Parameters<typeof send>[0], url: string) => {
            const response = await send(user, 'GET', url);
            await response.arrayBuffer();
            return response.status;
        };
        for (const url of paths) {
            expect(await read(editor, url), url).toBe(200);
            expect(await read(stranger, url), url).toBe(403);
            expect(await read(null, url), url).toBe(401);
        }

        const zipped = await send(editor, 'GET', `${path}/sources/1/zip`);
        expect(zipped.headers.get('Content-Disposition')).toContain(
            `${id}-v1.zip`
        );
        const downloaded = await unzip(
            new Uint8Array(await zipped.arrayBuffer())
        );
        const { files: list } = await getSource(editor, path, 1);
        expect(Object.keys(downloaded).sort()).toEqual(
            Object.keys(files).sort()
        );
        for (const file of list) {
            const bytes = downloaded[file.path] ?? new Uint8Array();
            expect(await sha256(bytes), file.path).toBe(file.sha256);
            const single = await send(
                editor,
                'GET',
                `${path}/sources/1/files/${encodeURIComponent(file.path)}`
            );
            expect(single.headers.get('X-Content-Type-Options')).toBe(
                'nosniff'
            );
            expect(new Uint8Array(await single.arrayBuffer())).toEqual(bytes);
        }

        await expectOk(
            api(editor, 'PATCH', path, { sourcesVisibility: 'public' })
        );
        for (const url of paths) {
            expect(await read(stranger, url), url).toBe(200);
            expect(await read(null, url), url).toBe(200);
        }
        // The rest stays private.
        for (const url of [
            path,
            `${path}/revisions`,
            `/v1/revisions/${revision.id}`,
            `/v1/jobs/${job?.id ?? ''}`,
        ]) {
            expect(await read(stranger, url), url).toBe(403);
            expect(await read(null, url), url).toBe(401);
        }
        expect(
            await api(null, 'POST', `${path}/sources/1/purge`, { reason: 'x' })
        ).toMatchObject({ status: 401 });
    });
});

describe('who can upload', () => {
    it('is the group, with the write scope', async () => {
        const { id, path, editor } = await createTranslation();
        const revision = await newRevision(editor, path);
        const file = `/v1/revisions/${revision.id}/files/GEN.usfm`;
        const reader = await createTestToken(editor, ['read']);
        const writer = await createTestToken(editor, ['write']);
        const stranger = await createUser();
        expect(await api(stranger, 'PUT', file, usfm('GEN'))).toMatchObject({
            code: 'forbidden',
        });
        expect(
            await api(reader.secret, 'PUT', file, usfm('GEN'))
        ).toMatchObject({ code: 'insufficient_scope' });
        await expectOk(api(writer.secret, 'PUT', file, usfm('GEN')));
        expect(
            await api(stranger, 'POST', `${path}/revisions`, {})
        ).toMatchObject({ code: 'forbidden' });

        await db
            .update(resources)
            .set({ origin: 'cli' })
            .where(eq(resources.id, id));
        expect(await api(editor, 'PUT', file, usfm('GEN'))).toMatchObject({
            code: 'cli_managed',
        });
    });

    it('only covers translations for now', async () => {
        const { groupId, editor } = await createTranslation();
        const id = crypto.randomUUID();
        await expectOk(
            api(editor, 'POST', '/v1/resources', {
                kind: 'commentary',
                id,
                groupId,
                targets: ['free', 'private'],
            })
        );
        expect(
            await api(
                editor,
                'POST',
                `/v1/resources/commentary/${id}/revisions`,
                {}
            )
        ).toMatchObject({ code: 'unsupported_kind' });
    });
});

it('refuses paths that are not safe to extract', async () => {
    const { path, editor } = await createTranslation();
    const { id } = await newRevision(editor, path);
    for (const bad of [
        '../x',
        '/x',
        'a//b',
        'a/./b',
        'a\\b',
        'a\u0000',
        'x'.repeat(256),
    ]) {
        expect(
            await api(
                editor,
                'PUT',
                `/v1/revisions/${id}/files/${encodeURIComponent(bad)}`,
                usfm('GEN')
            ),
            bad
        ).toMatchObject({ status: 422, code: 'invalid_path' });
    }
    await expectNoUploads(id);
});

describe('limits', () => {
    const ZIP_URL = 'https://example.org/files.zip';

    async function setUp() {
        const { path, editor } = await createTranslation();
        const { id } = await newRevision(editor, path);
        return {
            id,
            importUrl: (url: string) =>
                api<{ error: { limit: string; message: string } }>(
                    editor,
                    'POST',
                    `/v1/revisions/${id}/import-url`,
                    { url }
                ),
            put: (bytes: Uint8Array) =>
                api(editor, 'PUT', `/v1/revisions/${id}/files/x`, bytes),
            expectNothingStored: async () => {
                await expectNoUploads(id);
                expect(
                    await db
                        .select()
                        .from(revisionFiles)
                        .where(eq(revisionFiles.revisionId, id))
                ).toEqual([]);
            },
        };
    }

    it('stop a real zip bomb', { timeout: 60_000 }, async () => {
        const { importUrl, expectNothingStored } = await setUp();
        // 1.1 GB of zeros, in about 1 MB.
        const zeros = new Uint8Array(10 * 1024 * 1024);
        const files: Files = {};
        for (let i = 0; i < 110; i++) {
            files[`${i}.usfm`] = zeros;
        }
        const bomb = await zip(files);
        expect(bomb.byteLength).toBeLessThan(2 * 1024 * 1024);
        fakes.websites.set(ZIP_URL, () => new Response(bomb));
        const response = await importUrl(ZIP_URL);
        expect(response).toMatchObject({
            status: 413,
            code: 'limit_exceeded',
            body: { error: { limit: 'expanded_size' } },
        });
        expect(response.body.error.message).toContain('expanded_size');
        await expectNothingStored();
    });

    it.each<[LimitName, number, Files]>([
        ['file_count', 2, { a: usfm('GEN'), b: usfm('EXO'), c: usfm('LEV') }],
        ['file_size', 10, { a: usfm('GEN') }],
        ['revision_size', 100, { a: usfm('GEN'), b: usfm('EXO') }],
        ['download_size', 100, { a: usfm('GEN') }],
    ])('of %s apply to zips', async (limit, value, files) => {
        const { importUrl, expectNothingStored } = await setUp();
        const archive = await zip(files);
        fakes.websites.set(ZIP_URL, () => new Response(archive));
        limits[limit] = value;
        expect(await importUrl(ZIP_URL)).toMatchObject({
            status: 413,
            code: 'limit_exceeded',
            body: { error: { limit } },
        });
        await expectNothingStored();
    });

    it('do not trust the sizes that a zip declares', async () => {
        const { importUrl, expectNothingStored } = await setUp();
        const archive = await zip({ a: new Uint8Array(100_000) });
        // The size is in the local header, and in the central directory.
        const view = new DataView(archive.buffer);
        for (let i = 0; i < archive.byteLength - 4; i++) {
            if (view.getUint32(i, true) === 100_000) {
                view.setUint32(i, 100, true);
            }
        }
        fakes.websites.set(ZIP_URL, () => new Response(archive));
        limits.file_size = 1000;
        expect((await importUrl(ZIP_URL)).status).toBeGreaterThanOrEqual(400);
        await expectNothingStored();
    });

    it('apply to files that are sent through the API', async () => {
        const { put, expectNothingStored } = await setUp();
        const response = await put(new Uint8Array(5 * 1024 * 1024 + 1));
        expect(response).toMatchObject({
            status: 413,
            body: { error: { limit: 'inline_file_size' } },
        });
        await expectNothingStored();
        expect((await put(new Uint8Array(5 * 1024 * 1024))).status).toBe(200);
    });

    it('apply to upload URLs', async () => {
        const { path, editor } = await createTranslation();
        const { id } = await newRevision(editor, path);
        expect(
            await api(editor, 'POST', `/v1/revisions/${id}/upload-urls`, {
                files: [{ path: 'x', size: LIMITS.file_size + 1 }],
            })
        ).toMatchObject({
            status: 413,
            body: { error: { limit: 'file_size' } },
        });
    });

    it.each([
        ['a damaged zip', () => new Response('PK\u0003\u0004 not really')],
        [
            'an empty zip',
            () => new Response(`PK\u0005\u0006${'\0'.repeat(18)}`),
        ],
        ['an error', () => new Response('No', { status: 404 })],
        ['a lost connection', () => Promise.reject(new TypeError('lost'))],
    ])('of what can be downloaded: not %s', async (_, response) => {
        const { importUrl, expectNothingStored } = await setUp();
        fakes.websites.set(ZIP_URL, response);
        expect((await importUrl(ZIP_URL)).status).toBe(422);
        await expectNothingStored();
    });
});

describe('importing from a URL', () => {
    it('removes the folder and the clutter of a zip', async () => {
        const { path, editor } = await createTranslation();
        const { id } = await newRevision(editor, path);
        const archive = await zip({
            'bible/metadata.json': encode('{}'),
            'bible/usfm/GEN.usfm': usfm('GEN'),
            '__MACOSX/bible/._GEN.usfm': encode('x'),
            'bible/.DS_Store': encode('x'),
        });
        fakes.websites.set('https://example.org/start', () =>
            Response.redirect('https://cdn.example.org/bible.zip', 302)
        );
        fakes.websites.set(
            'https://cdn.example.org/bible.zip',
            () => new Response(archive)
        );
        const { files } = await expectOk(
            api<{ files: { path: string }[] }>(
                editor,
                'POST',
                `/v1/revisions/${id}/import-url`,
                { url: 'https://example.org/start' }
            )
        );
        expect(files.map((f) => f.path)).toEqual([
            'metadata.json',
            'usfm/GEN.usfm',
        ]);
    });

    it('adds a single file', async () => {
        const { path, editor } = await createTranslation();
        const { id } = await newRevision(editor, path);
        const url = 'https://example.org/a%20b/GEN%20%C3%A9.usfm?key=secret';
        fakes.websites.set(url, () => new Response(usfm('GEN')));
        const target = `/v1/revisions/${id}/import-url`;
        expect(await api(editor, 'POST', target, { url })).toMatchObject({
            body: { files: [{ path: 'GEN é.usfm' }] },
        });
        expect(
            await api(editor, 'POST', target, { url, path: 'GEN.usfm' })
        ).toMatchObject({ body: { files: [{ path: 'GEN.usfm' }] } });
    });

    it.each([
        'http://example.org/x.zip',
        'https://127.0.0.1/x.zip',
        'https://2130706433/x.zip',
        'https://0x7f.1/x.zip',
        'https://127.0.0.1./x.zip',
        'https://[::1]/x.zip',
        'https://localhost/x.zip',
        'https://metadata.google.internal/x.zip',
        'https://user:password@example.org/x.zip',
        'file:///etc/passwd',
    ])('refuses %s, also as a redirect', async (url) => {
        const { path, editor } = await createTranslation();
        const { id } = await newRevision(editor, path);
        const target = `/v1/revisions/${id}/import-url`;
        const refused = { status: 422, code: 'url_not_allowed' };
        expect(await api(editor, 'POST', target, { url })).toMatchObject(
            refused
        );
        fakes.websites.set(
            'https://example.org/redirect',
            () =>
                new Response(null, { status: 302, headers: { Location: url } })
        );
        expect(
            await api(editor, 'POST', target, {
                url: 'https://example.org/redirect',
            })
        ).toMatchObject(refused);
        await expectNoUploads(id);
    });

    it('gives up after too many redirects', async () => {
        const { path, editor } = await createTranslation();
        const { id } = await newRevision(editor, path);
        const url = 'https://example.org/loop';
        const website = vi.fn(() => Response.redirect(url, 302));
        fakes.websites.set(url, website);
        expect(
            await api(editor, 'POST', `/v1/revisions/${id}/import-url`, { url })
        ).toMatchObject({ code: 'download_failed' });
        expect(website).toHaveBeenCalledTimes(6);
    });

    it('allows normal URLs', () => {
        expect(checkUrl('https://example.org:8443/x').port).toBe('8443');
    });
});

it('can show a job to the group', async () => {
    const translation = await createTranslation();
    const { job } = await importFiles(translation, {
        'metadata.json': metadataFile(translation.id),
        'GEN.usfm': usfm('GEN'),
    });
    const id = JobIdSchema.parse(job?.id);
    expect(
        await api(translation.editor, 'GET', `/v1/jobs/${id}`)
    ).toMatchObject({ status: 200, body: { id, state: 'succeeded' } });
    expect(
        await api(translation.editor, 'GET', `/v1/jobs/${crypto.randomUUID()}`)
    ).toMatchObject({ status: 404 });
    expect(
        await db
            .select()
            .from(jobs)
            .where(and(eq(jobs.id, id), eq(jobs.state, 'succeeded')))
    ).toHaveLength(1);
});
