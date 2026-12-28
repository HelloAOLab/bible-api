import { and, eq, getTableColumns, isNull, lt, or, sql } from 'drizzle-orm';
import type { Database } from '../db/client.js';
import {
    apiTokens,
    groupMembers,
    profiles,
    tokenScope,
    type GroupRole,
    type Scope,
} from '../db/schema.js';
import { PublisherError } from '../errors.js';
import type { GroupId, UserId } from '../ids.js';
import type { Principal } from '../principal.js';
import { hashSecret, TOKEN_PREFIX } from './secrets.js';
import { verifySupabaseJwt, type SupabaseClaims } from './supabase-jwt.js';

/**
 * Hyperdrive never caches queries that use now(). Its cache should be off (see README.md),
 * but revoked tokens and removed members have to be refused at once even if it isn't.
 */
const NOT_CACHED = sql`now()`;

/**
 * Finds out who is making a request from its Authorization header.
 * Throws a PublisherError if the credential is missing or not valid.
 */
export async function authenticate(
    db: Database,
    authorization: string | undefined,
    supabaseUrl: string
): Promise<Principal> {
    const credential = /^Bearer +(\S+)$/i.exec(authorization ?? '')?.[1];
    if (!credential) {
        throw new PublisherError({ code: 'unauthenticated' });
    }
    return credential.startsWith(TOKEN_PREFIX)
        ? await authenticateToken(db, credential)
        : await authenticateSession(
              db,
              await verifySupabaseJwt(credential, supabaseUrl)
          );
}

async function authenticateSession(
    db: Database,
    claims: SupabaseClaims
): Promise<Principal> {
    let user = await loadUser(db, claims.sub);
    if (!user) {
        const name =
            claims.user_metadata?.full_name ?? claims.user_metadata?.name;
        await db
            .insert(profiles)
            .values({
                userId: claims.sub,
                displayName: name?.slice(0, 200) ?? null,
            })
            .onConflictDoNothing();
        user = await loadUser(db, claims.sub);
        if (!user) {
            throw new PublisherError({ code: 'internal' });
        }
    }
    return {
        ...user,
        scopes: new Set(tokenScope.enumValues),
        tokenGroupIds: null,
        tokenId: null,
        clientName: null,
        via: 'web',
    };
}

/** What a user has allowed an app to do. */
export interface Grant {
    readonly userId: UserId;
    readonly scopes: readonly Scope[];
    /** The groups that it's limited to, or null if it isn't. */
    readonly groupIds: readonly GroupId[] | null;
    readonly clientName: string;
}

/** The user of a grant, with their current permissions. */
export async function authenticateGrant(
    db: Database,
    { userId, scopes, groupIds, clientName }: Grant
): Promise<Principal> {
    const user = await loadUser(db, userId);
    if (!user) {
        throw new PublisherError({ code: 'token_invalid' });
    }
    return {
        ...user,
        scopes: new Set(scopes),
        tokenGroupIds: groupIds && new Set(groupIds),
        tokenId: null,
        clientName,
        via: 'mcp',
    };
}

/** The user on whose behalf translations are updated automatically. It can do as little as possible. */
export async function authenticateUpdates(
    db: Database,
    userId: UserId
): Promise<Principal> {
    const user = await loadUser(db, userId);
    if (!user) {
        throw new PublisherError({ code: 'forbidden' });
    }
    return {
        ...user,
        // Without "admin", so the first publish still needs an approval.
        scopes: new Set(['read', 'write', 'publish']),
        tokenGroupIds: null,
        tokenId: null,
        clientName: 'Automatic updates',
        via: 'system',
    };
}

async function authenticateToken(
    db: Database,
    secret: string
): Promise<Principal> {
    const [token] = await db
        .select({ ...getTableColumns(apiTokens), now: NOT_CACHED })
        .from(apiTokens)
        .where(eq(apiTokens.tokenHash, await hashSecret(secret)));
    if (!token) {
        throw new PublisherError({ code: 'token_invalid' });
    }
    if (token.revokedAt) {
        throw new PublisherError({ code: 'token_revoked' });
    }
    if (token.expiresAt && token.expiresAt.getTime() <= Date.now()) {
        throw new PublisherError({ code: 'token_expired' });
    }
    const user = await loadUser(db, token.userId);
    if (!user) {
        throw new PublisherError({ code: 'token_invalid' });
    }
    return {
        ...user,
        scopes: new Set(token.scopes),
        tokenGroupIds: token.groupIds && new Set(token.groupIds),
        tokenId: token.id,
        clientName: token.name,
        via: 'api',
    };
}

/** Loads a user's admin flag and memberships. They have to be current, so they are never cached. */
async function loadUser(
    db: Database,
    userId: UserId
): Promise<Pick<Principal, 'userId' | 'isAdmin' | 'memberships'> | null> {
    const rows = await db
        .select({
            isAdmin: profiles.isAdmin,
            groupId: groupMembers.groupId,
            role: groupMembers.role,
            now: NOT_CACHED,
        })
        .from(profiles)
        .leftJoin(groupMembers, eq(groupMembers.userId, profiles.userId))
        .where(eq(profiles.userId, userId));
    const [first] = rows;
    if (!first) {
        return null;
    }
    const memberships = new Map<GroupId, GroupRole>();
    for (const { groupId, role } of rows) {
        if (groupId && role) {
            memberships.set(groupId, role);
        }
    }
    return { userId, isAdmin: first.isAdmin, memberships };
}

/** Records that a token was used, at most once a minute. */
export async function touchToken(
    db: Database,
    principal: Principal
): Promise<void> {
    if (!principal.tokenId) {
        return;
    }
    await db
        .update(apiTokens)
        .set({ lastUsedAt: sql`now()` })
        .where(
            and(
                eq(apiTokens.id, principal.tokenId),
                or(
                    isNull(apiTokens.lastUsedAt),
                    lt(apiTokens.lastUsedAt, sql`now() - interval '1 minute'`)
                )
            )
        );
}
