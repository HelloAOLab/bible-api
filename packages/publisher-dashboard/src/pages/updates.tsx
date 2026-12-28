import {
    PROVIDER_NAMES,
    REASON_TEXTS,
    UPDATE_MODES,
    type UpdateMode,
} from '@helloao/publisher/upstreams.js';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { z } from 'zod';
import { api, type Schemas } from '../api/client.js';
import {
    Button,
    ButtonLink,
    Buttons,
    ConfirmButton,
} from '../components/action.js';
import { checkOnSubmit, useAppForm } from '../components/form.js';
import {
    Badge,
    count,
    ErrorNotice,
    Loaded,
    Notice,
    PageHeading,
    Section,
    Time,
    type Tone,
} from '../components/page.js';
import { Nav, NavLink, useMe } from '../components/shell.js';
import { columnsFor, DataTable } from '../components/table.js';

type Connection = Schemas['Upstream'];
type Resource = Schemas['Resource'];

const MODES = {
    review: 'Get updates, and publish them after someone has looked at them',
    publish: 'Publish small updates automatically',
    off: 'Don’t look for updates',
} as const satisfies Record<UpdateMode, string>;

const modeOptions = UPDATE_MODES.map((value) => ({
    value,
    label: MODES[value],
})).sort((a) => (a.value === 'review' ? -1 : 0));
const chosenMode = z.enum(UPDATE_MODES);

const STATES = {
    idle: ['Up to date', 'good'],
    importing: ['Being checked', 'info'],
    publishing: ['Being published', 'info'],
    waiting: ['An update is waiting', 'warning'],
    failed: ['Doesn’t work', 'bad'],
} as const satisfies Record<Connection['state'], [string, Tone]>;

function StateBadge({ upstream }: { upstream: Connection }) {
    const [text, tone]: readonly [string, Tone] = upstream.goneAt
        ? ['Not there any more', 'warning']
        : upstream.state === 'idle' && !upstream.checkedAt
          ? ['Not checked yet', 'info']
          : STATES[upstream.state];
    return <Badge tone={tone}>{text}</Badge>;
}

function Reasons({ upstream }: { upstream: Connection }) {
    return (
        <>
            {upstream.error && <p>{upstream.error}</p>}
            {upstream.reasons.length > 0 && (
                <ul>
                    {upstream.reasons.map((reason) => (
                        <li key={reason}>{REASON_TEXTS[reason]}</li>
                    ))}
                </ul>
            )}
        </>
    );
}

const PATH = '/v1/resources/{kind}/{id}/upstream';

/** Where a translation is from, and what happens when it changes there. */
export function Upstream({
    resource: { kind, id },
    canChange,
}: {
    resource: Resource;
    canChange: boolean;
}) {
    const query = api.useQuery(
        'get',
        PATH,
        { params: { path: { kind, id } } },
        { refetchInterval: 10_000 }
    );
    return (
        <Loaded query={query}>
            {({ upstream, suggestions }) =>
                (upstream !== null || canChange) && (
                    <Section title="Updates">
                        {upstream && (
                            <Connected
                                upstream={upstream}
                                params={{ path: { kind, id } }}
                                canChange={canChange}
                            />
                        )}
                        {canChange && (
                            <ConnectionForm
                                key={
                                    upstream
                                        ? `${upstream.provider}/${upstream.sourceId}/${upstream.mode}`
                                        : ''
                                }
                                upstream={upstream}
                                suggestions={suggestions}
                                params={{ path: { kind, id } }}
                            />
                        )}
                    </Section>
                )
            }
        </Loaded>
    );
}

interface Params {
    path: Pick<Resource, 'kind' | 'id'>;
}

