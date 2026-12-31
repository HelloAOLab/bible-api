import { and, desc, eq, lt } from 'drizzle-orm';
import { auditLog } from '../db/schema.js';
import type { GroupId } from '../ids.js';
import { authorize, authorizeFor } from '../policy.js';
import type { ServiceContext } from './context.js';

export type AuditLogEntry = typeof auditLog.$inferSelect;

export interface ListAudit {
    /** Only admins can leave this out. */
    groupId?: GroupId | undefined;
    target?: string | undefined;
    /** The ID of the last entry of the previous page. */
    before?: number | undefined;
    limit: number;
}

/** Reads the audit log, newest first. */
export async function listAudit(
    ctx: ServiceContext,
    { groupId, target, before, limit }: ListAudit
): Promise<{ entries: AuditLogEntry[]; next: number | null }> {
    if (groupId) {
        authorizeFor(ctx.principal, 'audit.read', { groupId });
    } else {
        authorize(ctx.principal, 'audit.read_all');
    }
    const rows = await ctx.db
        .select()
        .from(auditLog)
        .where(
            and(
                groupId && eq(auditLog.groupId, groupId),
                target ? eq(auditLog.target, target) : undefined,
                before === undefined ? undefined : lt(auditLog.id, before)
            )
        )
        .orderBy(desc(auditLog.id))
        .limit(limit + 1);
    const entries = rows.slice(0, limit);
    return {
        entries,
        next: rows.length > limit ? (entries.at(-1)?.id ?? null) : null,
    };
}
