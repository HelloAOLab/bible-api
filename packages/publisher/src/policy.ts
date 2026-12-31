import type { ResourceOrigin, Scope } from './db/schema.js';
import { PublisherError } from './errors.js';
import type { GroupId } from './ids.js';
import type { Principal } from './principal.js';

/**
 * Every authorization decision is made in this file.
 */
export type Action =
    | 'self.read'
    | 'token.create'
    | 'token.revoke'
    | 'invite.accept'
    | 'resource.read_public'
    | 'resource.read_draft'
    | 'resource.create'
    | 'resource.update'
    | 'resource.delete'
    | 'resource.publish'
    | 'resource.move'
    | 'resource.adopt'
    | 'resource.approve'
    | 'resource.restore'
    | 'proposal.create'
    | 'source.read'
    | 'source.purge'
    | 'group.read'
    | 'group.create'
    | 'group.update'
    | 'group.set_approval'
    | 'group.archive'
    | 'member.invite'
    | 'member.update_role'
    | 'member.remove'
    | 'member.leave'
    | 'audit.read'
    | 'audit.read_all'
    | 'admin.read'
    | 'admin.grant'
    | 'upstream.manage'
    | 'system.sync';

/**
 * The role that a principal has for a target. "user" is anyone who is signed in and isn't a member of the target's group.
 */
export type Role = 'admin' | 'owner' | 'editor' | 'user';

export type Rule = 'allow' | 'deny';

const EVERYONE = {
    admin: 'allow',
    owner: 'allow',
    editor: 'allow',
    user: 'allow',
} as const;
const MEMBERS = { ...EVERYONE, user: 'deny' } as const;
const OWNERS = { ...MEMBERS, editor: 'deny' } as const;
const ADMINS = { ...OWNERS, owner: 'deny' } as const;

/** What each role can do. */
export const MATRIX = {
    'self.read': EVERYONE,
    'token.create': EVERYONE,
    'token.revoke': EVERYONE,
    'invite.accept': EVERYONE,
    'resource.read_public': EVERYONE,
    'resource.read_draft': MEMBERS,
    'resource.create': MEMBERS,
    'resource.update': MEMBERS,
    'resource.delete': MEMBERS,
    'resource.publish': MEMBERS,
    'resource.move': ADMINS,
    'resource.adopt': ADMINS,
    'resource.approve': ADMINS,
    'resource.restore': ADMINS,
    'proposal.create': EVERYONE,
    'source.read': MEMBERS,
    'source.purge': ADMINS,
    'group.read': MEMBERS,
    'group.create': ADMINS,
    'group.update': OWNERS,
    'group.set_approval': ADMINS,
    'group.archive': ADMINS,
    'member.invite': OWNERS,
    'member.update_role': OWNERS,
    'member.remove': OWNERS,
    'member.leave': MEMBERS,
    'audit.read': MEMBERS,
    'audit.read_all': ADMINS,
    'admin.read': ADMINS,
    'admin.grant': ADMINS,
    'upstream.manage': ADMINS,
    'system.sync': ADMINS,
} as const satisfies Record<Action, Record<Role, Rule>>;

interface Requirement {
    /** The scope that a token needs. People who are signed in have every scope. */
    readonly scope: Scope;
    /**
     * What the action affects. A token that is limited to groups can't be used for platform actions.
     * - group: one group and what it contains. The target must have a group.
     * - self: only the user who makes the request.
     * - public: things that anyone can see.
     * - platform: everything else.
     */
    readonly area: 'group' | 'self' | 'public' | 'platform';
    /** Whether tokens can't be used at all. Otherwise a token could be used to get a more powerful one. */
    readonly session?: true;
    /** Whether the action changes a resource, which isn't possible while the CLI publishes it. */
    readonly changesResource?: true;
}

