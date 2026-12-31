import type { Scope } from './db/schema.js';
import { LIMITS, type LimitName } from './limits.js';
import type { JobId } from './ids.js';
import { TARGET_NAMES, type PublishTarget } from './targets.js';

/**
 * Every error that the publisher reports to its clients. The adapters turn them into responses (see `HTTP_STATUS`).
 */
export type PublisherErrorInfo =
    | { code: 'bad_request' }
    | { code: 'unauthenticated' }
    | { code: 'token_invalid' }
    | { code: 'token_expired' }
    | { code: 'token_revoked' }
    | { code: 'forbidden' }
    | { code: 'insufficient_scope'; requiredScope: Scope }
    | { code: 'session_required' }
    | { code: 'invite_email_mismatch' }
    | { code: 'not_found'; what: string }
    | { code: 'id_taken'; id: string }
    | { code: 'slug_taken'; slug: string }
    | { code: 'id_locked' }
    | { code: 'still_published' }
    | { code: 'cli_managed' }
    | { code: 'last_owner' }
    | { code: 'own_admin' }
    | { code: 'already_member' }
    | { code: 'invite_used' }
    | { code: 'invite_expired' }
    | { code: 'group_archived' }
    | { code: 'invalid_id'; reason: string }
    | { code: 'validation_failed'; issues: ValidationIssue[] }
    | { code: 'unsupported_kind'; kind: string }
    | { code: 'revision_not_open' }
    | { code: 'proposal_not_open' }
    | { code: 'proposal_decided' }
    | { code: 'job_in_progress'; jobId: JobId }
    | { code: 'no_files' }
    | { code: 'upload_missing'; paths: string[] }
    | { code: 'invalid_path'; path: string; reason: string }
    | { code: 'limit_exceeded'; limit: LimitName }
    | { code: 'url_not_allowed'; reason: string }
    | { code: 'download_failed'; reason: string }
    | { code: 'archive_invalid'; reason: string }
    | { code: 'uploads_unavailable' }
    | { code: 'source_purged' }
    | { code: 'unchanged' }
    | { code: 'not_publishable' }
    | { code: 'not_published' }
    | { code: 'not_deleted' }
    | { code: 'not_cli_managed' }
    | { code: 'publisher_managed' }
    | { code: 'approval_decided' }
    | { code: 'not_approved' }
    | { code: 'unknown_destination'; url: string }
    | { code: 'publishing_unavailable'; target: PublishTarget }
    | { code: 'private_target_required' }
    | { code: 'private_only' }
    | { code: 'live_revision_unknown' }
    | { code: 'author_links'; target: PublishTarget; problems: string[] }
    | { code: 'author_credited'; target: PublishTarget; texts: string[] }
    | { code: 'destination_busy' }
    | { code: 'destination_not_synced'; target: PublishTarget }
    | { code: 'update_in_progress' }
    | { code: 'rate_limited' }
    | { code: 'internal' }
    | { code: 'auth_unavailable' };

export interface ValidationIssue {
    path: string;
    message: string;
}

export type ErrorCode = PublisherErrorInfo['code'];

export class PublisherError extends Error {
    override readonly name = 'PublisherError';

    constructor(readonly info: PublisherErrorInfo) {
        super(errorMessage(info));
    }
}

