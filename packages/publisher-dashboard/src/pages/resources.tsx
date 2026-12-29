import type { PublishTarget } from '@helloao/publisher/targets.js';
import { PROVIDER_NAMES } from '@helloao/publisher/upstreams.js';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { z } from 'zod';
import { api, client, queryClient, type Schemas } from '../api/client.js';
import { unwrap } from '../api/errors.js';
import { ButtonLink, Buttons } from '../components/action.js';
import { checkOnSubmit, useAppForm } from '../components/form.js';
import {
    Badge,
    ErrorNotice,
    Loaded,
    Notice,
    PageHeading,
    Section,
    Time,
    type Tone,
} from '../components/page.js';
import { useMe } from '../components/shell.js';
import { WORDS } from '../lib/words.js';
import { columnsFor, DataTable } from '../components/table.js';
import {
    adjustTargets,
    chosenTargets,
    listTargetNames,
    targetOptions,
} from '../components/targets.js';

type Resource = Schemas['Resource'];

const STATUS = {
    draft: ['Not published yet', 'info'],
    published: ['Published', 'good'],
    unpublished: ['Taken out of the API', 'warning'],
    deleted: ['Deleted', 'bad'],
} as const satisfies Record<Resource['status'], [string, Tone]>;

export function StatusBadge({ status }: { status: Resource['status'] }) {
    const [text, tone] = STATUS[status];
    return <Badge tone={tone}>{text}</Badge>;
}

const helper = columnsFor<Resource>();
const COLUMNS = helper.columns([
    helper.accessor('id', {
        header: 'ID',
        cell: ({ row: { original } }) => (
            <Link
                to="/resources/$kind/$id"
                params={{ kind: original.kind, id: original.id }}
            >
                {original.id}
            </Link>
        ),
    }),
    helper.accessor('kind', { header: 'Kind' }),
    helper.accessor('status', {
        header: 'Status',
        cell: ({ getValue }) => <StatusBadge status={getValue()} />,
    }),
    helper.accessor('targets', {
        header: 'For',
        cell: ({ getValue }) => listTargetNames(getValue()),
    }),
    helper.accessor('updatedAt', {
        header: 'Last change',
        cell: ({ getValue }) => <Time value={getValue()} />,
    }),
]);

export function ResourceTable({
    resources,
    empty,
}: {
    resources: Resource[];
    empty: string;
}) {
    return (
        <DataTable
            caption="Translations"
            columns={COLUMNS}
            data={resources}
            empty={empty}
        />
    );
}

export interface ResourceSearch {
    q?: string | undefined;
    kind?: Resource['kind'] | undefined;
    status?: Resource['status'] | undefined;
    cursor?: string | undefined;
}

const ANY = { value: '', label: 'Any' };

