import { z } from '@hono/zod-openapi';
import { ResourceKindSchema, ScopeSchema } from '../api-schemas.js';
import { authenticateGrant, type Grant } from '../auth/authenticate.js';
import { createSecret, hashSecret } from '../auth/secrets.js';
import type { Database } from '../db/client.js';
import { PublisherError } from '../errors.js';
import { GroupIdSchema, ResourceIdSchema, UserIdSchema } from '../ids.js';
import type { Principal } from '../principal.js';
import type { ServiceContext } from './context.js';
import type { ResourceKey } from './resources.js';
import { assertNotPurged, getSource } from './sources.js';

// Links that work without a credential for a while. Agents get them for files that are too large for them to read.

const DOWNLOAD_PREFIX = 'fubd_';
const LIFETIME_S = 15 * 60;

const LinkSchema = z.object({
    grant: z.object({
        userId: UserIdSchema,
        scopes: z.array(ScopeSchema),
        groupIds: z.array(GroupIdSchema).nullable(),
        clientName: z.string(),
    }),
    kind: ResourceKindSchema,
    id: ResourceIdSchema,
    number: z.number(),
    /** Null for a zip with all files. */
    path: z.string().nullable(),
});
export type DownloadTarget = Omit<z.infer<typeof LinkSchema>, 'grant'>;

const keyOf = async (token: string) => `download:${await hashSecret(token)}`;

/** Makes a link to a file of a source version, or to all of them as a zip. */
export async function createDownloadUrl(
    ctx: ServiceContext,
    key: ResourceKey,
    number: number,
    path: string | null
): Promise<{ url: string; expiresAt: Date }> {
    const { version, files } = await getSource(ctx, key, number);
    assertNotPurged(version);
    if (path !== null && !files.some((f) => f.path === path)) {
        throw new PublisherError({ code: 'not_found', what: 'file' });
    }
    const { userId, tokenGroupIds, clientName } = ctx.principal;
    const grant: Grant = {
        userId,
        scopes: ['read'],
        groupIds: tokenGroupIds && [...tokenGroupIds],
        clientName: clientName ?? '',
    };
    const token = createSecret(DOWNLOAD_PREFIX);
    await ctx.links.put(
        await keyOf(token),
        JSON.stringify({ grant, ...key, number, path }),
        { expirationTtl: LIFETIME_S }
    );
    return {
        url: `${ctx.publisherUrl}/downloads/${token}`,
        expiresAt: new Date(Date.now() + LIFETIME_S * 1000),
    };
}

/** Finds out what a link leads to, and who made it. They have to be allowed to read it still. */
export async function openDownloadUrl(
    db: Database,
    links: KVNamespace,
    token: string
): Promise<{ principal: Principal; target: DownloadTarget }> {
    const stored = await links.get(await keyOf(token), 'json');
    if (!stored) {
        throw new PublisherError({ code: 'not_found', what: 'link' });
    }
    const { grant, ...target } = LinkSchema.parse(stored);
    return { principal: await authenticateGrant(db, grant), target };
}