function Connected({
    upstream,
    params,
    canChange,
}: {
    upstream: Connection;
    params: Params;
    canChange: boolean;
}) {
    const check = api.useMutation('post', `${PATH}/check`);
    const dismiss = api.useMutation('post', `${PATH}/dismiss`);
    const disconnect = api.useMutation('delete', PATH);
    const { provider, sourceId, state, pendingRevisionId } = upstream;
    const isBusy = state === 'importing' || state === 'publishing';
    const name = upstream.name ?? sourceId;
    return (
        <>
            <p>
                <StateBadge upstream={upstream} /> From{' '}
                {PROVIDER_NAMES[provider]}:{' '}
                {upstream.website ? (
                    <a href={upstream.website} target="_blank" rel="noreferrer">
                        {name}
                    </a>
                ) : (
                    name
                )}
                {upstream.checkedAt && (
                    <>
                        . Last downloaded{' '}
                        <Time value={upstream.checkedAt} withTime />
                    </>
                )}
            </p>
            <Reasons upstream={upstream} />
            {pendingRevisionId && (
                <Buttons>
                    <Link
                        to="/revisions/$revisionId/changes"
                        params={{ revisionId: pendingRevisionId }}
                        search={{ against: 'live' }}
                    >
                        See what the update changes
                    </Link>
                    {state === 'waiting' && (
                        <Link
                            to="/revisions/$revisionId/publish"
                            params={{ revisionId: pendingRevisionId }}
                        >
                            Publish the update
                        </Link>
                    )}
                    {state === 'failed' && (
                        <Link
                            to="/revisions/$revisionId"
                            params={{ revisionId: pendingRevisionId }}
                        >
                            See what is wrong
                        </Link>
                    )}
                </Buttons>
            )}
            <ErrorNotice error={check.error} />
            {check.isSuccess && !isBusy && (
                <Notice>
                    It’s being checked now. That takes a few minutes.
                </Notice>
            )}
            {canChange && !isBusy && (
                <Buttons>
                    <Button
                        busy={check.isPending}
                        onClick={() => {
                            check.mutate({ params });
                        }}
                    >
                        Check now
                    </Button>
                    {state === 'waiting' && (
                        <ConfirmButton
                            label="Skip this update"
                            title="Skip this update?"
                            action={dismiss}
                            onConfirm={(close) => {
                                dismiss.mutate(
                                    { params },
                                    { onSuccess: close }
                                );
                            }}
                        >
                            <p>
                                The next one comes once{' '}
                                {PROVIDER_NAMES[provider]} changes it again.
                            </p>
                        </ConfirmButton>
                    )}
                    <ConfirmButton
                        label="Disconnect"
                        title={`Disconnect from ${PROVIDER_NAMES[provider]}?`}
                        action={disconnect}
                        onConfirm={(close) => {
                            disconnect.mutate({ params }, { onSuccess: close });
                        }}
                    >
                        <p>
                            There are no updates any more. Everything that is
                            here stays.
                        </p>
                    </ConfirmButton>
                </Buttons>
            )}
        </>
    );
}

function ConnectionForm({
    upstream,
    suggestions,
    params,
}: {
    upstream: Connection | null;
    suggestions: Schemas['UpstreamDetails']['suggestions'];
    params: Params;
}) {
    const connect = api.useMutation('put', PATH);
    const [search, setSearch] = useState('');
    const found = api.useQuery(
        'get',
        '/v1/upstreams/translations',
        { params: { query: { q: search, limit: 50 } } },
        { enabled: search !== '' }
    );
    const sources = upstream
        ? [upstream]
        : search === ''
          ? suggestions
          : (found.data?.translations ?? []);
    const form = useAppForm({
        defaultValues: {
            source: '0',
            mode: upstream?.mode ?? 'review',
        },
        validationLogic: checkOnSubmit,
        validators: {
            onDynamic: z.object({ source: z.string(), mode: chosenMode }),
        },
        onSubmit: async ({ value }) => {
            const source = sources[Number(value.source)];
            if (source) {
                const { provider, sourceId } = source;
                const mode = chosenMode.parse(value.mode);
                await connect
                    .mutateAsync({ params, body: { provider, sourceId, mode } })
                    .catch(() => undefined);
            }
        },
    });
    return (
        <>
            {!upstream && (
                <>
                    <p>
                        This translation can be kept up to date automatically.
                        Its source is checked every night. What you change here
                        is kept.
                    </p>
                    {suggestions.length === 0 && (
                        <p>
                            No source has a translation with this ID, but it can
                            have another one there.
                        </p>
                    )}
                    <SourceSearch
                        onSearch={(text) => {
                            form.setFieldValue('source', '0');
                            setSearch(text);
                        }}
                    />
                    <ErrorNotice error={found.error} />
                    {found.isSuccess && sources.length === 0 && (
                        <p role="status">No source has “{search}”.</p>
                    )}
                </>
            )}
            {sources.length > 0 && (
                <form.AppForm>
                    <form.Form label="Updates">
                        {!upstream && (
                            <>
                                <form.AppField name="source">
                                    {(field) => (
                                        <field.SelectField
                                            label="Source"
                                            options={sources.map((s, i) => ({
                                                value: String(i),
                                                label: `${PROVIDER_NAMES[s.provider]}: ${s.name ?? s.sourceId} (${s.sourceId})`,
                                            }))}
                                        />
                                    )}
                                </form.AppField>
                            </>
                        )}
                        <form.AppField name="mode">
                            {(field) => (
                                <field.SelectField
                                    label="When it changes there"
                                    hint="Updates that look wrong, such as with missing chapters, always wait for someone to look at them."
                                    options={modeOptions}
                                />
                            )}
                        </form.AppField>
                        <ErrorNotice error={connect.error} />
                        <form.SubmitButton>
                            {upstream ? 'Save' : 'Connect'}
                        </form.SubmitButton>
                    </form.Form>
                </form.AppForm>
            )}
        </>
    );
}

