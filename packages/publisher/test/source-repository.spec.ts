import { introspectWorkflowInstance } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
    auditLog,
    jobs,
    revisions,
    sourceBlobs,
    sourceVersionFiles,
    sourceVersions,
} from '../src/db/schema.js';
import {
    JobIdSchema,
    type JobId,
    type ResourceId,
    type Sha256,
} from '../src/ids.js';
import { commitSources } from '../src/imports/import.js';
import { getWorkflows, reconcileJobs } from '../src/maintenance/jobs.js';
import { SCHEDULES } from '../src/maintenance/scheduled.js';
import {
    BlobBusyError,
    SourceRepository,
} from '../src/storage/source-repository.js';
import {
    api,
    client,
    createUser,
    db,
    send,
    useFakeServices,
} from './helpers/publisher.js';
import {
    createTranslation,
    encode,
    expectOk,
    importContext,
    importFiles,
    importRevision,
    metadataFile,
    newRevision,
    putFiles,
    submit,
    usfm,
    waitForJob,
    type Files,
    type SourceDetails,
} from './helpers/sources.js';

useFakeServices();
afterEach(() => {
    vi.clearAllMocks();
});

type Translation = Awaited<ReturnType<typeof createTranslation>>;

/** A submitted revision that no workflow is working on. */
async function queueImport(
    { editor, path, id }: Translation,
    files: Files = {
        'metadata.json': metadataFile(id),
        'GEN.usfm': usfm('GEN'),
    }
) {
    const revision = await newRevision(editor, path);
    await putFiles(editor, revision.id, files);
    await db
        .update(revisions)
        .set({ state: 'queued' })
        .where(eq(revisions.id, revision.id as never));
    const jobId = JobIdSchema.parse(crypto.randomUUID());
    await db.insert(jobs).values({
        id: jobId,
        type: 'import',
        kind: 'translation',
        resourceId: id,
        revisionId: revision.id as never,
        createdBy: editor.userId,
        // More than one can't be active, but the tests need that.
        state: 'queued',
    });
    return { jobId, number: revision.number, revisionId: revision.id };
}

const versionsOf = async (id: ResourceId) =>
    await db
        .select()
        .from(sourceVersions)
        .where(eq(sourceVersions.resourceId, id))
        .orderBy(sourceVersions.number);

/** Checks what has to be true at any time: every file of every version is in the bucket. */
async function expectComplete(id: ResourceId, expected: number) {
    const versions = await versionsOf(id);
    expect(versions).toHaveLength(expected);
    for (const version of versions) {
        const files = await db
            .select()
            .from(sourceVersionFiles)
            .where(
                and(
                    eq(sourceVersionFiles.resourceId, id),
                    eq(sourceVersionFiles.number, version.number)
                )
            );
        expect(files).toHaveLength(version.fileCount);
        for (const file of files) {
            const blob = await env.SOURCES_BUCKET.head(
                SourceRepository.blobKey(file.sha256)
            );
            expect(blob?.size, file.path).toBe(file.size);
        }
    }
}

const stored = async (id: ResourceId) =>
    await db
        .select()
        .from(auditLog)
        .where(
            and(
                eq(auditLog.target, `translation/${id}`),
                eq(auditLog.action, 'source.store')
            )
        );

const crash = new Error('Crash');

