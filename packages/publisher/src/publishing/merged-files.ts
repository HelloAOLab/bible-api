import {
    buildMergedFileContents,
    emptyLists,
} from '@helloao/tools/publishing/merge.js';
import { serializeJsonFile } from '@helloao/tools/publishing/serialize.js';
import { and, asc, eq, inArray, isNull, lt, lte, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../db/client.js';
import { folderOf } from '../api-paths.js';
import { destinations, pendingDeletes, publications } from '../db/schema.js';
import { MERGED_FILES, type Destination } from './destination.js';

// The merged files, such as available_translations.json, list what every publication adds to them. Every change of a
// publication counts up `destinations.requested`. A rebuild remembers that number before it reads the publications,
// so afterwards the files are up to date with at least that change. When many changes come at once, they share rebuilds:
// the ones that wait for the lease find that the rebuild before them has included them already.

/** How long a rebuild can take. It stops before the lease ends, so that two never write at the same time. */
const LEASE_SECONDS = 120;
export const REBUILD_TIMEOUT_MS = 90_000;
const POLL_MS = 500;

/** Someone else is still rebuilding the files. Trying again later works. */
export class DestinationBusyError extends Error {
    constructor(url: string) {
        super(`Something else is rebuilding the merged files of ${url}`);
    }
}

/**
 * Records that the merged files have to be rebuilt. Call it in the transaction that changes a publication, as late as
 * possible, because others wait for it. Returns the number of the change.
 */
export async function requestRebuild(
    tx: Transaction,
    url: string
): Promise<number> {
    const [row] = await tx
        .insert(destinations)
        .values({ url, requested: 1 })
        .onConflictDoUpdate({
            target: destinations.url,
            set: { requested: sql`${destinations.requested} + 1` },
        })
        .returning({ requested: destinations.requested });
    if (!row) {
        throw new Error('The destination was not updated');
    }
    return row.requested;
}

/** Whether the merged files have ever been built. Before that, the CLI may still be registering what it has published. */
export async function wasBuilt(db: Database, url: string): Promise<boolean> {
    const [state] = await db
        .select({ builtAt: destinations.builtAt })
        .from(destinations)
        .where(eq(destinations.url, url));
    return !!state?.builtAt;
}

/** Makes sure that there is a row for the destination, which publications refer to. */
export async function ensureDestination(
    db: Database | Transaction,
    url: string
) {
    await db.insert(destinations).values({ url }).onConflictDoNothing();
}

/**
 * Rebuilds the merged files and uploads the ones that changed. Returns the paths of those.
 * With `request`, it does nothing if the files are already up to date with that change. Without it, it always checks
 * the files in the bucket, which repairs them if something else has overwritten them.
 */
export async function rebuildMergedFiles(
    db: Database,
    /** Its requests have to stop after `REBUILD_TIMEOUT_MS`. */
    getDestination: (signal: AbortSignal) => Destination,
    url: string,
    { request, waitMs }: { request?: number; waitMs: number }
): Promise<string[]> {
    const holder = crypto.randomUUID();
    const isUpToDate = (built: number) =>
        request !== undefined && built >= request;
    const deadline = Date.now() + waitMs;
    for (;;) {
        const [state] = await db
            .select({ built: destinations.built })
            .from(destinations)
            .where(eq(destinations.url, url));
        if (!state || isUpToDate(state.built)) {
            return [];
        }
        const [lease] = await db
            .update(destinations)
            .set({
                leaseHolder: holder,
                leaseExpiresAt: sql`now() + ${LEASE_SECONDS} * interval '1 second'`,
            })
            .where(
                and(
                    eq(destinations.url, url),
                    or(
                        isNull(destinations.leaseHolder),
                        lt(destinations.leaseExpiresAt, sql`now()`)
                    )
                )
            )
            .returning({
                requested: destinations.requested,
                built: destinations.built,
                emptyFiles: destinations.emptyFiles,
            });
        if (lease) {
            const signal = AbortSignal.timeout(REBUILD_TIMEOUT_MS);
            const release = { leaseHolder: null, leaseExpiresAt: null };
            const mine = and(
                eq(destinations.url, url),
                eq(destinations.leaseHolder, holder)
            );
            try {
                if (isUpToDate(lease.built)) {
                    await db.update(destinations).set(release).where(mine);
                    return [];
                }
                const destination = getDestination(signal);
                const { uploaded, emptyFiles } = await uploadMergedFiles(
                    db,
                    destination,
                    lease.emptyFiles
                );
                // If an earlier try crashed after its uploads, there is nothing left to upload.
                if (uploaded.length > 0 || lease.built < lease.requested) {
                    await destination.cdn?.clear([MERGED_FILES]);
                }
                await db
                    .update(destinations)
                    .set({
                        ...release,
                        built: lease.requested,
                        builtAt: new Date(),
                        emptyFiles,
                    })
                    .where(mine);
                return uploaded;
            } catch (error) {
                await db.update(destinations).set(release).where(mine);
                throw error;
            }
        }
        if (Date.now() >= deadline) {
            throw new DestinationBusyError(url);
        }
        await new Promise((resolve) =>
            setTimeout(resolve, POLL_MS * (0.5 + Math.random()))
        );
    }
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

async function uploadMergedFiles(
    db: Database,
    { url, uploader }: Destination,
    emptyFiles: Record<string, unknown>
) {
    const rows = await db
        .select({
            kind: publications.kind,
            id: publications.resourceId,
            merged: publications.merged,
        })
        .from(publications)
        .where(eq(publications.destination, url));
    // In the same order as the CLI, which sorts by the names of the kinds. Postgres would sort them by their position.
    rows.sort((a, b) => compare(a.kind, b.kind) || compare(a.id, b.id));
    const files = buildMergedFileContents([
        ...rows.map(({ merged }) => ({ merged, present: true })),
        { merged: emptyFiles, present: false },
    ]);
    const uploaded: string[] = [];
    for (const { path, content } of files) {
        // The uploader compares the hash with the one in the bucket.
        if (
            await uploader.upload(await serializeJsonFile(path, content), true)
        ) {
            uploaded.push(path);
        }
    }
    return {
        uploaded,
        emptyFiles: Object.fromEntries(
            files.map(({ path, content }) => [path, emptyLists(content)])
        ),
    };
}

const DELETE_BATCH_SIZE = 1000;

/** Deletes the files that the merged files don't lead to any more. Returns how many. */
export async function deleteStaleFiles(
    db: Database,
    { url, uploader, cdn }: Destination
): Promise<number> {
    let deleted = 0;
    const folders = new Set<string>();
    for (;;) {
        const count = await db.transaction(async (tx) => {
            const [state] = await tx
                .select({ built: destinations.built })
                .from(destinations)
                .where(eq(destinations.url, url));
            // The rows stay locked until the files are gone. A job that wants to upload one of them again waits for that
            // (see `claimFiles()`). Otherwise the file could be deleted right after it was uploaded.
            const rows = await tx
                .select({
                    path: pendingDeletes.path,
                    kind: pendingDeletes.kind,
                    id: pendingDeletes.resourceId,
                })
                .from(pendingDeletes)
                .where(
                    and(
                        eq(pendingDeletes.destination, url),
                        lte(pendingDeletes.request, state?.built ?? 0)
                    )
                )
                .orderBy(asc(pendingDeletes.path))
                .limit(DELETE_BATCH_SIZE)
                .for('update', { skipLocked: true });
            if (rows.length === 0) {
                return 0;
            }
            const paths = rows.map((r) => r.path);
            await uploader.delete(paths);
            await tx
                .delete(pendingDeletes)
                .where(
                    and(
                        eq(pendingDeletes.destination, url),
                        inArray(pendingDeletes.path, paths)
                    )
                );
            for (const { kind, id } of rows) {
                folders.add(folderOf(kind, id));
            }
            return rows.length;
        });
        deleted += count;
        if (count < DELETE_BATCH_SIZE) {
            // Otherwise the CDN would keep them for as long as other files.
            await cdn?.clear([...folders].map((f) => `${f}*`));
            return deleted;
        }
    }
}
