import { z } from '@hono/zod-openapi';
import { createSchemaFactory } from 'drizzle-zod';
import {
    apiTokens,
    approvals,
    proposals,
    proposalState,
    approvalState,
    auditLog,
    auditVia,
    groupInvites,
    groupMembers,
    groupRole,
    groups,
    jobs,
    profiles,
    resourceKind,
    resourceOrigin,
    resources,
    resourceStatus,
    revisions,
    publishTarget,
    sourcesVisibility,
    sourceVersions,
    tokenScope,
    reviewReason,
    updateMode,
    upstreamProvider,
    upstreamState,
} from './db/schema.js';
import { HTTP_STATUS, type ErrorCode } from './errors.js';
import {
    ApprovalIdSchema,
    ProposalIdSchema,
    GroupIdSchema,
    InviteIdSchema,
    JobIdSchema,
    ResourceIdSchema,
    RevisionIdSchema,
    Sha256Schema,
    TokenIdSchema,
    UserIdSchema,
} from './ids.js';
import { DatasetEntityTypeSchema } from '@helloao/tools/generation/common-types.js';
import { ReportReaderSchema, ReportSchema } from './imports/report.js';
import {
    groupDescription,
    groupName,
    importUrl,
    inviteEmail,
    proposalMessage,
    reason,
    revisionMessage,
    slug,
    tokenName,
} from './inputs.js';
import { LIMITS, type LimitName } from './limits.js';
import type { ResourceTarget } from './services/publishing.js';

// The bodies of the requests and responses. The columns come from the database schema,
// and only the ones that are picked here are ever returned.

const { createSelectSchema } = createSchemaFactory({ zodInstance: z });

const timestamp = z.iso.datetime();

/** A named schema, or null. The OpenAPI document gets the wrong type for `nullable()` on one of those. */
const orNull = <T extends z.ZodType>(schema: T) => z.union([schema, z.null()]);

export const ErrorSchema = z
    .object({
        error: z.object({
            // The keys of an object literal that has to have every code.
            code: z.enum(Object.keys(HTTP_STATUS) as [ErrorCode]),
            message: z.string(),
            issues: z
                .array(z.object({ path: z.string(), message: z.string() }))
                .optional()
                .openapi({
                    description: 'What is wrong, for validation_failed',
                }),
            requiredScope: z.enum(tokenScope.enumValues).optional(),
            limit: z
                .enum(Object.keys(LIMITS) as [LimitName])
                .optional()
                .openapi({ description: 'For limit_exceeded' }),
            jobId: JobIdSchema.optional().openapi({
                description: 'The running job, for job_in_progress',
            }),
            paths: z.array(z.string()).optional().openapi({
                description: 'The missing files, for upload_missing',
            }),
        }),
    })
    .openapi('Error');

export const ConfigSchema = z
    .object({
        supabaseUrl: z.url(),
        supabasePublishableKey: z.string().openapi({
            description: 'Empty if signing in is not set up',
        }),
        targets: z.array(z.enum(publishTarget.enumValues)).openapi({
            description: 'The APIs that can be published to',
        }),
        mcpUrl: z.url().openapi({
            description: 'What people enter in an MCP client',
        }),
        apiUrl: z.url().openapi({
            description:
                'Where the public API is. Published files are at this address, followed by their path, such as /api/eng_kjv/books.json',
        }),
    })
    .openapi('Config');

export const GroupRoleSchema = z
    .enum(groupRole.enumValues)
    .openapi('GroupRole');
export const ScopeSchema = z.enum(tokenScope.enumValues).openapi('Scope');
export const ResourceKindSchema = z
    .enum(resourceKind.enumValues)
    .openapi('ResourceKind');
export const ResourceStatusSchema = z
    .enum(resourceStatus.enumValues)
    .openapi('ResourceStatus');

export const GroupSchema = createSelectSchema(groups, {
    id: GroupIdSchema,
    createdBy: UserIdSchema,
    createdAt: timestamp,
    archivedAt: timestamp.nullable(),
}).openapi('Group');

