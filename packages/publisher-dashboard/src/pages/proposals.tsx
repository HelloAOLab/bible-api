import {
    isRecording,
    parseAudioPlace,
} from '@helloao/publisher/audio-paths.js';
import { proposalMessage } from '@helloao/publisher/inputs.js';
import { UPLOAD_LIFETIME_DAYS } from '@helloao/publisher/limits.js';
import { useIsMutating, useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useEffect, useMemo, useState } from 'react';
import { z } from 'zod';
import { api, type Schemas } from '../api/client.js';
import { getProposedRecording, UPLOAD } from '../api/files.js';
import { Button, Buttons, ConfirmButton } from '../components/action.js';
import { AudioEditor } from '../components/audio.js';
import { checkOnSubmit, useAppForm } from '../components/form.js';
import {
    Badge,
    Badges,
    count,
    ErrorNotice,
    formatSize,
    Loaded,
    Notice,
    PageHeading,
    Section,
    Time,
    VersionNote,
    type Tone,
} from '../components/page.js';
import { ReasonButton } from '../components/reason.js';
import { Nav, NavLink, useMe } from '../components/shell.js';
import { columnsFor, DataTable } from '../components/table.js';
import { capitalize, WORDS } from '../lib/words.js';
import { nameOf } from './group.js';

type Proposal = Schemas['Proposal'];
type Details = Schemas['ProposalDetails'];
type ProposalFile = Schemas['RevisionFile'];

const STATES = {
    open: ['Not sent yet', 'warning'],
    submitted: ['Waiting for the group', 'info'],
    accepted: ['Accepted', 'good'],
    rejected: ['Declined', 'bad'],
    withdrawn: ['Withdrawn', 'info'],
    expired: ['Expired', 'info'],
} as const satisfies Record<Proposal['state'], readonly [string, Tone]>;

const helper = columnsFor<Proposal>();
const COLUMNS = helper.columns([
    helper.accessor('resourceId', {
        header: 'For',
        cell: ({ row: { original }, getValue }) => (
            <Link
                to="/proposals/$proposalId"
                params={{ proposalId: original.id }}
            >
                {getValue()}
            </Link>
        ),
    }),
    helper.accessor((p) => p.summary?.readers.map((r) => r.reader).join(', '), {
        id: 'readers',
        header: 'Readers',
    }),
    helper.accessor(
        (p) => p.summary?.readers.reduce((sum, r) => sum + r.chapters, 0),
        { id: 'chapters', header: 'Recordings' }
    ),
    helper.accessor((p) => nameOf({ ...p.proposer, userId: p.createdBy }), {
        id: 'proposer',
        header: 'From',
    }),
    helper.accessor('createdAt', {
        header: 'Started',
        cell: ({ getValue }) => <Time value={getValue()} />,
    }),
    helper.accessor('state', {
        header: 'State',
        cell: ({ getValue }) => {
            const [label, tone] = STATES[getValue()];
            return <Badge tone={tone}>{label}</Badge>;
        },
    }),
]);

const TABS = {
    submitted: 'Waiting',
    own: 'Yours',
    accepted: 'Accepted',
    rejected: 'Declined',
    expired: 'Expired',
} as const;
type Tab = keyof typeof TABS;

export function ProposalsPage({ show }: { show: Tab }) {
    const query = api.useQuery('get', '/v1/proposals', {
        params: {
            query: {
                limit: 200,
                ...(show === 'own' ? { role: 'proposer' } : { state: show }),
            },
        },
    });
    return (
        <>
            <PageHeading title="Proposals" />
            <p>
                Anyone can propose audio for a{' '}
                <Link to="/resources">translation or an author</Link>, from its
                page. The group that manages it listens to it, and decides.
            </p>
            <Nav label="Proposals">
                {(Object.keys(TABS) as Tab[]).map((tab) => (
                    <NavLink
                        key={tab}
                        to="/proposals"
                        search={tab === 'submitted' ? {} : { show: tab }}
                        activeOptions={{ exact: true }}
                    >
                        {TABS[tab]}
                    </NavLink>
                ))}
            </Nav>
            <Loaded query={query}>
                {({ proposals }) => (
                    <DataTable
                        caption="Proposals"
                        columns={COLUMNS}
                        data={proposals}
                        empty={
                            show === 'submitted'
                                ? 'Nothing is waiting for a decision.'
                                : 'There are none.'
                        }
                    />
                )}
            </Loaded>
        </>
    );
}

