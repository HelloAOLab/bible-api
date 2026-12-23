import {
    groupDescription,
    groupName,
    inviteEmail,
    slug,
} from '@helloao/publisher/inputs.js';
import { Link, useNavigate } from '@tanstack/react-router';
import { useMemo, type ReactNode } from 'react';
import { z } from 'zod';
import { api, type Schemas } from '../api/client.js';
import {
    Button,
    ButtonLink,
    Buttons,
    ConfirmButton,
    CopyField,
} from '../components/action.js';
import { checkOnSubmit, useAppForm } from '../components/form.js';
import {
    Badge,
    ErrorNotice,
    Loaded,
    Notice,
    PageHeading,
    Section,
    Time,
} from '../components/page.js';
import { Nav, NavLink, useMe } from '../components/shell.js';
import { columnsFor, DataTable } from '../components/table.js';
import { AuditPage } from './audit.js';
import { ResourceTable } from './resources.js';

type Group = Schemas['Group'];
type Member = Schemas['Member'];

export const nameOf = (person: {
    displayName: string | null;
    email: string | null;
    userId: string;
}) => person.displayName ?? person.email ?? person.userId;

/** What every page of a group has: its name, and the links to the others. */
function GroupPage({
    groupId,
    actions,
    children,
}: {
    groupId: string;
    actions?: ReactNode;
    children: (group: Group) => ReactNode;
}) {
    const query = api.useQuery('get', '/v1/groups/{groupId}', {
        params: { path: { groupId } },
    });
    const params = { groupId };
    return (
        <Loaded query={query}>
            {(group) => (
                <>
                    <PageHeading title={group.name} actions={actions}>
                        <Link to="/">Groups</Link>
                    </PageHeading>
                    {group.archivedAt && (
                        <Notice tone="warning">
                            This group is archived, so nothing in it can be
                            changed.
                        </Notice>
                    )}
                    <Nav label="Group">
                        <NavLink
                            to="/groups/$groupId"
                            params={params}
                            activeOptions={{ exact: true }}
                        >
                            Translations
                        </NavLink>
                        <NavLink to="/groups/$groupId/members" params={params}>
                            Members
                        </NavLink>
                        <NavLink to="/groups/$groupId/audit" params={params}>
                            Activity
                        </NavLink>
                        <NavLink to="/groups/$groupId/settings" params={params}>
                            Settings
                        </NavLink>
                    </Nav>
                    {children(group)}
                </>
            )}
        </Loaded>
    );
}

export function GroupResourcesPage({ groupId }: { groupId: string }) {
    const query = api.useQuery('get', '/v1/resources', {
        params: { query: { group: groupId, limit: 200 } },
    });
    return (
        <GroupPage
            groupId={groupId}
            actions={
                <ButtonLink
                    look="main"
                    to="/resources/new"
                    search={{ group: groupId }}
                >
                    New translation
                </ButtonLink>
            }
        >
            {(group) => (
                <>
                    {group.description && <p>{group.description}</p>}
                    <Loaded query={query}>
                        {({ resources, next }) => (
                            <>
                                <ResourceTable
                                    resources={resources}
                                    empty="This group has no translations yet."
                                />
                                {next && (
                                    <p>
                                        There are more. Search for them under{' '}
                                        <Link to="/resources">
                                            Translations
                                        </Link>
                                        .
                                    </p>
                                )}
                            </>
                        )}
                    </Loaded>
                </>
            )}
        </GroupPage>
    );
}

export function GroupAuditPage({
    groupId,
    ...search
}: {
    groupId: string;
    before?: number | undefined;
    target?: string | undefined;
}) {
    return (
        <GroupPage groupId={groupId}>
            {() => <AuditPage groupId={groupId} {...search} />}
        </GroupPage>
    );
}

const memberColumns = columnsFor<Member>();
const inviteColumns = columnsFor<Schemas['Invite']>();

