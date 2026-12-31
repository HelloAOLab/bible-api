import { describe, expect, it } from 'vitest';
import { tokenScope, type Scope } from '../src/db/schema.js';
import { GroupIdSchema, TokenIdSchema, UserIdSchema } from '../src/ids.js';
import {
    can,
    readableGroups,
    REQUIREMENTS,
    type Action,
    type Decision,
    type GroupAction,
    type OtherAction,
    type Role,
} from '../src/policy.js';
import type { Principal } from '../src/principal.js';

const GROUP = GroupIdSchema.parse(crypto.randomUUID());
const OTHER_GROUP = GroupIdSchema.parse(crypto.randomUUID());
const ROLES = ['admin', 'owner', 'editor', 'user'] as const;
const SCOPES = tokenScope.enumValues;

/**
 * Who can do what, written out separately from policy.ts so that a mistake there is caught.
 * The roles that are allowed: (a)dmin, (o)wner, (e)ditor, any signed-in (u)ser.
 */
const EXPECTED: Record<Action, [roles: string, scope: Scope]> = {
    'self.read': ['aoeu', 'read'],
    'token.create': ['aoeu', 'read'],
    'token.revoke': ['aoeu', 'read'],
    'invite.accept': ['aoeu', 'read'],
    'resource.read_public': ['aoeu', 'read'],
    'resource.read_draft': ['aoe', 'read'],
    'resource.create': ['aoe', 'write'],
    'resource.update': ['aoe', 'write'],
    'resource.delete': ['aoe', 'publish'],
    'resource.publish': ['aoe', 'publish'],
    'resource.move': ['a', 'admin'],
    'resource.adopt': ['a', 'admin'],
    'resource.approve': ['a', 'admin'],
    'resource.restore': ['a', 'admin'],
    'proposal.create': ['aoeu', 'write'],
    'source.read': ['aoe', 'read'],
    'source.purge': ['a', 'admin'],
    'group.read': ['aoe', 'read'],
    'group.create': ['a', 'admin'],
    'group.update': ['ao', 'members'],
    'group.set_approval': ['a', 'admin'],
    'group.archive': ['a', 'admin'],
    'member.invite': ['ao', 'members'],
    'member.update_role': ['ao', 'members'],
    'member.remove': ['ao', 'members'],
    'member.leave': ['aoe', 'members'],
    'audit.read': ['aoe', 'read'],
    'audit.read_all': ['a', 'admin'],
    'admin.read': ['a', 'admin'],
    'admin.grant': ['a', 'admin'],
    'upstream.manage': ['admin', 'admin'],
    'system.sync': ['a', 'admin'],
};
const SESSION_ONLY: Action[] = [
    'token.create',
    'token.revoke',
    'invite.accept',
];
const PLATFORM: Action[] = [
    'group.create',
    'audit.read_all',
    'admin.read',
    'admin.grant',
    'upstream.manage',
    'system.sync',
];
const ACTIONS = Object.keys(EXPECTED) as Action[];

function principal(role: Role, token?: Partial<Principal>): Principal {
    return {
        userId: UserIdSchema.parse(crypto.randomUUID()),
        isAdmin: role === 'admin',
        memberships: new Map(
            role === 'owner' || role === 'editor' ? [[GROUP, role]] : []
        ),
        scopes: new Set(SCOPES),
        tokenGroupIds: null,
        tokenId: null,
        clientName: null,
        via: 'web',
        ...token,
    };
}

function tokenOf(
    role: Role,
    scopes: Scope[],
    groups?: Principal['tokenGroupIds']
) {
    return principal(role, {
        scopes: new Set(scopes),
        tokenGroupIds: groups ?? null,
        tokenId: TokenIdSchema.parse(crypto.randomUUID()),
        via: 'api',
    });
}

function isGroupAction(action: Action): action is GroupAction {
    return REQUIREMENTS[action].area === 'group';
}

function decide(who: Principal, action: Action, groupId = GROUP): Decision {
    return isGroupAction(action)
        ? can(who, action, { groupId, origin: 'publisher' })
        : can(who, action satisfies OtherAction);
}

describe.each(ACTIONS)('%s', (action) => {
    const [allowedRoles, scope] = EXPECTED[action];

    describe.each(ROLES)('as %s', (role) => {
        const allowed = allowedRoles.includes(role.charAt(0));

        it(`is ${allowed ? 'allowed' : 'denied'} while signed in`, () => {
            expect(decide(principal(role), action).allowed).toBe(allowed);
        });

        it.each(SCOPES)('follows the matrix with only the %s scope', (s) => {
            const decision = decide(tokenOf(role, [s]), action);
            if (!allowed) {
                expect(decision).toEqual({
                    allowed: false,
                    reason: 'forbidden',
                });
            } else if (SESSION_ONLY.includes(action)) {
                expect(decision).toEqual({
                    allowed: false,
                    reason: 'session_required',
                });
            } else if (s === scope) {
                expect(decision).toEqual({ allowed: true });
            } else {
                expect(decision).toEqual({
                    allowed: false,
                    reason: 'insufficient_scope',
                    requiredScope: scope,
                });
            }
        });

        it('is limited to the groups of the token', () => {
            const inGroup = tokenOf(role, [...SCOPES], new Set([GROUP]));
            const elsewhere = tokenOf(
                role,
                [...SCOPES],
                new Set([OTHER_GROUP])
            );
            const possible = allowed && !SESSION_ONLY.includes(action);
            expect(decide(inGroup, action).allowed).toBe(
                possible && !PLATFORM.includes(action)
            );
            expect(decide(elsewhere, action).allowed).toBe(
                possible && !PLATFORM.includes(action) && !isGroupAction(action)
            );
        });

        it('does not carry over to other groups', () => {
            expect(decide(principal(role), action, OTHER_GROUP).allowed).toBe(
                isGroupAction(action) ? role === 'admin' : allowed
            );
        });
    });
});

it('refuses to change resources that the CLI publishes', () => {
    const changes = [
        'resource.update',
        'resource.delete',
        'resource.publish',
    ] as const;
    for (const action of changes) {
        expect(
            can(principal('admin'), action, { groupId: GROUP, origin: 'cli' })
        ).toEqual({ allowed: false, reason: 'cli_managed' });
    }
    // These only change who it belongs to.
    for (const action of ['resource.adopt', 'resource.move'] as const) {
        expect(
            can(principal('admin'), action, { groupId: GROUP, origin: 'cli' })
        ).toEqual({ allowed: true });
    }
});

it('lists the groups that can be read', () => {
    const limited = new Set([OTHER_GROUP]);
    expect(readableGroups(principal('admin'))).toBe('all');
    expect(readableGroups(principal('owner'))).toEqual([GROUP]);
    expect(readableGroups(principal('user'))).toEqual([]);
    expect(readableGroups(tokenOf('admin', ['read'], limited))).toEqual([
        OTHER_GROUP,
    ]);
    expect(readableGroups(tokenOf('owner', ['read'], limited))).toEqual([]);
    expect(readableGroups(tokenOf('owner', ['write']))).toEqual([]);
});
