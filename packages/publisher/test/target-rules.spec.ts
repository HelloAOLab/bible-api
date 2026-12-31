import { describe, expect, it } from 'vitest';
import {
    isRestricted,
    keepApproved,
    needsApproval,
    sortTargets,
    type PublishTarget,
    type TargetState,
} from '../src/targets.js';

const BOTH: PublishTarget[] = ['free', 'private'];
const PRIVATE: PublishTarget[] = ['private'];
const state = (
    status: TargetState['status'],
    targets: PublishTarget[],
    approvedTargets: PublishTarget[] = []
): TargetState => ({ status, targets, approvedTargets });

it('sorts targets, without duplicates', () => {
    expect(sortTargets(['private', 'free', 'private'])).toEqual(BOTH);
});

describe('isRestricted', () => {
    it.each([
        [false, state('draft', BOTH)],
        [true, state('draft', PRIVATE)],
        [false, state('published', BOTH, BOTH)],
        [true, state('published', PRIVATE, PRIVATE)],
        // It was private, and nobody has approved the free API yet.
        [true, state('unpublished', BOTH, PRIVATE)],
        // Taken out of the free API, but still there until the job is done.
        [true, state('published', PRIVATE, BOTH)],
    ])('is %s for %o', (expected, resource) => {
        expect(isRestricted(resource)).toBe(expected);
    });
});

describe('needsApproval', () => {
    it.each([
        // The first publish depends on the group.
        [false, state('draft', BOTH), BOTH, false],
        [true, state('draft', BOTH), BOTH, true],
        [false, state('draft', PRIVATE), PRIVATE, false],
        [true, state('draft', PRIVATE), PRIVATE, true],
        // What is approved stays so.
        [false, state('published', BOTH, BOTH), BOTH, true],
        [false, state('published', BOTH, BOTH), PRIVATE, true],
        // Going from private to free always needs it.
        [true, state('published', PRIVATE, PRIVATE), BOTH, false],
        [true, state('unpublished', BOTH, PRIVATE), BOTH, false],
    ])('is %s for %o and %o (%s)', (expected, resource, targets, rule) => {
        expect(
            needsApproval(resource, targets, { requiresApproval: rule })
        ).toBe(expected);
    });
});

it('forgets the approval of the free API when it is taken out', () => {
    const published = state('published', BOTH, BOTH);
    expect(keepApproved(published, PRIVATE)).toEqual(PRIVATE);
    expect(keepApproved(state('draft', BOTH), PRIVATE)).toEqual([]);
    expect(keepApproved(state('unpublished', PRIVATE, PRIVATE), BOTH)).toEqual(
        PRIVATE
    );
});
