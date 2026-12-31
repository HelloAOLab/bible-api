import { describeTargets } from '@helloao/publisher/targets.js';
import { Link, useNavigate } from '@tanstack/react-router';
import { api, type Schemas } from '../api/client.js';
import { Buttons, ConfirmButton } from '../components/action.js';
import { JobProgress } from '../components/job.js';
import { Loaded, PageHeading, Time, VersionNote } from '../components/page.js';
import { ReasonButton } from '../components/reason.js';
import { Nav, NavLink, useMe } from '../components/shell.js';
import { columnsFor, DataTable } from '../components/table.js';
import { listTargetNames } from '../components/targets.js';

type Approval = Schemas['ApprovalRequest'];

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
    helper.accessor('number', { header: 'Version' }),
    helper.accessor('message', {
        header: 'What changed',
        cell: ({ getValue }) => <VersionNote message={getValue()} />,
    }),
    helper.accessor('targets', {
        header: 'For',
        cell: ({ getValue }) => listTargetNames(getValue()),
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
    revoked: 'Revoked',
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
                for the first time, and again if its approval is revoked. The
                same goes for something that was only in the private API, and is
                meant for the Free Use Bible API now.
            </p>
            <Nav label="Approvals">
                {(Object.keys(STATES) as Approval['state'][]).map((s) => (
                    <NavLink
                        key={s}
                        to="/approvals"
                        search={s === 'pending' ? {} : { state: s }}
                        activeOptions={{ exact: true }}
                    >
                        {STATES[s]}
                    </NavLink>
                ))}
            </Nav>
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
    const navigate = useNavigate();
    const revoke = api.useMutation(
        'post',
        '/v1/approvals/{approvalId}/revoke',
        {
            // It isn't in this list any more.
            onSuccess: () =>
                navigate({ to: '/approvals', search: { state: 'revoked' } }),
        }
    );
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
                {state === 'approved' && me.isAdmin && (
                    <Buttons>
                        <ReasonButton
                            look="link"
                            label={`Revoke approval of ${resourceId}`}
                            title={`Revoke the approval of ${resourceId}?`}
                            confirmLabel="Revoke"
                            action={revoke}
                            onConfirm={(reason) => {
                                revoke.mutate({ params, body: { reason } });
                            }}
                        >
                            <p>
                                If it’s in the API, it is taken out, so apps
                                that use it stop working with it. It needs a new
                                approval before it can be published again. The
                                group can read why.
                            </p>
                        </ReasonButton>
                    </Buttons>
                )}
            </>
        );
    }
    return (
        <Buttons>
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
                            It is published to{' '}
                            {describeTargets(approval.targets)}, right away.
                            Later versions don’t need an approval, unless you
                            revoke this one.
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
        </Buttons>
    );
}
