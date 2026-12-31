import type { Sha256 } from '../ids.js';

// Where translations are kept up to date with. The names are here, so that the dashboard can use them too.

export const UPSTREAM_PROVIDERS = [
    'bsb',
    'ebible',
    'fetch-bible',
    'helloao',
    'ibt',
    'wordproject',
] as const;
export type UpstreamProvider = (typeof UPSTREAM_PROVIDERS)[number];

export const PROVIDER_NAMES = {
    ebible: 'eBible.org',
    'fetch-bible': 'fetch.bible',
    bsb: 'bereanbible.com',
    helloao: 'AO Lab',
    ibt: 'ibtrussia.org',
    wordproject: 'wordproject.org',
} as const satisfies Record<UpstreamProvider, string>;

/** What happens to updates: nothing, someone has to publish them, or they are published if nothing looks wrong. */
export const UPDATE_MODES = ['off', 'review', 'publish'] as const;
export type UpdateMode = (typeof UPDATE_MODES)[number];

/** Why an update has to be looked at. */
export const REVIEW_REASONS = [
    'first',
    'edited',
    'conflict',
    'license',
    'removed',
    'many_changes',
    'warnings',
    'approval',
    'publish_failed',
] as const;
export type ReviewReason = (typeof REVIEW_REASONS)[number];

export const REASON_TEXTS = {
    first: 'It’s the first one from this source, and it isn’t the same as what is in the API.',
    edited: 'The translation was changed here since the last update. Those changes were kept.',
    conflict:
        'The same files were changed here and at the source. The update has the ones of the source, so changes that were made here would be lost.',
    license: 'The license is different.',
    removed:
        'Books, chapters or many verses are missing that were there before.',
    many_changes: 'A lot of verses changed.',
    warnings:
        'Checking the files found more problems than in the current version.',
    approval: 'An admin has to approve it.',
    publish_failed: 'Publishing it didn’t work.',
} as const satisfies Record<ReviewReason, string>;

/** What a provider had: the hashes of its files, and the metadata that was made from what it says. */
export interface UpstreamContents {
    files: Record<string, Sha256>;
    metadata: Record<string, unknown>;
}

/** What is needed to download a translation, besides its ID. */
export interface UpstreamDetails {
    /** Whether the provider lets others share it. */
    redistributable: boolean;
    /** What eBible says about the copyright. */
    copyright?: string;
    /** The metadata that doesn't need another request. */
    metadata: Record<string, unknown>;
    /** The files of fetch.bible, or the URL of the EPUB of IBT. */
    files?: string[];
    /** The ID that a translation of fetch.bible has at eBible. */
    ebibleId?: string;
}
