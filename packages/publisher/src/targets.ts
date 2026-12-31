// Where a resource can be published. The rules are here, so that the dashboard can use them too.

/** `free` is the Free Use Bible API, which everyone can use. `private` also has what can't be redistributed. */
export const PUBLISH_TARGETS = ['free', 'private'] as const;
export type PublishTarget = (typeof PUBLISH_TARGETS)[number];

export const TARGET_NAMES = {
    free: 'Free Use Bible API',
    private: 'private API',
} as const satisfies Record<PublishTarget, string>;

/** Says who will be able to read something. */
export const describeTargets = (targets: readonly PublishTarget[]) =>
    targets
        .map((t) =>
            t === 'free'
                ? `the ${TARGET_NAMES[t]}, where everyone can read it`
                : `the ${TARGET_NAMES[t]}`
        )
        .join(', and ');

/** Without duplicates, and always in the same order. */
export const sortTargets = (
    targets: Iterable<PublishTarget>
): PublishTarget[] => {
    const set = new Set(targets);
    return PUBLISH_TARGETS.filter((t) => set.has(t));
};

export interface TargetState {
    readonly status: 'draft' | 'published' | 'unpublished' | 'deleted';
    /** Where it should be. */
    readonly targets: readonly PublishTarget[];
    /** Where it may be published without asking an admin. */
    readonly approvedTargets: readonly PublishTarget[];
}

/**
 * Whether its text must not get to people outside of its group. That's so unless it's meant for the free API. Once it
 * was published, an admin also has to have approved that.
 */
export function isRestricted({
    status,
    targets,
    approvedTargets,
}: TargetState): boolean {
    return (
        !targets.includes('free') ||
        (status !== 'draft' && !approvedTargets.includes('free'))
    );
}

/**
 * Whether an admin has to approve it before it goes to these targets. Groups can need that for the first publish.
 * Everyone needs it for the free API if the resource was published before without it, because then it may not be free.
 */
export function needsApproval(
    { status, approvedTargets }: TargetState,
    targets: readonly PublishTarget[],
    { requiresApproval }: { requiresApproval: boolean }
): boolean {
    if (targets.includes('free') && !approvedTargets.includes('free')) {
        return requiresApproval || status !== 'draft';
    }
    return requiresApproval && approvedTargets.length === 0;
}

/** What stays approved after the targets change. Without the free API, adding it again needs a new approval. */
export function keepApproved(
    { approvedTargets }: TargetState,
    targets: readonly PublishTarget[]
): PublishTarget[] {
    if (approvedTargets.length === 0) {
        return [];
    }
    return sortTargets(
        targets.filter((t) => t !== 'free' || approvedTargets.includes('free'))
    );
}