export const CreateGroupSchema = z
    .strictObject({
        slug,
        name: groupName,
        description: groupDescription.optional(),
        requiresApproval: z.boolean().optional(),
    })
    .openapi('CreateGroup');

export const UpdateGroupSchema = z
    .strictObject({
        slug: slug.optional(),
        name: groupName.optional(),
        description: groupDescription.optional(),
        requiresApproval: z.boolean().optional().openapi({
            description:
                'Whether an admin has to approve the first publish of each new resource. Admins only',
        }),
        archived: z.boolean().optional().openapi({
            description: "Archived groups can't be changed. Admins only",
        }),
    })
    .openapi('UpdateGroup');

const PersonSchema = createSelectSchema(profiles, {
    userId: UserIdSchema,
})
    .pick({ userId: true, displayName: true })
    .extend({ email: z.string().nullable() });

export const MemberSchema = PersonSchema.extend(
    createSelectSchema(groupMembers, { createdAt: timestamp }).pick({
        role: true,
        createdAt: true,
    }).shape
).openapi('Member');

export const AdminSchema = PersonSchema.openapi('Admin');

export const UpdateMemberSchema = z
    .strictObject({ role: GroupRoleSchema })
    .openapi('UpdateMember');

export const InviteSchema = createSelectSchema(groupInvites, {
    id: InviteIdSchema,
    groupId: GroupIdSchema,
    invitedBy: UserIdSchema,
    createdAt: timestamp,
    expiresAt: timestamp,
    acceptedBy: UserIdSchema.nullable(),
    acceptedAt: timestamp.nullable(),
})
    .omit({ tokenHash: true })
    .openapi('Invite');

export const CreateInviteSchema = z
    .strictObject({ email: inviteEmail, role: GroupRoleSchema })
    .openapi('CreateInvite');

export const CreatedInviteSchema = z
    .object({
        invite: InviteSchema,
        acceptUrl: z.url().openapi({
            description:
                'Where the invite can be accepted. It only works for the person with the invited email address',
        }),
        emailSent: z.boolean().openapi({
            description: 'If false, send them the acceptUrl yourself',
        }),
    })
    .openapi('CreatedInvite');

export const AcceptedInviteSchema = z
    .object({ groupId: GroupIdSchema, role: GroupRoleSchema })
    .openapi('AcceptedInvite');

export const TokenSchema = createSelectSchema(apiTokens, {
    id: TokenIdSchema,
    groupIds: z.array(GroupIdSchema).nullable(),
    createdAt: timestamp,
    expiresAt: timestamp.nullable(),
    lastUsedAt: timestamp.nullable(),
})
    .omit({ userId: true, tokenHash: true, revokedAt: true })
    .openapi('Token');

export const CreateTokenSchema = z
    .strictObject({
        name: tokenName,
        scopes: z.array(ScopeSchema).min(1),
        groupIds: z.array(GroupIdSchema).min(1).max(100).optional().openapi({
            description: 'Limits the token to these groups',
        }),
        expiresAt: timestamp.optional(),
    })
    .openapi('CreateToken');

export const CreatedTokenSchema = z
    .object({
        token: TokenSchema,
        secret: z.string().openapi({
            description: 'The token itself. It is only shown once',
        }),
    })
    .openapi('CreatedToken');

export const ResourceSchema = createSelectSchema(resources, {
    id: ResourceIdSchema,
    groupId: GroupIdSchema,
    liveRevisionId: RevisionIdSchema.nullable(),
    approvedBy: UserIdSchema.nullable(),
    approvedAt: timestamp.nullable(),
    deletedAt: timestamp.nullable(),
    createdBy: UserIdSchema,
    createdAt: timestamp,
    updatedAt: timestamp,
}).openapi('Resource');

const PublishTargetSchema = z.enum(publishTarget.enumValues).openapi({
    description:
        'An API: "free" is the Free Use Bible API, which is open to everyone. "private" also has what can\'t be redistributed',
});
const targets = z
    .array(PublishTargetSchema)
    .min(1)
    .max(publishTarget.enumValues.length)
    .openapi({
        description:
            'The APIs to publish to. Everything in "free" has to be in "private" too, unless an admin makes an exception. Only choose "free" if the license lets everyone use it',
        example: ['free', 'private'],
    });

