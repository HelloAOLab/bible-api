import { importUrl } from '@helloao/publisher/inputs.js';
import { Link, useNavigate } from '@tanstack/react-router';
import { useMutation } from '@tanstack/react-query';
import { useId, useMemo, useState } from 'react';
import { z } from 'zod';
import {
    api,
    isActive,
    queryClient,
    useRevision,
    type Schemas,
} from '../api/client.js';
import { putMetadata, uploadFiles, useMetadata } from '../api/files.js';
import { Button } from '../components/action.js';
import { checkOnSubmit, useAppForm } from '../components/form.js';
import { JobProgress } from '../components/job.js';
import { MetadataForm } from '../components/metadata-form.js';
import {
    Badge,
    count,
    ErrorNotice,
    formatSize,
    Loaded,
    Notice,
    PageHeading,
} from '../components/page.js';
import { ReportView } from '../components/report.js';
import { columnsFor, DataTable } from '../components/table.js';
import { describeState, publishability } from './resource.js';

type Details = Schemas['RevisionDetails'];
type Revision = Schemas['Revision'];

export function RevisionPage({ revisionId }: { revisionId: string }) {
    const query = useRevision(revisionId);
    return (
        <Loaded query={query}>
            {(details) => {
                const { revision, job } = details;
                const { kind, resourceId: id, number, state } = revision;
                const [text, tone] = describeState(revision);
                return (
                    <>
                        <PageHeading title={`${id}, version ${number}`}>
                            <Link
                                to="/resources/$kind/$id"
                                params={{ kind, id }}
                            >
                                {id}
                            </Link>
                        </PageHeading>
                        <p className="badges">
                            <Badge tone={tone}>{text}</Badge>
                            {revision.unchanged && (
                                <Badge>The same text as before</Badge>
                            )}
                        </p>
                        {revision.message && <p>{revision.message}</p>}
                        {state === 'open' ? (
                            <Editor details={details} />
                        ) : (
                            <>
                                {job && isActive(job) && (
                                    <JobProgress jobId={job.id} />
                                )}
                                <Result revision={revision} />
                            </>
                        )}
                    </>
                );
            }}
        </Loaded>
    );
}

const METADATA = 'metadata.json';
const UPLOAD = ['upload'];
/** The keys of everything that changes the files. The API client uses the method and the path. */
const FILE_CHANGES = [
    UPLOAD,
    ['delete', '/v1/revisions/{revisionId}/files/{path}'],
    ['post', '/v1/revisions/{revisionId}/import-url'],
];
const isSource = (path: string) =>
    path !== METADATA && /\.(usfm|usx|codex|json)$/i.test(path);

/** Changes a revision that wasn't submitted yet. */
function Editor({ details: { revision, files } }: { details: Details }) {
    const { id: revisionId, resourceId } = revision;
    const [unsaved, setUnsaved] = useState(false);
    // The form starts again if its file is replaced.
    const [metadataUploads, setMetadataUploads] = useState(0);
    const [missing, setMissing] = useState<string | null>(null);
    const submit = api.useMutation('post', '/v1/revisions/{revisionId}/submit');
    const hasMetadata = files.some((f) => f.path === METADATA);

    const check = () => {
        // It would be checked without the files that are still on their way.
        const isChanging = FILE_CHANGES.some(
            (mutationKey) => queryClient.isMutating({ mutationKey }) > 0
        );
        const problem = isChanging
            ? 'Wait until the files have been added.'
            : unsaved
              ? 'Save the details first.'
              : !hasMetadata
                ? 'Fill in and save the details first.'
                : !files.some((f) => isSource(f.path))
                  ? 'Add the files of the books first.'
                  : null;
        setMissing(problem);
        if (!problem) {
            submit.mutate({ params: { path: { revisionId } } });
        }
    };
    return (
        <>
            <section>
                <h2>1. Files</h2>
                <Files
                    revisionId={revisionId}
                    files={files}
                    onAdded={(paths) => {
                        if (paths.includes(METADATA)) {
                            setMetadataUploads((n) => n + 1);
                        }
                    }}
                />
            </section>
            <section>
                <h2>2. Details</h2>
                <Metadata
                    key={metadataUploads}
                    revisionId={revisionId}
                    resourceId={resourceId}
                    exists={hasMetadata}
                    onUnsaved={setUnsaved}
                />
            </section>
            <section>
                <h2>3. Check</h2>
                <p>
                    The files are checked, and you can look at the result before
                    anything is published. They can’t be changed after this, but
                    you can start another version.
                </p>
                {missing && <Notice tone="bad">{missing}</Notice>}
                <ErrorNotice error={submit.error} />
                <Button look="main" busy={submit.isPending} onClick={check}>
                    Check the files
                </Button>
            </section>
        </>
    );
}

