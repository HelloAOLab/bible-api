import { createInsertSchema } from 'drizzle-zod';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Database, Transaction } from '../db/client.js';
import {
    groups,
    profiles,
    resources,
    sourceBlobs,
    sourceVersionFiles,
    sourceVersions,
} from '../db/schema.js';
import {
    GroupIdSchema,
    ResourceIdSchema,
    RevisionIdSchema,
    Sha256Schema,
    UserIdSchema,
    type UserId,
} from '../ids.js';
import { PUBLISH_TARGETS } from '../targets.js';
import type { ExportedTable, ExportManifest } from './export.js';

const BATCH_SIZE = 500;
export const RESTORED_GROUP = 'restored-sources';

// The rows were written by the publisher, so this mostly turns the dates back into dates.
const date = z.coerce.date();
const nullableDate = z.iso
    .datetime()
    .nullable()
    .transform((value) => (value === null ? null : new Date(value)));
const resourceId = ResourceIdSchema;
const userId = UserIdSchema;
const sha256 = Sha256Schema;
const ResourceRow = createInsertSchema(resources, {
    id: resourceId,
    groupId: GroupIdSchema,
    createdBy: userId,
    liveRevisionId: RevisionIdSchema.nullable(),
    approvedBy: userId.nullable(),
    approvedAt: nullableDate,
    // Exports from before phase 3 don't have it.
    deletedAt: nullableDate.optional(),
    // Exports from before there was more than one API don't have it.
    targets: z.array(z.enum(PUBLISH_TARGETS)).default(['free']),
    createdAt: date,
    updatedAt: date,
});
const BlobRow = createInsertSchema(sourceBlobs, {
    sha256,
    firstSeenAt: date,
    lastClaimedAt: date,
    storedAt: nullableDate,
    deletingAt: nullableDate,
});
const VersionRow = createInsertSchema(sourceVersions, {
    resourceId,
    revisionId: RevisionIdSchema,
    contentSha256: sha256.nullable(),
    createdBy: userId,
    createdAt: date,
    purgedAt: nullableDate,
    purgedBy: userId.nullable(),
});
const FileRow = createInsertSchema(sourceVersionFiles, { resourceId, sha256 });

/**
 * Rebuilds the source repository from an export, in a database that has the migrations and one user.
 * Fails, and changes nothing, if the numbers of rows are not the ones in the manifest.
 * All resources end up as drafts in one new group, which belongs to that user. An admin can move them from there.
 */
export async function restoreSources(
    db: Database,
    readFile: (name: string) => Promise<ReadableStream<Uint8Array>>,
    owner: UserId,
    manifest: ExportManifest
): Promise<Record<ExportedTable, number>> {
    return await db.transaction(async (tx) => {
        const existing = await tx.select().from(sourceVersions).limit(1);
        if (existing.length > 0) {
            throw new Error('The database already has source versions');
        }
        const [profile] = await tx
            .select()
            .from(profiles)
            .where(eq(profiles.userId, owner));
        if (!profile) {
            throw new Error('The owner has to sign in to the publisher first');
        }
        const [group] = await tx
            .insert(groups)
            .values({
                slug: RESTORED_GROUP,
                name: 'Restored sources',
                createdBy: owner,
            })
            .returning();
        if (!group) {
            throw new Error('Could not create the group');
        }

        const load = async (
            table: ExportedTable,
            insert: (tx: Transaction, rows: unknown[]) => Promise<unknown>
        ) => {
            let count = 0;
            const file = await readFile(`${table}.jsonl.gz`);
            for await (const rows of readRows(file)) {
                await insert(tx, rows);
                count += rows.length;
            }
            if (count !== manifest.counts[table]) {
                throw new Error(
                    `Expected ${manifest.counts[table]} rows of ${table}, but found ${count}`
                );
            }
            return count;
        };
        return {
            resources: await load('resources', (tx, rows) =>
                tx.insert(resources).values(
                    z
                        .array(ResourceRow)
                        .parse(rows)
                        .map((row) => ({
                            ...row,
                            groupId: group.id,
                            createdBy: owner,
                            // Publishing has its own records, which aren't in the export.
                            status:
                                row.status === 'deleted'
                                    ? ('deleted' as const)
                                    : ('draft' as const),
                            liveRevisionId: null,
                            liveTargets: [],
                            approvedTargets: [],
                            approvedBy: null,
                            approvedAt: null,
                        }))
                )
            ),
            source_blobs: await load('source_blobs', (tx, rows) =>
                tx.insert(sourceBlobs).values(z.array(BlobRow).parse(rows))
            ),
            source_versions: await load('source_versions', (tx, rows) =>
                tx
                    .insert(sourceVersions)
                    .values(z.array(VersionRow).parse(rows))
            ),
            source_version_files: await load(
                'source_version_files',
                (tx, rows) =>
                    tx
                        .insert(sourceVersionFiles)
                        .values(z.array(FileRow).parse(rows))
            ),
        };
    });
}

/** Reads gzipped JSON lines, some rows at a time. */
async function* readRows(
    file: ReadableStream<Uint8Array>
): AsyncGenerator<unknown[]> {
    const text = file
        .pipeThrough(new DecompressionStream('gzip'))
        .pipeThrough(new TextDecoderStream());
    let rest = '';
    let rows: unknown[] = [];
    for await (const chunk of text) {
        const lines = (rest + chunk).split('\n');
        rest = lines.pop() ?? '';
        for (const line of lines) {
            rows.push(JSON.parse(line));
            if (rows.length === BATCH_SIZE) {
                yield rows;
                rows = [];
            }
        }
    }
    if (rows.length > 0) {
        yield rows;
    }
}
