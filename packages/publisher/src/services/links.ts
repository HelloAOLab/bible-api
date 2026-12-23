import { z } from '@hono/zod-openapi';
import { ScopeSchema } from '../api-schemas.js';
import { authenticateGrant, type Grant } from '../auth/authenticate.js';
import { createSecret, hashSecret } from '../auth/secrets.js';
import type { Database } from '../db/client.js';
import { PublisherError } from '../errors.js';
import { GroupIdSchema, UserIdSchema } from '../ids.js';
import type { Principal } from '../principal.js';
import type { ServiceContext } from './context.js';

/**
 * A kind of link that works without a credential for a while. It has a random token, and what it leads to is in KV.
 * It stops working once the user who made it can't read that any more.
 */
export interface LinkType<T extends z.ZodType> {
    /** What its tokens start with. */
    readonly prefix: string;
    readonly name: string;
    readonly lifetimeS: number;
    readonly target: T;
}

const GrantSchema = z.object({
    userId: UserIdSchema,
    scopes: z.array(ScopeSchema),
    groupIds: z.array(GroupIdSchema).nullable(),
    clientName: z.string(),
});

const keyOf = async ({ name }: LinkType<z.ZodType>, token: string) =>
    `${name}:${await hashSecret(token)}`;

export async function createLinkToken<T extends z.ZodType>(
    { links, principal }: ServiceContext,
    type: LinkType<T>,
    target: z.input<T>
): Promise<{ token: string; expiresAt: Date }> {
    const { userId, tokenGroupIds, clientName } = principal;
    const grant: Grant = {
        userId,
        scopes: ['read'],
        groupIds: tokenGroupIds && [...tokenGroupIds],
        clientName: clientName ?? '',
    };
    const token = createSecret(type.prefix);
    await links.put(
        await keyOf(type, token),
        JSON.stringify({ grant, target }),
        { expirationTtl: type.lifetimeS }
    );
    return { token, expiresAt: new Date(Date.now() + type.lifetimeS * 1000) };
}

/** Finds out what a link leads to, and who made it. */
export async function openLinkToken<T extends z.ZodType>(
    db: Database,
    links: KVNamespace,
    type: LinkType<T>,
    token: string
): Promise<{ principal: Principal; target: z.output<T> }> {
    const stored = await links.get<{ grant: unknown; target: unknown }>(
        await keyOf(type, token),
        'json'
    );
    if (!stored) {
        throw new PublisherError({ code: 'not_found', what: 'link' });
    }
    return {
        principal: await authenticateGrant(db, GrantSchema.parse(stored.grant)),
        target: type.target.parse(stored.target),
    };
}
