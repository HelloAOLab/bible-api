import { asc, eq, inArray } from 'drizzle-orm';
import { groups, profiles, type GroupRole, type Scope } from '../db/schema.js';
import { PublisherError } from '../errors.js';
import type { GroupId, UserId } from '../ids.js';
import { authorize } from '../policy.js';
import type { Principal } from '../principal.js';
import { mutate, type ServiceContext } from './context.js';
import { getEmails } from './emails.js';

export interface Me {
    userId: UserId;
    displayName: string | null;
    email: string | null;
    isAdmin: boolean;
    via: Exclude<Principal['via'], 'system'>;
    scopes: Scope[];
    /** The groups that the token is limited to, or null if it isn't limited. */
    tokenGroupIds: GroupId[] | null;
    groups: { id: GroupId; slug: string; name: string; role: GroupRole }[];
}

export async function getMe(ctx: ServiceContext): Promise<Me> {
    const { principal, db } = ctx;
    authorize(principal, 'self.read');
    const { userId, memberships, via } = principal;
    if (via === 'system') {
        throw new PublisherError({ code: 'forbidden' });
    }
    // These don't depend on each other, so run them at the same time.
    const [[profile], emails, memberOf] = await Promise.all([
        db
            .select({ displayName: profiles.displayName })
            .from(profiles)
            .where(eq(profiles.userId, userId)),
        getEmails(db, [userId]),
        db
            .select({ id: groups.id, slug: groups.slug, name: groups.name })
            .from(groups)
            .where(inArray(groups.id, [...memberships.keys()]))
            .orderBy(asc(groups.name), asc(groups.id)),
    ]);
    return {
        userId,
        displayName: profile?.displayName ?? null,
        email: emails.get(userId)?.email ?? null,
        isAdmin: principal.isAdmin,
        via,
        scopes: [...principal.scopes],
        tokenGroupIds: principal.tokenGroupIds && [...principal.tokenGroupIds],
        groups: memberOf.flatMap((group) => {
            const role = memberships.get(group.id);
            return role ? [{ ...group, role }] : [];
        }),
    };
}

export interface Admin {
    userId: UserId;
    displayName: string | null;
    email: string | null;
}

export async function listAdmins(ctx: ServiceContext): Promise<Admin[]> {
    authorize(ctx.principal, 'admin.read');
    const admins = await ctx.db
        .select({
            userId: profiles.userId,
            displayName: profiles.displayName,
        })
        .from(profiles)
        .where(eq(profiles.isAdmin, true))
        .orderBy(asc(profiles.createdAt), asc(profiles.userId));
    const emails = await getEmails(
        ctx.db,
        admins.map((a) => a.userId)
    );
    return admins.map((a) => ({
        ...a,
        email: emails.get(a.userId)?.email ?? null,
    }));
}

/** Makes someone an admin, or stops them being one. Admins can't demote themselves, so there is always one left. */
export async function setAdmin(
    ctx: ServiceContext,
    userId: UserId,
    isAdmin: boolean
): Promise<void> {
    authorize(ctx.principal, 'admin.grant');
    if (!isAdmin && userId === ctx.principal.userId) {
        throw new PublisherError({ code: 'own_admin' });
    }
    await mutate(ctx, async (tx) => {
        const updated = await tx
            .update(profiles)
            .set({ isAdmin })
            .where(eq(profiles.userId, userId))
            .returning({ userId: profiles.userId });
        if (updated.length === 0) {
            throw new PublisherError({ code: 'not_found', what: 'user' });
        }
        return {
            result: undefined,
            audit: {
                action: isAdmin ? 'admin.grant' : 'admin.revoke',
                target: `user/${userId}`,
                groupId: null,
            },
        };
    });
}
