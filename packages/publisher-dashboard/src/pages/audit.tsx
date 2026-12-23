import { Link } from '@tanstack/react-router';
import { useMemo } from 'react';
import { api, type Schemas } from '../api/client.js';
import { Loaded, Time } from '../components/page.js';
import { useMe } from '../components/shell.js';
import { columnsFor, DataTable } from '../components/table.js';
import { nameOf } from './group.js';
import { withoutUndefined } from './resources.js';

type Entry = Schemas['AuditEntry'];

/** "resource.unpublish" is shown as "resource: unpublish", so that new actions can be read too. */
const describe = (action: string) =>
    action.replace('.', ': ').replaceAll('_', ' ');

const VIA = {
    web: 'Dashboard',
    api: 'API',
    mcp: 'Agent',
    system: 'Automatic',
} as const satisfies Record<Entry['via'], string>;

const helper = columnsFor<Entry>();

/** What was done, by whom and how. Without a group, it's everything. */
export function AuditPage({
    groupId,
    ...search
}: {
    groupId?: string;
    before?: number | undefined;
    target?: string | undefined;
}) {
    const { me } = useMe();
    const query = api.useQuery('get', '/v1/audit', {
        params: {
            query: withoutUndefined({ group: groupId, limit: 50, ...search }),
        },
    });
    const members = api.useQuery(
        'get',
        '/v1/groups/{groupId}/members',
        { params: { path: { groupId: groupId ?? '' } } },
        { enabled: groupId !== undefined }
    );
    const columns = useMemo(() => {
        const names = new Map(
            members.data?.members.map((m) => [m.userId, nameOf(m)])
        );
        names.set(me.userId, 'You');
        return helper.columns([
            helper.accessor((e) => describe(e.action), {
                id: 'action',
                header: 'What',
            }),
            helper.accessor('target', { header: 'Of' }),
            helper.accessor(
                (e) =>
                    e.actorUserId === null
                        ? '–'
                        : (names.get(e.actorUserId) ?? e.actorUserId),
                { id: 'actor', header: 'Who' }
            ),
            helper.accessor(
                (e) =>
                    e.clientName
                        ? `${VIA[e.via]}: ${e.clientName}`
                        : VIA[e.via],
                { id: 'via', header: 'How' }
            ),
            helper.accessor('at', {
                header: 'When',
                cell: ({ getValue }) => <Time value={getValue()} withTime />,
            }),
        ]);
    }, [members.data, me.userId]);
    return (
        <Loaded query={query}>
            {({ entries, next }) => (
                <>
                    <DataTable
                        caption="Activity"
                        columns={columns}
                        data={entries}
                        empty="Nothing has happened yet."
                    />
                    {next !== null &&
                        (groupId === undefined ? (
                            <Link
                                className="button"
                                to="/audit"
                                search={{ ...search, before: next }}
                            >
                                Older
                            </Link>
                        ) : (
                            <Link
                                className="button"
                                to="/groups/$groupId/audit"
                                params={{ groupId }}
                                search={{ ...search, before: next }}
                            >
                                Older
                            </Link>
                        ))}
                </>
            )}
        </Loaded>
    );
}
