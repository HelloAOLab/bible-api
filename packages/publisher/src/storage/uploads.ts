import type { RevisionId } from '../ids.js';

// Uploads wait in the staging bucket until their revision is submitted. A lifecycle rule deletes them after 60 days.

const uploadPrefix = (revisionId: RevisionId) => `uploads/${revisionId}/`;

/** Every upload gets its own key, so one that is still running can't change a file that was replaced since. */
export function newUploadKey(revisionId: RevisionId): string {
    return `${uploadPrefix(revisionId)}${crypto.randomUUID()}`;
}

/** Gets the sizes of all uploads of a revision, by key. */
export async function listUploads(
    bucket: R2Bucket,
    revisionId: RevisionId
): Promise<Map<string, number>> {
    const sizes = new Map<string, number>();
    let cursor: string | undefined;
    do {
        const page = await bucket.list({
            prefix: uploadPrefix(revisionId),
            ...(cursor && { cursor }),
        });
        page.objects.forEach(({ key, size }) => sizes.set(key, size));
        cursor = page.truncated ? page.cursor : undefined;
    } while (cursor);
    return sizes;
}

export async function deleteObjects(bucket: R2Bucket, keys: string[]) {
    // R2 deletes at most 1000 at once.
    for (let i = 0; i < keys.length; i += 1000) {
        await bucket.delete(keys.slice(i, i + 1000));
    }
}
