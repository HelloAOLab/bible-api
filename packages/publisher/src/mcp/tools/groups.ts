import { z } from '@hono/zod-openapi';
import {
    AuditEntrySchema,
    CreatedInviteSchema,
    CreateGroupSchema,
    CreateInviteSchema,
    GroupSchema,
    InviteSchema,
    MemberSchema,
    MeSchema,
    toJson,
    UpdateGroupSchema,
    UpdateMemberSchema,
} from '../../api-schemas.js';
import { GroupIdSchema, InviteIdSchema, UserIdSchema } from '../../ids.js';
import { listAudit } from '../../services/audit.js';
import {
    createGroup,
    getGroup,
    listGroups,
    listMembers,
    removeMember,
    updateGroup,
    updateMemberRole,
} from '../../services/groups.js';
import {
    createInvite,
    listInvites,
    revokeInvite,
} from '../../services/invites.js';
import { getMe } from '../../services/users.js';
import { defineTool } from '../tool.js';
import { DONE, DoneSchema, pageSize } from './common.js';

const groupKey = { groupId: GroupIdSchema };
const memberKey = { ...groupKey, userId: UserIdSchema };

export const groupTools = [
    defineTool({
        name: 'whoami',
        title: 'Who am I',
        description:
            'Get the user that you act for, their groups and roles, and the scopes that you were given. Call it first, to know what you can do and which group to use.',
        kind: 'read',
        operations: ['getMe'],
        input: z.object({}),
        output: MeSchema,
        run: (service) => getMe(service),
    }),
    defineTool({
        name: 'list_groups',
        title: 'List groups',
        description: "List the user's groups, or every group for admins.",
        kind: 'read',
        operations: ['listGroups'],
        input: z.object({}),
        output: z.object({ groups: z.array(GroupSchema) }),
        run: async (service) => ({
            groups: (await listGroups(service)).map(toJson),
        }),
    }),
    defineTool({
        name: 'get_group',
        title: 'Get a group',
        description: 'Get a group and its members.',
        kind: 'read',
        operations: ['getGroup', 'listMembers'],
        input: z.object(groupKey),
        output: z.object({
            group: GroupSchema,
            members: z.array(MemberSchema),
        }),
        run: async (service, { groupId }) => {
            const group = await getGroup(service, groupId);
            const members = await listMembers(service, groupId);
            return { group: toJson(group), members: members.map(toJson) };
        },
    }),
    defineTool({
        name: 'create_group',
        title: 'Create a group',
        description:
            'Create a group, with the user as its first owner. Admins only.',
        kind: 'write',
        operations: ['createGroup'],
        input: CreateGroupSchema,
        output: GroupSchema,
        run: async (service, input) =>
            toJson(await createGroup(service, input)),
    }),
    defineTool({
        name: 'update_group',
        title: 'Change a group',
        description:
            "Change a group's settings. Only owners can, and `requiresApproval` is for admins.",
        kind: 'write',
        operations: ['updateGroup'],
        input: UpdateGroupSchema.omit({ archived: true }).extend(groupKey),
        output: GroupSchema,
        run: async (service, { groupId, ...input }) =>
            toJson(await updateGroup(service, groupId, input)),
    }),
    defineTool({
        name: 'archive_group',
        title: 'Archive a group',
        description:
            'Archive a group, or bring it back. Nothing in an archived group can be changed, but it stays in the API. Admins only.',
        kind: 'destructive',
        operations: ['updateGroup'],
        input: z.object({ ...groupKey, archived: z.boolean().default(true) }),
        output: GroupSchema,
        run: async (service, { groupId, archived }) =>
            toJson(await updateGroup(service, groupId, { archived })),
    }),
    defineTool({
        name: 'invite_group_member',
        title: 'Invite someone to a group',
        description:
            'Invite someone by email. It works once, for 7 days, and replaces an open invite that they have to this group. Owners only.',
        kind: 'write',
        operations: ['createInvite'],
        input: CreateInviteSchema.extend(groupKey),
        output: CreatedInviteSchema,
        run: async (service, { groupId, ...input }) => {
            const created = await createInvite(service, groupId, input);
            return { ...created, invite: toJson(created.invite) };
        },
    }),
    defineTool({
        name: 'list_group_invites',
        title: 'List invites',
        description: "List a group's open invites. Owners only.",
        kind: 'read',
        operations: ['listInvites'],
        input: z.object(groupKey),
        output: z.object({ invites: z.array(InviteSchema) }),
        run: async (service, { groupId }) => ({
            invites: (await listInvites(service, groupId)).map(toJson),
        }),
    }),
    defineTool({
        name: 'revoke_group_invite',
        title: 'Revoke an invite',
        description: 'Revoke an open invite. Owners only.',
        kind: 'destructive',
        operations: ['revokeInvite'],
        input: z.object({ ...groupKey, inviteId: InviteIdSchema }),
        output: DoneSchema,
        run: async (service, { groupId, inviteId }) => {
            await revokeInvite(service, groupId, inviteId);
            return DONE;
        },
    }),
    defineTool({
        name: 'set_group_member_role',
        title: "Change a member's role",
        description:
            'Make a member an owner or an editor. Owners only. A group always keeps at least one owner.',
        kind: 'write',
        operations: ['updateMember'],
        input: UpdateMemberSchema.extend(memberKey),
        output: DoneSchema,
        run: async (service, { groupId, userId, role }) => {
            await updateMemberRole(service, groupId, userId, role);
            return DONE;
        },
    }),
    defineTool({
        name: 'remove_group_member',
        title: 'Remove a member',
        description:
            "Remove someone from a group (owners), or leave a group with the user's own ID.",
        kind: 'destructive',
        operations: ['removeMember'],
        input: z.object(memberKey),
        output: DoneSchema,
        run: async (service, { groupId, userId }) => {
            await removeMember(service, groupId, userId);
            return DONE;
        },
    }),
    defineTool({
        name: 'list_audit_log',
        title: 'Read the audit log',
        description:
            'List who changed what, newest first. Only admins can leave out the group.',
        kind: 'read',
        operations: ['listAudit'],
        input: z.object({
            groupId: GroupIdSchema.optional(),
            target: z
                .string()
                .max(200)
                .optional()
                .describe('Such as "translation/eng_kjv"'),
            before: z
                .number()
                .int()
                .positive()
                .optional()
                .describe('The `next` of the previous page'),
            limit: pageSize,
        }),
        output: z.object({
            entries: z.array(AuditEntrySchema),
            next: z.number().int().nullable(),
        }),
        run: async (service, input) => {
            const { entries, next } = await listAudit(service, input);
            return { entries: entries.map(toJson), next };
        },
    }),
];
