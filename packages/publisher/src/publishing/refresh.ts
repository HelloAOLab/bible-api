import { and, eq, exists, inArray, isNotNull } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import {
    jobs,
    pendingDeletes,
    publications,
    resources,
    revisions,
} from '../db/schema.js';
import type { JobId, ResourceId } from '../ids.js';
import type { StartJob } from '../maintenance/jobs.js';
import { isActive } from '../services/jobs.js';
import type { PublishTarget } from '../targets.js';
import { hashLinks, linkAuthor, loadAuthorIndexes } from './author-links.js';
import type { TargetInfo } from './destination.js';

// When an author is published or taken out of an API, the files of other authors can have old names, credits or
// translations. Each publication has the hash of what its files were made with, so the ones that are out of date can
// always be found again. That also works if something crashed, or if several authors were published at once.

type Job = typeof jobs.$inferSelect;

/** Starts jobs that publish the authors again whose files say something old about other authors. */
export async function refreshAuthors(
    db: Database,
    targets: readonly Pick<TargetInfo, 'target' | 'url'>[],
    startJob: StartJob
): Promise<JobId[]> {
    const stale = new Map<ResourceId, PublishTarget[]>();
    for (const { target, url } of targets) {
        for (const id of await findStale(db, url)) {
            stale.set(id, [...(stale.get(id) ?? []), target]);
        }
    }
    const started: JobId[] = [];
    for (const [id, publishTo] of stale) {
        const job = await insertRefresh(
            db,
            id,
            targets.filter((t) => publishTo.includes(t.target))
        );
        if (job) {
            started.push(job.id);
            await startJob(job).catch((error: unknown) => {
                // The cron job starts it later (see maintenance/jobs.ts).
                console.error('Could not start the job', job.id, error);
            });
        }
    }
    return started;
}

async function findStale(db: Database, url: string): Promise<ResourceId[]> {
    const rows = await db
        .select({
            id: publications.resourceId,
            linksSha256: publications.linksSha256,
            index: revisions.authorIndex,
        })
        .from(publications)
        .innerJoin(revisions, eq(revisions.id, publications.revisionId))
        .where(
            and(
                eq(publications.destination, url),
                eq(publications.kind, 'author'),
                isNotNull(revisions.parsedBooks)
            )
        );
    if (rows.length === 0) {
        return [];
    }
    const all = await loadAuthorIndexes(db, url);
    return rows.flatMap(({ id, linksSha256, index }) =>
        index && hashLinks(linkAuthor(id, index, all)) !== linksSha256
            ? [id]
            : []
    );
}

/**
 * Adds a job, unless the author has one already. It looks for authors that are out of date again when it ends.
 * Someone else has caused it, and their name is nobody's business, so it belongs to who made the revision.
 */
async function insertRefresh(
    db: Database,
    id: ResourceId,
    targets: readonly Pick<TargetInfo, 'target' | 'url'>[]
): Promise<Job | null> {
    return await db.transaction(async (tx) => {
        const isAuthor = and(
            eq(resources.kind, 'author'),
            eq(resources.id, id)
        );
        const [resource] = await tx
            .select()
            .from(resources)
            .where(isAuthor)
            .for('update');
        if (resource?.status !== 'published' || resource.origin === 'cli') {
            return null;
        }
        const [active] = await tx
            .select({ id: jobs.id })
            .from(jobs)
            .where(
                and(eq(jobs.kind, 'author'), eq(jobs.resourceId, id), isActive)
            );
        const rows = await tx
            .select({
                url: publications.destination,
                revisionId: revisions.id,
                createdBy: revisions.createdBy,
            })
            .from(publications)
            .innerJoin(revisions, eq(revisions.id, publications.revisionId))
            .where(
                and(
                    eq(publications.kind, 'author'),
                    eq(publications.resourceId, id),
                    inArray(
                        publications.destination,
                        targets.map((t) => t.url)
                    )
                )
            );
        const [first] = rows;
        if (active || !first) {
            return null;
        }
        // After a job that failed, the APIs can have different revisions. The other one follows when this job ends.
        const publishTo = targets.flatMap(({ target, url }) =>
            resource.liveTargets.includes(target) &&
            rows.some((r) => r.url === url && r.revisionId === first.revisionId)
                ? [target]
                : []
        );
        if (publishTo.length === 0) {
            return null;
        }
        const [job] = await tx
            .insert(jobs)
            .values({
                type: 'refresh',
                kind: 'author',
                resourceId: id,
                revisionId: first.revisionId,
                publishTo,
                createdBy: first.createdBy,
            })
            .returning();
        return job ?? null;
    });
}

const WAIT_MS = 2 * 60_000;
const POLL_MS = 2000;

/** Waits until nothing leads to the files any more that a job is about to delete. Not for long, because it's rare. */
export async function waitForRefreshes(
    db: Database,
    jobId: JobId,
    refreshes: readonly JobId[]
): Promise<void> {
    const deadline = Date.now() + WAIT_MS;
    while (Date.now() < deadline) {
        const [waiting] = await db
            .select({ id: jobs.id })
            .from(jobs)
            .where(
                and(
                    inArray(jobs.id, [...refreshes]),
                    isActive,
                    exists(filesToDelete(db, jobId))
                )
            )
            .limit(1);
        if (!waiting) {
            return;
        }
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    }
}

const filesToDelete = (db: Database, jobId: JobId) => {
    const job = db
        .select({ id: jobs.resourceId })
        .from(jobs)
        .where(eq(jobs.id, jobId));
    return db
        .select({ path: pendingDeletes.path })
        .from(pendingDeletes)
        .where(
            and(
                eq(pendingDeletes.kind, 'author'),
                eq(pendingDeletes.resourceId, job)
            )
        );
};
