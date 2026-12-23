import { asc, getTableColumns, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../db/client.js';
import {
    resources,
    sourceBlobs,
    sourceVersionFiles,
    sourceVersions,
} from '../db/schema.js';
import { putStream } from '../storage/streams.js';

const PAGE_SIZE = 5000;

/** The files of an export, in the order that they are restored in. */
export const EXPORTED_TABLES = [
    'resources',
    'source_blobs',
    'source_versions',
    'source_version_files',
] as const;
export type ExportedTable = (typeof EXPORTED_TABLES)[number];

export interface ExportManifest {
    formatVersion: 1;
    exportedAt: string;
    /** The number of rows of each file. */
    counts: Record<ExportedTable, number>;
}

/** Gets the rows of a table, page by page. `after` is the last row of the previous page. */
type Pages = (after: object | null) => Promise<object[]>;

/**
 * Writes what Postgres knows about the source repository to the sources bucket, as gzipped JSON lines.
 * Together with the blobs, that's enough to rebuild the repository (see restore.ts).
 */
export async function exportSources(
    db: Database,
    bucket: R2Bucket,
    now = new Date()
): Promise<ExportManifest> {
    const prefix = `exports/${now.toISOString().slice(0, 10)}/`;
    const counts = await db.transaction(
        async (tx) => {
            const pages = pagesOf(tx);
            const result: Partial<Record<ExportedTable, number>> = {};
            for (const table of EXPORTED_TABLES) {
                result[table] = await exportTable(
                    bucket,
                    `${prefix}${table}.jsonl.gz`,
                    pages[table]
                );
            }
            return result as Record<ExportedTable, number>;
        },
        // Every table as it was at the same moment.
        { isolationLevel: 'repeatable read', accessMode: 'read only' }
    );
    const manifest: ExportManifest = {
        formatVersion: 1,
        exportedAt: now.toISOString(),
        counts,
    };
    // Last, because an export without it isn't complete.
    await bucket.put(`${prefix}manifest.json`, JSON.stringify(manifest));
    return manifest;
}

function pagesOf(tx: Transaction): Record<ExportedTable, Pages> {
    return {
        resources: async (after) => {
            const last = after as typeof resources.$inferSelect | null;
            return await tx
                .select()
                .from(resources)
                .where(
                    last
                        ? sql`(${resources.kind}, ${resources.id}) > (${last.kind}::resource_kind, ${last.id}::text)`
                        : undefined
                )
                .orderBy(asc(resources.kind), asc(resources.id))
                .limit(PAGE_SIZE);
        },
        source_blobs: async (after) => {
            const last = after as typeof sourceBlobs.$inferSelect | null;
            return await tx
                .select()
                .from(sourceBlobs)
                .where(
                    // The others aren't in the bucket, or won't be for long.
                    sql`${sourceBlobs.storedAt} is not null and ${sourceBlobs.deletingAt} is null
                        and ${sourceBlobs.sha256} > ${last?.sha256 ?? ''}`
                )
                .orderBy(asc(sourceBlobs.sha256))
                .limit(PAGE_SIZE);
        },
        source_versions: async (after) => {
            const last = after as typeof sourceVersions.$inferSelect | null;
            const { kind, resourceId, number } =
                getTableColumns(sourceVersions);
            return await tx
                .select()
                .from(sourceVersions)
                .where(
                    last
                        ? sql`(${kind}, ${resourceId}, ${number}) > (${last.kind}::resource_kind, ${last.resourceId}::text, ${last.number}::int)`
                        : undefined
                )
                .orderBy(asc(kind), asc(resourceId), asc(number))
                .limit(PAGE_SIZE);
        },
        source_version_files: async (after) => {
            const last = after as typeof sourceVersionFiles.$inferSelect | null;
            const { kind, resourceId, number, path } =
                getTableColumns(sourceVersionFiles);
            return await tx
                .select()
                .from(sourceVersionFiles)
                .where(
                    last
                        ? sql`(${kind}, ${resourceId}, ${number}, ${path}) > (${last.kind}::resource_kind, ${last.resourceId}::text, ${last.number}::int, ${last.path}::text)`
                        : undefined
                )
                .orderBy(asc(kind), asc(resourceId), asc(number), asc(path))
                .limit(PAGE_SIZE);
        },
    };
}

async function exportTable(
    bucket: R2Bucket,
    key: string,
    getPage: Pages
): Promise<number> {
    let count = 0;
    let last: object | null = null;
    const encoder = new TextEncoder();
    const lines = new ReadableStream<Uint8Array>({
        async pull(controller) {
            const rows: object[] = await getPage(last);
            count += rows.length;
            last = rows.at(-1) ?? last;
            if (rows.length > 0) {
                controller.enqueue(
                    encoder.encode(
                        rows.map((row) => `${JSON.stringify(row)}\n`).join('')
                    )
                );
            }
            if (rows.length < PAGE_SIZE) {
                controller.close();
            }
        },
    });
    await putStream(
        bucket,
        key,
        lines.pipeThrough(new CompressionStream('gzip'))
    );
    return count;
}
