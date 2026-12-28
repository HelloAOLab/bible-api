import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
    Progress,
    ProgressLabel,
    ProgressValue,
} from '@/components/ui/progress';
import { isAudioPath } from '@helloao/publisher/audio-paths.js';
import { importUrl, revisionMessage } from '@helloao/publisher/inputs.js';
import { Link, useNavigate } from '@tanstack/react-router';
import {
    matchMutation,
    useIsMutating,
    useMutation,
} from '@tanstack/react-query';
import { useId, useMemo, useState } from 'react';
import { z } from 'zod';
import {
    api,
    isActive,
    queryClient,
    useRevision,
    type Schemas,
} from '../api/client.js';
import { putMetadata, UPLOAD, uploadFiles, useMetadata } from '../api/files.js';
import { Button, ButtonLink, Buttons } from '../components/action.js';
import { AudioEditor } from '../components/audio.js';
import { checkOnSubmit, useAppForm } from '../components/form.js';
import { JobProgress } from '../components/job.js';
import { MetadataForm } from '../components/metadata-form.js';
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
    VersionNote,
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
                        <Badges>
                            <Badge tone={tone}>{text}</Badge>
                            {revision.unchanged && (
                                <Badge>The same text as before</Badge>
                            )}
                        </Badges>
                        {state !== 'open' && (
                            <VersionNote message={revision.message} />
                        )}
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
/** The keys of everything that changes the files. The API client uses the method and the path. */
const FILE_CHANGES = [
    UPLOAD,
    ['delete', '/v1/revisions/{revisionId}/files/{path}'],
    ['post', '/v1/revisions/{revisionId}/import-url'],
];
const isSource = (path: string) =>
    path !== METADATA &&
    !isAudioPath(path) &&
    /\.(usfm|usx|codex|json)$/i.test(path);

/** Changes a revision that wasn't submitted yet. */
function Editor({ details: { revision, files } }: { details: Details }) {
    const { id: revisionId, resourceId } = revision;
    const [unsaved, setUnsaved] = useState(false);
    // The form starts again if its file is replaced.
    const [metadataUploads, setMetadataUploads] = useState(0);
    const [missing, setMissing] = useState<string | null>(null);
    /** What was typed since the note was saved. */
    const [note, setNote] = useState<string | null>(null);
    const saveNote = api.useMutation('patch', '/v1/revisions/{revisionId}', {
        onSuccess: (_, { body: { message } }) => {
            setNote((now) => (now === message ? null : now));
        },
    });
    const submit = api.useMutation('post', '/v1/revisions/{revisionId}/submit');
    const params = { path: { revisionId } };
    const hasMetadata = files.some((f) => f.path === METADATA);

    // It would be checked without the files that are still on their way.
    const isChanging =
        useIsMutating({
            predicate: (mutation) =>
                FILE_CHANGES.some((mutationKey) =>
                    matchMutation({ mutationKey }, mutation)
                ),
        }) > 0;
    const problem = isChanging
        ? 'Wait until the files have been added.'
        : unsaved
          ? 'Save the details first.'
          : !hasMetadata
            ? 'Fill in and save the details first.'
            : !files.some((f) => isSource(f.path))
              ? 'Add the files of the books first.'
              : null;

    const check = () => {
        setMissing(problem);
        if (problem) {
            return;
        }
        const send = () => {
            submit.mutate({ params });
        };
        if (note === null) {
            send();
        } else {
            // It can't be changed after this, so don't lose it.
            saveNote.mutate(
                { params, body: { message: note } },
                { onSuccess: send }
            );
        }
    };
    return (
        <>
            <Section title="1. Files">
                <Files
                    revisionId={revisionId}
                    files={files.filter((f) => !isAudioPath(f.path))}
                    onAdded={(paths) => {
                        if (paths.includes(METADATA)) {
                            setMetadataUploads((n) => n + 1);
                        }
                    }}
                />
            </Section>
            <Section title="2. Details">
                <Metadata
                    key={metadataUploads}
                    revisionId={revisionId}
                    resourceId={resourceId}
                    exists={hasMetadata}
                    onUnsaved={setUnsaved}
                />
            </Section>
            <Section title="3. Audio (optional)">
                <AudioEditor
                    target={{ revisionId }}
                    files={files.filter((f) => isAudioPath(f.path))}
                >
                    <p>
                        Each chapter can have a recording by any number of
                        readers, and timings that say when its verses start. New
                        versions keep the audio of the version that they start
                        from.
                    </p>
                </AudioEditor>
            </Section>
            <Section title="4. Note">
                <Note
                    value={note ?? revision.message}
                    onChange={setNote}
                    isSaved={note === null && saveNote.isSuccess}
                    busy={saveNote.isPending}
                    onSave={() => {
                        saveNote.mutate({
                            params,
                            body: { message: note ?? revision.message },
                        });
                    }}
                />
                <ErrorNotice error={saveNote.error} />
            </Section>
            <Section title="5. Check">
                <p>
                    The files are checked, and you can look at the result before
                    anything is published. The files and the note can’t be
                    changed after this, but you can start another version.
                </p>
                {/* It goes away when it's solved. */}
                {missing && missing === problem && (
                    <Notice tone="bad">{missing}</Notice>
                )}
                <ErrorNotice error={submit.error} />
                <Button
                    look="main"
                    busy={submit.isPending || saveNote.isPending}
                    onClick={check}
                >
                    Check the files
                </Button>
            </Section>
        </>
    );
}

