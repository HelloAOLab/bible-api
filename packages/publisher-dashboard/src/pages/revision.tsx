import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import {
    Progress,
    ProgressLabel,
    ProgressValue,
} from '@/components/ui/progress';
import { isAudioPath } from '@helloao/publisher/audio-paths.js';
import { AUTHOR_PATH } from '@helloao/publisher/text-paths.js';
import { importUrl, revisionMessage } from '@helloao/publisher/inputs.js';
import { Link, useNavigate } from '@tanstack/react-router';
import {
    matchMutation,
    useIsMutating,
    useMutation,
} from '@tanstack/react-query';
import { useCallback, useId, useMemo, useState } from 'react';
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
import { AuthorForm, TextsEditor } from '../components/texts.js';
import { listTexts } from '../lib/list-texts.js';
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

/** The file with the details of each kind that can be uploaded. */
const METADATA = {
    translation: 'metadata.json',
    commentary: 'metadata.json',
    dataset: 'metadata.json',
    author: AUTHOR_PATH,
} as const satisfies Record<Revision['kind'], string>;
/** The keys of everything that changes the files. The API client uses the method and the path. */
const FILE_CHANGES = [
    UPLOAD,
    ['delete', '/v1/revisions/{revisionId}/files/{path}'],
    ['post', '/v1/revisions/{revisionId}/import-url'],
];
const SOURCES = {
    translation: /\.(usfm|usx|codex|json)$/i,
    commentary: /\.(csv|xml)$|^mods\.d\/[^/]+\.conf$/i,
    dataset: /\.json$/i,
} as const;
const isSource = (kind: keyof typeof SOURCES, path: string) =>
    path !== METADATA[kind] && !isAudioPath(path) && SOURCES[kind].test(path);

/** What people can add, and what to say about it. */
const UPLOADS = {
    translation: {
        accept: '.usfm,.sfm,.usx,.codex,.json,.zip',
        hint: 'USFM, USX or Codex files, or a zip of them. Files with the same name are replaced.',
    },
    commentary: {
        accept: '.csv,.xml,.json,.zip',
        hint: 'CSV files, XML files of Tyndale’s open resources, or the zip of a SWORD module, such as from CrossWire. Files with the same name are replaced.',
    },
    dataset: {
        accept: '.json,.zip',
        hint: 'JSON files, such as GEN.json with the chapters of a book, or people.json with a list of people, or a zip of them. The files of the API work too. Files with the same name are replaced.',
    },
    author: {
        accept: '.zip',
        hint: 'If you have many texts, you can add them all at once: an author.json, and a folder for each text with a text.json, “1.txt”, “2.txt” and so on. Otherwise, go on below. Files with the same name are replaced.',
    },
} as const;

const MISSING = {
    translation: 'Add the files of the books first.',
    commentary: 'Add the files with the notes first.',
    dataset: 'Add the files with the data first.',
} as const satisfies Record<keyof typeof SOURCES, string>;

