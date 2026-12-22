import { createRoute, z } from '@hono/zod-openapi';
import {
    AcceptedInviteSchema,
    CreatedInviteSchema,
    CreateGroupSchema,
    CreateInviteSchema,
    GroupSchema,
    InviteSchema,
    MemberSchema,
    toJson,
    UpdateGroupSchema,
    UpdateMemberSchema,
} from '../api-schemas.js';
import { GroupIdSchema, InviteIdSchema, UserIdSchema } from '../ids.js';
import {
    createGroup,
    getGroup,
    listGroups,
    listMembers,
    removeMember,
    updateGroup,
    updateMemberRole,
} from '../services/groups.js';
import {
    acceptInvite,
    createInvite,
    listInvites,
    revokeInvite,
} from '../services/invites.js';
import {
    body,
    CONFLICT,
    ERRORS,
    GONE,
    json,
    NO_CONTENT,
    NOT_FOUND,
    security,
    type App,
} from './common.js';

const groupParams = z.object({ groupId: GroupIdSchema });
const memberParams = groupParams.extend({ userId: UserIdSchema });

export function registerGroupRoutes(app: App) {
    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/groups',
            operationId: 'listGroups',
            summary: 'List your groups, or every group for admins',
            security,
            responses: {
                200: json(
                    z.object({ groups: z.array(GroupSchema) }),
                    'The groups'
                ),
                ...ERRORS,
            },
        }),
        async (c) =>
            c.json(
                { groups: (await listGroups(c.var.service)).map(toJson) },
                200
            )
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/groups',
            operationId: 'createGroup',
            summary:
                'Create a group, with yourself as its first owner (admins only)',
            security,
            request: { body: body(CreateGroupSchema) },
            responses: {
                201: json(GroupSchema, 'The new group'),
                ...ERRORS,
                ...CONFLICT,
            },
        }),
        async (c) =>
            c.json(
                toJson(await createGroup(c.var.service, c.req.valid('json'))),
                201
            )
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/groups/{groupId}',
            operationId: 'getGroup',
            summary: 'Get a group',
            security,
            request: { params: groupParams },
            responses: {
                200: json(GroupSchema, 'The group'),
                ...ERRORS,
                ...NOT_FOUND,
            },
        }),
        async (c) =>
            c.json(
                toJson(
                    await getGroup(c.var.service, c.req.valid('param').groupId)
                ),
                200
            )
    );

    app.openapi(
        createRoute({
            method: 'patch',
            path: '/v1/groups/{groupId}',
            operationId: 'updateGroup',
            summary:
                "Change a group's settings (owners), or archive it (admins)",
            security,
            request: { params: groupParams, body: body(UpdateGroupSchema) },
            responses: {
                200: json(GroupSchema, 'The changed group'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) =>
            c.json(
                toJson(
                    await updateGroup(
                        c.var.service,
                        c.req.valid('param').groupId,
                        c.req.valid('json')
                    )
                ),
                200
            )
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/groups/{groupId}/members',
            operationId: 'listMembers',
            summary: "List a group's members",
            security,
            request: { params: groupParams },
            responses: {
                200: json(
                    z.object({ members: z.array(MemberSchema) }),
                    'The members'
                ),
                ...ERRORS,
                ...NOT_FOUND,
            },
        }),
        async (c) => {
            const members = await listMembers(
                c.var.service,
                c.req.valid('param').groupId
            );
            return c.json({ members: members.map(toJson) }, 200);
        }
    );

    app.openapi(
        createRoute({
            method: 'patch',
            path: '/v1/groups/{groupId}/members/{userId}',
            operationId: 'updateMember',
            summary: "Change a member's role (owners)",
            security,
            request: { params: memberParams, body: body(UpdateMemberSchema) },
            responses: {
                ...NO_CONTENT,
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            const { groupId, userId } = c.req.valid('param');
            const { role } = c.req.valid('json');
            await updateMemberRole(c.var.service, groupId, userId, role);
            return c.body(null, 204);
        }
    );

    app.openapi(
        createRoute({
            method: 'delete',
            path: '/v1/groups/{groupId}/members/{userId}',
            operationId: 'removeMember',
            summary: 'Remove a member (owners), or leave a group',
            security,
            request: { params: memberParams },
            responses: {
                ...NO_CONTENT,
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            const { groupId, userId } = c.req.valid('param');
            await removeMember(c.var.service, groupId, userId);
            return c.body(null, 204);
        }
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/groups/{groupId}/invites',
            operationId: 'listInvites',
            summary: "List a group's open invites (owners)",
            security,
            request: { params: groupParams },
            responses: {
                200: json(
                    z.object({ invites: z.array(InviteSchema) }),
                    'The invites that have not been accepted'
                ),
                ...ERRORS,
                ...NOT_FOUND,
            },
        }),
        async (c) => {
            const invites = await listInvites(
                c.var.service,
                c.req.valid('param').groupId
            );
            return c.json({ invites: invites.map(toJson) }, 200);
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/groups/{groupId}/invites',
            operationId: 'createInvite',
            summary: 'Invite someone by email (owners)',
            description:
                "Replaces the person's open invite to the group, if they have one. The invite works once, for 7 days.",
            security,
            request: { params: groupParams, body: body(CreateInviteSchema) },
            responses: {
                201: json(CreatedInviteSchema, 'The invite'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            const created = await createInvite(
                c.var.service,
                c.req.valid('param').groupId,
                c.req.valid('json')
            );
            return c.json({ ...created, invite: toJson(created.invite) }, 201);
        }
    );

    app.openapi(
        createRoute({
            method: 'delete',
            path: '/v1/groups/{groupId}/invites/{inviteId}',
            operationId: 'revokeInvite',
            summary: 'Revoke an open invite (owners)',
            security,
            request: {
                params: groupParams.extend({ inviteId: InviteIdSchema }),
            },
            responses: { ...NO_CONTENT, ...ERRORS, ...NOT_FOUND },
        }),
        async (c) => {
            const { groupId, inviteId } = c.req.valid('param');
            await revokeInvite(c.var.service, groupId, inviteId);
            return c.body(null, 204);
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/invites/{token}/accept',
            operationId: 'acceptInvite',
            summary: 'Accept an invite (only while signed in)',
            description:
                'Only works for the person whose verified email address the invite was sent to.',
            security,
            request: {
                params: z.object({ token: z.string().min(1).max(200) }),
            },
            responses: {
                200: json(AcceptedInviteSchema, 'The group that was joined'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
                ...GONE,
            },
        }),
        async (c) =>
            c.json(
                await acceptInvite(c.var.service, c.req.valid('param').token),
                200
            )
    );
}
