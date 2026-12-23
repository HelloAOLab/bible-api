import { folderOf } from '@helloao/publisher/api-paths.js';
import { revisionMessage } from '@helloao/publisher/inputs.js';
import { Link, useNavigate } from '@tanstack/react-router';
import { useMemo } from 'react';
import { z } from 'zod';
import { api, type Job, type Schemas } from '../api/client.js';
import {
    ButtonLink,
    Buttons,
    ConfirmButton,
    CopyField,
} from '../components/action.js';
import { checkOnSubmit, useAppForm } from '../components/form.js';
import { JobProgress } from '../components/job.js';
import {
    Badge,
    Badges,
    ErrorNotice,
    Loaded,
    Notice,
    PageHeading,
    Section,
    Time,
    type Tone,
} from '../components/page.js';
import { useMe } from '../components/shell.js';
import { columnsFor, DataTable } from '../components/table.js';
import { StatusBadge } from './resources.js';

type Resource = Schemas['Resource'];
type Key = Pick<Resource, 'kind' | 'id'>;
type RevisionState = Schemas['Revision']['state'];

/** A revision, and whether there is a source version with the same number. */
interface Version {
    number: number;
    revision: Schemas['RevisionSummary'];
    message: string;
    createdAt: string;
    isLive: boolean;
    hasSources: boolean;
}

const STATES = {
    open: ['Not finished', 'warning'],
    queued: ['Being checked', 'info'],
    processing: ['Being checked', 'info'],
    ready: ['Ready', 'good'],
    failed: ['Has errors', 'bad'],
    published: ['Published before', 'info'],
    superseded: ['Published before', 'info'],
    purged: ['Removed', 'warning'],
} as const satisfies Record<RevisionState, [string, Tone]>;

type Publishable = Pick<Schemas['Revision'], 'state' | 'contentSha256'>;

const canBePublished = ({ state, contentSha256 }: Publishable) =>
    // It loses its contents if the ID of the translation changes, because the ID is part of them.
    contentSha256 !== null &&
    (state === 'ready' || state === 'published' || state === 'superseded');

export function describeState(revision: Publishable): [string, Tone] {
    return revision.state === 'superseded' && !canBePublished(revision)
        ? ['Out of date', 'warning']
        : [...STATES[revision.state]];
}

/** Whether a revision can be published. If it was before, that's a rollback. */
export const publishability = (revision: Publishable) =>
    !canBePublished(revision)
        ? null
        : revision.state === 'ready'
          ? 'new'
          : 'earlier';

/** Someone else may be publishing a version, or it's still going on. */
const WATCH = { refetchInterval: 10_000 };

const helper = columnsFor<Version & { resource: Key }>();
const COLUMNS = helper.columns([
    helper.accessor('number', {
        header: 'Version',
        cell: ({ row: { original }, getValue }) => (
            <Link
                to="/revisions/$revisionId"
                params={{ revisionId: original.revision.id }}
            >
                Version {getValue()}
            </Link>
        ),
    }),
    helper.display({
        id: 'status',
        header: 'Status',
        cell: ({ row: { original } }) => {
            if (original.isLive) {
                return <Badge tone="good">In the API now</Badge>;
            }
            const [text, tone] = describeState(original.revision);
            return <Badge tone={tone}>{text}</Badge>;
        },
    }),
    helper.accessor('message', {
        header: 'What changed',
        cell: ({ row: { original }, getValue }) => (
            <>
                {getValue()}{' '}
                {original.number > 1 && publishability(original.revision) && (
                    <Link
                        to="/revisions/$revisionId/changes"
                        params={{ revisionId: original.revision.id }}
                    >
                        Changes in version {original.number}
                    </Link>
                )}
            </>
        ),
    }),
    helper.accessor('createdAt', {
        header: 'Created',
        cell: ({ getValue }) => <Time value={getValue()} />,
    }),
    helper.display({
        id: 'sources',
        header: 'Files',
        cell: ({ row: { original } }) =>
            original.hasSources && (
                <Link
                    to="/resources/$kind/$id/sources/$number"
                    params={{ ...original.resource, number: original.number }}
                >
                    Files of version {original.number}
                </Link>
            ),
    }),
    helper.display({
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row: { original } }) =>
            !original.isLive &&
            publishability(original.revision) && (
                <Link
                    to="/revisions/$revisionId/publish"
                    params={{ revisionId: original.revision.id }}
                >
                    {publishability(original.revision) === 'earlier'
                        ? `Go back to version ${original.number}`
                        : `Publish version ${original.number}`}
                </Link>
            ),
    }),
]);

