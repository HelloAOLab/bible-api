import { isRecording } from '@helloao/publisher/audio-paths.js';
import { useMutation } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { useMemo } from 'react';
import { api, type Schemas } from '../api/client.js';
import { downloadSource } from '../api/files.js';
import { Button } from '../components/action.js';
import {
    count,
    ErrorNotice,
    formatSize,
    Loaded,
    Notice,
    PageHeading,
    Section,
    Time,
} from '../components/page.js';
import { ReasonButton } from '../components/reason.js';
import { useMe } from '../components/shell.js';
import { columnsFor, DataTable } from '../components/table.js';

type Key = Pick<Schemas['SourceVersion'], 'kind' | 'number'> & { id: string };
const helper = columnsFor<Schemas['SourceFile']>();

/** The files that a version was made from. */
export function SourcePage({ kind, id, number }: Key) {
    const { can } = useMe();
    const params = { path: { kind, id, number } };
    const query = api.useQuery(
        'get',
        '/v1/resources/{kind}/{id}/sources/{number}',
        { params }
    );
    const resource = api.useQuery('get', '/v1/resources/{kind}/{id}', {
        params: { path: { kind, id } },
    });
    const purge = api.useMutation(
        'post',
        '/v1/resources/{kind}/{id}/sources/{number}/purge'
    );
    const columns = useMemo(
        () =>
            helper.columns([
                helper.accessor('path', { header: 'File' }),
                helper.accessor('size', {
                    header: 'Size',
                    cell: ({ getValue }) => formatSize(getValue()),
                }),
                helper.display({
                    id: 'actions',
                    header: () => <span className="sr-only">Actions</span>,
                    cell: ({ row }) => (
                        <Download
                            version={{ kind, id, number }}
                            path={row.original.path}
                        />
                    ),
                }),
            ]),
        [kind, id, number]
    );
    return (
        <>
            <PageHeading title={`Files of ${id}, version ${number}`}>
                <Link to="/resources/$kind/$id" params={{ kind, id }}>
                    {id}
                </Link>
            </PageHeading>
            <Loaded query={query}>
                {({ version, files }) =>
                    version.purgedAt ? (
                        <Notice tone="warning">
                            <p>
                                An admin removed these files on{' '}
                                <Time value={version.purgedAt} />.
                            </p>
                            {version.purgeReason && (
                                <p>{version.purgeReason}</p>
                            )}
                        </Notice>
                    ) : (
                        <>
                            <p>
                                {count(version.fileCount, 'file')},{' '}
                                {formatSize(version.totalBytes)}, uploaded on{' '}
                                <Time value={version.createdAt} />
                            </p>
                            {files.some((f) => isRecording(f.path)) && (
                                <p>
                                    The zip has everything except for the
                                    recordings. Download them one at a time.
                                </p>
                            )}
                            <Download version={{ kind, id, number }} />
                            <DataTable
                                caption="Files"
                                columns={columns}
                                data={files}
                                empty="There are no files."
                            />
                            {resource.data &&
                                can('source.purge', resource.data) && (
                                    <Section title="Remove the files for good">
                                        <ReasonButton
                                            look="danger"
                                            label="Remove for good"
                                            title={`Remove the files of version ${number}?`}
                                            action={purge}
                                            onConfirm={(reason, close) => {
                                                purge.mutate(
                                                    {
                                                        params,
                                                        body: { reason },
                                                    },
                                                    { onSuccess: close }
                                                );
                                            }}
                                        >
                                            <p>
                                                Do this if they must not be kept
                                                for legal reasons. Nobody can
                                                bring them back, and the version
                                                can’t be published any more.
                                            </p>
                                        </ReasonButton>
                                    </Section>
                                )}
                        </>
                    )
                }
            </Loaded>
        </>
    );
}

function Download({ version, path }: { version: Key; path?: string }) {
    const download = useMutation({
        mutationFn: () => downloadSource(version, path),
    });
    return (
        <>
            <Button
                look={path === undefined ? undefined : 'link'}
                busy={download.isPending}
                onClick={() => {
                    download.mutate();
                }}
            >
                {path === undefined ? (
                    'Download all as a zip'
                ) : (
                    <>
                        Download <span className="sr-only">{path}</span>
                    </>
                )}
            </Button>
            <ErrorNotice error={download.error} />
        </>
    );
}
