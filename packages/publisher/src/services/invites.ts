import { and, desc, eq, isNull } from 'drizzle-orm';
import { createSecret, hashSecret, INVITE_PREFIX } from '../auth/secrets.js';
import { groupInvites, groupMembers, type GroupRole } from '../db/schema.js';
import { PublisherError } from '../errors.js';
import type { GroupId, InviteId } from '../ids.js';
import { authorize, authorizeFor } from '../policy.js';
import { mutate, type ServiceContext } from './context.js';
import { getEmails } from './emails.js';
import { getGroup, lockActiveGroup } from './groups.js';

const INVITE_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

export type Invite = Omit<typeof groupInvites.$inferSelect, 'tokenHash'>;

const inviteColumns = {
    id: groupInvites.id,
    groupId: groupInvites.groupId,
    email: groupInvites.email,
    role: groupInvites.role,
    invitedBy: groupInvites.invitedBy,
    createdAt: groupInvites.createdAt,
    expiresAt: groupInvites.expiresAt,
    acceptedBy: groupInvites.acceptedBy,
    acceptedAt: groupInvites.acceptedAt,
};

export interface CreatedInvite {
    invite: Invite;
    /** Only the person with the invited email address can use it. */
    acceptUrl: string;
    emailSent: boolean;
}

/** Invites someone to a group by email. Replaces the invite that they already have, if any. */
export async function createInvite(
    ctx: ServiceContext,
    groupId: GroupId,
    input: { email: string; role: GroupRole }
): Promise<CreatedInvite> {
    authorizeFor(ctx.principal, 'member.invite', { groupId });
    const email = input.email.toLowerCase();
    const secret = createSecret(INVITE_PREFIX);
    const tokenHash = await hashSecret(secret);

    const { invite, groupName } = await mutate(ctx, async (tx) => {
        const group = await lockActiveGroup(tx, groupId);
        await tx
            .delete(groupInvites)
            .where(
                and(
                    eq(groupInvites.groupId, groupId),
                    eq(groupInvites.email, email),
                    isNull(groupInvites.acceptedAt)
                )
            );
        const [invite] = await tx
            .insert(groupInvites)
            .values({
                groupId,
                email,
                role: input.role,
                tokenHash,
                invitedBy: ctx.principal.userId,
                expiresAt: new Date(Date.now() + INVITE_LIFETIME_MS),
            })
            .returning(inviteColumns);
        if (!invite) {
            throw new PublisherError({ code: 'internal' });
        }
        return {
            result: { invite, groupName: group.name },
            audit: {
                action: 'invite.create',
                target: `invite/${invite.id}`,
                groupId,
                details: { email, role: input.role },
            },
        };
    });

    const acceptUrl = `${ctx.dashboardUrl}/invites/${secret}`;
    const emailSent = await ctx.mailer.send({
        to: email,
        subject: `You're invited to ${groupName} on the Free Use Bible API`,
        text: [
            `You've been invited to join "${groupName}" as an ${input.role}, to publish to the Free Use Bible API.`,
            `Accept the invite here: ${acceptUrl}`,
            `Sign in with this email address (${email}). The link works once, and expires in 7 days.`,
            "If you weren't expecting this, you can ignore this email.",
        ].join('\n\n'),
    });
    return { invite, acceptUrl, emailSent };
}

/** Lists the invites of a group that haven't been accepted yet. */
export async function listInvites(
    ctx: ServiceContext,
    groupId: GroupId
): Promise<Invite[]> {
    authorizeFor(ctx.principal, 'member.invite', { groupId });
    await getGroup(ctx, groupId);
    return await ctx.db
        .select(inviteColumns)
        .from(groupInvites)
        .where(
            and(
                eq(groupInvites.groupId, groupId),
                isNull(groupInvites.acceptedAt)
            )
        )
        .orderBy(desc(groupInvites.createdAt));
}

export async function revokeInvite(
    ctx: ServiceContext,
    groupId: GroupId,
    inviteId: InviteId
): Promise<void> {
    authorizeFor(ctx.principal, 'member.invite', { groupId });
    await mutate(ctx, async (tx) => {
        const [invite] = await tx
            .delete(groupInvites)
            .where(
                and(
                    eq(groupInvites.id, inviteId),
                    eq(groupInvites.groupId, groupId),
                    isNull(groupInvites.acceptedAt)
                )
            )
            .returning(inviteColumns);
        if (!invite) {
            throw new PublisherError({ code: 'not_found', what: 'invite' });
        }
        return {
            result: undefined,
            audit: {
                action: 'invite.revoke',
                target: `invite/${inviteId}`,
                groupId,
                details: { email: invite.email, role: invite.role },
            },
        };
    });
}

/** Accepts an invite. Its secret isn't enough: it only works for the person whose verified email it was sent to. */
export async function acceptInvite(
    ctx: ServiceContext,
    secret: string
): Promise<{ groupId: GroupId; role: GroupRole }> {
    const { principal } = ctx;
    authorize(principal, 'invite.accept');
    const tokenHash = await hashSecret(secret);
    return await mutate(ctx, async (tx) => {
        const byHash = eq(groupInvites.tokenHash, tokenHash);
        const [found] = await tx.select().from(groupInvites).where(byHash);
        if (!found) {
            throw new PublisherError({ code: 'not_found', what: 'invite' });
        }
        const user = (await getEmails(tx, [principal.userId])).get(
            principal.userId
        );
        if (!user?.verified || user.email !== found.email) {
            throw new PublisherError({ code: 'invite_email_mismatch' });
        }

        // The group is always locked before its invites, so that two transactions can't wait for each other.
        await lockActiveGroup(tx, found.groupId, 'share');
        const [invite] = await tx
            .select()
            .from(groupInvites)
            .where(byHash)
            .for('update');
        if (!invite) {
            throw new PublisherError({ code: 'not_found', what: 'invite' });
        }
        if (invite.acceptedAt) {
            throw new PublisherError({ code: 'invite_used' });
        }
        if (invite.expiresAt.getTime() <= Date.now()) {
            throw new PublisherError({ code: 'invite_expired' });
        }

        const { groupId, role } = invite;
        const added = await tx
            .insert(groupMembers)
            .values({
                groupId,
                userId: principal.userId,
                role,
                addedBy: invite.invitedBy,
            })
            .onConflictDoNothing()
            .returning({ userId: groupMembers.userId });
        if (added.length === 0) {
            throw new PublisherError({ code: 'already_member' });
        }
        await tx
            .update(groupInvites)
            .set({ acceptedBy: principal.userId, acceptedAt: new Date() })
            .where(eq(groupInvites.id, invite.id));
        return {
            result: { groupId, role },
            audit: {
                action: 'invite.accept',
                target: `invite/${invite.id}`,
                groupId,
                details: { role, invitedBy: invite.invitedBy },
            },
        };
    });
}
