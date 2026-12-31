import type { RevisionDiffSchema } from '../api-schemas.js';
import type { z } from 'zod';
import type { Report } from '../imports/report.js';
import { stableJson } from './hash.js';
import {
    REVIEW_REASONS,
    type ReviewReason,
    type UpstreamContents,
} from './types.js';

// Combines what changed at the source with what people have changed here, and decides whether someone has to look at it.

type Hashes = Readonly<Record<string, string>>;
type Metadata = Readonly<Record<string, unknown>>;

export const isSame = (a: unknown, b: unknown) =>
    stableJson(a ?? null) === stableJson(b ?? null);

export const isSameContents = (
    a: UpstreamContents | null,
    b: UpstreamContents
) => a !== null && isSame(a, b);

export interface MergedFiles {
    /** The files that come from the source. */
    taken: string[];
    /** The files of the current version that go away. All others stay. */
    removed: string[];
    /** Whether something was kept that was changed here. */
    edited: boolean;
    /** Whether something is lost that was changed here. */
    conflict: boolean;
}

/**
 * Finds out which files an update consists of.
 * @param base What the source had the last time, or null if there was none.
 * @param current What the resource has now.
 * @param upstream What the source has now.
 */
export function mergeFiles(
    base: Hashes | null,
    current: Hashes,
    upstream: Hashes
): MergedFiles {
    const paths = Object.keys({ ...current, ...upstream });
    // After it was uploaded here in another form, such as one file per chapter, both would have the same books.
    const isRelated =
        base !== null && Object.keys(base).some((path) => path in current);
    if (!isRelated) {
        return {
            taken: Object.keys(upstream).filter(
                (path) => current[path] !== upstream[path]
            ),
            removed: Object.keys(current).filter((path) => !(path in upstream)),
            edited: false,
            conflict: base !== null && Object.keys(current).length > 0,
        };
    }
    const merged: MergedFiles = {
        taken: [],
        removed: [],
        edited: false,
        conflict: false,
    };
    for (const path of paths) {
        const [old, here, there] = [base[path], current[path], upstream[path]];
        if (here === there) {
            continue;
        }
        if (there === old) {
            merged.edited = true;
        } else if (here !== old) {
            merged.conflict = true;
            if (there !== undefined) {
                merged.taken.push(path);
            }
        } else if (there === undefined) {
            merged.removed.push(path);
        } else {
            merged.taken.push(path);
        }
    }
    return merged;
}

const LICENSE_FIELDS = ['license', 'licenseUrl', 'licenseNotice'];

/**
 * Combines the metadata, field by field. People know better what a translation is called, so only a new
 * license wins. That something else was changed here is no reason to look at every update. */
export function mergeMetadata(
    base: Metadata | null,
    current: Metadata | null,
    upstream: Metadata
): {
    metadata: Record<string, unknown>;
    licenseChanged: boolean;
} {
    if (!current) {
        return {
            metadata: { ...upstream },
            licenseChanged: false,
        };
    }
    const metadata: Record<string, unknown> = { ...current };
    if (!base) {
        // Both can be right, and the current one was chosen here.
        return {
            metadata,
            licenseChanged:
                upstream.license !== undefined &&
                !isSame(upstream.license, current.license),
        };
    }
    let licenseChanged = false;
    // The ID never changes.
    for (const field of Object.keys({ ...base, ...current, ...upstream })) {
        if (field === 'id' || isSame(current[field], upstream[field])) {
            continue;
        }
        const isLicense = LICENSE_FIELDS.includes(field);
        const changedHere = !isSame(current[field], base[field]);
        const changedThere = !isSame(upstream[field], base[field]);
        if (changedThere && (isLicense || !changedHere)) {
            licenseChanged ||= isLicense;
            if (upstream[field] === undefined) {
                // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
                delete metadata[field];
            } else {
                metadata[field] = upstream[field];
            }
        }
    }
    return { metadata, licenseChanged };
}

/** Changes that are bigger than what a source usually corrects. */
const MAX_REMOVED_VERSES = 10;
const MAX_CHANGED_VERSES = 100;
const MAX_CHANGED_SHARE = 0.05;

type Diff = Pick<
    z.infer<typeof RevisionDiffSchema>,
    'books' | 'chapters' | 'verses'
>;
type Counts = Pick<Report, 'verseCount' | 'warningCount'>;

/** Finds out why an update shouldn't be published without anyone looking at it. */
export function findReasons(
    diff: Diff,
    before: Counts,
    after: Counts
): ReviewReason[] {
    const reasons: ReviewReason[] = [];
    if (
        diff.books.some((b) => b.change === 'removed') ||
        diff.chapters.removed > 0 ||
        diff.verses.removed > MAX_REMOVED_VERSES
    ) {
        reasons.push('removed');
    }
    if (
        diff.verses.changed >
        Math.max(MAX_CHANGED_VERSES, before.verseCount * MAX_CHANGED_SHARE)
    ) {
        reasons.push('many_changes');
    }
    if (after.warningCount > before.warningCount) {
        reasons.push('warnings');
    }
    return reasons;
}

export const sortReasons = (reasons: Iterable<ReviewReason>) => {
    const set = new Set(reasons);
    return REVIEW_REASONS.filter((r) => set.has(r));
};