function mergeVersions(
    resource: Resource,
    revisions: Schemas['RevisionSummary'][],
    sources: Schemas['SourceVersion'][]
) {
    const available = new Set(
        sources.filter((s) => s.purgedAt === null).map((s) => s.number)
    );
    const key = { kind: resource.kind, id: resource.id };
    return revisions
        .map((revision) => ({
            resource: key,
            number: revision.number,
            revision,
            message: revision.message,
            createdAt: revision.createdAt,
            isLive: revision.id === resource.liveRevisionId,
            hasSources: available.has(revision.number),
        }))
        .sort((a, b) => b.number - a.number);
}

export function ResourcePage({ kind, id, apiUrl }: Key & { apiUrl: string }) {
    const { can } = useMe();
    const query = api.useQuery(
        'get',
        '/v1/resources/{kind}/{id}',
        { params: { path: { kind, id } } },
        WATCH
    );
    const resource = query.data;
    const isMember =
        resource !== undefined && can('resource.read_draft', resource);
    const canChange =
        resource !== undefined &&
        resource.status !== 'deleted' &&
        can('resource.update', resource);
    return (
        <Loaded query={query}>
            {(resource) => (
                <>
                    <PageHeading
                        title={id}
                        actions={
                            isMember && (
                                <ButtonLink
                                    to="/resources/$kind/$id/settings"
                                    params={{ kind, id }}
                                >
                                    Settings
                                </ButtonLink>
                            )
                        }
                    >
                        <Belongs groupId={resource.groupId} />
                    </PageHeading>
                    <Badges>
                        <StatusBadge status={resource.status} />
                        {resource.origin === 'cli' && (
                            <Badge>Managed by AO Lab’s tools</Badge>
                        )}
                    </Badges>
                    {resource.origin === 'cli' && isMember && (
                        <Notice>
                            An admin has to hand this over before it can be
                            changed here.
                        </Notice>
                    )}
                    <Address resource={resource} apiUrl={apiUrl} />
                    {isMember ? (
                        <Versions resource={resource} canChange={canChange} />
                    ) : (
                        <p>Only the members of its group can see more.</p>
                    )}
                </>
            )}
        </Loaded>
    );
}

/** Where apps get it from. */
function Address({ resource, apiUrl }: { resource: Resource; apiUrl: string }) {
    const { kind, id, status } = resource;
    if (status === 'deleted') {
        return null;
    }
    const url = `${apiUrl}${folderOf(kind, id)}books.json`;
    return (
        <Section title="Address in the API">
            {status === 'published' ? (
                <>
                    <CopyField label="List of books" value={url} />
                    <p>
                        <a href={url} target="_blank" rel="noreferrer">
                            Open the list of books
                        </a>
                    </p>
                </>
            ) : (
                <p>
                    Once it’s published, it will be at{' '}
                    <code className="wrap-anywhere">{url}</code>
                </p>
            )}
        </Section>
    );
}

/** The group that something belongs to. Its name is only known to its members. */
export function Belongs({ groupId }: { groupId: string }) {
    const { can } = useMe();
    const { data } = api.useQuery(
        'get',
        '/v1/groups/{groupId}',
        { params: { path: { groupId } } },
        { enabled: can('group.read', { groupId }) }
    );
    return data ? (
        <Link to="/groups/$groupId" params={{ groupId }}>
            {data.name}
        </Link>
    ) : (
        <Link to="/resources">Translations</Link>
    );
}

function Versions({
    resource,
    canChange,
}: {
    resource: Resource;
    canChange: boolean;
}) {
    const params = { path: { kind: resource.kind, id: resource.id } };
    const revisions = api.useQuery(
        'get',
        '/v1/resources/{kind}/{id}/revisions',
        { params },
        WATCH
    );
    const sources = api.useQuery('get', '/v1/resources/{kind}/{id}/sources', {
        params,
    });
    const versions = useMemo(
        () =>
            revisions.data &&
            sources.data &&
            mergeVersions(
                resource,
                revisions.data.revisions,
                sources.data.versions
            ),
        [resource, revisions.data, sources.data]
    );
    return (
        <Loaded
            query={{
                data: versions,
                error: revisions.error ?? sources.error,
                refetch: revisions.refetch,
            }}
        >
            {(versions) => (
                <>
                    {canChange && resource.kind === 'translation' && (
                        <NewVersion resource={resource} versions={versions} />
                    )}
                    {resource.kind !== 'translation' && (
                        <Notice>
                            Commentaries and datasets can’t be uploaded here
                            yet.
                        </Notice>
                    )}
                    <Section title="Versions">
                        <DataTable
                            caption="Versions"
                            columns={COLUMNS}
                            data={versions}
                            empty="Nothing has been uploaded yet."
                        />
                    </Section>
                </>
            )}
        </Loaded>
    );
}

