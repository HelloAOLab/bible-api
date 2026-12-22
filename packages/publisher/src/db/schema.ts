import { sql } from 'drizzle-orm';
import {
    bigserial,
    boolean,
    check,
    index,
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
} from 'drizzle-orm/pg-core';
import { authUsers } from 'drizzle-orm/supabase';
import type {
    GroupId,
    InviteId,
    ResourceId,
    RevisionId,
    Sha256,
    TokenId,
    UserId,
} from '../ids.js';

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
]);
export const resourceOrigin = pgEnum('resource_origin', ['publisher', 'cli']);
export const resourceStatus = pgEnum('resource_status', [
    'draft',
    'published',
    'unpublished',
    'deleted',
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
        // References revisions(id) from phase 2 on.
        liveRevisionId: uuid('live_revision_id').$type<RevisionId>(),
        approvedBy: uuid('approved_by')
            .$type<UserId>()
            .references(() => profiles.userId),
        approvedAt: timestamp('approved_at', { withTimezone: true }),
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

export type GroupRole = (typeof groupRole.enumValues)[number];
export type ResourceKind = (typeof resourceKind.enumValues)[number];
export type ResourceOrigin = (typeof resourceOrigin.enumValues)[number];
export type ResourceStatus = (typeof resourceStatus.enumValues)[number];
export type AuditVia = (typeof auditVia.enumValues)[number];
export type Scope = (typeof tokenScope.enumValues)[number];