/** Finds sources that have the translation with another ID. */
function SourceSearch({ onSearch }: { onSearch: (search: string) => void }) {
    const form = useAppForm({
        defaultValues: { search: '' },
        onSubmit: ({ value }) => {
            onSearch(value.search.trim());
        },
    });
    return (
        <form.AppForm>
            <form.Form label="Search the sources" inline>
                <form.AppField name="search">
                    {(field) => (
                        <field.TextField label="Name, ID or language at the source" />
                    )}
                </form.AppField>
                <form.SubmitButton>Search</form.SubmitButton>
            </form.Form>
        </form.AppForm>
    );
}

const helper = columnsFor<Schemas['ConnectedResource']>();
const COLUMNS = helper.columns([
    helper.accessor('id', {
        header: 'ID',
        cell: ({ row: { original }, getValue }) => (
            <Link
                to="/resources/$kind/$id"
                params={{ kind: original.kind, id: original.id }}
            >
                {getValue()}
            </Link>
        ),
    }),
    helper.accessor('name', { header: 'Name' }),
    helper.accessor('provider', {
        header: 'From',
        cell: ({ getValue }) => PROVIDER_NAMES[getValue()],
    }),
    helper.display({
        id: 'state',
        header: 'Status',
        cell: ({ row: { original } }) => (
            <>
                <StateBadge upstream={original} />
                <Reasons upstream={original} />
            </>
        ),
    }),
    helper.accessor('pendingRevisionId', {
        header: 'Update',
        cell: ({ row: { original }, getValue }) => {
            const revisionId = getValue();
            return (
                revisionId && (
                    <Link
                        to="/revisions/$revisionId/changes"
                        params={{ revisionId }}
                        search={{ against: 'live' }}
                    >
                        Changes of {original.id}
                    </Link>
                )
            );
        },
    }),
]);

function UpdatesHeading() {
    const { can } = useMe();
    return (
        <>
            <PageHeading title="Updates" />
            <p>
                Translations that come from other websites are checked every
                night. Updates that can’t be published automatically wait here.
            </p>
            <Nav label="Updates">
                <NavLink to="/updates" activeOptions={{ exact: true }}>
                    Waiting
                </NavLink>
                <NavLink to="/updates" search={{ state: 'failed' }}>
                    Problems
                </NavLink>
                <NavLink to="/updates" search={{ state: 'all' }}>
                    All
                </NavLink>
                <NavLink
                    to="/updates/available"
                    activeOptions={{ includeSearch: false }}
                >
                    Not here yet
                </NavLink>
                {can('upstream.manage') && (
                    <NavLink to="/updates/settings">Sources</NavLink>
                )}
            </Nav>
        </>
    );
}

export function UpdatesPage({
    state,
    cursor,
}: {
    state: 'waiting' | 'failed' | 'all';
    cursor: string | undefined;
}) {
    const query = api.useQuery('get', '/v1/upstreams', {
        params: {
            query: {
                ...(state !== 'all' && { state }),
                ...(cursor && { cursor }),
            },
        },
    });
    return (
        <>
            <UpdatesHeading />
            <Loaded query={query}>
                {({ upstreams, next }) => (
                    <>
                        <DataTable
                            caption="Updates"
                            columns={COLUMNS}
                            data={upstreams}
                            empty={
                                {
                                    waiting: 'No updates are waiting.',
                                    failed: 'There are no problems.',
                                    all: 'Nothing is connected with its source yet.',
                                }[state]
                            }
                        />
                        {next && (
                            <ButtonLink
                                to="/updates"
                                search={{
                                    ...(state !== 'waiting' && { state }),
                                    cursor: next,
                                }}
                            >
                                Next page
                            </ButtonLink>
                        )}
                    </>
                )}
            </Loaded>
        </>
    );
}

