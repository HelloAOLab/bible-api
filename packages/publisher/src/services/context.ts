import type { Database, Transaction } from '../db/client.js';
import { auditLog, type ResourceKind } from '../db/schema.js';
import type { GroupId, ResourceId } from '../ids.js';
import type { Principal } from '../principal.js';
import type { Mailer } from './mailer.js';

/** What the services need to handle a request. The REST and MCP adapters both make one. */
export interface ServiceContext {
    readonly db: Database;
    readonly principal: Principal;
    readonly mailer: Mailer;
    readonly dashboardUrl: string;
}

/** Every change that the audit log records. */
export type AuditAction =
    | 'group.create'
    | 'group.update'
    | 'member.update_role'
    | 'member.remove'
    | 'member.leave'
    | 'invite.create'
    | 'invite.revoke'
    | 'invite.accept'
    | 'token.create'
    | 'token.revoke'
    | 'resource.create'
    | 'resource.update'
    | 'resource.delete'
    | 'resource.move'
    | 'admin.grant'
    | 'admin.revoke';

export type AuditTarget =
    | `group/${string}`
    | `user/${string}`
    | `invite/${string}`
    | `token/${string}`
    | `${ResourceKind}/${string}`;

export interface AuditEntry {
    action: AuditAction;
    target: AuditTarget;
    groupId: GroupId | null;
    details?: Record<string, unknown>;
}

/**
 * Makes a change and records it in the audit log, in one transaction.
 * This is the only way that services write to the database, so no change can be made without an audit entry.
 */
export async function mutate<T>(
    { db, principal }: ServiceContext,
    change: (tx: Transaction) => Promise<{ result: T; audit: AuditEntry }>
): Promise<T> {
    return await db.transaction(async (tx) => {
        const { result, audit } = await change(tx);
        await tx.insert(auditLog).values({
            actorUserId: principal.userId,
            via: principal.via,
            tokenId: principal.tokenId,
            action: audit.action,
            groupId: audit.groupId,
            target: audit.target,
            details: audit.details ?? {},
        });
        return result;
    });
}

export function resourceTarget(kind: ResourceKind, id: ResourceId) {
    return `${kind}/${id}` as const;
}