describe('a commit that crashes', () => {
    it.each<[string, (jobId: JobId) => Promise<void>, number]>([
        [
            'before the transaction',
            async (jobId) => {
                const context = importContext();
                vi.spyOn(context.sources, 'recordVersion').mockRejectedValue(
                    crash
                );
                await commitSources(context, jobId);
            },
            0,
        ],
        [
            'before the contents are in the bucket',
            async (jobId) => {
                const context = importContext();
                const bucket = {
                    put: () => Promise.reject(crash),
                } as unknown as R2Bucket;
                await commitSources(
                    {
                        ...context,
                        sources: new SourceRepository(
                            context.db,
                            bucket,
                            env.STAGING_BUCKET
                        ),
                    },
                    jobId
                );
            },
            0,
        ],
        [
            'at the end of the transaction',
            async (jobId) => {
                const context = importContext();
                const transaction = context.db.transaction.bind(context.db);
                vi.spyOn(context.db, 'transaction').mockImplementation(
                    async (run, config) =>
                        await transaction(async (tx) => {
                            await run(tx);
                            throw crash;
                        }, config)
                );
                await commitSources(context, jobId);
            },
            0,
        ],
        [
            'after the transaction',
            async (jobId) => {
                const context = importContext();
                const staging = {
                    get: (key: string) => env.STAGING_BUCKET.get(key),
                    list: () => Promise.reject(crash),
                } as unknown as R2Bucket;
                await commitSources({ ...context, staging }, jobId);
            },
            1,
        ],
    ])('%s leaves no half version, and works again', async (_, run, count) => {
        const translation = await createTranslation();
        const { id } = translation;
        const { jobId, revisionId } = await queueImport(translation);
        await expect(run(jobId)).rejects.toThrow('Crash');
        await expectComplete(id, count);

        await commitSources(importContext(), jobId);
        await expectComplete(id, 1);
        await commitSources(importContext(), jobId);
        await expectComplete(id, 1);
        expect(await stored(id)).toHaveLength(1);
        const { objects } = await env.STAGING_BUCKET.list({
            prefix: `uploads/${revisionId}/`,
        });
        expect(objects).toEqual([]);
    });

    it('creates the version once if two attempts run at the same time', async () => {
        const translation = await createTranslation();
        const { jobId } = await queueImport(translation);
        await Promise.all(
            Array.from({ length: 3 }, () =>
                commitSources(importContext(), jobId)
            )
        );
        await expectComplete(translation.id, 1);
        expect(await stored(translation.id)).toHaveLength(1);
    });

    it('is tried again by the workflow', async () => {
        const translation = await createTranslation();
        const { jobId, revisionId } = await queueImport(translation);
        const record = vi.spyOn(SourceRepository.prototype, 'recordVersion');
        record.mockRejectedValueOnce(crash);
        await using instance = await introspectWorkflowInstance(
            env.IMPORT_WORKFLOW,
            jobId
        );
        await instance.modify(async (m) => {
            await m.disableRetryDelays();
        });
        await env.IMPORT_WORKFLOW.create({ id: jobId, params: { jobId } });
        await waitForJob(jobId);
        expect(record).toHaveBeenCalledTimes(2);
        await expectComplete(translation.id, 1);
        expect(
            await api(translation.editor, 'GET', `/v1/revisions/${revisionId}`)
        ).toMatchObject({ body: { revision: { state: 'ready' } } });
    });

    it('can be submitted again if it never works', async () => {
        const translation = await createTranslation();
        const { editor } = translation;
        const { jobId, revisionId } = await queueImport(translation);
        const record = vi
            .spyOn(SourceRepository.prototype, 'recordVersion')
            .mockRejectedValue(crash);
        await using instance = await introspectWorkflowInstance(
            env.IMPORT_WORKFLOW,
            jobId
        );
        await instance.modify(async (m) => {
            await m.disableRetryDelays();
        });
        await env.IMPORT_WORKFLOW.create({ id: jobId, params: { jobId } });
        await waitForJob(jobId);
        record.mockRestore();
        const url = `/v1/revisions/${revisionId}`;
        expect(await api(editor, 'GET', url)).toMatchObject({
            body: { revision: { state: 'open' }, job: { state: 'failed' } },
        });
        const { revision } = await importRevision(editor, revisionId);
        expect(revision.state).toBe('ready');
        await expectComplete(translation.id, 1);
    });
});

