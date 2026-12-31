import { and, asc, count, eq, inArray } from 'drizzle-orm';
import type { Transaction } from '../db/client.js';
import { isUniqueViolation } from '../db/client.js';
import {
    groupMembers,
    groups,
    profiles,
    type GroupRole,
} from '../db/schema.js';
import { PublisherError } from '../errors.js';
import type { GroupId, UserId } from '../ids.js';
import { authorize, authorizeFor, readableGroups } from '../policy.js';
import { mutate, type ServiceContext } from './context.js';
import { getEmails } from './emails.js';

export type Group = typeof groups.$inferSelect;

export interface CreateGroup {
    slug: string;
    name: string;
    description?: string | undefined;
    requiresApproval?: boolean | undefined;
}

export interface UpdateGroup {
    slug?: string | undefined;
    name?: string | undefined;
    description?: string | undefined;
    requiresApproval?: boolean | undefined;
    archived?: boolean | undefined;
}

/**
 * Locks a group until the transaction ends, so that nothing else changes its members or archives it at the same time.
 */
export async function lockGroup(
    tx: Transaction,
    groupId: GroupId,
    strength: 'update' | 'share' = 'update'
): Promise<Group> {
    const [group] = await tx
        .select()
        .from(groups)
        .where(eq(groups.id, groupId))
        .for(strength);
    if (!group) {
        throw new PublisherError({ code: 'not_found', what: 'group' });
    }
    return group;
}

/** Locks a group that is about to be changed. Archived groups can't be. */
export async function lockActiveGroup(
    tx: Transaction,
    groupId: GroupId,
    strength: 'update' | 'share' = 'update'
): Promise<Group> {
    const group = await lockGroup(tx, groupId, strength);
    if (group.archivedAt) {
        throw new PublisherError({ code: 'group_archived' });
    }
    return group;
}

/** Lists the groups that the principal belongs to, or every group for admins. */
export async function listGroups(ctx: ServiceContext): Promise<Group[]> {
    authorize(ctx.principal, 'self.read');
    const ids = readableGroups(ctx.principal);
    return await ctx.db
        .select()
        .from(groups)
        .where(ids === 'all' ? undefined : inArray(groups.id, ids))
        .orderBy(asc(groups.name), asc(groups.id));
}

export async function getGroup(
    ctx: ServiceContext,
    groupId: GroupId
): Promise<Group> {
    authorizeFor(ctx.principal, 'group.read', { groupId });
    const [group] = await ctx.db
        .select()
        .from(groups)
        .where(eq(groups.id, groupId));
    if (!group) {
        throw new PublisherError({ code: 'not_found', what: 'group' });
    }
    return group;
}

/** Creates a group. A group always needs an owner, so the admin who creates it is its first one. */
export async function createGroup(
    ctx: ServiceContext,
    input: CreateGroup
): Promise<Group> {
    const { principal } = ctx;
    authorize(principal, 'group.create');
    return await mutate(ctx, async (tx) => {
        const [group] = await tx
            .insert(groups)
            .values({
                slug: input.slug,
                name: input.name,
                description: input.description ?? '',
                requiresApproval: input.requiresApproval ?? true,
                createdBy: principal.userId,
            })
            .onConflictDoNothing({ target: groups.slug })
            .returning();
        if (!group) {
            throw new PublisherError({ code: 'slug_taken', slug: input.slug });
        }
        await tx.insert(groupMembers).values({
            groupId: group.id,
            userId: principal.userId,
            role: 'owner',
            addedBy: principal.userId,
        });
        return {
            result: group,
            audit: {
                action: 'group.create',
                target: `group/${group.id}`,
                groupId: group.id,
                details: {
                    slug: group.slug,
                    name: group.name,
                    requiresApproval: group.requiresApproval,
                },
            },
        };
    });
}

export async function updateGroup(
    ctx: ServiceContext,
    groupId: GroupId,
    { archived, ...input }: UpdateGroup
): Promise<Group> {
    const target = { groupId };
    const { requiresApproval, ...settings } = input;
    if ([archived, ...Object.values(input)].every((v) => v === undefined)) {
        throw new PublisherError({
            code: 'validation_failed',
            issues: [{ path: 'body', message: 'Nothing to change' }],
        });
    }
    if (Object.values(settings).some((v) => v !== undefined)) {
        authorizeFor(ctx.principal, 'group.update', target);
    }
    if (requiresApproval !== undefined) {
        authorizeFor(ctx.principal, 'group.set_approval', target);
    }
    if (archived !== undefined) {
        authorizeFor(ctx.principal, 'group.archive', target);
    }

    try {
        return await mutate(ctx, async (tx) => {
            const before = await lockGroup(tx, groupId);
            if (before.archivedAt && archived !== false) {
                throw new PublisherError({ code: 'group_archived' });
            }
            const changes = {
                slug: input.slug ?? before.slug,
                name: input.name ?? before.name,
                description: input.description ?? before.description,
                requiresApproval: requiresApproval ?? before.requiresApproval,
                archivedAt: archived ? new Date() : null,
            };
            const [after] = await tx
                .update(groups)
                .set(changes)
                .where(eq(groups.id, groupId))
                .returning();
            if (!after) {
                throw new PublisherError({ code: 'not_found', what: 'group' });
            }
            return {
                result: after,
                audit: {
                    action: 'group.update',
                    target: `group/${groupId}`,
                    groupId,
                    details: {
                        from: pickChanged(before, after),
                        to: pickChanged(after, before),
                    },
                },
            };
        });
    } catch (error) {
        if (input.slug !== undefined && isUniqueViolation(error)) {
            throw new PublisherError({ code: 'slug_taken', slug: input.slug });
        }
        throw error;
    }
}