function Metadata({
    revisionId,
    resourceId,
    exists,
    onUnsaved,
}: {
    revisionId: string;
    resourceId: string;
    exists: boolean;
    onUnsaved: (unsaved: boolean) => void;
}) {
    // Saving makes the file, but the form is already there then.
    const [existed] = useState(exists);
    const query = useMetadata(revisionId, existed);
    return (
        <Loaded query={query}>
            {(metadata) => (
                <>
                    {existed && metadata === null && (
                        <Notice tone="warning">
                            The metadata.json can’t be read. Saving this
                            replaces it.
                        </Notice>
                    )}
                    <MetadataForm
                        resourceId={resourceId}
                        metadata={metadata ?? {}}
                        onUnsaved={onUnsaved}
                        onSave={async (changed) => {
                            await putMetadata(revisionId, changed);
                            await queryClient.invalidateQueries();
                        }}
                    />
                </>
            )}
        </Loaded>
    );
}

const fileColumns = columnsFor<Schemas['RevisionFile']>();

function Files({
    revisionId,
    files,
    onAdded,
}: {
    revisionId: string;
    files: Schemas['RevisionFile'][];
    onAdded: (paths: string[]) => void;
}) {
    const id = useId();
    const [progress, setProgress] = useState<{
        sent: number;
        total: number;
    } | null>(null);
    const upload = useMutation({
        mutationKey: UPLOAD,
        mutationFn: async (chosen: File[]) => {
            // It's only loaded when it's needed, because unpacking zips takes a lot of code.
            const { readFiles } = await import('../lib/read-files.js');
            const added = await readFiles(chosen);
            const total = added.reduce((sum, f) => sum + f.content.size, 0);
            setProgress({ sent: 0, total });
            await uploadFiles(revisionId, added, (sent) => {
                setProgress({ sent, total });
            });
            return added.map((f) => f.path);
        },
        onSuccess: async (paths) => {
            // The new metadata has to be there before the form starts again.
            await queryClient.invalidateQueries();
            onAdded(paths);
        },
        onSettled: () => {
            setProgress(null);
        },
    });
    const columns = useMemo(
        () =>
            fileColumns.columns([
                fileColumns.accessor('path', { header: 'File' }),
                fileColumns.accessor('size', {
                    header: 'Size',
                    cell: ({ getValue }) => formatSize(getValue()),
                }),
                fileColumns.display({
                    id: 'actions',
                    header: () => <span className="hidden">Actions</span>,
                    cell: ({ row }) => (
                        <RemoveFile
                            revisionId={revisionId}
                            path={row.original.path}
                        />
                    ),
                }),
            ]),
        [revisionId]
    );
    const add = (list: FileList | null) => {
        const chosen = [...(list ?? [])];
        if (chosen.length > 0 && !upload.isPending) {
            upload.mutate(chosen);
        }
    };
    return (
        <>
            <div
                className="drop field"
                onDragOver={(e) => {
                    e.preventDefault();
                }}
                onDrop={(e) => {
                    e.preventDefault();
                    add(e.dataTransfer.files);
                }}
            >
                <label htmlFor={id}>Add files, or drop them here</label>
                <input
                    id={id}
                    type="file"
                    multiple
                    accept=".usfm,.sfm,.usx,.codex,.json,.zip"
                    aria-describedby={`${id}-hint`}
                    onChange={(e) => {
                        add(e.target.files);
                        // So that the same files can be chosen again.
                        e.target.value = '';
                    }}
                />
                <p className="hint" id={`${id}-hint`}>
                    USFM, USX or Codex files, or a zip of them. Files with the
                    same name are replaced.
                </p>
            </div>
            {upload.isPending && (
                <div role="status">
                    <label>
                        {progress ? 'Uploading…' : 'Reading the files…'}{' '}
                        <progress
                            {...(progress && {
                                value: progress.sent,
                                max: progress.total,
                            })}
                        />
                    </label>
                </div>
            )}
            <ErrorNotice error={upload.error} />
            {upload.isSuccess && (
                <Notice tone="good">
                    {count(upload.data.length, 'file was', 'files were')} added.
                </Notice>
            )}
            <ImportUrl revisionId={revisionId} onAdded={onAdded} />
            <h3>{count(files.length, 'file')}</h3>
            <DataTable
                caption="Files"
                columns={columns}
                data={files}
                empty="There are no files yet."
            />
        </>
    );
}