it('fails with a report if parsing a file crashes', async () => {
    const translation = await createTranslation();
    const { jobId, revisionId } = await queueImport(translation);
    await using instance = await introspectWorkflowInstance(
        env.IMPORT_WORKFLOW,
        jobId
    );
    await instance.modify(async (m) => {
        await m.disableRetryDelays();
        await m.mockStepError({ name: 'parse-file:0' }, crash);
    });
    await env.IMPORT_WORKFLOW.create({ id: jobId, params: { jobId } });
    await waitForJob(jobId);
    expect(
        await api(translation.editor, 'GET', `/v1/revisions/${revisionId}`)
    ).toMatchObject({
        body: {
            revision: {
                state: 'failed',
                report: {
                    errorCount: 1,
                    errors: [{ code: 'parse_error', path: 'GEN.usfm' }],
                },
            },
        },
    });
});

const age = async (hashes: Sha256[]) => {
    await db
        .update(sourceBlobs)
        .set({ lastClaimedAt: sql`now() - interval '2 days'` })
        .where(inArray(sourceBlobs.sha256, hashes));
};
const exists = async (sha256: Sha256) =>
    (await env.SOURCES_BUCKET.head(SourceRepository.blobKey(sha256))) !== null;

/** A blob that nothing uses, which is old enough to be deleted. */
async function createGarbage() {
    const { sources } = importContext();
    const bytes = encode(crypto.randomUUID());
    const sha256 = await sources.storeBlob(bytes);
    await age([sha256]);
    return { bytes, sha256 };
}

describe('the garbage collector', () => {
    it('keeps blobs that were claimed in the last day', async () => {
        const { sources } = importContext();
        const { bytes, sha256 } = await createGarbage();
        await sources.storeBlob(bytes);
        await sources.collectGarbage();
        expect(await exists(sha256)).toBe(true);
        await age([sha256]);
        await sources.collectGarbage();
        expect(await exists(sha256)).toBe(false);
    });

    it('keeps the files of open revisions', async () => {
        const translation = await createTranslation();
        const { id, path, editor } = translation;
        await importFiles(translation, {
            'metadata.json': metadataFile(id),
            'GEN.usfm': usfm('GEN'),
        });
        const files = await db
            .select()
            .from(sourceVersionFiles)
            .where(eq(sourceVersionFiles.resourceId, id));
        const { id: revisionId } = await newRevision(editor, path, {
            fromVersion: 1,
        });
        // Not possible through the API.
        await db
            .delete(sourceVersionFiles)
            .where(eq(sourceVersionFiles.resourceId, id));
        await age(files.map((f) => f.sha256));
        await importContext().sources.collectGarbage();
        await db.insert(sourceVersionFiles).values(files);
        const { revision } = await importRevision(editor, revisionId);
        expect(revision.state).toBe('ready');
        await expectComplete(id, 2);
    });

    it('waits for a commit that has locked the blob first', async () => {
        const translation = await createTranslation();
        const { id, editor } = translation;
        const { bytes, sha256 } = await createGarbage();
        const { db: connection, sources } = importContext();
        await connection.transaction(async (tx) => {
            const missing = await sources.recordVersion(
                tx,
                {
                    kind: 'translation',
                    resourceId: id,
                    number: 1,
                    revisionId: crypto.randomUUID() as never,
                    createdBy: editor.userId,
                    message: '',
                },
                [{ path: 'x', sha256, size: bytes.byteLength }]
            );
            expect(missing.size).toBe(0);
            // Not committed yet, so the garbage collector can't see the version. Only the lock protects the blob.
            await importContext().sources.collectGarbage();
        });
        await importContext().sources.collectGarbage();
        await expectComplete(id, 1);
    });

    it('makes a commit store the blob again, if it has marked it first', async () => {
        const translation = await createTranslation();
        const { bytes, sha256 } = await createGarbage();
        const { jobId } = await queueImport(translation, { 'x.usfm': bytes });
        const collector = importContext().sources;
        expect(await collector.markGarbage()).toBeGreaterThan(0);

        await expect(commitSources(importContext(), jobId)).rejects.toThrow(
            BlobBusyError
        );
        await expectComplete(translation.id, 0);

        await collector.deleteMarked();
        expect(await exists(sha256)).toBe(false);
        await commitSources(importContext(), jobId);
        expect(await exists(sha256)).toBe(true);
        await collector.collectGarbage();
        await expectComplete(translation.id, 1);
    });

    it('makes a commit start over, if it marks the blob after it was stored', async () => {
        const translation = await createTranslation();
        const { bytes, sha256 } = await createGarbage();
        const { jobId } = await queueImport(translation, { 'x.usfm': bytes });
        const context = importContext();
        const store = context.sources.storeBlob.bind(context.sources);
        vi.spyOn(context.sources, 'storeBlob').mockImplementation(
            async (...args) => {
                const stored = await store(...args);
                // It takes a day until this can happen.
                await age([sha256]);
                await importContext().sources.collectGarbage();
                return stored;
            }
        );
        await expect(commitSources(context, jobId)).rejects.toThrow(
            BlobBusyError
        );
        await expectComplete(translation.id, 0);
        await commitSources(importContext(), jobId);
        await expectComplete(translation.id, 1);
    });

    it(
        'never wins against commits at the same time',
        { timeout: 60_000 },
        async () => {
            const translation = await createTranslation();
            const committer = importContext();
            const collectors = [importContext(), importContext()];
            for (let i = 1; i <= 25; i++) {
                const { bytes } = await createGarbage();
                const { jobId } = await queueImport(translation, {
                    'x.usfm': bytes,
                });
                const commit = async () => {
                    for (;;) {
                        try {
                            await commitSources(committer, jobId);
                            return;
                        } catch (error) {
                            if (!(error instanceof BlobBusyError)) {
                                throw error;
                            }
                        }
                    }
                };
                await Promise.all([
                    commit(),
                    ...collectors.map((c) => c.sources.collectGarbage()),
                ]);
                await db
                    .update(jobs)
                    .set({ state: 'succeeded' })
                    .where(eq(jobs.id, jobId));
            }
            await expectComplete(translation.id, 25);
        }
    );

    it('finishes what a crashed run has started', async () => {
        const { sha256 } = await createGarbage();
        await importContext().sources.markGarbage();
        expect(await exists(sha256)).toBe(true);
        await SCHEDULES['*/5 * * * *']?.(env);
        expect(await exists(sha256)).toBe(false);
    });
});