const availableHelper = columnsFor<Schemas['UpstreamTranslation']>();
const AVAILABLE_COLUMNS = availableHelper.columns([
    availableHelper.accessor('name', {
        header: 'Name',
        cell: ({ row: { original }, getValue }) => (
            <a href={original.website} target="_blank" rel="noreferrer">
                {getValue()}
            </a>
        ),
    }),
    availableHelper.accessor('language', { header: 'Language' }),
    availableHelper.accessor('provider', {
        header: 'From',
        cell: ({ getValue }) => PROVIDER_NAMES[getValue()],
    }),
    availableHelper.accessor('redistributable', {
        header: 'Can be shared',
        cell: ({ getValue }) => (getValue() ? 'Yes' : 'No'),
    }),
    availableHelper.accessor('translationId', {
        header: () => <span className="sr-only">Actions</span>,
        cell: ({
            row: {
                original: { provider, sourceId },
            },
            getValue,
        }) => (
            <Link
                to="/resources/new"
                search={{ id: getValue(), provider, sourceId }}
            >
                Add {getValue()}
            </Link>
        ),
    }),
]);

export function AvailablePage({
    search: { q = '', cursor },
}: {
    search: { q?: string | undefined; cursor?: string | undefined };
}) {
    const navigate = useNavigate();
    const query = api.useQuery('get', '/v1/upstreams/translations', {
        params: {
            query: {
                missing: 'true',
                ...(q && { q }),
                ...(cursor && { cursor }),
            },
        },
    });
    const form = useAppForm({
        defaultValues: { q },
        onSubmit: ({ value }) =>
            navigate({
                to: '/updates/available',
                search: value.q ? { q: value.q } : {},
            }),
    });
    return (
        <>
            <UpdatesHeading />
            <form.AppForm>
                <form.Form label="Search" inline>
                    <form.AppField name="q">
                        {(field) => (
                            <field.TextField label="ID, name or language code" />
                        )}
                    </form.AppField>
                    <form.SubmitButton>Search</form.SubmitButton>
                </form.Form>
            </form.AppForm>
            <Loaded query={query}>
                {({ translations, next }) => (
                    <>
                        <DataTable
                            caption="Translations that are not here yet"
                            columns={AVAILABLE_COLUMNS}
                            data={translations}
                            empty="The sources have nothing else."
                        />
                        {next && (
                            <ButtonLink
                                to="/updates/available"
                                search={{ ...(q && { q }), cursor: next }}
                            >
                                Next page
                            </ButtonLink>
                        )}
                    </>
                )}
            </Loaded>
        </>
    );
}

export function UpdateSettingsPage() {
    const query = api.useQuery('get', '/v1/upstreams/providers');
    const groups = api.useQuery('get', '/v1/groups');
    const refresh = api.useMutation('post', '/v1/upstreams/refresh');
    return (
        <>
            <UpdatesHeading />
            <Loaded query={query}>
                {({ providers }) => (
                    <Loaded query={groups}>
                        {({ groups }) => {
                            const options = groups
                                .filter((g) => !g.archivedAt)
                                .map((g) => ({ value: g.id, label: g.name }));
                            return (
                                <>
                                    <ConnectAll groups={options} />
                                    <ChangeModes groups={options} />
                                    {providers.map((p) => (
                                        <Provider
                                            key={p.provider}
                                            provider={p}
                                            groups={options}
                                        />
                                    ))}
                                </>
                            );
                        }}
                    </Loaded>
                )}
            </Loaded>
            <Section title="Check everything now">
                <p>Otherwise that happens every night. It can take an hour.</p>
                <ErrorNotice error={refresh.error} />
                {refresh.isSuccess && <Notice>It has started.</Notice>}
                <Buttons>
                    <Button
                        busy={refresh.isPending}
                        onClick={() => {
                            refresh.mutate({});
                        }}
                    >
                        Check everything
                    </Button>
                </Buttons>
            </Section>
        </>
    );
}

interface GroupOption {
    value: string;
    label: string;
}

