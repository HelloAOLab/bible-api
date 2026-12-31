import { tokenName } from '@helloao/publisher/inputs.js';
import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { z } from 'zod';
import { api, type Schemas } from '../api/client.js';
import { getAuth } from '../auth/session.js';
import { Button, ConfirmButton, CopyField } from '../components/action.js';
import { checkOnSubmit, useAppForm } from '../components/form.js';
import {
    ErrorNotice,
    Loaded,
    Notice,
    PageHeading,
    Section,
    Time,
} from '../components/page.js';
import { useMe } from '../components/shell.js';
import { columnsFor, DataTable } from '../components/table.js';
import { newPassword } from './sign-in.js';

type Scope = Schemas['Scope'];
type Token = Schemas['Token'];
type Connection = Schemas['Connection'];

const SCOPES = {
    read: ['Read', 'See the groups, their translations and files'],
    write: [
        'Upload',
        'Make translations and versions, without publishing them',
    ],
    publish: [
        'Publish',
        'Publish versions, and take translations out of the API',
    ],
    members: ['Members', 'Invite and remove people'],
    admin: ['Admin', 'Everything that only admins can do'],
} as const satisfies Record<Scope, [string, string]>;

export function AccountPage({ mcpUrl }: { mcpUrl: string }) {
    const { me } = useMe();
    return (
        <>
            <PageHeading title="Account" />
            <p>
                You are signed in as <strong>{me.email}</strong>.{' '}
                <Link to="/account/password">Change your password</Link>
            </p>
            <Section title="Agents">
                <p>
                    Claude and other agents can manage translations for you. Add
                    this address to them as a connector, and sign in when they
                    ask.
                </p>
                <CopyField label="Address for agents (MCP)" value={mcpUrl} />
                <Connections />
            </Section>
            <Tokens />
        </>
    );
}

const connections = columnsFor<Connection>();
const CONNECTION_COLUMNS = connections.columns([
    connections.accessor('clientName', { header: 'Agent' }),
    connections.accessor((c) => c.scopes.map((s) => SCOPES[s][0]).join(', '), {
        id: 'scopes',
        header: 'Can',
    }),
    connections.accessor('createdAt', {
        header: 'Connected',
        cell: ({ getValue }) => <Time value={getValue()} />,
    }),
    connections.display({
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => <Disconnect connection={row.original} />,
    }),
]);

function Connections() {
    const query = api.useQuery('get', '/v1/connections');
    return (
        <Loaded query={query}>
            {({ connections }) => (
                <DataTable
                    caption="Connected agents"
                    columns={CONNECTION_COLUMNS}
                    data={connections}
                    empty="No agents are connected."
                />
            )}
        </Loaded>
    );
}

function Disconnect({ connection }: { connection: Connection }) {
    const revoke = api.useMutation('delete', '/v1/connections/{connectionId}');
    return (
        <>
            <Button
                look="link"
                busy={revoke.isPending}
                onClick={() => {
                    revoke.mutate({
                        params: { path: { connectionId: connection.id } },
                    });
                }}
            >
                Disconnect {connection.clientName}
            </Button>
            <ErrorNotice error={revoke.error} />
        </>
    );
}

const tokens = columnsFor<Token>();
const TOKEN_COLUMNS = tokens.columns([
    tokens.accessor('name', { header: 'Name' }),
    tokens.accessor((t) => `${t.prefix}…`, { id: 'prefix', header: 'Token' }),
    tokens.accessor((t) => t.scopes.map((s) => SCOPES[s][0]).join(', '), {
        id: 'scopes',
        header: 'Can',
    }),
    tokens.accessor('expiresAt', {
        header: 'Works until',
        cell: ({ getValue }) => {
            const value = getValue();
            return value ? <Time value={value} /> : 'Always';
        },
    }),
    tokens.accessor('lastUsedAt', {
        header: 'Last used',
        cell: ({ getValue }) => {
            const value = getValue();
            return value ? <Time value={value} /> : 'Never';
        },
    }),
    tokens.display({
        id: 'actions',
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => <RevokeToken token={row.original} />,
    }),
]);

const DAY_MS = 24 * 60 * 60 * 1000;
const NEVER = 'never';

