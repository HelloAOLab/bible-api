import {
    AUDIO_FOLDER,
    isReader,
    isRecording,
    parseAudioPath,
} from '@helloao/publisher/audio-paths.js';
import { useMutation } from '@tanstack/react-query';
import { useId, useMemo, useState } from 'react';
import {
    Field,
    FieldDescription,
    FieldError,
    FieldLabel,
} from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import {
    Progress,
    ProgressLabel,
    ProgressValue,
} from '@/components/ui/progress';
import { api, queryClient, type Schemas } from '../api/client.js';
import { UPLOAD, uploadFiles } from '../api/files.js';
import type { AudioFiles } from '../lib/audio-files.js';
import { Button, Buttons, ConfirmButton } from './action.js';
import { count, ErrorNotice, formatSize, Notice } from './page.js';
import { columnsFor, DataTable } from './table.js';

type RevisionFile = Schemas['RevisionFile'];

/** The files of one reader, or a file with the timings of many chapters. */
interface Part {
    name: string;
    /** What to remove. A folder ends with a slash. */
    path: string;
    recordings: number;
    timings: number | null;
    size: number;
}

function toParts(files: readonly RevisionFile[]): Part[] {
    const parts = new Map<string, Part>();
    for (const { path, size } of files) {
        const at = parseAudioPath(path);
        const key = at ? `${AUDIO_FOLDER}${at.reader}/` : path;
        const part = parts.get(key) ?? {
            name: at ? at.reader : path,
            path: key,
            recordings: 0,
            timings: at ? 0 : null,
            size: 0,
        };
        part.size += size;
        if (isRecording(path)) {
            part.recordings += 1;
        } else if (part.timings !== null) {
            part.timings += 1;
        }
        parts.set(key, part);
    }
    return [...parts.values()];
}

const helper = columnsFor<Part>();

/** Adds and removes the audio of a version that wasn't submitted yet. */
export function AudioEditor({
    revisionId,
    files,
}: {
    revisionId: string;
    files: RevisionFile[];
}) {
    const parts = toParts(files);
    const columns = useMemo(
        () =>
            helper.columns([
                helper.accessor('name', { header: 'Reader' }),
                helper.accessor('recordings', { header: 'Recordings' }),
                helper.accessor(({ timings }) => timings ?? 'Many chapters', {
                    id: 'timings',
                    header: 'Timings',
                }),
                helper.accessor('size', {
                    header: 'Size',
                    cell: ({ getValue }) => formatSize(getValue()),
                }),
                helper.display({
                    id: 'actions',
                    header: () => <span className="sr-only">Actions</span>,
                    cell: ({ row }) => (
                        <RemovePart
                            revisionId={revisionId}
                            part={row.original}
                        />
                    ),
                }),
            ]),
        [revisionId]
    );
    return (
        <>
            <p>
                Each chapter can have a recording by any number of readers, and
                timings that say when its verses start. New versions keep the
                audio of the version that they start from.
            </p>
            {parts.length > 0 && (
                <DataTable
                    caption="Audio"
                    columns={columns}
                    data={parts}
                    empty=""
                />
            )}
            <AddAudio
                revisionId={revisionId}
                readers={parts.flatMap((p) =>
                    p.timings === null ? [] : p.name
                )}
            />
        </>
    );
}

function RemovePart({ revisionId, part }: { revisionId: string; part: Part }) {
    const remove = api.useMutation(
        'delete',
        '/v1/revisions/{revisionId}/files/{path}'
    );
    return (
        <ConfirmButton
            look="link"
            danger
            label={
                <>
                    Remove <span className="sr-only">{part.name}</span>
                </>
            }
            title={`Remove ${part.name}?`}
            action={remove}
            onConfirm={(close) => {
                remove.mutate(
                    { params: { path: { revisionId, path: part.path } } },
                    { onSuccess: close }
                );
            }}
        >
            <p>
                This version won’t have this audio. Earlier versions still do.
            </p>
        </ConfirmButton>
    );
}

const planned = columnsFor<AudioFiles['files'][number]>();
const PLAN_COLUMNS = planned.columns([
    planned.accessor('name', { header: 'File' }),
    planned.accessor(
        ({ path }) => {
            const at = parseAudioPath(path);
            return at
                ? `${at.bookId} ${at.chapter}, ${at.type === 'recording' ? 'recording' : 'timings'} of ${at.reader}`
                : 'Timings of many chapters';
        },
        { id: 'place', header: 'Used for' }
    ),
]);

