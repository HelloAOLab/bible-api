import { Link } from '@tanstack/react-router';
import { api, type Schemas } from '../api/client.js';
import { ConfirmButton } from '../components/action.js';
import { JobProgress } from '../components/job.js';
import { Loaded, PageHeading, Time } from '../components/page.js';
import { ReasonButton } from '../components/reason.js';
import { useMe } from '../components/shell.js';
import { columnsFor, DataTable } from '../components/table.js';

type Approval = Schemas['Approval'];

const helper = columnsFor<Approval>();
const COLUMNS = helper.columns([
    helper.accessor('resourceId', {
        header: 'ID',
        cell: ({ row: { original }, getValue }) => (
            <Link
                to="/revisions/$revisionId"
                params={{ revisionId: original.revisionId }}
            >
                {getValue()}
            </Link>
        ),
    }),
    helper.accessor('requestedAt', {
        header: 'Asked for',
        cell: ({ getValue }) => <Time value={getValue()} withTime />,
    }),
    helper.display({
        id: 'decision',
        header: 'Decision',
        cell: ({ row: { original } }) => <Decision approval={original} />,
    }),
]);

const STATES = {
    pending: 'Waiting',
    approved: 'Approved',
    rejected: 'Refused',
    withdrawn: 'Withdrawn',
} as const satisfies Record<Approval['state'], string>;

export function ApprovalsPage({ state }: { state: Approval['state'] }) {
    const query = api.useQuery('get', '/v1/approvals', {
        params: { query: { state } },
    });
    return (
        <>
            <PageHeading title="Approvals" />
            <p>
                An admin looks at each new translation before it is published
                for the first time.
            </p>
            <nav className="tabs" aria-label="Approvals">
                {(Object.keys(STATES) as Approval['state'][]).map((s) => (
                    <Link
                        key={s}
                        to="/approvals"
                        search={s === 'pending' ? {} : { state: s }}
                        activeOptions={{ exact: true }}
                    >
                        {STATES[s]}
                    </Link>
                ))}
            </nav>
            <Loaded query={query}>
                {({ approvals }) => (
                    <DataTable
                        caption="Approvals"
                        columns={COLUMNS}
                        data={approvals}
                        empty={
                            state === 'pending'
                                ? 'Nothing is waiting for approval.'
                                : 'There are none.'
                        }
                    />
                )}
            </Loaded>
        </>
    );
}

function Decision({ approval }: { approval: Approval }) {
    const { me } = useMe();
    const { id: approvalId, resourceId, revisionId, state } = approval;
    const params = { path: { approvalId } };
    const approve = api.useMutation(
        'post',
        '/v1/approvals/{approvalId}/approve'
    );
    const reject = api.useMutation('post', '/v1/approvals/{approvalId}/reject');
    if (approve.data) {
        return <JobProgress jobId={approve.data.job.id} />;
    }
    if (state !== 'pending') {
        return (
            <>
                {STATES[state]}
                {approval.decidedAt && (
                    <>
                        {' on '}
                        <Time value={approval.decidedAt} />
                    </>
                )}
                {approval.reason && `: ${approval.reason}`}
            </>
        );
    }
    return (
        <div className="buttons">
            <Link to="/revisions/$revisionId/preview" params={{ revisionId }}>
                Preview {resourceId}
            </Link>
            {me.isAdmin && (
                <>
                    <ConfirmButton
                        look="link"
                        label={`Approve ${resourceId}`}
                        title={`Approve ${resourceId}?`}
                        confirmLabel="Approve and publish"
                        action={approve}
                        onConfirm={(close) => {
                            approve.mutate({ params }, { onSuccess: close });
                        }}
                    >
                        <p>
                            It is published right away. Later versions don’t
                            need an approval.
                        </p>
                    </ConfirmButton>
                    <ReasonButton
                        look="link"
                        label={`Refuse ${resourceId}`}
                        title={`Refuse ${resourceId}?`}
                        confirmLabel="Refuse"
                        action={reject}
                        onConfirm={(reason, close) => {
                            reject.mutate(
                                { params, body: { reason } },
                                { onSuccess: close }
                            );
                        }}
                    >
                        <p>The group can read why, change it, and ask again.</p>
                    </ReasonButton>
                </>
            )}
        </div>
    );
}