const newResourceId = z.string().openapi({
    description:
        'The ID in the public API. For translations, an ISO 639-3 language code, an underscore, and 2 to 12 lowercase letters or digits. For others, 2 to 64 lowercase letters, digits and dashes',
    example: 'eng_kjv',
});

export const CreateResourceSchema = z
    .strictObject({
        kind: ResourceKindSchema,
        id: newResourceId,
        groupId: GroupIdSchema,
        targets,
    })
    .openapi('CreateResource');

export const SetTargetsSchema = z
    .strictObject({ targets })
    .openapi('SetTargets');

export const ResourceTargetSchema = z
    .object({
        target: PublishTargetSchema,
        isSelected: z.boolean().openapi({
            description: 'Whether the resource should be there',
        }),
        booksUrl: z.url().openapi({
            description:
                'Where the books.json of the resource is once it is published, or the texts.json of an author',
        }),
        publication: z
            .object({
                revisionId: RevisionIdSchema.nullable().openapi({
                    description: 'Null if the CLI has published it',
                }),
                publishedAt: timestamp,
            })
            .nullable()
            .openapi({ description: 'What is there now' }),
    })
    .openapi('ResourceTarget');

export const UpdateResourceSchema = z
    .strictObject({
        id: newResourceId.optional(),
        sourcesVisibility: z
            .enum(sourcesVisibility.enumValues)
            .optional()
            .openapi({
                description:
                    'Who can download the sources: the group, or everyone',
            }),
    })
    .refine((v) => Object.keys(v).length > 0, 'Say what to change')
    .openapi('UpdateResource');

export const MoveResourceSchema = z
    .strictObject({ groupId: GroupIdSchema })
    .openapi('MoveResource');

export const JobSchema = createSelectSchema(jobs, {
    id: JobIdSchema,
    resourceId: ResourceIdSchema,
    revisionId: RevisionIdSchema.nullable(),
    createdBy: UserIdSchema,
    createdAt: timestamp,
    finishedAt: timestamp.nullable(),
}).openapi('Job');

export const ApprovalStateSchema = z
    .enum(approvalState.enumValues)
    .openapi('ApprovalState');

export const ApprovalSchema = createSelectSchema(approvals, {
    id: ApprovalIdSchema,
    resourceId: ResourceIdSchema,
    revisionId: RevisionIdSchema,
    requestedBy: UserIdSchema,
    requestedAt: timestamp,
    decidedBy: UserIdSchema.nullable(),
    decidedAt: timestamp.nullable(),
}).openapi('Approval');

export const ApprovalRequestSchema = ApprovalSchema.extend({
    number: z.number().int().openapi({
        description: 'The number of the revision',
    }),
    message: z.string().openapi({
        description: 'What changed, according to who made the revision',
    }),
}).openapi('ApprovalRequest');

export const PublishResultSchema = z
    .object({
        job: orNull(JobSchema),
        approval: orNull(ApprovalSchema).openapi({
            description:
                'If an admin has to approve it first. It is published as soon as they do',
        }),
    })
    .openapi('PublishResult');

export const TargetsResultSchema = PublishResultSchema.extend({
    resource: ResourceSchema,
}).openapi('TargetsResult');

export const ApprovedSchema = z
    .object({ approval: ApprovalSchema, job: JobSchema })
    .openapi('Approved');

export const RevokedSchema = z
    .object({
        approval: ApprovalSchema,
        job: orNull(JobSchema).openapi({
            description:
                'Takes the resource out of the API. Null if it is not published',
        }),
    })
    .openapi('Revoked');

export const RevokeApprovalSchema = z
    .strictObject({ reason })
    .openapi('RevokeApproval');

export const RejectApprovalSchema = z
    .strictObject({ reason })
    .openapi('RejectApproval');

export const AdoptResourceSchema = z
    .strictObject({ groupId: GroupIdSchema })
    .openapi('AdoptResource');

const destination = z.string().max(500).openapi({
    description: "The URL of the bucket, as in the CLI's sync config",
    example: 's3://ao-bible-api',
});
export const DestinationQuerySchema = z.object({ destination });

