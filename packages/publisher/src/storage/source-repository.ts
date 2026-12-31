import {
    and,
    eq,
    inArray,
    isNotNull,
    isNull,
    lt,
    notExists,
    sql,
} from 'drizzle-orm';
import type { Database, Transaction } from '../db/client.js';
import {
    revisionFiles,
    sourceBlobs,
    sourceVersionFiles,
    sourceVersions,
} from '../db/schema.js';
import { Sha256Schema, type Sha256 } from '../ids.js';
import { mapConcurrently } from '../storage/streams.js';
import { parsedPrefix } from '../imports/parsed-files.js';

/** Deleting waits this long after a blob was last claimed. The locks make it safe, this only avoids storing blobs again. */
const GRACE_PERIOD = sql`interval '24 hours'`;
const GC_BATCH_SIZE = 200;

export interface StoredFile {
    path: string;
    sha256: Sha256;
    size: number;
}

/** Thrown when a blob is being deleted right now. Trying again in a moment works. */
export class BlobBusyError extends Error {
    constructor(sha256: Sha256) {
        super(`The blob ${sha256} is being deleted`);
    }
}

/**
 * The permanent home of all sources. File contents are stored once per hash in R2, and Postgres knows which version has
 * which files. See design decision 14 for how the two are kept consistent. Nothing else writes to the sources bucket,
 * except for the nightly export.
 */
export class SourceRepository {
    constructor(
        private readonly db: Database,
        private readonly bucket: R2Bucket,
        /** Has the parsed files, which are deleted along with the sources that they came from. */
        private readonly staging: R2Bucket
    ) {}

    static blobKey(sha256: Sha256): string {
        return `blobs/sha256/${sha256.slice(0, 2)}/${sha256}`;
    }

    /** Makes sure that the contents are in the bucket. They stay for at least a day, even if nothing refers to them. */
    async storeBlob(bytes: Uint8Array<ArrayBuffer>): Promise<Sha256> {
        return await this.store(
            await crypto.subtle.digest('SHA-256', bytes),
            bytes.byteLength,
            () => Promise.resolve(bytes)
        );
    }

    /** The same, for something that can be too large to have in memory. It's read twice. */
    async storeObject(open: () => Promise<R2ObjectBody>): Promise<Sha256> {
        const object = await open();
        // The scripts use the types of Node.js, whose `crypto` doesn't have it.
        const { DigestStream: Digest } = crypto as unknown as {
            DigestStream: typeof DigestStream;
        };
        const hash = new Digest('SHA-256');
        await object.body.pipeTo(hash);
        return await this.store(
            await hash.digest,
            object.size,
            // R2 checks the hash, so it can't be something else than what was just read.
            async () => (await open()).body
        );
    }

    private async store(
        digest: ArrayBuffer,
        size: number,
        open: () => Promise<Uint8Array<ArrayBuffer> | ReadableStream>
    ): Promise<Sha256> {
        const sha256 = Sha256Schema.parse(toHex(digest));
        const [blob] = await this.db
            .insert(sourceBlobs)
            .values({ sha256, size })
            .onConflictDoUpdate({
                target: sourceBlobs.sha256,
                set: { lastClaimedAt: sql`now()` },
                setWhere: isNull(sourceBlobs.deletingAt),
            })
            .returning({ storedAt: sourceBlobs.storedAt });
        if (!blob) {
            throw new BlobBusyError(sha256);
        }
        // The row alone doesn't mean that the contents are there. Whoever inserted it may have crashed before storing them.
        if (!blob.storedAt) {
            await this.bucket.put(
                SourceRepository.blobKey(sha256),
                await open(),
                { sha256: digest }
            );
            await this.db
                .update(sourceBlobs)
                .set({ storedAt: sql`now()` })
                .where(eq(sourceBlobs.sha256, sha256));
        }
        return sha256;
    }

    /**
     * Makes sure that a blob stays until the transaction ends. Call it in the one that makes something refer to the blob.
     * If the garbage collector was faster, it has to be stored again.
     */
    async claimBlob(tx: Transaction, sha256: Sha256): Promise<void> {
        const [blob] = await tx
            .select({ sha256: sourceBlobs.sha256 })
            .from(sourceBlobs)
            .where(
                and(
                    eq(sourceBlobs.sha256, sha256),
                    isNull(sourceBlobs.deletingAt),
                    isNotNull(sourceBlobs.storedAt)
                )
            )
            .for('share');
        if (!blob) {
            throw new BlobBusyError(sha256);
        }
    }

