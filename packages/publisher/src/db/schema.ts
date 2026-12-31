import { sql } from 'drizzle-orm';
import {
    bigint,
    bigserial,
    boolean,
    check,
    foreignKey,
    index,
    integer,
    json,
    jsonb,
    pgEnum,
    pgPolicy,
    pgRole,
    pgTable,
    primaryKey,
    text,
    timestamp,
    uniqueIndex,
    uuid,
    type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { authUsers } from 'drizzle-orm/supabase';
import type { AuthorIndex } from '../author-index.js';
import type {
    ApprovalId,
    GroupId,
    InviteId,
    JobId,
    ProposalId,
    ResourceId,
    RevisionId,
    Sha256,
    TokenId,
    UserId,
} from '../ids.js';
import type { ParsedBook, Report, ReportReader } from '../imports/report.js';
import { PUBLISH_TARGETS } from '../targets.js';
import {
    REVIEW_REASONS,
    UPDATE_MODES,
    UPSTREAM_PROVIDERS,
    type UpstreamContents,
    type UpstreamDetails,
} from '../upstreams/types.js';

/**
 * The control plane's tables. Run `pnpm db:generate` after changing them.
 *
 * Row-level security is on for every table, and only the Worker's own role has a policy. So Supabase's Data API,
 * which uses the `anon` and `authenticated` roles, exposes nothing. Who can do what is decided in policy.ts.
 */

/** The role that the Worker connects as. Created by migration 0000. */
export const publisherApp = pgRole('publisher_app').existing();

const appOnly = () =>
    pgPolicy('publisher_app_all', {
        for: 'all',
        to: publisherApp,
        using: sql`true`,
        withCheck: sql`true`,
    });

const createdAt = () =>
    timestamp('created_at', { withTimezone: true }).notNull().defaultNow();

export const groupRole = pgEnum('group_role', ['owner', 'editor']);
export const resourceKind = pgEnum('resource_kind', [
    'translation',
    'commentary',
    'dataset',
    'author',
]);
export const resourceOrigin = pgEnum('resource_origin', ['publisher', 'cli']);
export const resourceStatus = pgEnum('resource_status', [
    'draft',
    'published',
    'unpublished',
    'deleted',
]);
/** The APIs that a resource can be in. See targets.ts. */
export const publishTarget = pgEnum('publish_target', PUBLISH_TARGETS);
export const sourcesVisibility = pgEnum('sources_visibility', [
    'group',
    'public',
]);
export const sourceFormat = pgEnum('source_format', [
    'usfm',
    'usx',
    'codex',
    'mixed',
    'csv',
    'tyndale',
    'sword',
    'dataset',
]);
export const revisionState = pgEnum('revision_state', [
    'open',
    'queued',
    'processing',
    'ready',
    'failed',
    'published',
    'superseded',
    'purged',
]);
export const importState = pgEnum('import_state', [
    'pending',
    'ready',
    'failed',
]);
export const jobType = pgEnum('job_type', [
    'import',
    'publish',
    'unpublish',
    'delete',
    /** Publishes the live revision to more targets, or takes it out of some. */
    'retarget',
    /** Publishes an author again, because something changed that comes from other authors. */
    'refresh',
]);
export const approvalState = pgEnum('approval_state', [
    'pending',
    'approved',
    'rejected',
    /** Someone asked to publish another revision instead, or the resource was renamed or deleted. */
    'withdrawn',
    /** An admin took an approval back. */
    'revoked',
]);
export const proposalState = pgEnum('proposal_state', [
    /** Files are still being uploaded. Only the person who made it can see it. */
    'open',
    'submitted',
    'accepted',
    'rejected',
    'withdrawn',
    /** Nobody has decided on it before its uploads were deleted. */
    'expired',
]);
export const jobState = pgEnum('job_state', [
    'queued',
    'running',
    'succeeded',
    'failed',
]);
/** Where translations are downloaded from. See design decision 16. */
export const upstreamProvider = pgEnum('upstream_provider', UPSTREAM_PROVIDERS);
export const updateMode = pgEnum('update_mode', UPDATE_MODES);
export const reviewReason = pgEnum('review_reason', REVIEW_REASONS);
export const upstreamState = pgEnum('upstream_state', [
    /** Nothing is going on. */
    'idle',
    /** An update was downloaded, and is being imported. */
    'importing',
    /** An update is ready, and someone has to look at it. */
    'waiting',
    'publishing',
    'failed',
]);
export const auditVia = pgEnum('audit_via', ['web', 'api', 'mcp', 'system']);
export const tokenScope = pgEnum('token_scope', [
    'read',
    'write',
    'publish',
    'members',
    'admin',
]);

export const profiles = pgTable(
    'profiles',
    {
        userId: uuid('user_id')
            .$type<UserId>()
            .primaryKey()
            .references(() => authUsers.id),
        displayName: text('display_name'),
        isAdmin: boolean('is_admin').notNull().default(false),
        createdAt: createdAt(),
    },
    () => [appOnly()]
);

export const groups = pgTable(
    'groups',
    {
        id: uuid('id').$type<GroupId>().primaryKey().defaultRandom(),
        slug: text('slug').notNull().unique(),
        name: text('name').notNull(),
        description: text('description').notNull().default(''),
        /** Whether an admin has to approve the first publish of each new resource. */
        requiresApproval: boolean('requires_approval').notNull().default(true),
        createdBy: uuid('created_by')
            .$type<UserId>()
            .notNull()
            .references(() => profiles.userId),
        createdAt: createdAt(),
        archivedAt: timestamp('archived_at', { withTimezone: true }),
    },
    () => [appOnly()]
);

export const groupMembers = pgTable(
    'group_members',
    {
        groupId: uuid('group_id')
            .$type<GroupId>()
            .notNull()
            .references(() => groups.id),
        userId: uuid('user_id')
            .$type<UserId>()
            .notNull()
            .references(() => profiles.userId),
        role: groupRole('role').notNull(),
        addedBy: uuid('added_by')
            .$type<UserId>()
            .notNull()
            .references(() => profiles.userId),
        createdAt: createdAt(),
    },
    (t) => [
        primaryKey({ columns: [t.groupId, t.userId] }),
        index('group_members_user_id_idx').on(t.userId),
        appOnly(),
    ]
);

export const groupInvites = pgTable(
    'group_invites',
    {
        id: uuid('id').$type<InviteId>().primaryKey().defaultRandom(),
        groupId: uuid('group_id')
            .$type<GroupId>()
            .notNull()
            .references(() => groups.id),
        /** Always lowercase. */
        email: text('email').notNull(),
        role: groupRole('role').notNull(),
        tokenHash: text('token_hash').$type<Sha256>().notNull().unique(),
        invitedBy: uuid('invited_by')
            .$type<UserId>()
            .notNull()
            .references(() => profiles.userId),
        createdAt: createdAt(),
        expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
        acceptedBy: uuid('accepted_by')
            .$type<UserId>()
            .references(() => profiles.userId),
        acceptedAt: timestamp('accepted_at', { withTimezone: true }),
    },
    (t) => [
        // One open invite per person and group. Inviting someone again replaces it.
        uniqueIndex('group_invites_open_idx')
            .on(t.groupId, t.email)
            .where(sql`${t.acceptedAt} is null`),
        check(
            'group_invites_email_lowercase',
            sql`${t.email} = lower(${t.email})`
        ),
        appOnly(),
    ]
);

export const resources = pgTable(
    'resources',
    {
        kind: resourceKind('kind').notNull(),
        id: text('id').$type<ResourceId>().notNull(),
        groupId: uuid('group_id')
            .$type<GroupId>()
            .notNull()
            .references(() => groups.id),
        origin: resourceOrigin('origin').notNull().default('publisher'),
        status: resourceStatus('status').notNull().default('draft'),
        /** Who can download the sources: the group, or everyone. */
        sourcesVisibility: sourcesVisibility('sources_visibility')
            .notNull()
            .default('group'),
        /** The latest revision that was published. If that failed for a target, an earlier one can still be there. */
        liveRevisionId: uuid('live_revision_id')
            .$type<RevisionId>()
            .references((): AnyPgColumn => revisions.id),
        /** The APIs that it should be in. */
        targets: publishTarget('targets').array().notNull(),
        /** The APIs that it is in. */
        liveTargets: publishTarget('live_targets')
            .array()
            .notNull()
            .default([]),
        /** The APIs that it can be published to without an admin's approval. */
        approvedTargets: publishTarget('approved_targets')
            .array()
            .notNull()
            .default([]),
        approvedBy: uuid('approved_by')
            .$type<UserId>()
            .references(() => profiles.userId),
        /**
         * When it was approved, or first published. From then on the ID is locked, and publishing needs no approval.
         * Null again if the approval is revoked.
         */
        approvedAt: timestamp('approved_at', { withTimezone: true }),
        deletedAt: timestamp('deleted_at', { withTimezone: true }),
        createdBy: uuid('created_by')
            .$type<UserId>()
            .notNull()
            .references(() => profiles.userId),
        createdAt: createdAt(),
        updatedAt: timestamp('updated_at', { withTimezone: true })
            .notNull()
            .defaultNow(),
    },
    (t) => [
        primaryKey({ columns: [t.kind, t.id] }),
        index('resources_group_id_idx').on(t.groupId),
        check(
            'resources_live_targets_check',
            sql`(${t.status} = 'published') = (cardinality(${t.liveTargets}) > 0)`
        ),
        check('resources_targets_check', sql`cardinality(${t.targets}) > 0`),
        appOnly(),
    ]
);

/** The columns that say which resource a row belongs to. They follow along when a draft is renamed. */
const resourceColumns = () => ({
    kind: resourceKind('kind').notNull(),
    resourceId: text('resource_id').$type<ResourceId>().notNull(),
});

export const revisions = pgTable(
    'revisions',
    {
        id: uuid('id').$type<RevisionId>().primaryKey().defaultRandom(),
        ...resourceColumns(),
        /** 1, 2, 3 and so on for each resource. The source version that it's submitted as has the same number. */
        number: integer('number').notNull(),
        /** The source version whose files it started with. */
        fromVersion: integer('from_version'),
        message: text('message').notNull().default(''),
        state: revisionState('state').notNull().default('open'),
        /** The sha256 that the resource has when this revision is published. Known once it's ready. */
        contentSha256: text('content_sha256').$type<Sha256>(),
        /** Whether publishing it would change nothing. */
        unchanged: boolean('unchanged').notNull().default(false),
        report: jsonb('report').$type<Report>(),
        /** Where the parsed books are in the staging bucket. */
        parsedBooks: jsonb('parsed_books').$type<ParsedBook[]>(),
        /** Where the parsed profiles of a commentary are, if it has some. For a dataset, the index of everything it has. */
        parsedProfiles: text('parsed_profiles'),
        /** What the files of other authors need to know. Only for authors. */
        authorIndex: jsonb('author_index').$type<AuthorIndex>(),
        createdBy: uuid('created_by')
            .$type<UserId>()
            .notNull()
            .references(() => profiles.userId),
        createdAt: createdAt(),
        submittedAt: timestamp('submitted_at', { withTimezone: true }),
        finishedAt: timestamp('finished_at', { withTimezone: true }),
    },
    (t) => [
        foreignKey({
            columns: [t.kind, t.resourceId],
            foreignColumns: [resources.kind, resources.id],
        }).onUpdate('cascade'),
        uniqueIndex('revisions_number_idx').on(t.kind, t.resourceId, t.number),
        appOnly(),
    ]
);

/**
 * The files of revisions that haven't been stored as a source version yet.
 * Each one is either an upload in the staging bucket, or a blob of the version that the revision started from.
 */
export const revisionFiles = pgTable(
    'revision_files',
    {
        revisionId: uuid('revision_id')
            .$type<RevisionId>()
            .notNull()
            .references(() => revisions.id, { onDelete: 'cascade' }),
        path: text('path').notNull(),
        uploadKey: text('upload_key'),
        sha256: text('sha256')
            .$type<Sha256>()
            .references(() => sourceBlobs.sha256),
        size: bigint('size', { mode: 'number' }).notNull(),
    },
    (t) => [
        primaryKey({ columns: [t.revisionId, t.path] }),
        index('revision_files_sha256_idx').on(t.sha256),
        check(
            'revision_files_one_source',
            sql`num_nonnulls(${t.uploadKey}, ${t.sha256}) = 1`
        ),
        appOnly(),
    ]
);

/** Every bundle of sources that was ever submitted. See design decision 14. */
export const sourceVersions = pgTable(
    'source_versions',
    {
        ...resourceColumns(),
        number: integer('number').notNull(),
        // No foreign keys to revisions and people, so that the repository can be restored from its export alone.
        revisionId: uuid('revision_id').$type<RevisionId>().notNull().unique(),
        createdBy: uuid('created_by').$type<UserId>().notNull(),
        fromVersion: integer('from_version'),
        message: text('message').notNull(),
        importState: importState('import_state').notNull().default('pending'),
        sourceFormat: sourceFormat('source_format'),
        /** The version of the code that parsed it. */
        processorVersion: text('processor_version'),
        contentSha256: text('content_sha256').$type<Sha256>(),
        fileCount: integer('file_count').notNull(),
        totalBytes: bigint('total_bytes', { mode: 'number' }).notNull(),
        createdAt: createdAt(),
        purgedAt: timestamp('purged_at', { withTimezone: true }),
        purgedBy: uuid('purged_by').$type<UserId>(),
        purgeReason: text('purge_reason'),
    },
    (t) => [
        primaryKey({ columns: [t.kind, t.resourceId, t.number] }),
        foreignKey({
            columns: [t.kind, t.resourceId],
            foreignColumns: [resources.kind, resources.id],
        }).onUpdate('cascade'),
        appOnly(),
    ]
);

export const sourceVersionFiles = pgTable(
    'source_version_files',
    {
        ...resourceColumns(),
        number: integer('number').notNull(),
        path: text('path').notNull(),
        sha256: text('sha256')
            .$type<Sha256>()
            .notNull()
            .references(() => sourceBlobs.sha256),
        size: bigint('size', { mode: 'number' }).notNull(),
    },
    (t) => [
        primaryKey({ columns: [t.kind, t.resourceId, t.number, t.path] }),
        foreignKey({
            columns: [t.kind, t.resourceId, t.number],
            foreignColumns: [
                sourceVersions.kind,
                sourceVersions.resourceId,
                sourceVersions.number,
            ],
        }).onUpdate('cascade'),
        index('source_version_files_sha256_idx').on(t.sha256),
        appOnly(),
    ]
);

/** The file contents in the sources bucket. Only sources/repository.ts writes to this table and to that bucket. */
export const sourceBlobs = pgTable(
    'source_blobs',
    {
        sha256: text('sha256').$type<Sha256>().primaryKey(),
        size: bigint('size', { mode: 'number' }).notNull(),
        firstSeenAt: timestamp('first_seen_at', { withTimezone: true })
            .notNull()
            .defaultNow(),
        lastClaimedAt: timestamp('last_claimed_at', { withTimezone: true })
            .notNull()
            .defaultNow(),
        /** When the contents were in the bucket for certain. Null while they are being uploaded. */
        storedAt: timestamp('stored_at', { withTimezone: true }),
        /** Set while the garbage collector deletes the contents. */
        deletingAt: timestamp('deleting_at', { withTimezone: true }),
    },
    () => [appOnly()]
);

export const jobs = pgTable(
    'jobs',
    {
        /** Also the ID of the workflow instance. */
        id: uuid('id').$type<JobId>().primaryKey().defaultRandom(),
        type: jobType('type').notNull(),
        ...resourceColumns(),
        /** Null when a resource is unpublished that only the CLI has published. */
        revisionId: uuid('revision_id')
            .$type<RevisionId>()
            .references(() => revisions.id),
        /** The APIs that the files are uploaded to. */
        publishTo: publishTarget('publish_to').array().notNull().default([]),
        /** The APIs that it's taken out of. */
        removeFrom: publishTarget('remove_from').array().notNull().default([]),
        /** The ones of both that failed. The others are done, even if the job failed. */
        failedTargets: publishTarget('failed_targets')
            .array()
            .notNull()
            .default([]),
        state: jobState('state').notNull().default('queued'),
        stepsDone: integer('steps_done').notNull().default(0),
        stepsTotal: integer('steps_total'),
        error: text('error'),
        createdBy: uuid('created_by')
            .$type<UserId>()
            .notNull()
            .references(() => profiles.userId),
        createdAt: createdAt(),
        finishedAt: timestamp('finished_at', { withTimezone: true }),
    },
    (t) => [
        foreignKey({
            columns: [t.kind, t.resourceId],
            foreignColumns: [resources.kind, resources.id],
        }).onUpdate('cascade'),
        uniqueIndex('jobs_active_idx')
            .on(t.kind, t.resourceId)
            .where(sql`${t.state} in ('queued', 'running')`),
        appOnly(),
    ]
);

/** Requests to publish a new resource of a group with `requires_approval`. See design decision 9. */
export const approvals = pgTable(
    'approvals',
    {
        id: uuid('id').$type<ApprovalId>().primaryKey().defaultRandom(),
        ...resourceColumns(),
        revisionId: uuid('revision_id')
            .$type<RevisionId>()
            .notNull()
            .references(() => revisions.id),
        /** The APIs that it's for. */
        targets: publishTarget('targets').array().notNull(),
        state: approvalState('state').notNull().default('pending'),
        requestedBy: uuid('requested_by')
            .$type<UserId>()
            .notNull()
            .references(() => profiles.userId),
        requestedAt: timestamp('requested_at', { withTimezone: true })
            .notNull()
            .defaultNow(),
        decidedBy: uuid('decided_by')
            .$type<UserId>()
            .references(() => profiles.userId),
        decidedAt: timestamp('decided_at', { withTimezone: true }),
        /** Why it was rejected or revoked. */
        reason: text('reason'),
    },
    (t) => [
        foreignKey({
            columns: [t.kind, t.resourceId],
            foreignColumns: [resources.kind, resources.id],
        }).onUpdate('cascade'),
        uniqueIndex('approvals_pending_idx')
            .on(t.kind, t.resourceId)
            .where(sql`${t.state} = 'pending'`),
        appOnly(),
    ]
);

/** What a proposal contains. It stays when the files are gone. */
export interface ProposalSummary {
    readers: ReportReader[];
    size: number;
}

/** Audio that somebody offers for a resource, who doesn't have to be in its group. See design decision 18. */
export const proposals = pgTable(
    'proposals',
    {
        id: uuid('id').$type<ProposalId>().primaryKey().defaultRandom(),
        ...resourceColumns(),
        state: proposalState('state').notNull().default('open'),
        /** Who has recorded it, and that it can be shared. */
        message: text('message').notNull(),
        /** Known once it's submitted. */
        summary: jsonb('summary').$type<ProposalSummary>(),
        createdBy: uuid('created_by')
            .$type<UserId>()
            .notNull()
            .references(() => profiles.userId),
        createdAt: createdAt(),
        submittedAt: timestamp('submitted_at', { withTimezone: true }),
        decidedBy: uuid('decided_by')
            .$type<UserId>()
            .references(() => profiles.userId),
        decidedAt: timestamp('decided_at', { withTimezone: true }),
        /** Why it was rejected. */
        reason: text('reason'),
        /** The revision that was made when it was accepted. */
        revisionId: uuid('revision_id')
            .$type<RevisionId>()
            .unique()
            .references(() => revisions.id),
    },
    (t) => [
        foreignKey({
            columns: [t.kind, t.resourceId],
            foreignColumns: [resources.kind, resources.id],
        }).onUpdate('cascade'),
        index('proposals_resource_idx').on(t.kind, t.resourceId),
        index('proposals_created_by_idx').on(t.createdBy),
        check(
            'proposals_accepted_check',
            sql`(${t.state} = 'accepted') = (${t.revisionId} is not null)`
        ),
        appOnly(),
    ]
);

/** The uploads of proposals that nobody has decided on yet. */
export const proposalFiles = pgTable(
    'proposal_files',
    {
        proposalId: uuid('proposal_id')
            .$type<ProposalId>()
            .notNull()
            .references(() => proposals.id, { onDelete: 'cascade' }),
        path: text('path').notNull(),
        uploadKey: text('upload_key').notNull(),
        size: bigint('size', { mode: 'number' }).notNull(),
    },
    (t) => [primaryKey({ columns: [t.proposalId, t.path] }), appOnly()]
);

// What is in the bucket that the API is served from. See design decisions 5 and 7.
// `destination` is the bucket's URL, the same as in the CLI's sync config.

export const destinations = pgTable(
    'destinations',
    {
        url: text('url').primaryKey(),
        /** How often something changed that the merged files depend on. */
        requested: bigint('requested', { mode: 'number' }).notNull().default(0),
        /** The change that the merged files in the bucket are up to date with. */
        built: bigint('built', { mode: 'number' }).notNull().default(0),
        /** The merged files with empty lists. They replace a file once nothing is listed in it any more. */
        emptyFiles: json('empty_files')
            .$type<Record<string, unknown>>()
            .notNull()
            .default({}),
        leaseHolder: uuid('lease_holder'),
        leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
        builtAt: timestamp('built_at', { withTimezone: true }),
    },
    () => [appOnly()]
);

/** The resources in each destination, whether the publisher or the CLI has put them there. */
export const publications = pgTable(
    'publications',
    {
        destination: text('destination')
            .notNull()
            .references(() => destinations.url),
        ...resourceColumns(),
        /** Null if the CLI published it. */
        revisionId: uuid('revision_id')
            .$type<RevisionId>()
            .references(() => revisions.id),
        sha256: text('sha256').notNull(),
        generatorVersion: text('generator_version').notNull(),
        /** The hash of what its files say because of other authors (see author-links.ts). Only for authors. */
        linksSha256: text('links_sha256'),
        /** The base64 SHA-256 of each file by path, or null if it isn't known. */
        files: json('files').$type<Record<string, string | null>>().notNull(),
        /**
         * What the resource adds to each merged file. `json` keeps the order of the keys, `jsonb` doesn't,
         * and the files have to be the same as the CLI's.
         */
        merged: json('merged').$type<Record<string, unknown>>().notNull(),
        /** The job that is overwriting the files right now, or that failed while it did. */
        changingJobId: uuid('changing_job_id').$type<JobId>(),
        publishedAt: timestamp('published_at', { withTimezone: true })
            .notNull()
            .defaultNow(),
    },
    (t) => [
        primaryKey({ columns: [t.destination, t.kind, t.resourceId] }),
        foreignKey({
            columns: [t.kind, t.resourceId],
            foreignColumns: [resources.kind, resources.id],
        }).onUpdate('cascade'),
        appOnly(),
    ]
);

/** Files that have to be deleted, once the merged files don't lead to them any more. */
export const pendingDeletes = pgTable(
    'pending_deletes',
    {
        destination: text('destination')
            .notNull()
            .references(() => destinations.url),
        path: text('path').notNull(),
        ...resourceColumns(),
        /** The value of `destinations.requested` that the merged files have to be up to date with first. */
        request: bigint('request', { mode: 'number' }).notNull(),
    },
    (t) => [
        primaryKey({ columns: [t.destination, t.path] }),
        index('pending_deletes_resource_idx').on(t.kind, t.resourceId),
        appOnly(),
    ]
);

export const apiTokens = pgTable(
    'api_tokens',
    {
        id: uuid('id').$type<TokenId>().primaryKey().defaultRandom(),
        userId: uuid('user_id')
            .$type<UserId>()
            .notNull()
            .references(() => profiles.userId),
        name: text('name').notNull(),
        /** The start of the token, so that people can tell which one it is. */
        prefix: text('prefix').notNull(),
        tokenHash: text('token_hash').$type<Sha256>().notNull().unique(),
        scopes: tokenScope('scopes').array().notNull(),
        /** The groups that the token is limited to. Null means that it isn't limited. */
        groupIds: uuid('group_ids').array().$type<GroupId[]>(),
        createdAt: createdAt(),
        expiresAt: timestamp('expires_at', { withTimezone: true }),
        lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
        revokedAt: timestamp('revoked_at', { withTimezone: true }),
    },
    (t) => [index('api_tokens_user_id_idx').on(t.userId), appOnly()]
);

/** The Worker's role can only read and append to this table (see migration 0002). */
export const auditLog = pgTable(
    'audit_log',
    {
        id: bigserial('id', { mode: 'number' }).primaryKey(),
        at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
        // IDs without foreign keys, so that the log never stops anything else from being deleted.
        actorUserId: uuid('actor_user_id').$type<UserId>(),
        via: auditVia('via').notNull(),
        tokenId: uuid('token_id').$type<TokenId>(),
        /** The name of the token or MCP client. Both can be gone, or have another name, later. */
        clientName: text('client_name'),
        action: text('action').notNull(),
        groupId: uuid('group_id').$type<GroupId>(),
        target: text('target').notNull(),
        details: jsonb('details').$type<Record<string, unknown>>().notNull(),
    },
    (t) => [
        index('audit_log_group_id_idx').on(t.groupId, t.id),
        index('audit_log_target_idx').on(t.target, t.id),
        appOnly(),
    ]
);

// The websites that translations come from, and what they have. See design decision 16.

export const upstreamProviders = pgTable(
    'upstream_providers',
    {
        provider: upstreamProvider('provider').primaryKey(),
        /** When its list of translations was downloaded. */
        refreshedAt: timestamp('refreshed_at', { withTimezone: true }),
        /** Why that failed the last time. */
        error: text('error'),
        /** The group that gets drafts of translations that are new there. Null if nobody wants them. */
        newGroupId: uuid('new_group_id')
            .$type<GroupId>()
            .references(() => groups.id),
        /** Who chose that. The drafts are created on their behalf. */
        newUserId: uuid('new_user_id')
            .$type<UserId>()
            .references(() => profiles.userId),
        /** What was there before this isn't new. */
        newSince: timestamp('new_since', { withTimezone: true }),
    },
    () => [appOnly()]
);

export const upstreamTranslations = pgTable(
    'upstream_translations',
    {
        provider: upstreamProvider('provider').notNull(),
        /** The ID that the provider uses. */
        sourceId: text('source_id').notNull(),
        /** The ID that it has in the API. */
        translationId: text('translation_id').notNull(),
        name: text('name').notNull(),
        language: text('language').notNull(),
        website: text('website').notNull(),
        /** Changes whenever it might have a new version. */
        fingerprint: text('fingerprint').notNull(),
        details: jsonb('details').$type<UpstreamDetails>().notNull(),
        firstSeenAt: timestamp('first_seen_at', { withTimezone: true })
            .notNull()
            .defaultNow(),
        /** When it had disappeared from the provider's list. */
        goneAt: timestamp('gone_at', { withTimezone: true }),
    },
    (t) => [
        primaryKey({ columns: [t.provider, t.sourceId] }),
        index('upstream_translations_translation_id_idx').on(t.translationId),
        appOnly(),
    ]
);

/** The resources that are kept up to date with a provider. */
export const resourceUpstreams = pgTable(
    'resource_upstreams',
    {
        ...resourceColumns(),
        provider: upstreamProvider('provider').notNull(),
        sourceId: text('source_id').notNull(),
        mode: updateMode('mode').notNull(),
        /** Updates are made on their behalf, so they stop once this person can't change the resource any more. */
        userId: uuid('user_id')
            .$type<UserId>()
            .notNull()
            .references(() => profiles.userId),
        state: upstreamState('state').notNull().default('idle'),
        /** What went wrong. */
        error: text('error'),
        /** The fingerprint of the version that was downloaded last. Null if it has to be downloaded again. */
        seenFingerprint: text('seen_fingerprint'),
        /** What the provider had when the resource was last up to date with it. Everything else was changed here. */
        base: jsonb('base').$type<UpstreamContents>(),
        /** The revision that `base` came with. */
        baseRevisionId: uuid('base_revision_id')
            .$type<RevisionId>()
            .references(() => revisions.id),
        /** The same for the update that isn't live yet. */
        pending: jsonb('pending').$type<UpstreamContents>(),
        pendingRevisionId: uuid('pending_revision_id')
            .$type<RevisionId>()
            .references(() => revisions.id),
        /** The revision that was live when the update was made. */
        pendingFrom: uuid('pending_from')
            .$type<RevisionId>()
            .references(() => revisions.id),
        /** Why the update isn't published automatically. */
        reasons: reviewReason('reasons').array().notNull().default([]),
        checkedAt: timestamp('checked_at', { withTimezone: true }),
        createdAt: createdAt(),
    },
    (t) => [
        primaryKey({ columns: [t.kind, t.resourceId] }),
        foreignKey({
            columns: [t.kind, t.resourceId],
            foreignColumns: [resources.kind, resources.id],
        }).onUpdate('cascade'),
        index('resource_upstreams_source_idx').on(t.provider, t.sourceId),
        index('resource_upstreams_state_idx').on(t.state),
        appOnly(),
    ]
);

export type GroupRole = (typeof groupRole.enumValues)[number];
export type ResourceKind = (typeof resourceKind.enumValues)[number];
export type ResourceOrigin = (typeof resourceOrigin.enumValues)[number];
export type ResourceStatus = (typeof resourceStatus.enumValues)[number];
export type AuditVia = (typeof auditVia.enumValues)[number];
export type Scope = (typeof tokenScope.enumValues)[number];
export type SourcesVisibility = (typeof sourcesVisibility.enumValues)[number];
export type SourceFormat = (typeof sourceFormat.enumValues)[number];
export type RevisionState = (typeof revisionState.enumValues)[number];
export type ApprovalState = (typeof approvalState.enumValues)[number];
export type ProposalState = (typeof proposalState.enumValues)[number];
export type JobType = (typeof jobType.enumValues)[number];
export type JobState = (typeof jobState.enumValues)[number];