/** Changes a revision that wasn't submitted yet. */
function Editor({ details: { revision, files } }: { details: Details }) {
    const { id: revisionId, resourceId, kind } = revision;
    const isAuthor = kind === 'author';
    const bible = isAuthor ? 'translation' : kind;
    // The API has no audio for datasets.
    const hasAudio = kind !== 'dataset';
    const audioStep = isAuthor ? 4 : 3;
    const noteStep = hasAudio ? audioStep + 1 : audioStep;
    const metadataPath = METADATA[kind];
    /** The files whose forms have changes that weren't saved. */
    const [unsaved, setUnsaved] = useState<ReadonlySet<string>>(new Set());
    const onUnsaved = useCallback((path: string, isUnsaved: boolean) => {
        setUnsaved((paths) => {
            if (paths.has(path) === isUnsaved) {
                return paths;
            }
            const next = new Set(paths);
            if (isUnsaved) {
                next.add(path);
            } else {
                next.delete(path);
            }
            return next;
        });
    }, []);
    const onUnsavedMetadata = useCallback(
        (isUnsaved: boolean) => {
            onUnsaved(metadataPath, isUnsaved);
        },
        [onUnsaved, metadataPath]
    );
    // A form starts again if its file is replaced.
    const [uploads, setUploads] = useState<ReadonlyMap<string, number>>(
        new Map()
    );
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
    const hasMetadata = files.some((f) => f.path === metadataPath);

    const texts = isAuthor ? listTexts(files) : [];
    // Something that was removed can't be saved any more.
    const hasUnsaved = [...unsaved].some(
        (path) =>
            path === metadataPath ||
            texts.some((t) => path.startsWith(`${t.id}/`))
    );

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
        : hasUnsaved
          ? 'Save the details first.'
          : !hasMetadata
            ? 'Fill in and save the details first.'
            : isAuthor
              ? findMissingText(texts)
              : !files.some((f) => isSource(bible, f.path))
                ? MISSING[bible]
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
            <Section title={isAuthor ? '1. Files (optional)' : '1. Files'}>
                <Files
                    revisionId={revisionId}
                    kind={isAuthor ? 'author' : bible}
                    files={files.filter((f) => !isAudioPath(f.path))}
                    onAdded={(paths) => {
                        setUploads(
                            (before) =>
                                new Map([
                                    ...before,
                                    ...paths.map(
                                        (p) =>
                                            [
                                                p,
                                                (before.get(p) ?? 0) + 1,
                                            ] as const
                                    ),
                                ])
                        );
                    }}
                />
            </Section>
            <Section title="2. Details">
                <Metadata
                    key={uploads.get(metadataPath) ?? 0}
                    revisionId={revisionId}
                    resourceId={resourceId}
                    path={metadataPath}
                    kind={bible}
                    exists={hasMetadata}
                    onUnsaved={onUnsavedMetadata}
                />
            </Section>
            {isAuthor && (
                <Section title="3. Texts">
                    <TextsEditor
                        revisionId={revisionId}
                        files={files}
                        uploads={uploads}
                        onUnsaved={onUnsaved}
                    />
                </Section>
            )}
            {hasAudio && (
                <Section title={`${audioStep}. Audio (optional)`}>
                    <AudioEditor
                        target={{ revisionId }}
                        kind={kind}
                        texts={texts.map((t) => t.id)}
                        files={files.filter((f) => isAudioPath(f.path))}
                    >
                        <p>
                            {isAuthor
                                ? 'Each part can have any number of recordings, and timings that say when its words are spoken.'
                                : 'Each chapter can have a recording by any number of readers, and timings that say when its verses start.'}{' '}
                            New versions keep the audio of the version that they
                            start from.
                        </p>
                    </AudioEditor>
                </Section>
            )}
            <Section title={`${noteStep}. Note`}>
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
            <Section title={`${noteStep + 1}. Check`}>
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

/** What an author still needs before it can be checked. */
function findMissingText(
    texts: readonly { id: string; hasMetadata: boolean }[]
): string | null {
    const unnamed = texts.find((t) => !t.hasMetadata);
    return unnamed
        ? `Fill in and save the details of ${unnamed.id} first.`
        : null;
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
    path,
    kind,
    exists,
    onUnsaved,
}: {
    revisionId: string;
    resourceId: string;
    path: string;
    kind: keyof typeof SOURCES;
    exists: boolean;
    onUnsaved: (unsaved: boolean) => void;
}) {
    // Saving makes the file, but the form is already there then.
    const [existed] = useState(exists);
    const save = async (changed: object) => {
        await putMetadata(revisionId, path, changed);
        await queryClient.invalidateQueries();
    };
    const query = useMetadata(revisionId, path, existed);
    return (
        <Loaded query={query}>
            {(metadata) => (
                <>
                    {existed && metadata === null && (
                        <Notice tone="warning">
                            The {path} can’t be read. Saving this replaces it.
                        </Notice>
                    )}
                    {path === AUTHOR_PATH ? (
                        <AuthorForm
                            metadata={metadata ?? {}}
                            onUnsaved={onUnsaved}
                            onSave={save}
                        />
                    ) : (
                        <MetadataForm
                            kind={kind}
                            resourceId={resourceId}
                            metadata={metadata ?? {}}
                            onUnsaved={onUnsaved}
                            onSave={save}
                        />
                    )}
                </>
            )}
        </Loaded>
    );
}

const fileColumns = columnsFor<Schemas['RevisionFile']>();

function Files({
    revisionId,
    kind,
    files,
    onAdded,
}: {
    revisionId: string;
    kind: keyof typeof UPLOADS;
    files: Schemas['RevisionFile'][];
    onAdded: (paths: string[]) => void;
}) {
    const isAuthor = kind === 'author';
    const id = useId();
    const [progress, setProgress] = useState<{
        sent: number;
        total: number;
    } | null>(null);
    const upload = useMutation({
        mutationKey: UPLOAD,
        mutationFn: async (chosen: File[]) => {
            // It's only loaded when it's needed, because unpacking zips takes a lot of code.
            const added = isAuthor
                ? await (
                      await import('../lib/text-files.js')
                  ).readAuthorFiles(chosen)
                : await (
                      await import('../lib/read-files.js')
                  ).readFiles(chosen);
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
                    {isAuthor
                        ? 'Add a zip, or drop it here'
                        : 'Add files, or drop them here'}
                </FieldLabel>
                <Input
                    id={id}
                    className="bg-background"
                    type="file"
                    multiple
                    accept={UPLOADS[kind].accept}
                    aria-describedby={`${id}-hint`}
                    onChange={(e) => {
                        add(e.target.files);
                        // So that the same files can be chosen again.
                        e.target.value = '';
                    }}
                />
                <FieldDescription id={`${id}-hint`}>
                    {UPLOADS[kind].hint}
                </FieldDescription>
                {isAuthor && (
                    <>
                        <FieldLabel htmlFor={`${id}-folder`}>
                            Or choose the folder
                        </FieldLabel>
                        <Input
                            id={`${id}-folder`}
                            className="bg-background"
                            type="file"
                            {...{ webkitdirectory: '' }}
                            onChange={(e) => {
                                add(e.target.files);
                                e.target.value = '';
                            }}
                        />
                    </>
                )}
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
            {report && <ReportView report={report} kind={kind} />}
        </>
    );
}