function NewVersion({
    resource,
    versions,
}: {
    resource: Resource;
    versions: Version[];
}) {
    const navigate = useNavigate();
    const open = versions.find((v) => v.revision.state === 'open');
    const last = versions.find((v) => v.hasSources);
    const create = api.useMutation(
        'post',
        '/v1/resources/{kind}/{id}/revisions',
        {
            onSuccess: ({ id }) =>
                navigate({
                    to: '/revisions/$revisionId',
                    params: { revisionId: id },
                }),
        }
    );
    const form = useAppForm({
        defaultValues: { message: '', keep: true },
        validationLogic: checkOnSubmit,
        validators: {
            onDynamic: z.object({
                message: revisionMessage,
                keep: z.boolean(),
            }),
        },
        onSubmit: async ({ value: { message, keep } }) => {
            await create
                .mutateAsync({
                    params: { path: { kind: resource.kind, id: resource.id } },
                    body: {
                        message,
                        ...(keep && last && { fromVersion: last.number }),
                    },
                })
                .catch(() => undefined);
        },
    });
    return (
        <Section title="New version">
            {open && (
                <Notice tone="warning">
                    <p>
                        Version {open.number} isn’t finished.{' '}
                        <Link
                            to="/revisions/$revisionId"
                            params={{ revisionId: open.revision.id }}
                        >
                            Continue with version {open.number}
                        </Link>
                    </p>
                </Notice>
            )}
            <form.AppForm>
                <form.Form label="New version">
                    <form.AppField name="message">
                        {(field) => (
                            <field.TextField label="What changes? (optional)" />
                        )}
                    </form.AppField>
                    {last && (
                        <form.AppField name="keep">
                            {(field) => (
                                <field.CheckboxField
                                    label={`Start with the files of version ${last.number}`}
                                    hint="Then you only have to upload the ones that change"
                                />
                            )}
                        </form.AppField>
                    )}
                    <ErrorNotice error={create.error} />
                    <form.SubmitButton>Start a new version</form.SubmitButton>
                </form.Form>
            </form.AppForm>
        </Section>
    );
}

export function ResourceSettingsPage({ kind, id }: Key) {
    const { can } = useMe();
    const query = api.useQuery('get', '/v1/resources/{kind}/{id}', {
        params: { path: { kind, id } },
    });
    return (
        <Loaded query={query}>
            {(resource) => {
                const isDeleted = resource.status === 'deleted';
                const canChange =
                    !isDeleted && can('resource.update', resource);
                return (
                    <>
                        <PageHeading title={`Settings of ${id}`}>
                            <Link
                                to="/resources/$kind/$id"
                                params={{ kind, id }}
                            >
                                {id}
                            </Link>
                        </PageHeading>
                        {canChange && <SettingsForm resource={resource} />}
                        {can('resource.adopt', resource) &&
                            resource.origin === 'cli' && (
                                <ChangeGroup resource={resource} type="adopt" />
                            )}
                        {can('resource.move', resource) && !isDeleted && (
                            <ChangeGroup resource={resource} type="move" />
                        )}
                        {isDeleted && can('resource.restore', resource) && (
                            <Restore resource={resource} />
                        )}
                        <Remove resource={resource} />
                    </>
                );
            }}
        </Loaded>
    );
}

function SettingsForm({ resource }: { resource: Resource }) {
    const navigate = useNavigate();
    // It can't be changed once people use it.
    const canRename =
        resource.status === 'draft' && resource.approvedAt === null;
    const update = api.useMutation('patch', '/v1/resources/{kind}/{id}', {
        onSuccess: async ({ kind, id }) => {
            if (id !== resource.id) {
                await navigate({
                    to: '/resources/$kind/$id/settings',
                    params: { kind, id },
                    replace: true,
                });
            }
        },
    });
    const form = useAppForm({
        defaultValues: {
            id: resource.id,
            isPublic: resource.sourcesVisibility === 'public',
        },
        validationLogic: checkOnSubmit,
        validators: {
            onDynamic: z.object({
                id: z.string().trim().min(1, 'Choose an ID'),
                isPublic: z.boolean(),
            }),
        },
        onSubmit: async ({ value }) => {
            const id = value.id.trim();
            await update
                .mutateAsync({
                    params: { path: { kind: resource.kind, id: resource.id } },
                    body: {
                        sourcesVisibility: value.isPublic ? 'public' : 'group',
                        ...(id !== resource.id && { id }),
                    },
                })
                .catch(() => undefined);
        },
    });
    return (
        <Section>
            <form.AppForm>
                <form.Form>
                    {canRename && (
                        <form.AppField name="id">
                            {(field) => (
                                <field.TextField
                                    label="ID"
                                    hint="Versions that were checked before have to be uploaded again after a change, because the ID is part of them."
                                />
                            )}
                        </form.AppField>
                    )}
                    <form.AppField name="isPublic">
                        {(field) => (
                            <field.CheckboxField
                                label="Everyone can download the uploaded files"
                                hint="Otherwise only the group can. This includes every version."
                            />
                        )}
                    </form.AppField>
                    <ErrorNotice error={update.error} />
                    {update.isSuccess && <Notice tone="good">Saved.</Notice>}
                    <form.SubmitButton>Save</form.SubmitButton>
                </form.Form>
            </form.AppForm>
        </Section>
    );
}

