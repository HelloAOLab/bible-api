import type { AuditVia, GroupRole, Scope } from './db/schema.js';
import type { GroupId, TokenId, UserId } from './ids.js';

/**
 * Who is making a request, and what their credential allows.
 * The admin flag and the memberships are read from the database for every request.
 */
export interface Principal {
    readonly userId: UserId;
    readonly isAdmin: boolean;
    readonly memberships: ReadonlyMap<GroupId, GroupRole>;
    readonly scopes: ReadonlySet<Scope>;
    /** The groups that the token is limited to, or null if it isn't limited. */
    readonly tokenGroupIds: ReadonlySet<GroupId> | null;
    /** The personal access token, or null for people who are signed in. */
    readonly tokenId: TokenId | null;
    /** The name of the token or MCP client, or null for people who are signed in. */
    readonly clientName: string | null;
    /** `system` is for what the publisher does on its own on behalf of a user. */
    readonly via: AuditVia;
}
