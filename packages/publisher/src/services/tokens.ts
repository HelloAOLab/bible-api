import { and, desc, eq, isNull } from 'drizzle-orm';
import { createSecret, hashSecret, TOKEN_PREFIX } from '../auth/secrets.js';
import { apiTokens, type Scope } from '../db/schema.js';
import { PublisherError } from '../errors.js';
import type { GroupId, TokenId } from '../ids.js';
import { authorize, can } from '../policy.js';
import { mutate, type ServiceContext } from './context.js';

const tokenColumns = {
    id: apiTokens.id,
    name: apiTokens.name,
    prefix: apiTokens.prefix,
    scopes: apiTokens.scopes,
    groupIds: apiTokens.groupIds,
    createdAt: apiTokens.createdAt,
    expiresAt: apiTokens.expiresAt,
    lastUsedAt: apiTokens.lastUsedAt,
};

export type Token = Pick<
    typeof apiTokens.$inferSelect,
    keyof typeof tokenColumns
>;

export interface CreateToken {
    name: string;
    scopes: Scope[];
    groupIds?: GroupId[] | undefined;
    expiresAt?: Date | undefined;
}

/** Lists the principal's own tokens that haven't been revoked. */
export async function listTokens(ctx: ServiceContext): Promise<Token[]> {
    authorize(ctx.principal, 'self.read');
    return await ctx.db
        .select(tokenColumns)
        .from(apiTokens)
        .where(
            and(
                eq(apiTokens.userId, ctx.principal.userId),
                isNull(apiTokens.revokedAt)
            )
        )
        .orderBy(desc(apiTokens.createdAt));
}

/**
 * Creates a personal access token. The secret is only returned here.
 * Any scope can be chosen, because a token can never do more than its user can when it's used.
 */
export async function createToken(
    ctx: ServiceContext,
    input: CreateToken
): Promise<{ token: Token; secret: string }> {
    const { principal } = ctx;
    authorize(principal, 'token.create');
    const outside = input.groupIds?.find(
        (groupId) => !can(principal, 'group.read', { groupId }).allowed
    );
    if (outside) {
        throw new PublisherError({
            code: 'validation_failed',
            issues: [
                {
                    path: 'groupIds',
                    message: `You are not a member of ${outside}`,
                },
            ],
        });
    }
    if (input.expiresAt && input.expiresAt.getTime() <= Date.now()) {
        throw new PublisherError({
            code: 'validation_failed',
            issues: [{ path: 'expiresAt', message: 'Must be in the future' }],
        });
    }

    const secret = createSecret(TOKEN_PREFIX);
    const tokenHash = await hashSecret(secret);
    const token = await mutate(ctx, async (tx) => {
        const [token] = await tx
            .insert(apiTokens)
            .values({
                userId: principal.userId,
                name: input.name,
                prefix: secret.slice(0, TOKEN_PREFIX.length + 4),
                tokenHash,
                scopes: [...new Set(input.scopes)],
                groupIds: input.groupIds ?? null,
                expiresAt: input.expiresAt ?? null,
            })
            .returning(tokenColumns);
        if (!token) {
            throw new PublisherError({ code: 'internal' });
        }
        return {
            result: token,
            audit: {
                action: 'token.create',
                target: `token/${token.id}`,
                groupId: null,
                details: {
                    name: token.name,
                    scopes: token.scopes,
                    groupIds: token.groupIds,
                    expiresAt: token.expiresAt,
                },
            },
        };
    });
    return { token, secret };
}

export async function revokeToken(
    ctx: ServiceContext,
    tokenId: TokenId
): Promise<void> {
    authorize(ctx.principal, 'token.revoke');
    await mutate(ctx, async (tx) => {
        const [token] = await tx
            .update(apiTokens)
            .set({ revokedAt: new Date() })
            .where(
                and(
                    eq(apiTokens.id, tokenId),
                    eq(apiTokens.userId, ctx.principal.userId),
                    isNull(apiTokens.revokedAt)
                )
            )
            .returning(tokenColumns);
        if (!token) {
            throw new PublisherError({ code: 'not_found', what: 'token' });
        }
        return {
            result: undefined,
            audit: {
                action: 'token.revoke',
                target: `token/${tokenId}`,
                groupId: null,
                details: { name: token.name },
            },
        };
    });
}