function ChangeGroup({
    resource,
    type,
}: {
    resource: Resource;
    type: 'adopt' | 'move';
}) {
    const groups = api.useQuery('get', '/v1/groups');
    const move = api.useMutation('post', '/v1/resources/{kind}/{id}/move');
    const adopt = api.useMutation('post', '/v1/resources/{kind}/{id}/adopt');
    const action = { move, adopt }[type];
    const form = useAppForm({
        defaultValues: { groupId: resource.groupId },
        onSubmit: async ({ value }) => {
            await action
                .mutateAsync({
                    params: { path: { kind: resource.kind, id: resource.id } },
                    body: value,
                })
                .catch(() => undefined);
        },
    });
    const title =
        type === 'move' ? 'Move to another group' : 'Hand over to a group';
    return (
        <Section title={title}>
            {type === 'adopt' && (
                <p>
                    From then on, the group publishes it, and AO Lab’s tools
                    leave it alone.
                </p>
            )}
            <form.AppForm>
                <form.Form label={title}>
                    <form.AppField name="groupId">
                        {(field) => (
                            <field.SelectField
                                label="Group"
                                options={(groups.data?.groups ?? [])
                                    .filter((g) => !g.archivedAt)
                                    .map((g) => ({
                                        value: g.id,
                                        label: g.name,
                                    }))}
                            />
                        )}
                    </form.AppField>
                    <ErrorNotice error={action.error} />
                    <form.SubmitButton>
                        {type === 'move' ? 'Move' : 'Hand over'}
                    </form.SubmitButton>
                </form.Form>
            </form.AppForm>
        </Section>
    );
}

function Restore({ resource }: { resource: Resource }) {
    const restore = api.useMutation(
        'post',
        '/v1/resources/{kind}/{id}/restore'
    );
    return (
        <Section title="Bring it back">
            <ConfirmButton
                label="Restore"
                title={`Restore ${resource.id}?`}
                action={restore}
                onConfirm={(close) => {
                    restore.mutate(
                        {
                            params: {
                                path: { kind: resource.kind, id: resource.id },
                            },
                        },
                        { onSuccess: close }
                    );
                }}
            >
                <p>It isn’t published again by itself.</p>
            </ConfirmButton>
        </Section>
    );
}

/** Takes a resource out of the API, or deletes it. */
function Remove({ resource }: { resource: Resource }) {
    const { can } = useMe();
    const navigate = useNavigate();
    const params = { path: { kind: resource.kind, id: resource.id } };
    const unpublish = api.useMutation(
        'post',
        '/v1/resources/{kind}/{id}/unpublish'
    );
    const remove = api.useMutation('delete', '/v1/resources/{kind}/{id}');
    const job: Job | null | undefined = remove.data ?? unpublish.data;
    const isPublished = resource.status === 'published';
    return (
        <Section title="Remove">
            {job && <JobProgress jobId={job.id} />}
            <Buttons>
                {isPublished && can('resource.publish', resource) && (
                    <ConfirmButton
                        label="Take out of the API"
                        title={`Take ${resource.id} out of the API?`}
                        confirmLabel="Take it out"
                        danger
                        action={unpublish}
                        onConfirm={(close) => {
                            unpublish.mutate({ params }, { onSuccess: close });
                        }}
                    >
                        <p>
                            Apps that use it stop working with it. Its versions
                            stay here, so you can publish it again.
                        </p>
                    </ConfirmButton>
                )}
                {resource.status !== 'deleted' &&
                    can('resource.delete', resource) && (
                        <ConfirmButton
                            look="danger"
                            label="Delete"
                            title={`Delete ${resource.id}?`}
                            danger
                            action={remove}
                            onConfirm={(close) => {
                                remove.mutate(
                                    { params },
                                    {
                                        onSuccess: (job) => {
                                            close();
                                            if (!job) {
                                                void navigate({
                                                    to: '/groups/$groupId',
                                                    params: {
                                                        groupId:
                                                            resource.groupId,
                                                    },
                                                });
                                            }
                                        },
                                    }
                                );
                            }}
                        >
                            <p>
                                {isPublished &&
                                    'It is taken out of the API, so apps that use it stop working with it. '}
                                Its ID can’t be used again. Only an admin can
                                bring it back.
                            </p>
                        </ConfirmButton>
                    )}
            </Buttons>
        </Section>
    );
}