function AddAudio({
    revisionId,
    readers,
}: {
    revisionId: string;
    readers: string[];
}) {
    const id = useId();
    const [reader, setReader] = useState('');
    const [readerError, setReaderError] = useState<string | null>(null);
    const [plan, setPlan] = useState<AudioFiles | null>(null);
    const [progress, setProgress] = useState<{
        sent: number;
        total: number;
    } | null>(null);
    const read = useMutation({
        mutationFn: async (chosen: File[]) => {
            // It's only loaded when it's needed, like the other code that reads files.
            const { readAudioFiles } = await import('../lib/audio-files.js');
            return await readAudioFiles(chosen, reader);
        },
        onSuccess: setPlan,
    });
    const upload = useMutation({
        mutationKey: UPLOAD,
        mutationFn: async ({ files }: AudioFiles) => {
            const total = files.reduce((sum, f) => sum + f.content.size, 0);
            setProgress({ sent: 0, total });
            await uploadFiles(revisionId, files, (sent) => {
                setProgress({ sent, total });
            });
            return files.length;
        },
        onSuccess: () => {
            setPlan(null);
        },
        onSettled: async () => {
            setProgress(null);
            await queryClient.invalidateQueries();
        },
    });
    const choose = (list: FileList | null) => {
        const chosen = [...(list ?? [])];
        if (chosen.length === 0) {
            return;
        }
        upload.reset();
        setPlan(null);
        if (!isReader(reader)) {
            setReaderError(
                'Say who the reader is first. Use small letters, digits, - and _.'
            );
            document.getElementById(`${id}-reader`)?.focus();
            return;
        }
        read.mutate(chosen);
    };
    return (
        <div className="flex flex-col gap-4 rounded-lg border border-dashed border-input bg-muted/50 p-4">
            <Field data-invalid={readerError !== null}>
                <FieldLabel htmlFor={`${id}-reader`}>Reader</FieldLabel>
                <Input
                    id={`${id}-reader`}
                    className="bg-background"
                    list={`${id}-readers`}
                    autoCapitalize="none"
                    autoComplete="off"
                    spellCheck={false}
                    aria-invalid={readerError !== null}
                    aria-describedby={`${id}-reader-hint`}
                    value={reader}
                    disabled={plan !== null || read.isPending}
                    onChange={(e) => {
                        setReader(e.target.value.trim());
                        setReaderError(null);
                    }}
                />
                <datalist id={`${id}-readers`}>
                    {readers.map((r) => (
                        <option key={r} value={r} />
                    ))}
                </datalist>
                <FieldDescription id={`${id}-reader-hint`}>
                    An ID such as “hays”. Apps show it, and remember which one
                    people chose, so don’t change it later.
                </FieldDescription>
                {readerError && <FieldError>{readerError}</FieldError>}
            </Field>
            <Field>
                <FieldLabel htmlFor={`${id}-files`}>
                    Recordings and timings
                </FieldLabel>
                <Input
                    id={`${id}-files`}
                    className="bg-background"
                    type="file"
                    multiple
                    accept=".mp3,.json,.zip"
                    disabled={read.isPending || upload.isPending}
                    aria-describedby={`${id}-files-hint`}
                    onChange={(e) => {
                        choose(e.target.files);
                        // So that the same files can be chosen again.
                        e.target.value = '';
                    }}
                />
                <FieldDescription id={`${id}-files-hint`}>
                    MP3 files with one chapter each, or a zip of them. Their
                    names have to say the book and the chapter, such as “GEN
                    1.mp3” or “1 John 3.mp3”. Timings are JSON files like the
                    ones of the API, for one chapter or a list of many.
                </FieldDescription>
            </Field>
            {read.isPending && <p role="status">Reading the files…</p>}
            <ErrorNotice error={read.error} />
            {plan && (
                <Plan
                    plan={plan}
                    busy={upload.isPending}
                    onAdd={() => {
                        upload.mutate(plan);
                    }}
                    onCancel={() => {
                        setPlan(null);
                    }}
                />
            )}
            {upload.isPending && (
                <div role="status">
                    <Progress
                        value={progress?.sent ?? null}
                        max={progress?.total ?? 100}
                    >
                        <ProgressLabel>
                            Uploading… Keep this page open.
                        </ProgressLabel>
                        <ProgressValue />
                    </Progress>
                </div>
            )}
            <ErrorNotice error={upload.error} />
            {upload.isSuccess && (
                <Notice tone="good">
                    {count(upload.data, 'audio file was', 'audio files were')}{' '}
                    added.
                </Notice>
            )}
        </div>
    );
}

/** Shows what was made of the names of the files, before anything is uploaded. */
function Plan({
    plan: { files, unknown },
    busy,
    onAdd,
    onCancel,
}: {
    plan: AudioFiles;
    busy: boolean;
    onAdd: () => void;
    onCancel: () => void;
}) {
    return (
        <>
            {unknown.length > 0 && (
                <Notice tone="warning">
                    <p>
                        {count(unknown.length, 'file')} will be left out,
                        because the name doesn’t say which chapter it is:{' '}
                        {unknown.slice(0, 10).join(', ')}
                        {unknown.length > 10 && ' and more'}
                    </p>
                </Notice>
            )}
            {files.length > 0 && (
                <div className="max-h-80 overflow-y-auto">
                    <DataTable
                        caption="Files to add"
                        columns={PLAN_COLUMNS}
                        data={files}
                        empty=""
                    />
                </div>
            )}
            <Buttons>
                {files.length > 0 && (
                    <Button look="main" busy={busy} onClick={onAdd}>
                        Add {count(files.length, 'audio file')}
                    </Button>
                )}
                <Button busy={busy} onClick={onCancel}>
                    Cancel
                </Button>
            </Buttons>
        </>
    );
}
