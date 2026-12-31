import { expectTypeOf, it } from 'vitest';
import type { HTTP_STATUS, ErrorCode } from '../src/errors.js';
import type { GroupId, ResourceId, UserId } from '../src/ids.js';
import type {
    Action,
    GroupAction,
    MATRIX,
    OtherAction,
    Role,
    Rule,
    can,
} from '../src/policy.js';
import type { Principal } from '../src/principal.js';

it('needs a rule for every action and role', () => {
    expectTypeOf<keyof typeof MATRIX>().toEqualTypeOf<Action>();

    // A matrix without a rule for one action, or for one role, isn't accepted.
    type Matrix = Record<Action, Record<Role, Rule>>;
    expectTypeOf<Omit<Matrix, 'group.create'>>().not.toExtend<Matrix>();
    type WithoutEditor = Record<Action, Omit<Record<Role, Rule>, 'editor'>>;
    expectTypeOf<WithoutEditor>().not.toExtend<Matrix>();
});

it('needs a target for actions on groups', () => {
    expectTypeOf<GroupAction | OtherAction>().toEqualTypeOf<Action>();
    expectTypeOf<'resource.create'>().toExtend<GroupAction>();
    expectTypeOf<'group.create'>().toExtend<OtherAction>();
    expectTypeOf<[Principal, 'resource.create']>().not.toExtend<
        Parameters<typeof can>
    >();
});

it('does not mix up IDs', () => {
    expectTypeOf<GroupId>().not.toExtend<UserId>();
    expectTypeOf<string>().not.toExtend<ResourceId>();
});

it('has a status for every error', () => {
    expectTypeOf<keyof typeof HTTP_STATUS>().toEqualTypeOf<ErrorCode>();
});
