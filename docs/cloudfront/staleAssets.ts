export interface AssetObject {
    Key: string;
    /** When S3 last received the object, as an ISO 8601 date. */
    LastModified: string;
}

const DAY = 24 * 60 * 60 * 1000;

/** How long a build's bundles stay up after a newer build replaces it. */
export const KEEP_DAYS = 30;

/** The uploads of a single deploy never spread out over more than this. */
const DEPLOY_WINDOW = 60 * 60 * 1000;

/**
 * Picks the bundles that no build has used for `KEEP_DAYS` days.
 *
 * Every deploy uploads all of its bundles again, so an object's LastModified is
 * the last deploy that used it. That is not when it went out of use: with no
 * deploys for two months, the bundles that were live until a minute ago are two
 * months old. So this finds the build that was live `KEEP_DAYS` days ago (the
 * newest upload from before then), and only picks bundles older than that build.
 */
export function staleAssets(
    objects: AssetObject[],
    currentKeys: ReadonlySet<string>,
    now: number
): string[] {
    const cutoff = now - KEEP_DAYS * DAY;
    let liveAtCutoff = -Infinity;
    for (const { LastModified } of objects) {
        const time = Date.parse(LastModified);
        if (time <= cutoff && time > liveAtCutoff) {
            liveAtCutoff = time;
        }
    }

    return objects
        .filter(
            ({ Key, LastModified }) =>
                !currentKeys.has(Key) &&
                Date.parse(LastModified) < liveAtCutoff - DEPLOY_WINDOW
        )
        .map(({ Key }) => Key);
}