/** Tells the group about the proposals for one of its resources. */
export function WaitingProposals({
    resource: { kind, id },
}: {
    resource: Schemas['Resource'];
}) {
    const query = api.useQuery('get', '/v1/proposals', {
        params: { query: { state: 'submitted', role: 'reviewer', limit: 200 } },
    });
    const waiting = query.data?.proposals.filter(
        (p) => p.kind === kind && p.resourceId === id
    );
    return waiting?.map((p) => (
        <Notice key={p.id}>
            <p>
                {nameOf({ ...p.proposer, userId: p.createdBy })} has proposed
                audio.{' '}
                <Link to="/proposals/$proposalId" params={{ proposalId: p.id }}>
                    Listen and decide
                </Link>
            </p>
        </Notice>
    ));
}

/** For people who aren't in the group that something belongs to. */
export function ProposeAudio({ resource }: { resource: Schemas['Resource'] }) {
    const { kind, id, origin } = resource;
    const navigate = useNavigate();
    const create = api.useMutation(
        'post',
        '/v1/resources/{kind}/{id}/proposals',
        {
            onSuccess: (proposal) =>
                navigate({
                    to: '/proposals/$proposalId',
                    params: { proposalId: proposal.id },
                }),
        }
    );
    const form = useAppForm({
        defaultValues: { message: '' },
        validationLogic: checkOnSubmit,
        validators: { onDynamic: z.object({ message: proposalMessage }) },
        onSubmit: async ({ value }) => {
            await create
                .mutateAsync({ params: { path: { kind, id } }, body: value })
                .catch(() => undefined);
        },
    });
    if ((kind !== 'translation' && kind !== 'author') || origin === 'cli') {
        return null;
    }
    return (
        <Section title="Propose audio">
            <p>
                Have you recorded {kind === 'author' ? 'a text of ' : ''}
                {id}? You can upload it here, with a file for each{' '}
                {WORDS[kind].chapter}. The group that manages it listens to it,
                and decides whether it’s added. They can see your name and your
                email address.
            </p>
            <form.AppForm>
                <form.Form label="Propose audio">
                    <form.AppField name="message">
                        {(field) => (
                            <field.TextField
                                label="About the recording"
                                hint="Say who reads, and that they allow everybody to use and share it. Everything in the API is free to use."
                                multiline
                            />
                        )}
                    </form.AppField>
                    <ErrorNotice error={create.error} />
                    <form.SubmitButton>Choose the files</form.SubmitButton>
                </form.Form>
            </form.AppForm>
        </Section>
    );
}

export function ProposalPage({ proposalId }: { proposalId: string }) {
    const query = api.useQuery('get', '/v1/proposals/{proposalId}', {
        params: { path: { proposalId } },
    });
    const { me } = useMe();
    return (
        <Loaded query={query}>
            {(details) => {
                const { proposal } = details;
                const { state, kind, resourceId: id } = proposal;
                const [label, tone] = STATES[state];
                const isOwn = proposal.createdBy === me.userId;
                return (
                    <>
                        <PageHeading title={`Audio for ${id}`}>
                            <Link
                                to="/resources/$kind/$id"
                                params={{ kind, id }}
                            >
                                {id}
                            </Link>
                        </PageHeading>
                        <Badges>
                            <Badge tone={tone}>{label}</Badge>
                        </Badges>
                        <VersionNote message={proposal.message} />
                        {!isOwn && <From proposal={proposal} />}
                        <Outcome proposal={proposal} isOwn={isOwn} />
                        {state === 'open' && <Editor details={details} />}
                        {state === 'submitted' && (
                            <>
                                {details.effect && (
                                    <Decision details={details} />
                                )}
                                {isOwn && (
                                    <Buttons>
                                        <Withdraw proposalId={proposalId} />
                                    </Buttons>
                                )}
                                <Files details={details} />
                            </>
                        )}
                    </>
                );
            }}
        </Loaded>
    );
}

