import {
    groupDescription,
    groupName,
    slug,
} from '@helloao/publisher/inputs.js';
import { Link, useNavigate } from '@tanstack/react-router';
import { z } from 'zod';
import { api, type Schemas } from '../api/client.js';
import { checkOnSubmit, useAppForm } from '../components/form.js';
import {
    Badge,
    ErrorNotice,
    Loaded,
    Notice,
    PageHeading,
} from '../components/page.js';
import { useMe } from '../components/shell.js';

export function GroupsPage() {
    const { me, can } = useMe();
    const query = api.useQuery('get', '/v1/groups');
    return (
        <>
            <PageHeading
                title={me.isAdmin ? 'Groups' : 'Your groups'}
                actions={
                    can('group.create') && (
                        <Link className="button" to="/groups/new">
                            New group
                        </Link>
                    )
                }
            />
            <PendingApprovals />
            <Loaded query={query}>
                {({ groups }) =>
                    groups.length === 0 ? (
                        <NoGroups />
                    ) : (
                        <ul className="cards">
                            {groups.map((group) => (
                                <GroupCard key={group.id} group={group} />
                            ))}
                        </ul>
                    )
                }
            </Loaded>
        </>
    );
}

function GroupCard({ group }: { group: Schemas['Group'] }) {
    const { me } = useMe();
    const role = me.groups.find((g) => g.id === group.id)?.role;
    return (
        <li>
            <h2>
                <Link to="/groups/$groupId" params={{ groupId: group.id }}>
                    {group.name}
                </Link>
            </h2>
            {group.description && <p>{group.description}</p>}
            <p className="badges">
                {role && <Badge>You are an {role}</Badge>}
                {group.archivedAt && <Badge tone="warning">Archived</Badge>}
            </p>
        </li>
    );
}

function NoGroups() {
    const { me } = useMe();
    return (
        <Notice>
            <p>
                You aren’t in a group yet. Translations belong to groups, so ask
                an owner of a group, or an admin, to invite{' '}
                <strong>{me.email}</strong>. Then open the link in the email.
            </p>
        </Notice>
    );
}

/** Admins should see what is waiting for them as soon as they sign in. */
function PendingApprovals() {
    const { me } = useMe();
    const { data } = api.useQuery(
        'get',
        '/v1/approvals',
        {},
        { enabled: me.isAdmin }
    );
    const waiting = data?.approvals.length ?? 0;
    return (
        waiting > 0 && (
            <Notice>
                <p>
                    <Link to="/approvals">
                        {waiting === 1
                            ? 'A new translation is waiting for approval'
                            : `${waiting} new translations are waiting for approval`}
                    </Link>
                </p>
            </Notice>
        )
    );
}

export function NewGroupPage() {
    const navigate = useNavigate();
    const create = api.useMutation('post', '/v1/groups', {
        onSuccess: ({ id }) =>
            navigate({ to: '/groups/$groupId', params: { groupId: id } }),
    });
    const form = useAppForm({
        defaultValues: {
            name: '',
            slug: '',
            description: '',
            requiresApproval: true,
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
        onSubmit: ({ value }) =>
            create.mutateAsync({ body: value }).catch(() => undefined),
    });
    return (
        <>
            <PageHeading title="New group">
                <Link to="/">Groups</Link>
            </PageHeading>
            <form.AppForm>
                <form.Form>
                    <form.AppField name="name">
                        {(field) => <field.TextField label="Name" />}
                    </form.AppField>
                    <form.AppField name="slug">
                        {(field) => (
                            <field.TextField
                                label="Short name"
                                hint="Lowercase letters, digits and dashes, such as “berean-bible”"
                            />
                        )}
                    </form.AppField>
                    <form.AppField name="description">
                        {(field) => (
                            <field.TextField
                                label="Description (optional)"
                                multiline
                            />
                        )}
                    </form.AppField>
                    <form.AppField name="requiresApproval">
                        {(field) => (
                            <field.CheckboxField
                                label="An admin has to approve new translations"
                                hint="Only the first time that each of them is published"
                            />
                        )}
                    </form.AppField>
                    <ErrorNotice error={create.error} />
                    <form.SubmitButton>Create group</form.SubmitButton>
                </form.Form>
            </form.AppForm>
        </>
    );
}
