import { z } from '@hono/zod-openapi';
import { ResourceKindSchema } from '../api-schemas.js';
import { PublisherError } from '../errors.js';
import { ResourceIdSchema } from '../ids.js';
import type { ServiceContext } from './context.js';
import { createLinkToken, type LinkType } from './links.js';
import type { ResourceKey } from './resources.js';
import { assertNotPurged, getSource } from './sources.js';

const TargetSchema = z.object({
    kind: ResourceKindSchema,
    id: ResourceIdSchema,
    number: z.number(),
    /** Null for a zip with all files. */
    path: z.string().nullable(),
});

/** Agents get these for files that are too large for them to read. */
export const DOWNLOAD_LINK: LinkType<typeof TargetSchema> = {
    prefix: 'fubd_',
    name: 'download',
    lifetimeS: 15 * 60,
    target: TargetSchema,
};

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
    const { token, expiresAt } = await createLinkToken(ctx, DOWNLOAD_LINK, {
        kind: key.kind,
        id: key.id,
        number,
        path,
    });
    return { url: `${ctx.publisherUrl}/downloads/${token}`, expiresAt };
}