function Note({
    value,
    onChange,
    isSaved,
    busy,
    onSave,
}: {
    value: string;
    onChange: (value: string) => void;
    isSaved: boolean;
    busy: boolean;
    onSave: () => void;
}) {
    const id = useId();
    return (
        <>
            <Field>
                <FieldLabel htmlFor={id}>What changes? (optional)</FieldLabel>
                <Textarea
                    id={id}
                    rows={3}
                    dir="auto"
                    maxLength={revisionMessage.maxLength ?? undefined}
                    aria-describedby={`${id}-hint`}
                    value={value}
                    onChange={(e) => {
                        onChange(e.target.value);
                    }}
                />
                <FieldDescription id={`${id}-hint`}>
                    Such as “Fixed typos in Ruth”. It’s shown with this version,
                    also to the admins who approve it. Everyone who can download
                    its files can read it.
                </FieldDescription>
            </Field>
            {isSaved && <Notice tone="good">The note was saved.</Notice>}
            <Buttons>
                <Button busy={busy} onClick={onSave}>
                    Save note
                </Button>
            </Buttons>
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
            await uploadFiles({ revisionId }, added, (sent) => {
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
                    header: () => <span className="sr-only">Actions</span>,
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
                className="flex flex-col gap-2 rounded-lg border border-dashed border-input bg-muted/50 p-4"
                onDragOver={(e) => {
                    e.preventDefault();
                }}
                onDrop={(e) => {
                    e.preventDefault();
                    add(e.dataTransfer.files);
                }}
            >
                <FieldLabel htmlFor={id}>
                    Add files, or drop them here
                </FieldLabel>
                <Input
                    id={id}
                    className="bg-background"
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
                <FieldDescription id={`${id}-hint`}>
                    USFM, USX or Codex files, or a zip of them. Files with the
                    same name are replaced.
                </FieldDescription>
            </div>
            {upload.isPending && (
                <div role="status">
                    <Progress
                        value={progress?.sent ?? null}
                        max={progress?.total ?? 100}
                    >
                        <ProgressLabel>
                            {progress ? 'Uploading…' : 'Reading the files…'}
                        </ProgressLabel>
                        <ProgressValue />
                    </Progress>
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
                Remove <span className="sr-only">{path}</span>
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
            <summary className="mb-3 font-medium">
                Or get them from a website
            </summary>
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
                <Buttons>
                    {publishable && (
                        <>
                            <ButtonLink
                                look="main"
                                to="/revisions/$revisionId/publish"
                                params={{ revisionId }}
                            >
                                Publish…
                            </ButtonLink>
                            <ButtonLink
                                to="/revisions/$revisionId/preview"
                                params={{ revisionId }}
                            >
                                Preview
                            </ButtonLink>
                            <ButtonLink
                                to="/revisions/$revisionId/changes"
                                params={{ revisionId }}
                            >
                                Changes
                            </ButtonLink>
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
                </Buttons>
            )}
            <ErrorNotice error={again.error} />
            {report && <ReportView report={report} />}
        </>
    );
}
