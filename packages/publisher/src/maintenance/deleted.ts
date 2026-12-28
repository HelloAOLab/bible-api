import { and, eq, isNotNull, lt, sql } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import { resources, revisions } from '../db/schema.js';
import { deleteParsed, withoutAudio } from '../imports/parsed-files.js';
import { deleteBuilds } from '../publishing/build.js';

/**
 * Deletes what was made from the sources of resources that were deleted more than 30 days ago.
 * The sources stay, so after a restore, a new revision can still be created from any version.
 */
export async function cleanUpDeleted(
    db: Database,
    staging: R2Bucket
): Promise<number> {
    const old = await db
        .select({ id: revisions.id, parsedBooks: revisions.parsedBooks })
        .from(revisions)
        .innerJoin(
            resources,
            and(
                eq(resources.kind, revisions.kind),
                eq(resources.id, revisions.resourceId)
            )
        )
        .where(
            and(
                eq(resources.status, 'deleted'),
                lt(resources.deletedAt, sql`now() - interval '30 days'`),
                isNotNull(revisions.parsedBooks)
            )
        )
        .limit(500);
    for (const { id, parsedBooks } of old) {
        // First, so that it can't be published any more if it's restored right now.
        await db
            .update(revisions)
            .set({ parsedBooks: null })
            .where(eq(revisions.id, id));
        await deleteBuilds(staging, id);
        await deleteParsed(staging, [
            ...new Set(
                parsedBooks?.flatMap((b) => [b.key, withoutAudio(b.key)])
            ),
        ]);
    }
    return old.length;
}