function From({ proposal: { proposer, createdBy } }: { proposal: Proposal }) {
    return (
        <p>
            From {nameOf({ ...proposer, userId: createdBy })}
            {proposer.email && proposer.displayName && ` (${proposer.email})`}
        </p>
    );
}

function Outcome({ proposal, isOwn }: { proposal: Proposal; isOwn: boolean }) {
    const { me } = useMe();
    const { state, reason, revisionId } = proposal;
    switch (state) {
        case 'submitted':
            return (
                isOwn && (
                    <Notice>
                        The group has {UPLOAD_LIFETIME_DAYS} days to decide. You
                        get an email when they do.
                    </Notice>
                )
            );
        case 'accepted':
            return (
                <Notice tone="good">
                    <p>
                        It was added to a new version. It’s in the API once the
                        group publishes that.{' '}
                        {revisionId && (!isOwn || me.isAdmin) && (
                            <Link
                                to="/revisions/$revisionId"
                                params={{ revisionId }}
                            >
                                Go to the new version
                            </Link>
                        )}
                    </p>
                </Notice>
            );
        case 'rejected':
            return (
                <Notice tone="bad">
                    <p>The group has declined it: {reason}</p>
                </Notice>
            );
        case 'expired':
            return (
                <Notice tone="warning">
                    Nobody has decided on it for {UPLOAD_LIFETIME_DAYS} days, so
                    its files were deleted.
                </Notice>
            );
        case 'open':
        case 'withdrawn':
            return null;
    }
}

/** Where people add the files, and send them. */
function Editor({ details: { proposal, files } }: { details: Details }) {
    const { id: proposalId } = proposal;
    const params = { path: { proposalId } };
    const submit = api.useMutation('post', '/v1/proposals/{proposalId}/submit');
    const isUploading = useIsMutating({ mutationKey: UPLOAD }) > 0;
    const problem = isUploading
        ? 'Wait until the files have been added.'
        : files.length === 0
          ? 'Add files first.'
          : null;
    return (
        <>
            <Section title="Audio">
                <AudioEditor
                    target={{ proposalId }}
                    kind={proposal.kind}
                    files={files}
                >
                    <p>
                        Add the recordings, and timings that say when the{' '}
                        {proposal.kind === 'author'
                            ? 'words are spoken'
                            : 'verses start'}{' '}
                        if you have them. You can leave out{' '}
                        {WORDS[proposal.kind].chapter}s.
                    </p>
                </AudioEditor>
            </Section>
            <Section title="Send it">
                {problem && <p>{problem}</p>}
                <ErrorNotice error={submit.error} />
                <Buttons>
                    {!problem && (
                        <Button
                            look="main"
                            busy={submit.isPending}
                            onClick={() => {
                                submit.mutate({ params });
                            }}
                        >
                            Send to the group
                        </Button>
                    )}
                    <Withdraw proposalId={proposalId} />
                </Buttons>
            </Section>
        </>
    );
}

function Withdraw({ proposalId }: { proposalId: string }) {
    const withdraw = api.useMutation(
        'post',
        '/v1/proposals/{proposalId}/withdraw'
    );
    return (
        <ConfirmButton
            danger
            label="Withdraw"
            title="Withdraw this proposal?"
            action={withdraw}
            onConfirm={(close) => {
                withdraw.mutate(
                    { params: { path: { proposalId } } },
                    { onSuccess: close }
                );
            }}
        >
            <p>The files that you have uploaded are deleted.</p>
        </ConfirmButton>
    );
}