/** Gets the values of `a` that are different in `b`. */
function pickChanged(a: Group, b: Group): Partial<Group> {
    const other: Record<string, unknown> = b;
    return Object.fromEntries(
        Object.entries(a).filter(
            ([key, value]) =>
                JSON.stringify(value) !== JSON.stringify(other[key])
        )
    );
}

export interface Member {
    userId: UserId;
    displayName: string | null;
    email: string | null;
    role: GroupRole;
    createdAt: Date;
}

export async function listMembers(
    ctx: ServiceContext,
    groupId: GroupId
): Promise<Member[]> {
    await getGroup(ctx, groupId);
    const members = await ctx.db
        .select({
            userId: groupMembers.userId,
            displayName: profiles.displayName,
            role: groupMembers.role,
            createdAt: groupMembers.createdAt,
        })
        .from(groupMembers)
        .innerJoin(profiles, eq(profiles.userId, groupMembers.userId))
        .where(eq(groupMembers.groupId, groupId))
        .orderBy(asc(groupMembers.createdAt), asc(groupMembers.userId));
    const emails = await getEmails(
        ctx.db,
        members.map((m) => m.userId)
    );
    return members.map((m) => ({
        ...m,
        email: emails.get(m.userId)?.email ?? null,
    }));
}

/** Gets a member's role. Throws if they are the last owner and are about to stop being one. */
async function getMemberToDemote(
    tx: Transaction,
    groupId: GroupId,
    userId: UserId,
    newRole: GroupRole | null
): Promise<GroupRole> {
    const [member] = await tx
        .select({ role: groupMembers.role })
        .from(groupMembers)
        .where(
            and(
                eq(groupMembers.groupId, groupId),
                eq(groupMembers.userId, userId)
            )
        );
    if (!member) {
        throw new PublisherError({ code: 'not_found', what: 'member' });
    }
    if (member.role === 'owner' && newRole !== 'owner') {
        const [owners] = await tx
            .select({ count: count() })
            .from(groupMembers)
            .where(
                and(
                    eq(groupMembers.groupId, groupId),
                    eq(groupMembers.role, 'owner')
                )
            );
        if (!owners || owners.count <= 1) {
            throw new PublisherError({ code: 'last_owner' });
        }
    }
    return member.role;
}

export async function updateMemberRole(
    ctx: ServiceContext,
    groupId: GroupId,
    userId: UserId,
    role: GroupRole
): Promise<void> {
    authorizeFor(ctx.principal, 'member.update_role', { groupId });
    await mutate(ctx, async (tx) => {
        await lockActiveGroup(tx, groupId);
        const from = await getMemberToDemote(tx, groupId, userId, role);
        await tx
            .update(groupMembers)
            .set({ role })
            .where(
                and(
                    eq(groupMembers.groupId, groupId),
                    eq(groupMembers.userId, userId)
                )
            );
        return {
            result: undefined,
            audit: {
                action: 'member.update_role',
                target: `user/${userId}`,
                groupId,
                details: { from, to: role },
            },
        };
    });
}

/** Removes someone from a group. Members can always remove themselves, unless they are the last owner. */
export async function removeMember(
    ctx: ServiceContext,
    groupId: GroupId,
    userId: UserId
): Promise<void> {
    const leaving = userId === ctx.principal.userId;
    const action = leaving ? 'member.leave' : 'member.remove';
    authorizeFor(ctx.principal, action, { groupId });
    await mutate(ctx, async (tx) => {
        await lockActiveGroup(tx, groupId);
        const role = await getMemberToDemote(tx, groupId, userId, null);
        await tx
            .delete(groupMembers)
            .where(
                and(
                    eq(groupMembers.groupId, groupId),
                    eq(groupMembers.userId, userId)
                )
            );
        return {
            result: undefined,
            audit: {
                action,
                target: `user/${userId}`,
                groupId,
                details: { role },
            },
        };
    });
}