function RemoveFile({
    revisionId,
    path,
}: {
    revisionId: string;
    path: string;
}) {
    const remove = api.useMutation(
        'delete',
        '/v1/revisions/{revisionId}/files/{path}'
    );
    return (
        <>
            <Button
                look="link"
                busy={remove.isPending}
                onClick={() => {
                    remove.mutate({ params: { path: { revisionId, path } } });
                }}
            >
                Remove <span className="hidden">{path}</span>
            </Button>
            <ErrorNotice error={remove.error} />
        </>
    );
}

function ImportUrl({
    revisionId,
    onAdded,
}: {
    revisionId: string;
    onAdded: (paths: string[]) => void;
}) {
    const load = api.useMutation(
        'post',
        '/v1/revisions/{revisionId}/import-url'
    );
    const form = useAppForm({
        defaultValues: { url: '' },
        validationLogic: checkOnSubmit,
        validators: { onDynamic: z.object({ url: importUrl }) },
        onSubmit: async ({ value, formApi }) => {
            try {
                const { files } = await load.mutateAsync({
                    params: { path: { revisionId } },
                    body: value,
                });
                formApi.reset();
                await queryClient.invalidateQueries();
                onAdded(files.map((f) => f.path));
            } catch {
                // It's shown below.
            }
        },
    });
    return (
        <details>
            <summary>Or get them from a website</summary>
            <form.AppForm>
                <form.Form label="Get files from a website">
                    <form.AppField name="url">
                        {(field) => (
                            <field.TextField
                                label="Address of a file or a zip"
                                type="url"
                            />
                        )}
                    </form.AppField>
                    <ErrorNotice error={load.error} />
                    <form.SubmitButton>Get the files</form.SubmitButton>
                </form.Form>
            </form.AppForm>
        </details>
    );
}

/** What came out of checking the files, and what can be done with it. */
function Result({ revision }: { revision: Revision }) {
    const navigate = useNavigate();
    const { id: revisionId, kind, resourceId, number, report } = revision;
    const publishable = publishability(revision) !== null;
    const again = api.useMutation(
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
    const hasFiles = publishable || revision.state === 'failed';
    return (
        <>
            {hasFiles && (
                <div className="buttons">
                    {publishable && (
                        <>
                            <Link
                                className="button main"
                                to="/revisions/$revisionId/publish"
                                params={{ revisionId }}
                            >
                                Publish…
                            </Link>
                            <Link
                                className="button"
                                to="/revisions/$revisionId/preview"
                                params={{ revisionId }}
                            >
                                Preview
                            </Link>
                        </>
                    )}
                    <Button
                        look={publishable ? undefined : 'main'}
                        busy={again.isPending}
                        onClick={() => {
                            again.mutate({
                                params: { path: { kind, id: resourceId } },
                                body: { fromVersion: number },
                            });
                        }}
                    >
                        {publishable
                            ? 'New version from this one'
                            : 'Fix it in a new version'}
                    </Button>
                </div>
            )}
            <ErrorNotice error={again.error} />
            {report && <ReportView report={report} />}
        </>
    );
}