function Decision({ details: { proposal, effect } }: { details: Details }) {
    const params = { path: { proposalId: proposal.id } };
    const navigate = useNavigate();
    const accept = api.useMutation(
        'post',
        '/v1/proposals/{proposalId}/accept',
        {
            onSuccess: ({ proposal: { revisionId } }) =>
                revisionId &&
                navigate({
                    to: '/revisions/$revisionId',
                    params: { revisionId },
                }),
        }
    );
    const reject = api.useMutation('post', '/v1/proposals/{proposalId}/reject');
    return (
        <Section title="Decide">
            <p>
                Listen to a few chapters first. If you accept it, the files are
                added to version {effect?.fromVersion}, as a new version. It’s
                checked, and you can look at it before you publish it.
            </p>
            {effect && effect.replaces > 0 && (
                <Notice tone="warning">
                    {count(effect.replaces, 'file')} of the same reader would be
                    replaced.
                </Notice>
            )}
            <Buttons>
                <ConfirmButton
                    look="main"
                    label="Accept"
                    title="Accept this audio?"
                    action={accept}
                    onConfirm={(close) => {
                        accept.mutate({ params }, { onSuccess: close });
                    }}
                >
                    <p>
                        Only do this if everybody may use and share it. Ask{' '}
                        {proposal.proposer.email ?? 'the person who made it'} if
                        you’re not sure.
                    </p>
                </ConfirmButton>
                <ReasonButton
                    label="Decline"
                    title="Decline this audio?"
                    action={reject}
                    onConfirm={(reason, close) => {
                        reject.mutate(
                            { params, body: { reason } },
                            { onSuccess: close }
                        );
                    }}
                >
                    <p>
                        The person who made it gets the reason by email. The
                        files are deleted.
                    </p>
                </ReasonButton>
            </Buttons>
        </Section>
    );
}

const fileHelper = columnsFor<ProposalFile>();
const placeOf = (kind: Proposal['kind'], path: string) => {
    const at = parseAudioPlace(kind, path);
    return at
        ? kind === 'author'
            ? `${at.bookId}, part ${at.chapter}`
            : `${at.bookId} ${at.chapter}`
        : path;
};

function Files({ details: { proposal, files } }: { details: Details }) {
    const { id: proposalId, kind } = proposal;
    const columns = useMemo(
        () =>
            fileHelper.columns([
                fileHelper.accessor(
                    (f) => parseAudioPlace(kind, f.path)?.reader,
                    {
                        id: 'reader',
                        header: kind === 'author' ? 'Audio' : 'Reader',
                    }
                ),
                fileHelper.accessor((f) => placeOf(kind, f.path), {
                    id: 'chapter',
                    header: capitalize(WORDS[kind].chapter),
                }),
                fileHelper.accessor('size', {
                    header: 'Size',
                    cell: ({ getValue }) => formatSize(getValue()),
                }),
                fileHelper.display({
                    id: 'content',
                    header: 'Content',
                    cell: ({ row: { original } }) =>
                        isRecording(original.path) ? (
                            <Listen
                                proposalId={proposalId}
                                path={original.path}
                                place={placeOf(kind, original.path)}
                            />
                        ) : (
                            'Timings'
                        ),
                }),
            ]),
        [kind, proposalId]
    );
    return (
        <Section title="Files">
            <DataTable
                caption="Files"
                columns={columns}
                data={files}
                empty="There are no files."
            />
        </Section>
    );
}

/** Loads a recording once somebody wants to listen to it. */
function Listen({
    proposalId,
    path,
    place,
}: {
    proposalId: string;
    path: string;
    place: string;
}) {
    const [isWanted, setIsWanted] = useState(false);
    const recording = useQuery({
        queryKey: ['proposed recording', proposalId, path],
        queryFn: () => getProposedRecording(proposalId, path),
        enabled: isWanted,
        // It can't change.
        staleTime: Infinity,
        gcTime: 0,
    });
    if (recording.data) {
        return <Player recording={recording.data} label={place} />;
    }
    return (
        <>
            <Button
                look="link"
                busy={recording.isFetching}
                onClick={() => {
                    setIsWanted(true);
                    if (recording.isError) {
                        void recording.refetch();
                    }
                }}
            >
                Listen <span className="sr-only">to {place}</span>
            </Button>
            <ErrorNotice error={recording.error} />
        </>
    );
}

export function Player({
    recording,
    label,
}: {
    recording: Blob;
    label: string;
}) {
    const [url, setUrl] = useState<string>();
    useEffect(() => {
        const created = URL.createObjectURL(recording);
        // eslint-disable-next-line react-hooks/set-state-in-effect -- the address has to be given back
        setUrl(created);
        return () => {
            URL.revokeObjectURL(created);
        };
    }, [recording]);
    return <audio controls autoPlay src={url} aria-label={label} />;
}
