import { and, inArray, lt, sql } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import { proposalFiles, proposals } from '../db/schema.js';
import { UPLOAD_LIFETIME_DAYS } from '../limits.js';
import { deleteUploads } from '../storage/uploads.js';

/** Ends the proposals that nobody has decided on before their uploads were deleted. */
export async function expireProposals(
    db: Database,
    staging: R2Bucket
): Promise<number> {
    const expired = await db.transaction(async (tx) => {
        const rows = await tx
            .update(proposals)
            .set({ state: 'expired', decidedAt: new Date() })
            .where(
                and(
                    inArray(proposals.state, ['open', 'submitted']),
                    lt(
                        proposals.createdAt,
                        sql`now() - make_interval(days => ${UPLOAD_LIFETIME_DAYS}::int)`
                    )
                )
            )
            .returning({ id: proposals.id });
        const ids = rows.map((r) => r.id);
        if (ids.length > 0) {
            await tx
                .delete(proposalFiles)
                .where(inArray(proposalFiles.proposalId, ids));
        }
        return ids;
    });
    for (const id of expired) {
        await deleteUploads(staging, id);
    }
    return expired.length;
}
