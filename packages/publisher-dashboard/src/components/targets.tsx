import {
    PUBLISH_TARGETS,
    TARGET_NAMES,
    type PublishTarget,
} from '@helloao/publisher/targets.js';
import { z } from 'zod';

/** What a form checks. */
export const chosenTargets = z
    .array(z.enum(PUBLISH_TARGETS))
    .min(1, 'Choose at least one');

const HINTS = {
    free: 'Everyone can read, copy and change it. Only choose this if the license allows that.',
    private:
        'For translations that can’t be redistributed. It also has everything that is in the Free Use Bible API.',
} as const satisfies Record<PublishTarget, string>;

const capitalize = (text: string) =>
    text.charAt(0).toUpperCase() + text.slice(1);

/** The checkboxes for the APIs that can be published to. */
export const targetOptions = (available: readonly PublishTarget[]) =>
    available.map((value) => ({
        value,
        label: capitalize(TARGET_NAMES[value]),
        hint: HINTS[value],
    }));

/** Everything in the free API is in the private one too. Only admins can make an exception. */
export function adjustTargets(
    next: string[],
    previous: string[],
    available: readonly PublishTarget[],
    canMakeExceptions: boolean
): string[] {
    if (!next.includes('free') || next.includes('private')) {
        return next;
    }
    if (!previous.includes('free') && available.includes('private')) {
        return [...next, 'private'];
    }
    return canMakeExceptions || !available.includes('private')
        ? next
        : next.filter((t) => t !== 'free');
}

export const listTargetNames = (targets: readonly PublishTarget[]) =>
    capitalize(targets.map((t) => TARGET_NAMES[t]).join(', '));