export const REQUIREMENTS = {
    'self.read': { scope: 'read', area: 'self' },
    'token.create': { scope: 'read', area: 'self', session: true },
    'token.revoke': { scope: 'read', area: 'self', session: true },
    'invite.accept': { scope: 'read', area: 'self', session: true },
    'resource.read_public': { scope: 'read', area: 'public' },
    'resource.read_draft': { scope: 'read', area: 'group' },
    'resource.create': { scope: 'write', area: 'group' },
    'resource.update': { scope: 'write', area: 'group', changesResource: true },
    'resource.delete': {
        scope: 'publish',
        area: 'group',
        changesResource: true,
    },
    'resource.publish': {
        scope: 'publish',
        area: 'group',
        changesResource: true,
    },
    'resource.move': { scope: 'admin', area: 'group' },
    'resource.adopt': { scope: 'admin', area: 'group' },
    'resource.approve': { scope: 'admin', area: 'group' },
    'resource.restore': { scope: 'admin', area: 'group' },
    /** A proposal belongs to the person who makes it. Accepting it is `resource.update`. */
    'proposal.create': { scope: 'write', area: 'self' },
    'source.read': { scope: 'read', area: 'group' },
    'source.purge': { scope: 'admin', area: 'group' },
    'group.read': { scope: 'read', area: 'group' },
    'group.create': { scope: 'admin', area: 'platform' },
    'group.update': { scope: 'members', area: 'group' },
    'group.set_approval': { scope: 'admin', area: 'group' },
    'group.archive': { scope: 'admin', area: 'group' },
    'member.invite': { scope: 'members', area: 'group' },
    'member.update_role': { scope: 'members', area: 'group' },
    'member.remove': { scope: 'members', area: 'group' },
    'member.leave': { scope: 'members', area: 'group' },
    'audit.read': { scope: 'read', area: 'group' },
    'audit.read_all': { scope: 'admin', area: 'platform' },
    'admin.read': { scope: 'admin', area: 'platform' },
    'admin.grant': { scope: 'admin', area: 'platform' },
    /** What all translations are updated from. */
    'upstream.manage': { scope: 'admin', area: 'platform' },
    /** What the CLI does when it publishes to the same destination. */
    'system.sync': { scope: 'admin', area: 'platform' },
} as const satisfies Record<Action, Requirement>;

type ActionIn<A extends Requirement['area']> = {
    [K in Action]: (typeof REQUIREMENTS)[K]['area'] extends A ? K : never;
}[Action];

/** Actions on a group need to say which group. */
export type GroupAction = ActionIn<'group'>;
export type OtherAction = Exclude<Action, GroupAction>;

export interface Target {
    readonly groupId: GroupId;
    /** Who publishes the resource, for actions on resources. */
    readonly origin?: ResourceOrigin;
}

export type Decision =
    | { allowed: true }
    | {
          allowed: false;
          reason: 'forbidden' | 'session_required' | 'cli_managed';
      }
    | {
          allowed: false;
          reason: 'insufficient_scope';
          requiredScope: Scope;
      };

export function roleFor(principal: Principal, groupId: GroupId | null): Role {
    if (principal.isAdmin) {
        return 'admin';
    }
    return (groupId && principal.memberships.get(groupId)) || 'user';
}

/**
 * Decides whether the principal can do the action. Tokens can never do more than the user who made them.
 */
export function can(principal: Principal, action: OtherAction): Decision;
export function can(
    principal: Principal,
    action: GroupAction,
    target: Target
): Decision;
export function can(
    principal: Principal,
    action: Action,
    target?: Target
): Decision {
    const requirement: Requirement = REQUIREMENTS[action];
    const groupId = target?.groupId ?? null;

    if (MATRIX[action][roleFor(principal, groupId)] === 'deny') {
        return { allowed: false, reason: 'forbidden' };
    }
    if (requirement.session && principal.via !== 'web') {
        return { allowed: false, reason: 'session_required' };
    }
    if (principal.tokenGroupIds) {
        const covered =
            requirement.area === 'group'
                ? groupId !== null && principal.tokenGroupIds.has(groupId)
                : requirement.area !== 'platform';
        if (!covered) {
            return { allowed: false, reason: 'forbidden' };
        }
    }
    if (!principal.scopes.has(requirement.scope)) {
        return {
            allowed: false,
            reason: 'insufficient_scope',
            requiredScope: requirement.scope,
        };
    }
    if (requirement.changesResource && target?.origin === 'cli') {
        return { allowed: false, reason: 'cli_managed' };
    }
    return { allowed: true };
}

function check(decision: Decision): void {
    if (decision.allowed) {
        return;
    }
    throw new PublisherError(
        decision.reason === 'insufficient_scope'
            ? {
                  code: 'insufficient_scope',
                  requiredScope: decision.requiredScope,
              }
            : { code: decision.reason }
    );
}

/** Throws unless the principal can do the action. */
export function authorize(principal: Principal, action: OtherAction): void {
    check(can(principal, action));
}

/** Throws unless the principal can do the action on the target. */
export function authorizeFor(
    principal: Principal,
    action: GroupAction,
    target: Target
): void {
    check(can(principal, action, target));
}

/**
 * Gets the groups whose contents (drafts, members, audit log) the principal can read, or "all".
 * Used to filter lists in the database.
 */
export function readableGroups(principal: Principal): 'all' | GroupId[] {
    if (principal.isAdmin) {
        return principal.tokenGroupIds ? [...principal.tokenGroupIds] : 'all';
    }
    return [...principal.memberships.keys()].filter(
        (id) => can(principal, 'group.read', { groupId: id }).allowed
    );
}
