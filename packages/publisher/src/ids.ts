import { z } from '@hono/zod-openapi';

// Branded IDs, so that one kind of ID can't be passed where another is expected.

export const UserIdSchema = z.uuid().brand<'UserId'>();
export type UserId = z.infer<typeof UserIdSchema>;

export const GroupIdSchema = z.uuid().brand<'GroupId'>();
export type GroupId = z.infer<typeof GroupIdSchema>;

export const InviteIdSchema = z.uuid().brand<'InviteId'>();
export type InviteId = z.infer<typeof InviteIdSchema>;

export const TokenIdSchema = z.uuid().brand<'TokenId'>();
export type TokenId = z.infer<typeof TokenIdSchema>;

export const RevisionIdSchema = z.uuid().brand<'RevisionId'>();
export type RevisionId = z.infer<typeof RevisionIdSchema>;

export const JobIdSchema = z.uuid().brand<'JobId'>();
export type JobId = z.infer<typeof JobIdSchema>;

export const ApprovalIdSchema = z.uuid().brand<'ApprovalId'>();
export type ApprovalId = z.infer<typeof ApprovalIdSchema>;

export const ProposalIdSchema = z.uuid().brand<'ProposalId'>();
export type ProposalId = z.infer<typeof ProposalIdSchema>;

/** The public API ID of a resource, such as `eng_kjv`. Only `parseResourceId()` makes new ones. */
export const ResourceIdSchema = z.string().min(1).max(64).brand<'ResourceId'>();
export type ResourceId = z.infer<typeof ResourceIdSchema>;

/** A lowercase hex SHA-256 hash that the server computed. */
export const Sha256Schema = z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .brand<'Sha256'>();
export type Sha256 = z.infer<typeof Sha256Schema>;
