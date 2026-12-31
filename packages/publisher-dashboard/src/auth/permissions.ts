import {
    can,
    type GroupAction,
    type OtherAction,
    type Target,
} from '@helloao/publisher/policy.js';
import type { Schemas } from '../api/client.js';

/** Whether someone can do something, by the same rules as the API. */
export interface Permissions {
    (action: OtherAction): boolean;
    (action: GroupAction, target: Resource): boolean;
}
type Resource = { groupId: string } & Partial<
    Pick<Schemas['Resource'], 'origin'>
>;

export function permissionsOf(me: Schemas['Me']): Permissions {
    const principal = {
        userId: me.userId,
        isAdmin: me.isAdmin,
        memberships: new Map(me.groups.map((g) => [g.id, g.role])),
        scopes: new Set(me.scopes),
        tokenGroupIds: null,
        tokenId: null,
        clientName: null,
        via: 'web',
        // The IDs of the API have their own types, which the generated client doesn't know.
    } as unknown as Parameters<typeof can>[0];
    return (action: GroupAction | OtherAction, target?: Resource) =>
        target
            ? can(principal, action as GroupAction, target as Target).allowed
            : can(principal, action as OtherAction).allowed;
}