export function ResourcesPage({ search }: { search: ResourceSearch }) {
    const navigate = useNavigate();
    const { me } = useMe();
    const query = api.useQuery('get', '/v1/resources', {
        params: { query: withoutUndefined(search) },
    });
    const form = useAppForm({
        defaultValues: {
            q: search.q ?? '',
            kind: search.kind ?? '',
            status: search.status ?? '',
        },
        onSubmit: ({ value: { q, kind, status } }) =>
            navigate({
                to: '/resources',
                search: {
                    q: q.trim().toLowerCase() || undefined,
                    kind: (kind || undefined) as ResourceSearch['kind'],
                    status: (status || undefined) as ResourceSearch['status'],
                },
            }),
    });
    return (
        <>
            <PageHeading
                title="Translations"
                actions={me.groups.length > 0 && <NewResourceLinks />}
            />
            <form.AppForm>
                <form.Form label="Search" inline>
                    <form.AppField name="q">
                        {(field) => <field.TextField label="Part of the ID" />}
                    </form.AppField>
                    <form.AppField name="kind">
                        {(field) => (
                            <field.SelectField
                                label="Kind"
                                options={[
                                    ANY,
                                    {
                                        value: 'translation',
                                        label: 'Translations',
                                    },
                                    {
                                        value: 'commentary',
                                        label: 'Commentaries',
                                    },
                                    { value: 'dataset', label: 'Datasets' },
                                    { value: 'author', label: 'Authors' },
                                ]}
                            />
                        )}
                    </form.AppField>
                    <form.AppField name="status">
                        {(field) => (
                            <field.SelectField
                                label="Status"
                                options={[
                                    ANY,
                                    ...Object.entries(STATUS).map(
                                        ([value, [label]]) => ({
                                            value,
                                            label,
                                        })
                                    ),
                                ]}
                            />
                        )}
                    </form.AppField>
                    <form.SubmitButton>Search</form.SubmitButton>
                </form.Form>
            </form.AppForm>
            <Loaded query={query}>
                {({ resources, next }) => (
                    <>
                        <ResourceTable
                            resources={resources}
                            empty="Nothing was found."
                        />
                        {next && (
                            <ButtonLink
                                to="/resources"
                                search={{ ...search, cursor: next }}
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

/** Leaves out the fields that aren't there, because the types of the API tell that apart from undefined. */
export function withoutUndefined<T extends object>(
    value: T
): { [K in keyof T]: Exclude<T[K], undefined> } {
    return Object.fromEntries(
        Object.entries(value).filter(([, v]) => v !== undefined)
    ) as { [K in keyof T]: Exclude<T[K], undefined> };
}

/** What people can make here. */
export type NewKind = Schemas['Resource']['kind'];

const ID_HINTS = {
    translation:
        'the three-letter code of the language, an underscore, and a short name, such as “eng_kjv”',
    commentary: 'small letters, digits and dashes, such as “matthew-henry”',
    dataset: 'small letters, digits and dashes, such as “cross-references”',
    author: 'the name of the author, such as “charles-spurgeon”',
} as const satisfies Record<NewKind, string>;

export function NewResourceLinks({ group }: { group?: string }) {
    const search = group === undefined ? {} : { group };
    return (
        <Buttons>
            <ButtonLink look="main" to="/resources/new" search={search}>
                New translation
            </ButtonLink>
            <ButtonLink
                to="/resources/new"
                search={{ ...search, kind: 'commentary' }}
            >
                New commentary
            </ButtonLink>
            <ButtonLink
                to="/resources/new"
                search={{ ...search, kind: 'dataset' }}
            >
                New dataset
            </ButtonLink>
            <ButtonLink
                to="/resources/new"
                search={{ ...search, kind: 'author' }}
            >
                New author
            </ButtonLink>
        </Buttons>
    );
}

export function NewResourcePage({
    kind,
    group,
    id,
    source,
    available,
}: {
    kind: NewKind;
    group: string | undefined;
    id: string | undefined;
    /** Where it comes from. Then nobody has to upload anything. */
    source: Pick<Schemas['Upstream'], 'provider' | 'sourceId'> | undefined;
    /** The APIs that can be published to. */
    available: readonly PublishTarget[];
}) {
    const { me } = useMe();
    const navigate = useNavigate();
    const [error, setError] = useState<unknown>(null);
    // Admins can use every group.
    const groups = api.useQuery('get', '/v1/groups');
    const form = useAppForm({
        defaultValues: {
            id: id ?? '',
            groupId: group ?? me.groups[0]?.id ?? '',
            // People have to think about it if there is a choice.
            targets: available.length === 1 ? [...available] : [],
        },
        validationLogic: checkOnSubmit,
        validators: {
            onDynamic: z.object({
                id: z.string().trim().min(1, 'Choose an ID'),
                groupId: z.string().min(1, 'Choose a group'),
                targets: chosenTargets,
            }),
        },
        onSubmit: async ({ value: { id, groupId, targets } }) => {
            setError(null);
            try {
                const resource = unwrap(
                    await client.POST('/v1/resources', {
                        body: {
                            kind,
                            id: id.trim(),
                            groupId,
                            targets: targets,
                        },
                    })
                );
                const path = { kind: resource.kind, id: resource.id };
                if (source) {
                    unwrap(
                        await client.PUT('/v1/resources/{kind}/{id}/upstream', {
                            params: { path },
                            body: { ...source, mode: 'review' },
                        })
                    );
                    await queryClient.invalidateQueries();
                    await navigate({
                        to: '/resources/$kind/$id',
                        params: path,
                    });
                    return;
                }
                // The first version, so that people can go on right away.
                const revision = await client.POST(
                    '/v1/resources/{kind}/{id}/revisions',
                    { params: { path }, body: {} }
                );
                await queryClient.invalidateQueries();
                await (revision.data
                    ? navigate({
                          to: '/revisions/$revisionId',
                          params: { revisionId: revision.data.id },
                      })
                    : navigate({ to: '/resources/$kind/$id', params: path }));
            } catch (error) {
                setError(error);
            }
        },
    });
    return (
        <>
            <PageHeading title={`New ${kind}`}>
                <Link to="/">Groups</Link>
            </PageHeading>
            <Notice>
                <p>
                    Everything in the Free Use Bible API can be used by anyone.
                    Only add {kind === 'author' ? 'texts' : WORDS[kind].plural}{' '}
                    that you are allowed to publish.
                </p>
                {kind === 'author' && (
                    <p>
                        An author is a person or a group with texts that don’t
                        follow the books of the Bible, such as sermons and
                        essays.
                    </p>
                )}
                {source && (
                    <p>
                        It is downloaded from {PROVIDER_NAMES[source.provider]}{' '}
                        ({source.sourceId}). Nothing is published before you
                        have looked at it.
                    </p>
                )}
            </Notice>
            <Loaded query={groups}>
                {({ groups }) => (
                    <Section>
                        <form.AppForm>
                            <form.Form>
                                <form.AppField name="id">
                                    {(field) => (
                                        <field.TextField
                                            label="ID"
                                            hint={`It becomes part of the address in the API, and can’t be changed after publishing. Use ${ID_HINTS[kind]}.`}
                                        />
                                    )}
                                </form.AppField>
                                <form.AppField name="groupId">
                                    {(field) => (
                                        <field.SelectField
                                            label="Group"
                                            hint="Everyone in the group can change it"
                                            options={groups
                                                .filter((g) => !g.archivedAt)
                                                .map((g) => ({
                                                    value: g.id,
                                                    label: g.name,
                                                }))}
                                        />
                                    )}
                                </form.AppField>
                                {available.length > 1 && (
                                    <form.AppField name="targets">
                                        {(field) => (
                                            <field.CheckboxesField
                                                label="Where to publish it"
                                                options={targetOptions(
                                                    available
                                                )}
                                                adjust={(next, previous) =>
                                                    adjustTargets(
                                                        next,
                                                        previous,
                                                        available,
                                                        me.isAdmin
                                                    )
                                                }
                                            />
                                        )}
                                    </form.AppField>
                                )}
                                <ErrorNotice error={error} />
                                <form.SubmitButton>
                                    Create {kind}
                                </form.SubmitButton>
                            </form.Form>
                        </form.AppForm>
                    </Section>
                )}
            </Loaded>
        </>
    );
}