export function GroupMembersPage({ groupId }: { groupId: string }) {
    const { can } = useMe();
    const params = { path: { groupId } };
    const members = api.useQuery('get', '/v1/groups/{groupId}/members', {
        params,
    });
    const columns = useMemo(
        () =>
            memberColumns.columns([
                memberColumns.accessor(nameOf, { id: 'name', header: 'Name' }),
                memberColumns.accessor('email', { header: 'Email address' }),
                memberColumns.accessor('role', { header: 'Role' }),
                memberColumns.accessor('createdAt', {
                    header: 'Since',
                    cell: ({ getValue }) => <Time value={getValue()} />,
                }),
                memberColumns.display({
                    id: 'actions',
                    header: () => <span className="sr-only">Actions</span>,
                    cell: ({ row }) => (
                        <MemberActions
                            groupId={groupId}
                            member={row.original}
                        />
                    ),
                }),
            ]),
        [groupId]
    );
    return (
        <GroupPage groupId={groupId}>
            {({ archivedAt }) => (
                <>
                    <p>
                        Editors can do everything with the group’s translations.
                        Owners can also manage its members and settings.
                    </p>
                    <Loaded query={members}>
                        {({ members }) => (
                            <DataTable
                                caption="Members"
                                columns={columns}
                                data={members}
                                empty="This group has no members."
                            />
                        )}
                    </Loaded>
                    {!archivedAt && can('member.invite', { groupId }) && (
                        <Invites groupId={groupId} />
                    )}
                </>
            )}
        </GroupPage>
    );
}

function MemberActions({
    groupId,
    member,
}: {
    groupId: string;
    member: Member;
}) {
    const { me, can } = useMe();
    const navigate = useNavigate();
    const name = nameOf(member);
    const path = { groupId, userId: member.userId };
    const update = api.useMutation(
        'patch',
        '/v1/groups/{groupId}/members/{userId}'
    );
    const remove = api.useMutation(
        'delete',
        '/v1/groups/{groupId}/members/{userId}'
    );
    const grantAdmin = api.useMutation('put', '/v1/admins/{userId}');
    const isMe = member.userId === me.userId;
    const newRole = member.role === 'owner' ? 'editor' : 'owner';
    return (
        <Buttons>
            {can('member.update_role', { groupId }) && (
                <ConfirmButton
                    look="link"
                    label={`Make ${isMe ? 'yourself' : name} an ${newRole}`}
                    title="Change the role?"
                    confirmLabel="Change role"
                    action={update}
                    onConfirm={(close) => {
                        update.mutate(
                            { params: { path }, body: { role: newRole } },
                            { onSuccess: close }
                        );
                    }}
                >
                    <p>
                        {newRole === 'owner'
                            ? 'Owners can invite and remove people, and change the group’s settings.'
                            : 'Editors can’t invite or remove people, or change the group’s settings.'}
                    </p>
                </ConfirmButton>
            )}
            {(isMe || can('member.remove', { groupId })) && (
                <ConfirmButton
                    look="link"
                    label={isMe ? 'Leave the group' : `Remove ${name}`}
                    title={isMe ? 'Leave the group?' : `Remove ${name}?`}
                    confirmLabel={isMe ? 'Leave' : 'Remove'}
                    danger
                    action={remove}
                    onConfirm={(close) => {
                        remove.mutate(
                            { params: { path } },
                            {
                                onSuccess: () => {
                                    close();
                                    if (isMe && !me.isAdmin) {
                                        void navigate({ to: '/' });
                                    }
                                },
                            }
                        );
                    }}
                >
                    <p>
                        {isMe ? 'You' : 'They'} can’t change the group’s
                        translations any more. What was published stays.
                    </p>
                </ConfirmButton>
            )}
            {me.isAdmin && !isMe && (
                <ConfirmButton
                    look="link"
                    label={`Make ${name} an admin`}
                    title={`Make ${name} an admin?`}
                    confirmLabel="Make admin"
                    danger
                    action={grantAdmin}
                    onConfirm={(close) => {
                        grantAdmin.mutate(
                            { params: { path: { userId: member.userId } } },
                            { onSuccess: close }
                        );
                    }}
                >
                    <p>
                        Admins can change everything in every group, and make
                        others admins.
                    </p>
                </ConfirmButton>
            )}
        </Buttons>
    );
}