/** Empty for items that were imported before the CLI had hashes. */
const hash = z.string().regex(/^([0-9a-f]{64})?$/);
const merged = z.record(z.string(), z.unknown()).openapi({
    description:
        'What the resource adds to each merged file, such as /api/available_translations.json',
});

export const CliPublicationSchema = z
    .strictObject({
        destination,
        sha256: hash,
        generatorVersion: hash,
        files: z.array(z.string().max(500)).max(100_000).openapi({
            description: 'The paths of all files that the resource has',
        }),
        merged,
    })
    .openapi('CliPublication');

export const ResourceKeySchema = z
    .object({ kind: ResourceKindSchema, id: ResourceIdSchema })
    .openapi('ResourceKey');

export const PublicationSummarySchema = ResourceKeySchema.extend({
    origin: z.enum(resourceOrigin.enumValues),
    sha256: z.string(),
    generatorVersion: z.string(),
}).openapi('PublicationSummary');

export const PublicationSchema = PublicationSummarySchema.extend({
    files: z.array(z.string()),
    merged,
}).openapi('Publication');

export const RevisionSchema = createSelectSchema(revisions, {
    id: RevisionIdSchema,
    resourceId: ResourceIdSchema,
    contentSha256: Sha256Schema.nullable(),
    report: orNull(ReportSchema),
    createdBy: UserIdSchema,
    createdAt: timestamp,
    submittedAt: timestamp.nullable(),
    finishedAt: timestamp.nullable(),
})
    .omit({ parsedBooks: true, parsedProfiles: true, authorIndex: true })
    .openapi('Revision');

/** Revisions in lists don't have their reports, which can be long. */
export const RevisionSummarySchema = RevisionSchema.omit({
    report: true,
}).openapi('RevisionSummary');

const size = z.number().int().min(0);

export const RevisionFileSchema = z
    .object({ path: z.string(), size })
    .openapi('RevisionFile');

export const RevisionDetailsSchema = z
    .object({
        revision: RevisionSchema,
        files: z.array(RevisionFileSchema),
        job: orNull(JobSchema).openapi({
            description: 'The latest job of the revision',
        }),
    })
    .openapi('RevisionDetails');

export const ProposalStateSchema = z
    .enum(proposalState.enumValues)
    .openapi('ProposalState');

export const ProposalSchema = createSelectSchema(proposals, {
    id: ProposalIdSchema,
    resourceId: ResourceIdSchema,
    summary: orNull(
        z.object({ readers: z.array(ReportReaderSchema), size })
    ).openapi({ description: 'What is in it. Known once it is submitted' }),
    createdBy: UserIdSchema,
    createdAt: timestamp,
    submittedAt: timestamp.nullable(),
    decidedBy: UserIdSchema.nullable(),
    decidedAt: timestamp.nullable(),
    revisionId: orNull(RevisionIdSchema).openapi({
        description: 'The revision that was made when it was accepted',
    }),
})
    .extend({
        proposer: z.object({
            displayName: z.string().nullable(),
            email: z.string().nullable(),
        }),
    })
    .openapi('Proposal');

export const ProposalDetailsSchema = z
    .object({
        proposal: ProposalSchema,
        files: z.array(RevisionFileSchema).openapi({
            description: 'They are gone once it was decided',
        }),
        effect: orNull(
            z.object({
                fromVersion: z.number().int(),
                replaces: z.number().int(),
            })
        ).openapi({
            description:
                'For the group, while it waits: which version the files would be added to, and how many of its files they would replace',
        }),
    })
    .openapi('ProposalDetails');

export const CreateProposalSchema = z
    .strictObject({
        message: proposalMessage.openapi({
            description:
                'Who has recorded it, and that they allow everybody to use and share it',
        }),
    })
    .openapi('CreateProposal');

export const RejectProposalSchema = z
    .strictObject({ reason })
    .openapi('RejectProposal');

export const AcceptedProposalSchema = z
    .object({
        proposal: ProposalSchema,
        job: JobSchema.openapi({ description: 'Checks the new revision' }),
    })
    .openapi('AcceptedProposal');