function Tokens() {
    const { me } = useMe();
    const query = api.useQuery('get', '/v1/tokens');
    const create = api.useMutation('post', '/v1/tokens');
    const form = useAppForm({
        defaultValues: {
            name: '',
            scopes: ['read'] as string[],
            groupIds: [] as string[],
            days: '90',
        },
        validationLogic: checkOnSubmit,
        validators: {
            onDynamic: z.object({
                name: tokenName,
                scopes: z.array(z.string()).min(1, 'Choose at least one'),
                groupIds: z.array(z.string()),
                days: z.string(),
            }),
        },
        onSubmit: async ({ value, formApi }) => {
            const { name, scopes, groupIds, days } = value;
            await create
                .mutateAsync({
                    body: {
                        name,
                        scopes: scopes as Scope[],
                        ...(groupIds.length > 0 && { groupIds }),
                        ...(days !== NEVER && {
                            expiresAt: new Date(
                                Date.now() + Number(days) * DAY_MS
                            ).toISOString(),
                        }),
                    },
                })
                .then(
                    () => {
                        formApi.reset();
                    },
                    () => undefined
                );
        },
    });
    return (
        <Section title="Tokens">
            <p>
                Scripts use tokens instead of your password. A token can never
                do more than you can.
            </p>
            {create.data && (
                <Notice tone="good">
                    <p>
                        Copy the token now, and keep it secret. It isn’t shown
                        again.
                    </p>
                    <CopyField
                        label={`Token “${create.data.token.name}”`}
                        value={create.data.secret}
                    />
                </Notice>
            )}
            <Loaded query={query}>
                {({ tokens }) => (
                    <DataTable
                        caption="Tokens"
                        columns={TOKEN_COLUMNS}
                        data={tokens}
                        empty="You have no tokens."
                    />
                )}
            </Loaded>
            <h3>New token</h3>
            <form.AppForm>
                <form.Form label="New token">
                    <form.AppField name="name">
                        {(field) => (
                            <field.TextField
                                label="Name"
                                hint="What it’s for, so that you recognize it later"
                            />
                        )}
                    </form.AppField>
                    <form.AppField name="scopes">
                        {(field) => (
                            <field.CheckboxesField
                                label="What it can do"
                                options={me.scopes.map((scope) => ({
                                    value: scope,
                                    label: SCOPES[scope][0],
                                    hint: SCOPES[scope][1],
                                }))}
                            />
                        )}
                    </form.AppField>
                    {me.groups.length > 1 && (
                        <form.AppField name="groupIds">
                            {(field) => (
                                <field.CheckboxesField
                                    label="Only for these groups"
                                    hint="If you choose none, it’s for all of them."
                                    options={me.groups.map((g) => ({
                                        value: g.id,
                                        label: g.name,
                                    }))}
                                />
                            )}
                        </form.AppField>
                    )}
                    <form.AppField name="days">
                        {(field) => (
                            <field.SelectField
                                label="Works for"
                                options={[
                                    { value: '30', label: '30 days' },
                                    { value: '90', label: '90 days' },
                                    { value: '365', label: 'A year' },
                                    { value: NEVER, label: 'Always' },
                                ]}
                            />
                        )}
                    </form.AppField>
                    <ErrorNotice error={create.error} />
                    <form.SubmitButton>Create token</form.SubmitButton>
                </form.Form>
            </form.AppForm>
        </Section>
    );
}

function RevokeToken({ token }: { token: Token }) {
    const revoke = api.useMutation('delete', '/v1/tokens/{tokenId}');
    return (
        <ConfirmButton
            look="link"
            label={`Revoke ${token.name}`}
            title={`Revoke ${token.name}?`}
            confirmLabel="Revoke"
            danger
            action={revoke}
            onConfirm={(close) => {
                revoke.mutate(
                    { params: { path: { tokenId: token.id } } },
                    { onSuccess: close }
                );
            }}
        >
            <p>Whatever uses it stops working right away.</p>
        </ConfirmButton>
    );
}

/** Also where the link in the email for a forgotten password leads. */
export function PasswordPage() {
    const [result, setResult] = useState<{ error: unknown } | null>(null);
    const form = useAppForm({
        defaultValues: { password: '' },
        validationLogic: checkOnSubmit,
        validators: { onDynamic: z.object({ password: newPassword }) },
        onSubmit: async ({ value, formApi }) => {
            const { error } = await getAuth().updateUser(value);
            setResult({ error });
            if (!error) {
                formApi.reset();
            }
        },
    });
    return (
        <>
            <PageHeading title="Set a new password">
                <Link to="/account">Account</Link>
            </PageHeading>
            <Section>
                <form.AppForm>
                    <form.Form>
                        <form.AppField name="password">
                            {(field) => (
                                <field.TextField
                                    label="New password"
                                    type="password"
                                    autoComplete="new-password"
                                />
                            )}
                        </form.AppField>
                        <ErrorNotice error={result?.error} />
                        {result?.error === null && (
                            <Notice tone="good">
                                Your password was changed.
                            </Notice>
                        )}
                        <form.SubmitButton>Save password</form.SubmitButton>
                    </form.Form>
                </form.AppForm>
            </Section>
        </>
    );
}