function ConnectAll({ groups }: { groups: GroupOption[] }) {
    const connect = api.useMutation('post', '/v1/upstreams/connect');
    const form = useAppForm({
        defaultValues: { groupId: groups[0]?.value ?? '', mode: 'review' },
        validationLogic: checkOnSubmit,
        validators: {
            onDynamic: z.object({
                groupId: z.string().min(1, 'Choose a group'),
                mode: chosenMode,
            }),
        },
        onSubmit: async ({ value: { groupId, mode } }) => {
            await connect
                .mutateAsync({
                    body: { groupId, mode: chosenMode.parse(mode) },
                })
                .catch(() => undefined);
        },
    });
    return (
        <Section title="Connect a whole group">
            <p>
                This connects every published translation of a group that has
                the ID and the website of a translation at one of the sources.
                The ones that are connected already stay as they are.
            </p>
            <form.AppForm>
                <form.Form label="Connect a whole group">
                    <form.AppField name="groupId">
                        {(field) => (
                            <field.SelectField label="Group" options={groups} />
                        )}
                    </form.AppField>
                    <form.AppField name="mode">
                        {(field) => (
                            <field.SelectField
                                label="When something changes"
                                options={modeOptions}
                            />
                        )}
                    </form.AppField>
                    <ErrorNotice error={connect.error} />
                    {connect.data && (
                        <Notice tone="good">
                            {count(connect.data.connected, 'translation')}{' '}
                            connected.
                        </Notice>
                    )}
                    <form.SubmitButton>Connect them</form.SubmitButton>
                </form.Form>
            </form.AppForm>
        </Section>
    );
}

function ChangeModes({ groups }: { groups: GroupOption[] }) {
    const change = api.useMutation('post', '/v1/upstreams/mode');
    const form = useAppForm({
        defaultValues: {
            groupId: groups[0]?.value ?? '',
            mode: 'review',
            includeOff: false,
        },
        validationLogic: checkOnSubmit,
        validators: {
            onDynamic: z.object({
                groupId: z.string().min(1, 'Choose a group'),
                mode: chosenMode,
                includeOff: z.boolean(),
            }),
        },
        onSubmit: async ({ value }) => {
            await change
                .mutateAsync({
                    body: { ...value, mode: chosenMode.parse(value.mode) },
                })
                .catch(() => undefined);
        },
    });
    return (
        <Section title="Change a whole group">
            <p>
                This changes what happens to the updates of every translation of
                a group that is connected. If they are published automatically,
                that includes the ones that are waiting now, unless something
                about them has to be looked at.
            </p>
            <form.AppForm>
                <form.Form label="Change a whole group">
                    <form.AppField name="groupId">
                        {(field) => (
                            <field.SelectField label="Group" options={groups} />
                        )}
                    </form.AppField>
                    <form.AppField name="mode">
                        {(field) => (
                            <field.SelectField
                                label="When something changes"
                                options={modeOptions}
                            />
                        )}
                    </form.AppField>
                    <form.AppField name="includeOff">
                        {(field) => (
                            <field.CheckboxField label="Also the ones that don’t look for updates" />
                        )}
                    </form.AppField>
                    <ErrorNotice error={change.error} />
                    {change.data && (
                        <Notice tone="good">
                            {count(change.data.changed, 'translation')} changed.
                        </Notice>
                    )}
                    <form.SubmitButton>Change them</form.SubmitButton>
                </form.Form>
            </form.AppForm>
        </Section>
    );
}

function Provider({
    provider: { provider, translationCount, refreshedAt, error, newGroupId },
    groups,
}: {
    provider: Schemas['UpstreamProvider'];
    groups: GroupOption[];
}) {
    const configure = api.useMutation(
        'put',
        '/v1/upstreams/providers/{provider}'
    );
    const form = useAppForm({
        defaultValues: { newGroupId: newGroupId ?? '' },
        onSubmit: async ({ value }) => {
            await configure
                .mutateAsync({
                    params: { path: { provider } },
                    body: { newGroupId: value.newGroupId || null },
                })
                .catch(() => undefined);
        },
    });
    const name = PROVIDER_NAMES[provider];
    return (
        <Section title={name}>
            <p>
                {refreshedAt ? (
                    <>
                        {count(translationCount, 'translation')}, checked on{' '}
                        <Time value={refreshedAt} withTime />
                    </>
                ) : (
                    'Not checked yet'
                )}
            </p>
            {error && (
                <Notice tone="warning">
                    The last check didn’t work: {error}
                </Notice>
            )}
            {/* The other one only has a single translation. */}
            {provider !== 'bsb' && (
                <form.AppForm>
                    <form.Form label={name}>
                        <form.AppField name="newGroupId">
                            {(field) => (
                                <field.SelectField
                                    label={`Who gets new translations of ${name}`}
                                    hint="They are drafts, which someone has to publish."
                                    options={[
                                        { value: '', label: 'Nobody' },
                                        ...groups,
                                    ]}
                                />
                            )}
                        </form.AppField>
                        <ErrorNotice error={configure.error} />
                        {configure.isSuccess && (
                            <Notice tone="good">Saved.</Notice>
                        )}
                        <form.SubmitButton>Save</form.SubmitButton>
                    </form.Form>
                </form.AppForm>
            )}
        </Section>
    );
}