    /**
     * Creates a version. Call it in the transaction that makes the other changes of the commit.
     * Its blobs are locked until then, so the garbage collector can't take them.
     * Returns the hashes that have to be stored (again) first. If there are any, nothing was created.
     */
    async recordVersion(
        tx: Transaction,
        version: Omit<
            typeof sourceVersions.$inferInsert,
            'fileCount' | 'totalBytes'
        >,
        files: readonly StoredFile[]
    ): Promise<Set<Sha256>> {
        const hashes = [...new Set(files.map((f) => f.sha256))].sort();
        const available = await tx
            .select({ sha256: sourceBlobs.sha256 })
            .from(sourceBlobs)
            .where(
                and(
                    inArray(sourceBlobs.sha256, hashes),
                    isNull(sourceBlobs.deletingAt),
                    isNotNull(sourceBlobs.storedAt)
                )
            )
            .orderBy(sourceBlobs.sha256)
            .for('share');
        const missing = new Set(hashes);
        available.forEach(({ sha256 }) => missing.delete(sha256));
        if (missing.size > 0) {
            return missing;
        }

        await tx.insert(sourceVersions).values({
            ...version,
            fileCount: files.length,
            totalBytes: files.reduce((sum, f) => sum + f.size, 0),
        });
        // Postgres only accepts so many values at once.
        for (let i = 0; i < files.length; i += 1000) {
            await tx.insert(sourceVersionFiles).values(
                files.slice(i, i + 1000).map((file) => ({
                    kind: version.kind,
                    resourceId: version.resourceId,
                    number: version.number,
                    path: file.path,
                    sha256: file.sha256,
                    size: file.size,
                }))
            );
        }
        return missing;
    }

    /** Reads the contents of a blob that a version refers to. */
    async readBlob(
        sha256: Sha256,
        range?: { offset: number; length: number }
    ): Promise<R2ObjectBody> {
        const object = await this.bucket.get(
            SourceRepository.blobKey(sha256),
            range && { range }
        );
        if (!object) {
            throw new Error(`The blob ${sha256} is not in the bucket`);
        }
        return object;
    }

    /** Deletes the blobs that nothing refers to. Returns how many. */
    async collectGarbage(): Promise<number> {
        let deleted = 0;
        for (;;) {
            const marked = await this.markGarbage();
            deleted += await this.deleteMarked();
            if (marked < GC_BATCH_SIZE) {
                return deleted;
            }
        }
    }

    /** Marks blobs that nothing refers to, so that new versions store their contents again instead of using them. */
    async markGarbage(): Promise<number> {
        return await this.db.transaction(async (tx) => {
            const unused = and(
                isNull(sourceBlobs.deletingAt),
                lt(sourceBlobs.lastClaimedAt, sql`now() - ${GRACE_PERIOD}`),
                notExists(
                    tx
                        .select({ one: sql`1` })
                        .from(sourceVersionFiles)
                        .where(
                            eq(sourceVersionFiles.sha256, sourceBlobs.sha256)
                        )
                ),
                notExists(
                    tx
                        .select({ one: sql`1` })
                        .from(revisionFiles)
                        .where(eq(revisionFiles.sha256, sourceBlobs.sha256))
                )
            );
            const candidates = await tx
                .select({ sha256: sourceBlobs.sha256 })
                .from(sourceBlobs)
                .where(unused)
                .orderBy(sourceBlobs.sha256)
                .limit(GC_BATCH_SIZE)
                .for('update', { skipLocked: true });
            if (candidates.length === 0) {
                return 0;
            }
            // Check again. A commit may have finished between when the query started and when it got the locks,
            // and only a new statement sees the rows that it added.
            await tx
                .update(sourceBlobs)
                .set({ deletingAt: sql`now()` })
                .where(
                    and(
                        inArray(
                            sourceBlobs.sha256,
                            candidates.map((c) => c.sha256)
                        ),
                        unused
                    )
                );
            return candidates.length;
        });
    }

    /**
     * Deletes the marked blobs. Also finishes what an earlier run started, so it's called often:
     * until it's done, the same contents can't be stored again.
     */
    async deleteMarked(): Promise<number> {
        const marked = await this.db
            .select({ sha256: sourceBlobs.sha256 })
            .from(sourceBlobs)
            .where(isNotNull(sourceBlobs.deletingAt));
        await mapConcurrently(marked, 4, async ({ sha256 }) => {
            await this.db.transaction(async (tx) => {
                // Keep the row locked until the contents are gone. If a second run could delete them later,
                // it might delete what a new version has just stored.
                const [locked] = await tx
                    .select({ sha256: sourceBlobs.sha256 })
                    .from(sourceBlobs)
                    .where(
                        and(
                            eq(sourceBlobs.sha256, sha256),
                            isNotNull(sourceBlobs.deletingAt)
                        )
                    )
                    .for('update');
                if (!locked) {
                    return;
                }
                await this.deleteParsed(sha256);
                await this.bucket.delete(SourceRepository.blobKey(sha256));
                await tx
                    .delete(sourceBlobs)
                    .where(eq(sourceBlobs.sha256, sha256));
            });
        });
        return marked.length;
    }

    private async deleteParsed(sha256: Sha256) {
        const { objects } = await this.staging.list({
            prefix: parsedPrefix(sha256),
        });
        if (objects.length > 0) {
            await this.staging.delete(objects.map((o) => o.key));
        }
    }
}

function toHex(buffer: ArrayBuffer): string {
    return Array.from(new Uint8Array(buffer), (b) =>
        b.toString(16).padStart(2, '0')
    ).join('');
}