describe('purging a version', () => {
    it('removes only what no other version has', async () => {
        const translation = await createTranslation();
        const { id, path, editor, owner } = translation;
        const admin = await createUser({ admin: true });
        await importFiles(translation, {
            'metadata.json': metadataFile(id),
            'GEN.usfm': usfm('GEN'),
            'EXO.usfm': usfm('EXO'),
        });
        await importFiles(
            translation,
            { 'EXO.usfm': usfm('EXO') },
            { fromVersion: 1 }
        );
        const open = await newRevision(editor, path, { fromVersion: 1 });
        const { files } = await expectOk(
            api<SourceDetails>(editor, 'GET', `${path}/sources/1`)
        );
        const sha = (name: string) =>
            files.find((f) => f.path === name)?.sha256 as Sha256;
        const parsed = async () =>
            (
                await env.STAGING_BUCKET.list({
                    prefix: `parsed/${sha('EXO.usfm')}/`,
                })
            ).objects.length;
        expect(await parsed()).toBeGreaterThan(0);

        const purge = `${path}/sources/1/purge`;
        const reason = { reason: 'Not licensed' };
        for (const user of [owner, editor]) {
            expect(await api(user, 'POST', purge, reason)).toMatchObject({
                code: 'forbidden',
            });
        }
        expect(await api(admin, 'POST', purge, {})).toMatchObject({
            code: 'validation_failed',
        });
        expect(await api(admin, 'POST', purge, reason)).toMatchObject({
            status: 200,
            body: { purgeReason: 'Not licensed', purgedBy: admin.userId },
        });
        expect(await api(admin, 'POST', purge, reason)).toMatchObject({
            status: 410,
        });

        await age(files.map((f) => f.sha256));
        await importContext().sources.collectGarbage();
        expect(await exists(sha('EXO.usfm'))).toBe(false);
        expect(await parsed()).toBe(0);
        expect(await exists(sha('GEN.usfm'))).toBe(true);

        // Its row stays, but nothing can be done with it.
        expect(await api(editor, 'GET', `${path}/sources/1`)).toMatchObject({
            status: 200,
            body: { files: [] },
        });
        const zipped = await send(editor, 'GET', `${path}/sources/1/zip`);
        expect(zipped.status).toBe(410);
        expect(
            await api(editor, 'POST', `${path}/revisions`, { fromVersion: 1 })
        ).toMatchObject({ code: 'source_purged' });
        expect(
            await api(editor, 'POST', `/v1/revisions/${open.id}/submit`)
        ).toMatchObject({ code: 'revision_not_open' });
        const other = await send(editor, 'GET', `${path}/sources/2/zip`);
        expect((await other.arrayBuffer()).byteLength).toBeGreaterThan(0);
        expect((await newRevision(editor, path)).number).toBe(4);
    });

    it('has to wait for the import', async () => {
        const translation = await createTranslation();
        const { jobId } = await queueImport(translation);
        await commitSources(importContext(), jobId);
        expect(
            await api(
                await createUser({ admin: true }),
                'POST',
                `${translation.path}/sources/1/purge`,
                { reason: 'x' }
            )
        ).toMatchObject({ code: 'job_in_progress' });
    });
});