export const PreviewLinkSchema = z
    .object({
        booksUrl: z.url().openapi({
            description:
                'The books.json of the preview, or the texts.json of an author. Its links lead to the other files, and none of them need a credential',
        }),
        seedBibleUrl: z.url().nullable().openapi({
            description: 'Opens the preview in Seed Bible. Null for an author',
        }),
        expiresAt: timestamp,
    })
    .openapi('PreviewLink');

const change = z.enum(['added', 'changed', 'removed']);
const counts = z.object({ added: size, changed: size, removed: size });

const fieldChanges = z.array(
    z.object({ field: z.string(), before: z.unknown(), after: z.unknown() })
);

export const BookIdSchema = z.string().max(64).openapi({
    description: 'The ID of a book or text, or a collection such as "people"',
    example: 'GEN',
});

export const DiffAgainstSchema = z
    .enum(['live', 'previous'])
    .default('live')
    .openapi({
        description:
            'Compare with the revision that is in the API, or with the version before this one',
    });

const comparison = {
    comparedWith: z
        .enum(['live_revision', 'previous_revision', 'nothing', 'unknown'])
        .openapi({
            description:
                '"nothing" if there is no such revision. "unknown" if the CLI published what is in the API, so its contents can\'t be compared',
        }),
    base: z
        .object({ revisionId: RevisionIdSchema, number: size })
        .nullable()
        .openapi({ description: 'The revision that it is compared with' }),
};

export const UpstreamProviderSchema = z
    .enum(upstreamProvider.enumValues)
    .openapi({
        description: 'The website that it comes from. "bsb" is bereanbible.com',
    });

const updateModeSchema = z.enum(updateMode.enumValues).openapi({
    description:
        '"review": someone has to publish each update. "publish": it is published unless something looks wrong. "off": none',
});
const sourceId = z.string().min(1).max(100).openapi({
    description: 'The ID that the source uses',
    example: 'engwebp',
});

export const ConnectUpstreamSchema = z
    .strictObject({
        provider: UpstreamProviderSchema,
        sourceId,
        mode: updateModeSchema,
    })
    .openapi('ConnectUpstream');

export const UpstreamStateSchema = z.enum(upstreamState.enumValues).openapi({
    description:
        '"importing" and "publishing" are updates that are on their way, and "waiting" is one that someone has to look at',
});

export const UpstreamSchema = z
    .object({
        provider: UpstreamProviderSchema,
        sourceId,
        name: z.string().nullable(),
        website: z.string().nullable(),
        mode: updateModeSchema,
        state: UpstreamStateSchema,
        error: z.string().nullable().openapi({
            description: 'What went wrong, if the state is "failed"',
        }),
        reasons: z.array(z.enum(reviewReason.enumValues)).openapi({
            description: 'Why the update was not published automatically',
        }),
        pendingRevisionId: RevisionIdSchema.nullable().openapi({
            description: 'The revision with the update',
        }),
        checkedAt: timestamp.nullable().openapi({
            description: 'When something was downloaded the last time',
        }),
        goneAt: timestamp.nullable().openapi({
            description: 'Since when the source does not have it any more',
        }),
    })
    .openapi('Upstream');

export const UpstreamDetailsSchema = z
    .object({
        upstream: orNull(UpstreamSchema),
        suggestions: z
            .array(
                z.object({
                    provider: UpstreamProviderSchema,
                    sourceId,
                    name: z.string(),
                    website: z.string(),
                })
            )
            .openapi({
                description: 'Sources that have a translation with this ID',
            }),
    })
    .openapi('UpstreamDetails');

export const ConnectedResourceSchema = UpstreamSchema.extend({
    kind: ResourceKindSchema,
    id: ResourceIdSchema,
    groupId: GroupIdSchema,
}).openapi('ConnectedResource');

export const UpstreamTranslationSchema = z
    .object({
        provider: UpstreamProviderSchema,
        sourceId,
        translationId: z.string().openapi({
            description: 'The ID that it has in the API, if it is there',
        }),
        name: z.string(),
        language: z.string(),
        website: z.string(),
        redistributable: z.boolean().openapi({
            description: 'Whether the source lets others share it',
        }),
        firstSeenAt: timestamp,
    })
    .openapi('UpstreamTranslation');