export function errorMessage(info: PublisherErrorInfo): string {
    switch (info.code) {
        case 'bad_request':
            return 'The request could not be read.';
        case 'unauthenticated':
            return 'Sign in, or send an access token in the Authorization header.';
        case 'token_invalid':
            return 'The access token is not valid.';
        case 'token_expired':
            return 'The access token has expired.';
        case 'token_revoked':
            return 'The access token has been revoked.';
        case 'forbidden':
            return "You don't have permission to do this.";
        case 'insufficient_scope':
            return `The access token needs the "${info.requiredScope}" scope to do this.`;
        case 'session_required':
            return 'This can only be done while signed in, not with a personal access token.';
        case 'invite_email_mismatch':
            return 'The invite was sent to a different email address, or your email address is not verified.';
        case 'not_found':
            return `The ${info.what} does not exist.`;
        case 'id_taken':
            return `The ID "${info.id}" is already taken.`;
        case 'slug_taken':
            return `The slug "${info.slug}" is already taken.`;
        case 'id_locked':
            return "The ID can't be changed after the resource has been published.";
        case 'still_published':
            return 'The resource is published. Unpublish it first.';
        case 'cli_managed':
            return 'The resource is published by the CLI. An admin has to adopt it before it can be changed here.';
        case 'last_owner':
            return 'A group needs at least one owner. Make someone else an owner first.';
        case 'own_admin':
            return "You can't remove your own admin access. Ask another admin.";
        case 'already_member':
            return 'This person is already a member of the group.';
        case 'invite_used':
            return 'The invite has already been used.';
        case 'invite_expired':
            return 'The invite has expired. Ask for a new one.';
        case 'group_archived':
            return "The group is archived, so it can't be changed.";
        case 'invalid_id':
            return `The ID is not valid: ${info.reason}`;
        case 'validation_failed':
            return `The request is not valid: ${info.issues.map((i) => `${i.path}: ${i.message}`).join('; ')}`;
        case 'unsupported_kind':
            return `Uploading a ${info.kind} is not supported yet.`;
        case 'revision_not_open':
            return "The revision has been submitted, so it can't be changed. Create a new one.";
        case 'proposal_not_open':
            return "The proposal has already been sent, so its files can't change any more.";
        case 'proposal_decided':
            return 'The proposal is not waiting for a decision any more.';
        case 'job_in_progress':
            return `The resource is being processed by the job ${info.jobId}. Wait until it is done.`;
        case 'no_files':
            return 'The revision has no files.';
        case 'upload_missing':
            return `These files were not uploaded, or not with the announced size: ${info.paths.join(', ')}`;
        case 'invalid_path':
            return `The file path ${JSON.stringify(info.path)} is not valid: ${info.reason}`;
        case 'limit_exceeded':
            return `The limit "${info.limit}" was exceeded. It is ${LIMITS[info.limit]}${info.limit.endsWith('_size') ? ' bytes' : ''}.`;
        case 'url_not_allowed':
            return `The URL can't be imported: ${info.reason}`;
        case 'download_failed':
            return `The URL could not be downloaded: ${info.reason}`;
        case 'archive_invalid':
            return `The zip file can't be used: ${info.reason}`;
        case 'uploads_unavailable':
            return 'Upload URLs are not set up here. Upload the files through the API.';
        case 'source_purged':
            return 'An admin has removed the files of this version.';
        case 'unchanged':
            return 'The API already has exactly this content.';
        case 'not_publishable':
            return "Only revisions whose import succeeded can be used. If it's an old one, create a new revision from its version.";
        case 'not_published':
            return 'The resource is not published.';
        case 'not_deleted':
            return 'The resource is not deleted.';
        case 'not_cli_managed':
            return 'The resource is already managed here.';
        case 'publisher_managed':
            return "The resource is managed by the publisher, so the CLI can't publish it.";
        case 'approval_decided':
            return 'The request has already been approved, rejected or withdrawn.';
        case 'not_approved':
            return 'Only an approval that still counts can be revoked.';
        case 'unknown_destination':
            return `This publisher does not publish to ${info.url}.`;
        case 'publishing_unavailable':
            return `Publishing to the ${TARGET_NAMES[info.target]} is not set up here.`;
        case 'private_target_required':
            return 'Everything in the Free Use Bible API is in the private API too. Only an admin can make an exception.';
        case 'private_only':
            return "This is not possible for something that is only for the private API, or whose move to the Free Use Bible API isn't approved yet. People outside of its group could read it.";
        case 'live_revision_unknown':
            return "The CLI has published what is there now, so it isn't known which revision that is. Publish one first.";
        case 'author_links':
            return `The author can't be in the ${TARGET_NAMES[info.target]} yet. ${info.problems.join(' ')}`;
        case 'author_credited':
            return `Texts of other authors in the ${TARGET_NAMES[info.target]} credit this one${info.texts.length > 0 ? ` (${info.texts.join(', ')})` : ''}. Ask their groups to change that first, or ask an admin.`;
        case 'destination_busy':
            return 'The lists of available resources are being rebuilt. Try again in a minute.';
        case 'destination_not_synced':
            return `The bucket of the ${TARGET_NAMES[info.target]} already has an API that the publisher doesn't know, so its lists would lose everything in it. Run the CLI's sync with the publisher in its config first.`;
        case 'update_in_progress':
            return 'An update is being imported or published right now. Try again in a few minutes.';
        case 'rate_limited':
            return 'Too many requests. Try again in a minute.';
        case 'internal':
            return 'Something went wrong.';
        case 'auth_unavailable':
            return 'Sign-in could not be checked. Try again soon.';
        default:
            return info satisfies never;
    }
}

/** The HTTP status of each error. */
export const HTTP_STATUS = {
    bad_request: 400,
    unauthenticated: 401,
    token_invalid: 401,
    token_expired: 401,
    token_revoked: 401,
    forbidden: 403,
    insufficient_scope: 403,
    session_required: 403,
    invite_email_mismatch: 403,
    not_found: 404,
    id_taken: 409,
    slug_taken: 409,
    id_locked: 409,
    still_published: 409,
    cli_managed: 409,
    last_owner: 409,
    own_admin: 409,
    already_member: 409,
    invite_used: 409,
    group_archived: 409,
    revision_not_open: 409,
    proposal_not_open: 409,
    proposal_decided: 409,
    job_in_progress: 409,
    upload_missing: 409,
    unchanged: 409,
    destination_not_synced: 409,
    not_publishable: 409,
    not_published: 409,
    not_deleted: 409,
    not_cli_managed: 409,
    publisher_managed: 409,
    approval_decided: 409,
    not_approved: 409,
    invite_expired: 410,
    source_purged: 410,
    limit_exceeded: 413,
    unsupported_kind: 422,
    no_files: 422,
    invalid_path: 422,
    url_not_allowed: 422,
    download_failed: 422,
    archive_invalid: 422,
    invalid_id: 422,
    validation_failed: 422,
    unknown_destination: 422,
    private_target_required: 422,
    private_only: 409,
    live_revision_unknown: 409,
    author_links: 409,
    author_credited: 409,
    update_in_progress: 409,
    rate_limited: 429,
    internal: 500,
    uploads_unavailable: 503,
    publishing_unavailable: 503,
    destination_busy: 503,
    auth_unavailable: 503,
} as const satisfies Record<ErrorCode, number>;
