import { z } from '@hono/zod-openapi';
import { ScopeSchema } from '../api-schemas.js';
import type { Database } from '../db/client.js';
import { PublisherError } from '../errors.js';
import { GroupIdSchema } from '../ids.js';
import { authorize } from '../policy.js';
import type { Principal } from '../principal.js';
import { mutate, recordAudit, type ServiceContext } from './context.js';

// The apps that people have connected through MCP. The OAuth library stores them, along with their tokens.

/** What is stored for the list. It isn't encrypted, unlike the tokens. */
export const ConnectionMetadataSchema = z.object({
    clientName: z.string(),
    groupIds: z.array(GroupIdSchema).nullable(),
});
export type ConnectionMetadata = z.infer<typeof ConnectionMetadataSchema>;

export type Connection = ConnectionMetadata & {
    id: string;
    scopes: z.infer<typeof ScopeSchema>[];
    createdAt: string;
};

export async function listConnections({
    principal,
    oauth,
}: ServiceContext): Promise<Connection[]> {
    authorize(principal, 'self.read');
    const connections: Connection[] = [];
    let cursor: string | undefined;
    do {
        const page = await oauth.listUserGrants(principal.userId, {
            ...(cursor && { cursor }),
        });
        for (const { id, scope, metadata, createdAt } of page.items) {
            connections.push({
                id,
                ...ConnectionMetadataSchema.parse(metadata),
                scopes: z.array(ScopeSchema).parse(scope),
                createdAt: new Date(createdAt * 1000).toISOString(),
            });
        }
        cursor = page.cursor;
    } while (cursor);
    return connections.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

/** Disconnects an app. Its tokens stop working within a minute, which is how long KV takes. */
export async function revokeConnection(
    ctx: ServiceContext,
    id: string
): Promise<void> {
    authorize(ctx.principal, 'token.revoke');
    const connection = (await listConnections(ctx)).find((c) => c.id === id);
    if (!connection) {
        throw new PublisherError({ code: 'not_found', what: 'connection' });
    }
    // First, because it can be repeated. If the rest fails, the app is disconnected without a trace in the log.
    await ctx.oauth.revokeGrant(id, ctx.principal.userId);
    await mutate(ctx, () =>
        Promise.resolve({
            result: undefined,
            audit: {
                action: 'connection.revoke',
                target: `connection/${id}`,
                groupId: null,
                details: { clientName: connection.clientName },
            },
        })
    );
}

/** Records that someone connected an app. */
export async function recordConnection(
    db: Database,
    principal: Principal,
    clientId: string,
    details: ConnectionMetadata & { scopes: string[] }
): Promise<void> {
    await db.transaction((tx) =>
        recordAudit(tx, principal, {
            action: 'connection.create',
            target: `user/${principal.userId}`,
            groupId: null,
            details: { clientId, ...details },
        })
    );
}