export const ProviderSchema = z
    .object({
        provider: UpstreamProviderSchema,
        translationCount: size,
        refreshedAt: timestamp.nullable().openapi({
            description: 'When its list of translations was loaded',
        }),
        error: z.string().nullable().openapi({
            description: 'Why that failed the last time',
        }),
        newGroupId: GroupIdSchema.nullable().openapi({
            description:
                'The group that gets drafts of translations that are new there',
        }),
    })
    .openapi('UpstreamProvider');

export const ConfigureProviderSchema = z
    .strictObject({ newGroupId: GroupIdSchema.nullable() })
    .openapi('ConfigureUpstreamProvider');

export const ConnectMatchingSchema = z
    .strictObject({ groupId: GroupIdSchema, mode: updateModeSchema })
    .openapi('ConnectMatching');

export const ChangeModesSchema = z
    .strictObject({
        groupId: GroupIdSchema,
        mode: updateModeSchema,
        includeOff: z
            .boolean()
            .default(false)
            .openapi({ description: 'Also change the ones that are off' }),
    })
    .openapi('ChangeUpdateModes');

export const RevisionDiffSchema = z
    .object({
        revisionId: RevisionIdSchema,
        ...comparison,
        liveRevisionId: RevisionIdSchema.nullable(),
        metadata: fieldChanges.openapi({
            description:
                'The fields of metadata.json that change, or of author.json',
        }),
        books: z
            .array(
                z.object({
                    id: z.string(),
                    name: z.string(),
                    change,
                    chapters: counts,
                    verses: counts,
                })
            )
            .openapi({ description: 'Only the books that change' }),
        profiles: z
            .array(z.object({ id: z.string(), subject: z.string(), change }))
            .openapi({
                description:
                    'Only the profiles of a commentary that change. They are articles about people and topics',
            }),
        entities: z
            .array(
                z.object({
                    type: DatasetEntityTypeSchema,
                    counts,
                    changes: z
                        .array(
                            z.object({
                                id: z.string(),
                                name: z.string(),
                                change,
                            })
                        )
                        .openapi({ description: 'The first ones' }),
                })
            )
            .openapi({
                description:
                    'Only the collections of a dataset that change, such as its people',
            }),
        chapters: counts,
        verses: counts,
        changedVerses: z.array(z.string()).openapi({
            description:
                'The first verses that change in books that are there before and after, such as "GEN 1:1"',
        }),
    })
    .openapi('RevisionDiff');

export const BookDiffSchema = z
    .object({
        revisionId: RevisionIdSchema,
        ...comparison,
        bookId: z.string(),
        change: change.nullable().openapi({
            description: 'Null if the book is the same',
        }),
        fields: fieldChanges.openapi({
            description: 'What changes about the book itself, such as its name',
        }),
        chapters: z
            .array(
                z.object({
                    number: size,
                    change,
                    differences: z
                        .array(
                            z.object({
                                type: z
                                    .enum([
                                        'introduction',
                                        'subtitle',
                                        'heading',
                                        'verse',
                                        'formatting',
                                        'footnote',
                                        'audio',
                                        'details',
                                    ])
                                    .openapi({
                                        description:
                                            '"formatting" if the words are the same, but not the paragraphs, poetry, words of Jesus or places of footnotes. "audio" for the recording or the timings of a reader. "details" for the date, place and credits of a part of a text',
                                    }),
                                verse: size.nullable().openapi({
                                    description:
                                        'The verse that it is in, or in front of',
                                }),
                                change,
                                before: z.string().nullable(),
                                after: z.string().nullable(),
                            })
                        )
                        .openapi({
                            description:
                                'Empty if the whole chapter is added or removed',
                        }),
                })
            )
            .openapi({
                description:
                    'Only the chapters that change. Empty if the whole book is added or removed',
            }),
    })
    .openapi('BookDiff');

export const ConnectionSchema = z
    .object({
        id: z.string(),
        clientName: z.string(),
        scopes: z.array(ScopeSchema),
        groupIds: z.array(GroupIdSchema).nullable(),
        createdAt: timestamp,
    })
    .openapi('Connection');

