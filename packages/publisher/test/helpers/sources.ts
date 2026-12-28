import { env } from 'cloudflare:workers';
import {
    ZipReader,
    ZipWriter,
    Uint8ArrayReader,
    Uint8ArrayWriter,
} from '@zip.js/zip.js';
import { eq } from 'drizzle-orm';
import { afterEach } from 'vitest';
import type { z } from 'zod';
import type {
    JobSchema,
    RevisionDetailsSchema,
    RevisionSchema,
    SourceDetailsSchema,
} from '../../src/api-schemas.js';
import { connect } from '../../src/db/client.js';
import { jobs } from '../../src/db/schema.js';
import type { ResourceId } from '../../src/ids.js';
import type { ImportContext } from '../../src/imports/import.js';
import { listTargets } from '../../src/publishing/destination.js';
import { SourceRepository } from '../../src/storage/source-repository.js';
import {
    api,
    createTestGroup,
    createTestResource,
    db,
    type TestUser,
} from './publisher.js';

export type Files = Record<string, Uint8Array<ArrayBuffer>>;
export type RevisionBody = z.infer<typeof RevisionSchema>;
export type RevisionDetails = z.infer<typeof RevisionDetailsSchema>;
export type JobBody = z.infer<typeof JobSchema>;
export type SourceDetails = z.infer<typeof SourceDetailsSchema>;

export const encode = (text: string) =>
    new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>;

export function metadataFor(id: string, values: object = {}) {
    return {
        id,
        name: 'Test',
        englishName: 'Test',
        shortName: 'TST',
        language: 'eng',
        direction: 'ltr',
        licenseUrl: 'https://example.com/license',
        website: 'https://example.com',
        ...values,
    };
}

export const metadataFile = (id: string, values?: object) =>
    encode(JSON.stringify(metadataFor(id, values)));

/** A valid book. The salt makes its contents unique, because every spec file has its own buckets, but they share a database. */
export function usfm(book: string, text = 'Text', salt = crypto.randomUUID()) {
    return encode(
        `\\id ${book} ${salt}\n\\h Name of ${book}\n\\c 1\n\\p\n\\v 1 ${text}\n\\v 2 More\n`
    );
}

const bsb = import.meta.glob<string>('../../../../bible/bsb/*.usfm', {
    query: '?raw',
    import: 'default',
    eager: true,
});

/** The Berean Standard Bible: 66 USFM files and metadata.json. */
export function bsbFiles(id: ResourceId): Files {
    const files: Files = {
        'metadata.json': metadataFile(id, {
            name: 'Berean Standard Bible',
            englishName: 'Berean Standard Bible',
            shortName: 'BSB',
        }),
    };
    for (const [path, text] of Object.entries(bsb)) {
        files[path.split('/').at(-1) ?? ''] = encode(
            text.replace('Berean Study Bible', `Berean Study Bible ${id}`)
        );
    }
    return files;
}

export async function zip(
    files: Files,
    options: { level?: number } = {}
): Promise<Uint8Array<ArrayBuffer>> {
    const writer = new ZipWriter(new Uint8ArrayWriter(), options);
    for (const [path, bytes] of Object.entries(files)) {
        await writer.add(path, new Uint8ArrayReader(bytes));
    }
    return await writer.close();
}

export async function unzip(bytes: Uint8Array): Promise<Files> {
    const reader = new ZipReader(new Uint8ArrayReader(bytes));
    const files: Files = {};
    for (const entry of await reader.getEntries()) {
        if (!entry.directory) {
            files[entry.filename] = await entry.getData<
                Uint8Array<ArrayBuffer>
            >(new Uint8ArrayWriter());
        }
    }
    return files;
}

export async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, '0')
    ).join('');
}

/** A translation in a group of its own. */
export async function createTranslation() {
    const { groupId, owner, editor } = await createTestGroup();
    const resource = await createTestResource(groupId, editor);
    return { groupId, owner, editor, ...resource };
}

export async function expectOk<T>(
    request: ReturnType<typeof api<T>>
): Promise<T> {
    const { status, body } = await request;
    if (status >= 300) {
        throw new Error(`${status}: ${JSON.stringify(body)}`);
    }
    return body;
}

export async function newRevision(
    user: TestUser,
    path: string,
    input: object = {}
): Promise<RevisionBody> {
    return await expectOk(api(user, 'POST', `${path}/revisions`, input));
}

export async function putFiles(
    user: TestUser,
    revisionId: string,
    files: Files
) {
    for (const [path, bytes] of Object.entries(files)) {
        await expectOk(
            api(
                user,
                'PUT',
                `/v1/revisions/${revisionId}/files/${encodeURIComponent(path)}`,
                bytes
            )
        );
    }
}

export async function submit(
    user: TestUser,
    revisionId: string
): Promise<JobBody> {
    return await expectOk(
        api(user, 'POST', `/v1/revisions/${revisionId}/submit`)
    );
}

/** Waits until the job is over. Asks the database, because the API limits how often it can be asked. */
export async function waitForJob(jobId: string): Promise<void> {
    for (;;) {
        const [job] = await db
            .select({ state: jobs.state })
            .from(jobs)
            .where(eq(jobs.id, jobId as never));
        if (job?.state === 'succeeded' || job?.state === 'failed') {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
}

/** Submits a revision, waits for the import, and gets the result. */
export async function importRevision(
    user: TestUser,
    revisionId: string
): Promise<RevisionDetails> {
    const { id } = await submit(user, revisionId);
    await waitForJob(id);
    return await expectOk(api(user, 'GET', `/v1/revisions/${revisionId}`));
}

/** Imports the files as a new version. */
export async function importFiles(
    { editor, path }: { editor: TestUser; path: string },
    files: Files,
    input: object = {}
): Promise<RevisionDetails> {
    const { id } = await newRevision(editor, path, input);
    await putFiles(editor, id, files);
    return await importRevision(editor, id);
}

const connections: ReturnType<typeof connect>[] = [];
afterEach(async () => {
    await Promise.all(connections.splice(0).map((c) => c.$client.end()));
});

/** What the steps of the workflow get. Each one has its own connection, which is closed after the test. */
export function importContext(): ImportContext {
    const connection = connect(env.HYPERDRIVE.connectionString);
    connections.push(connection);
    return {
        db: connection,
        staging: env.STAGING_BUCKET,
        sources: new SourceRepository(
            connection,
            env.SOURCES_BUCKET,
            env.STAGING_BUCKET
        ),
        processorVersion: 'test',
        urls: listTargets(env).map((t) => t.url),
    };
}