describe('jobs that got lost', () => {
    const noPublishing = () => Promise.reject(new Error('Not a publish job'));

    const makeOld = (jobId: string) => client`
        update jobs set created_at = now() - interval '1 hour' where id = ${jobId}`;

    it('are started', async () => {
        const translation = await createTranslation();
        const { jobId } = await queueImport(translation);
        const { db: connection } = importContext();
        await reconcileJobs(connection, getWorkflows(env), noPublishing);
        await expect(env.IMPORT_WORKFLOW.get(jobId)).rejects.toThrow();
        await makeOld(jobId);
        await reconcileJobs(connection, getWorkflows(env), noPublishing);
        await waitForJob(jobId);
        await expectComplete(translation.id, 1);
    });

    it.each(['before', 'after'] as const)(
        'end if the workflow crashed %s the files were stored',
        async (when) => {
            const translation = await createTranslation();
            const { jobId, revisionId } = await queueImport(translation);
            if (when === 'after') {
                await commitSources(importContext(), jobId);
            }
            await makeOld(jobId);
            const workflow = {
                get: () =>
                    Promise.resolve({
                        status: () => Promise.resolve({ status: 'errored' }),
                    }),
            } as unknown as typeof env.IMPORT_WORKFLOW;
            await reconcileJobs(
                importContext().db,
                { ...getWorkflows(env), import: workflow },
                noPublishing
            );
            expect(
                await api(
                    translation.editor,
                    'GET',
                    `/v1/revisions/${revisionId}`
                )
            ).toMatchObject({
                body: {
                    revision:
                        when === 'before'
                            ? { state: 'open' }
                            : {
                                  state: 'failed',
                                  report: { errors: [{ code: 'internal' }] },
                              },
                    job: { state: 'failed' },
                },
            });
        }
    );

    it('do not hold up a submit whose workflow did not start', async () => {
        const { id, path, editor } = await createTranslation();
        const revision = await newRevision(editor, path);
        await putFiles(editor, revision.id, {
            'metadata.json': metadataFile(id),
            'GEN.usfm': usfm('GEN'),
        });
        const job = await submit(editor, revision.id);
        await waitForJob(job.id);
        expect(job.state).toBe('queued');
    });
});
