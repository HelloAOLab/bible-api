import path from 'node:path';
import { appendFile, mkdir } from 'node:fs/promises';

/**
 * The name of the deletion log that is written next to the sync config by default.
 */
export const DEFAULT_DELETION_LOG = 'sync-deletions.log';

/**
 * The kinds of deletions that the sync records in the deletion log.
 * - "remove-source" is a source whose items were deleted from the database.
 * - "remove-item" is a translation, commentary, or dataset that was removed from a destination.
 * - "delete-file" is a file that was deleted from a destination.
 * - "delete-verses" is a translation whose verses were deleted from a Typesense collection.
 */
export type DeletionLogAction =
    | 'remove-source'
    | 'remove-item'
    | 'delete-file'
    | 'delete-verses';

/**
 * An entry in the deletion log.
 */
export interface DeletionLogEntry {
    action: DeletionLogAction;

    /**
     * Where it was deleted from: "database" or the url of the destination.
     */
    target: string;

    /**
     * What was deleted: a source key, an item (e.g. "translation BSB"), or a file path.
     */
    subject: string;

    /**
     * Extra details, like the item that a deleted file belonged to.
     */
    details?: string;
}

/**
 * Appends the given entries to the deletion log.
 * Each entry is one tab-separated line: time, action, target, subject, and details.
 * Does nothing when there is no log path or no entries.
 * @param logPath The path to the deletion log.
 * @param entries The entries to append.
 */
export async function appendDeletionLog(
    logPath: string | null | undefined,
    entries: DeletionLogEntry[]
): Promise<void> {
    if (!logPath || entries.length <= 0) {
        return;
    }

    const time = new Date().toISOString();
    const clean = (value: string) => value.replace(/[\t\r\n]+/g, ' ');
    const lines = entries
        .map((e) =>
            [time, e.action, e.target, e.subject, e.details ?? '']
                .map(clean)
                .join('\t')
                .trimEnd()
        )
        .join('\n');

    await mkdir(path.dirname(logPath), { recursive: true });
    await appendFile(logPath, lines + '\n', 'utf-8');
}
