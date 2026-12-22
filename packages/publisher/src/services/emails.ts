import { sql } from 'drizzle-orm';
import type { Database, Transaction } from '../db/client.js';
import type { UserId } from '../ids.js';

export interface UserEmail {
    email: string | null;
    verified: boolean;
}

/** Gets the email addresses that people sign in with. They are always lowercase. */
export async function getEmails(
    db: Database | Transaction,
    userIds: readonly UserId[]
): Promise<Map<UserId, UserEmail>> {
    if (userIds.length === 0) {
        return new Map();
    }
    const rows = await db.execute<{
        user_id: UserId;
        email: string | null;
        verified: boolean;
    }>(
        sql`select user_id, email, verified from publisher_private.user_emails(${`{${userIds.join(',')}}`}::uuid[])`
    );
    return new Map(
        rows.map((r) => [r.user_id, { email: r.email, verified: r.verified }])
    );
}