export const CreateRevisionSchema = z
    .strictObject({
        fromVersion: z.number().int().positive().optional().openapi({
            description:
                'Start with the files of this source version, so that only the changed ones have to be uploaded',
        }),
        message: revisionMessage.optional().openapi({
            description: 'What changed',
        }),
    })
    .openapi('CreateRevision');

export const UpdateRevisionSchema = z
    .strictObject({
        message: revisionMessage.openapi({
            description: 'What changed. Empty to remove it',
        }),
    })
    .openapi('UpdateRevision');

export const CreateUploadUrlsSchema = z
    .strictObject({
        files: z
            .array(z.strictObject({ path: z.string(), size: size.min(1) }))
            .min(1)
            .max(500),
    })
    .openapi('CreateUploadUrls');

export const UploadUrlsSchema = z
    .object({
        uploads: z.array(
            z.object({
                path: z.string(),
                url: z.url().openapi({
                    description:
                        'Send the file here with PUT. It has to have the announced size',
                }),
            })
        ),
        expiresAt: timestamp,
    })
    .openapi('UploadUrls');

export const ImportUrlSchema = z
    .strictObject({
        url: importUrl.openapi({
            description: 'A zip, or a single file. It has to be https',
        }),
        path: z.string().optional().openapi({
            description:
                'The path for a single file. By default, the last part of the URL',
        }),
    })
    .openapi('ImportUrl');

export const SourceVersionSchema = createSelectSchema(sourceVersions, {
    resourceId: ResourceIdSchema,
    revisionId: RevisionIdSchema,
    createdBy: UserIdSchema,
    contentSha256: Sha256Schema.nullable(),
    createdAt: timestamp,
    purgedAt: timestamp.nullable(),
    purgedBy: UserIdSchema.nullable(),
}).openapi('SourceVersion');

export const SourceFileSchema = z
    .object({ path: z.string(), sha256: Sha256Schema, size })
    .openapi('SourceFile');

export const SourceDetailsSchema = z
    .object({ version: SourceVersionSchema, files: z.array(SourceFileSchema) })
    .openapi('SourceDetails');

export const PurgeSourceSchema = z
    .strictObject({ reason })
    .openapi('PurgeSource');

export const AuditEntrySchema = createSelectSchema(auditLog, {
    at: timestamp,
    actorUserId: UserIdSchema.nullable(),
    tokenId: TokenIdSchema.nullable(),
    groupId: GroupIdSchema.nullable(),
    details: z.record(z.string(), z.unknown()),
}).openapi('AuditEntry');

export const MeSchema = PersonSchema.extend({
    isAdmin: z.boolean(),
    via: z.enum(auditVia.enumValues).exclude(['system']),
    scopes: z.array(ScopeSchema),
    tokenGroupIds: z.array(GroupIdSchema).nullable(),
    groups: z.array(
        createSelectSchema(groups, { id: GroupIdSchema })
            .pick({ id: true, slug: true, name: true })
            .extend({ role: GroupRoleSchema })
    ),
}).openapi('Me');

type Json<T> = {
    [K in keyof T]: T[K] extends Date
        ? string
        : T[K] extends Date | null
          ? string | null
          : T[K];
};

/** Turns the dates of a database row into strings, the way that the response schemas declare them. */
export function toJson<T extends object>(row: T): Json<T> {
    return Object.fromEntries(
        Object.entries(row).map(([key, value]: [string, unknown]) => [
            key,
            value instanceof Date ? value.toISOString() : value,
        ])
    ) as Json<T>;
}

export function toResourceTarget({ publication, ...target }: ResourceTarget) {
    return { ...target, publication: publication && toJson(publication) };
}

/** A revision without what only the publisher itself needs. */
export function toRevision<T extends { parsedBooks: unknown }>({
    parsedBooks,
    ...revision
}: T) {
    return toJson(revision);
}

export function toRevisionSummary<
    T extends { parsedBooks: unknown; report: unknown },
>({ report, ...revision }: T) {
    return toRevision(revision);
}
