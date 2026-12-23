import { api, type Schemas } from '../api/client.js';
import { ConfirmButton } from '../components/action.js';
import { Loaded, PageHeading } from '../components/page.js';
import { useMe } from '../components/shell.js';
import { columnsFor, DataTable } from '../components/table.js';
import { nameOf } from './group.js';

type Admin = Schemas['Admin'];

const helper = columnsFor<Admin>();
const COLUMNS = helper.columns([
    helper.accessor(nameOf, { id: 'name', header: 'Name' }),
    helper.accessor('email', { header: 'Email address' }),
    helper.display({
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => <Revoke admin={row.original} />,
    }),
]);

export function AdminsPage() {
    const query = api.useQuery('get', '/v1/admins');
    return (
        <>
            <PageHeading title="Admins" />
            <p>
                Admins can change everything in every group, and approve new
                translations. You can make someone an admin on the page with the
                members of their group.
            </p>
            <Loaded query={query}>
                {({ admins }) => (
                    <DataTable
                        caption="Admins"
                        columns={COLUMNS}
                        data={admins}
                        empty="There are no admins."
                    />
                )}
            </Loaded>
        </>
    );
}

function Revoke({ admin }: { admin: Admin }) {
    const { me } = useMe();
    const revoke = api.useMutation('delete', '/v1/admins/{userId}');
    const name = nameOf(admin);
    if (admin.userId === me.userId) {
        return 'You';
    }
    return (
        <ConfirmButton
            look="link"
            label={`Remove ${name} as an admin`}
            title={`Remove ${name} as an admin?`}
            confirmLabel="Remove"
            danger
            action={revoke}
            onConfirm={(close) => {
                revoke.mutate(
                    { params: { path: { userId: admin.userId } } },
                    { onSuccess: close }
                );
            }}
        >
            <p>They stay in their groups.</p>
        </ConfirmButton>
    );
}
