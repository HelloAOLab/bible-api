import type { Database, Transaction } from '../db/client.js';
import { auditLog, type AuditVia, type ResourceKind } from '../db/schema.js';
import type { GroupId, JobId, ResourceId, TokenId, UserId } from '../ids.js';
import type { Principal } from '../principal.js';
import type { SourceRepository } from '../storage/source-repository.js';
import type { UploadSigner } from '../storage/upload-signer.js';
import type { Mailer } from './mailer.js';

/** What the services need to read things that can be public. Nobody has to be signed in for those. */
export interface ReadContext {
    readonly db: Database;
    readonly principal: Principal | null;
    readonly sources: SourceRepository;
}

/** What the services need to handle a request. The REST and MCP adapters both make one. */
export interface ServiceContext extends ReadContext {
    readonly principal: Principal;
    /** Has the uploads of revisions that weren't submitted yet, and the parsed files. */
    readonly staging: R2Bucket;
    /** Null if this environment has no credentials for it. */
    readonly uploadSigner: UploadSigner | null;
    /** Starts the workflow that imports the job's revision. */
    readonly startImport: (jobId: JobId) => Promise<void>;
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
    | 'revision.create'
    | 'revision.update'
    | 'revision.submit'
    | 'source.store'
    | 'source.purge'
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
 * What workflows do on behalf of a user is recorded with `recordAudit()`.
 */
export async function mutate<T>(
    { db, principal }: ServiceContext,
    change: (tx: Transaction) => Promise<{ result: T; audit: AuditEntry }>
): Promise<T> {
    return await db.transaction(async (tx) => {
        const { result, audit } = await change(tx);
        await recordAudit(tx, principal, audit);
        return result;
    });
}

/** Adds an entry to the audit log. Services use `mutate()` instead. */
export async function recordAudit(
    tx: Transaction,
    actor: {
        userId: UserId;
        via: AuditVia;
        tokenId: TokenId | null;
    },
    audit: AuditEntry
) {
    await tx.insert(auditLog).values({
        actorUserId: actor.userId,
        via: actor.via,
        tokenId: actor.tokenId,
        action: audit.action,
        groupId: audit.groupId,
        target: audit.target,
        details: audit.details ?? {},
    });
}

export function resourceTarget(kind: ResourceKind, id: ResourceId) {
    return `${kind}/${id}` as const;
}