const NEW_INVITE: Schemas['CreateInvite'] = { email: '', role: 'editor' };

function Invites({ groupId }: { groupId: string }) {
    const params = { path: { groupId } };
    const invites = api.useQuery('get', '/v1/groups/{groupId}/invites', {
        params,
    });
    const invite = api.useMutation('post', '/v1/groups/{groupId}/invites');
    const form = useAppForm({
        defaultValues: NEW_INVITE,
        validationLogic: checkOnSubmit,
        validators: {
            onDynamic: z.object({
                email: inviteEmail,
                role: z.enum(['owner', 'editor']),
            }),
        },
        onSubmit: async ({ value, formApi }) => {
            await invite.mutateAsync({ params, body: value }).then(
                () => {
                    formApi.reset();
                },
                () => undefined
            );
        },
    });
    const columns = useMemo(
        () =>
            inviteColumns.columns([
                inviteColumns.accessor('email', { header: 'Email address' }),
                inviteColumns.accessor('role', { header: 'Role' }),
                inviteColumns.accessor('expiresAt', {
                    header: 'Works until',
                    cell: ({ getValue }) => (
                        <Time value={getValue()} withTime />
                    ),
                }),
                inviteColumns.display({
                    id: 'actions',
                    header: () => <span className="sr-only">Actions</span>,
                    cell: ({ row }) => (
                        <RevokeInvite groupId={groupId} invite={row.original} />
                    ),
                }),
            ]),
        [groupId]
    );
    const { data } = invite;
    return (
        <Section title="Invite someone">
            <form.AppForm>
                <form.Form label="Invite someone">
                    <form.AppField name="email">
                        {(field) => (
                            <field.TextField
                                label="Email address"
                                type="email"
                                hint="They have to sign in with this address. The invite works once, for 7 days."
                            />
                        )}
                    </form.AppField>
                    <form.AppField name="role">
                        {(field) => (
                            <field.SelectField
                                label="Role"
                                options={[
                                    { value: 'editor', label: 'Editor' },
                                    { value: 'owner', label: 'Owner' },
                                ]}
                            />
                        )}
                    </form.AppField>
                    <ErrorNotice error={invite.error} />
                    <form.SubmitButton>Invite</form.SubmitButton>
                </form.Form>
            </form.AppForm>
            {data && (
                <Notice tone="good">
                    <p>
                        {data.emailSent
                            ? `We sent an email to ${data.invite.email}. You can also send them this link yourself.`
                            : `The invite for ${data.invite.email} is ready, but no email was sent. Send them this link yourself.`}
                    </p>
                    <CopyField label="Invite link" value={data.acceptUrl} />
                </Notice>
            )}
            <h3>Open invites</h3>
            <Loaded query={invites}>
                {({ invites }) => (
                    <DataTable
                        caption="Open invites"
                        columns={columns}
                        data={invites}
                        empty="Nobody is invited right now."
                    />
                )}
            </Loaded>
        </Section>
    );
}

function RevokeInvite({
    groupId,
    invite,
}: {
    groupId: string;
    invite: Schemas['Invite'];
}) {
    const revoke = api.useMutation(
        'delete',
        '/v1/groups/{groupId}/invites/{inviteId}'
    );
    return (
        <>
            <Button
                look="link"
                busy={revoke.isPending}
                onClick={() => {
                    revoke.mutate({
                        params: { path: { groupId, inviteId: invite.id } },
                    });
                }}
            >
                Revoke the invite for {invite.email}
            </Button>
            <ErrorNotice error={revoke.error} />
        </>
    );
}

export function GroupSettingsPage({ groupId }: { groupId: string }) {
    const { can } = useMe();
    return (
        <GroupPage groupId={groupId}>
            {(group) => (
                <>
                    {can('group.update', { groupId }) && !group.archivedAt ? (
                        <SettingsForm key={group.id} group={group} />
                    ) : (
                        <Section>
                            <dl className="grid gap-1 [&_dd:not(:last-child)]:mb-3 [&_dt]:font-medium">
                                <dt>Short name</dt>
                                <dd>{group.slug}</dd>
                                <dt>New translations</dt>
                                <dd>
                                    {group.requiresApproval ? (
                                        <Badge>
                                            An admin has to approve them
                                        </Badge>
                                    ) : (
                                        <Badge>
                                            Published without approval
                                        </Badge>
                                    )}
                                </dd>
                            </dl>
                        </Section>
                    )}
                    {can('group.archive', { groupId }) && (
                        <Archive group={group} />
                    )}
                </>
            )}
        </GroupPage>
    );
}

function SettingsForm({ group }: { group: Group }) {
    const { can } = useMe();
    const update = api.useMutation('patch', '/v1/groups/{groupId}');
    const canSetApproval = can('group.set_approval', { groupId: group.id });
    const form = useAppForm({
        defaultValues: {
            name: group.name,
            slug: group.slug,
            description: group.description,
            requiresApproval: group.requiresApproval,
        },
        validationLogic: checkOnSubmit,
        validators: {
            onDynamic: z.object({
                name: groupName,
                slug,
                description: groupDescription,
                requiresApproval: z.boolean(),
            }),
        },
        onSubmit: async ({ value: { requiresApproval, ...value } }) => {
            await update
                .mutateAsync({
                    params: { path: { groupId: group.id } },
                    body: {
                        ...value,
                        ...(canSetApproval && { requiresApproval }),
                    },
                })
                .catch(() => undefined);
        },
    });
    return (
        <Section>
            <form.AppForm>
                <form.Form>
                    <form.AppField name="name">
                        {(field) => <field.TextField label="Name" />}
                    </form.AppField>
                    <form.AppField name="slug">
                        {(field) => (
                            <field.TextField
                                label="Short name"
                                hint="Lowercase letters, digits and dashes"
                            />
                        )}
                    </form.AppField>
                    <form.AppField name="description">
                        {(field) => (
                            <field.TextField label="Description" multiline />
                        )}
                    </form.AppField>
                    {canSetApproval && (
                        <form.AppField name="requiresApproval">
                            {(field) => (
                                <field.CheckboxField
                                    label="An admin has to approve new translations"
                                    hint="Only the first time that each of them is published"
                                />
                            )}
                        </form.AppField>
                    )}
                    <ErrorNotice error={update.error} />
                    {update.isSuccess && <Notice tone="good">Saved.</Notice>}
                    <form.SubmitButton>Save</form.SubmitButton>
                </form.Form>
            </form.AppForm>
        </Section>
    );
}

function Archive({ group }: { group: Group }) {
    const update = api.useMutation('patch', '/v1/groups/{groupId}');
    const archived = group.archivedAt === null;
    return (
        <Section title={archived ? 'Archive the group' : 'Use the group again'}>
            <ConfirmButton
                look={archived ? 'danger' : undefined}
                label={archived ? 'Archive' : 'Restore'}
                title={archived ? 'Archive the group?' : 'Restore the group?'}
                danger={archived}
                action={update}
                onConfirm={(close) => {
                    update.mutate(
                        {
                            params: { path: { groupId: group.id } },
                            body: { archived },
                        },
                        { onSuccess: close }
                    );
                }}
            >
                <p>
                    {archived
                        ? 'Its members can’t change anything any more. Its translations stay in the API. You can undo this.'
                        : 'Its members can change its translations again.'}
                </p>
            </ConfirmButton>
        </Section>
    );
}
