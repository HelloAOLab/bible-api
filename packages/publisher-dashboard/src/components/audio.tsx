import {
    AUDIO_FOLDER,
    isReader,
    isRecording,
    parseAudioPath,
    parseAudioPlace,
} from '@helloao/publisher/audio-paths.js';
import { LIMITS } from '@helloao/publisher/limits.js';
import { isTextId } from '@helloao/publisher/text-paths.js';
import { useMutation } from '@tanstack/react-query';
import { useId, useMemo, useState, type ReactNode } from 'react';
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
import { queryClient, type Schemas } from '../api/client.js';
import {
    removeFile,
    UPLOAD,
    uploadFiles,
    type UploadTarget,
} from '../api/files.js';
import type { AudioFiles } from '../lib/audio-files.js';
import { Button, Buttons, ConfirmButton } from './action.js';
import {
    count,
    ErrorNotice,
    formatNumber,
    formatSize,
    Notice,
} from './page.js';
import { columnsFor, DataTable } from './table.js';

type RevisionFile = Schemas['RevisionFile'];

/** The files of one reader, or a file with the timings of many chapters. */
interface Part {
    name: string;
    /** What to remove. A folder ends with a slash. */
    paths: string[];
    recordings: number;
    timings: number | null;
    size: number;
}

/** The audio of a text is next to its parts, so it isn't in a folder. */
function toTextParts(files: readonly RevisionFile[]): Part[] {
    const parts = new Map<string, Part & { timings: number }>();
    for (const { path, size } of files) {
        const at = parseAudioPlace('author', path);
        const name = at ? `${at.bookId}, ${at.reader}` : path;
        const part = parts.get(name) ?? {
            name,
            paths: [],
            recordings: 0,
            timings: 0,
            size: 0,
        };
        part.paths.push(path);
        part.size += size;
        part[isRecording(path) ? 'recordings' : 'timings'] += 1;
        parts.set(name, part);
    }
    return [...parts.values()];
}

function toParts(files: readonly RevisionFile[]): Part[] {
    const parts = new Map<string, Part>();
    for (const { path, size } of files) {
        const at = parseAudioPath(path);
        const key = at ? `${AUDIO_FOLDER}${at.reader}/` : path;
        const part = parts.get(key) ?? {
            name: at ? at.reader : path,
            paths: [key],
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

/** Adds and removes the audio of a version or a proposal that wasn't submitted yet. */
export function AudioEditor({
    target,
    kind,
    files,
    texts = [],
    children,
}: {
    target: UploadTarget;
    kind: Schemas['Resource']['kind'];
    files: RevisionFile[];
    /** The IDs of the texts that are known, for an author. */
    texts?: readonly string[];
    /** What to say about it. */
    children: ReactNode;
}) {
    const isAuthor = kind === 'author';
    const parts = isAuthor ? toTextParts(files) : toParts(files);
    const targetId =
        'revisionId' in target ? target.revisionId : target.proposalId;
    const isProposal = 'proposalId' in target;
    const columns = useMemo(
        () =>
            helper.columns([
                helper.accessor('name', {
                    header: isAuthor ? 'Text and audio' : 'Reader',
                }),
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
                            target={
                                isProposal
                                    ? { proposalId: targetId }
                                    : { revisionId: targetId }
                            }
                            part={row.original}
                        />
                    ),
                }),
            ]),
        [isAuthor, isProposal, targetId]
    );
    return (
        <>
            {children}
            {parts.length > 0 && (
                <DataTable
                    caption="Audio"
                    columns={columns}
                    data={parts}
                    empty=""
                />
            )}
            <AddAudio
                target={target}
                isAuthor={isAuthor}
                texts={texts}
                size={files.reduce((sum, f) => sum + f.size, 0)}
                count={files.length}
                readers={[
                    ...new Set(
                        files.flatMap(
                            (f) => parseAudioPlace(kind, f.path)?.reader ?? []
                        )
                    ),
                ]}
            />
        </>
    );
}

function RemovePart({ target, part }: { target: UploadTarget; part: Part }) {
    const remove = useMutation({
        // Nothing can be checked until it's over.
        mutationKey: UPLOAD,
        mutationFn: async () => {
            for (const path of part.paths) {
                await removeFile(target, path);
            }
        },
    });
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
                remove.mutate(undefined, { onSuccess: close });
            }}
        >
            <p>
                {'revisionId' in target
                    ? 'This version won’t have this audio. Earlier versions still do.'
                    : 'You would have to upload it again.'}
            </p>
        </ConfirmButton>
    );
}

/** Before hours of uploading are lost. The API has the same limits. */
function checkProposalSize(
    { files }: AudioFiles,
    size: number,
    fileCount: number
) {
    const total = files.reduce((sum, f) => sum + f.content.size, size);
    if (total > LIMITS.proposal_size) {
        throw new Error(
            `A proposal can have ${formatSize(LIMITS.proposal_size)}, and this would be ${formatSize(total)}. Make smaller files, or a proposal for each part.`
        );
    }
    if (files.length + fileCount > LIMITS.proposal_file_count) {
        throw new Error(
            `A proposal can have ${formatNumber(LIMITS.proposal_file_count)} files. Make a proposal for each reader.`
        );
    }
}

const planned = columnsFor<AudioFiles['files'][number]>();
const PLAN_COLUMNS = planned.columns([
    planned.accessor('name', { header: 'File' }),
    planned.accessor(
        ({ path }) => {
            const text = parseAudioPlace('author', path);
            if (text) {
                return `${text.bookId}, part ${text.chapter}: ${text.type} (${text.reader})`;
            }
            const at = parseAudioPath(path);
            return at
                ? `${at.bookId} ${at.chapter}, ${at.type} of ${at.reader}`
                : 'Timings of many chapters';
        },
        { id: 'place', header: 'Used for' }
    ),
]);

function AddAudio({
    target,
    isAuthor,
    texts,
    size,
    count: fileCount,
    readers,
}: {
    target: UploadTarget;
    isAuthor: boolean;
    texts: readonly string[];
    /** What is there already. */
    size: number;
    count: number;
    readers: string[];
}) {
    const isProposal = 'proposalId' in target;
    const id = useId();
    const [reader, setReader] = useState('');
    const [readerError, setReaderError] = useState<string | null>(null);
    const [typedText, setTypedText] = useState<string | null>(null);
    const [textError, setTextError] = useState<string | null>(null);
    // There's nothing to choose if there is only one.
    const textId = typedText ?? (texts.length === 1 ? texts[0] : '') ?? '';
    const [plan, setPlan] = useState<AudioFiles | null>(null);
    const [progress, setProgress] = useState<{
        sent: number;
        total: number;
    } | null>(null);
    const read = useMutation({
        mutationFn: async (chosen: File[]) => {
            // It's only loaded when it's needed, like the other code that reads files.
            const { readAudioFiles, readTextAudioFiles } =
                await import('../lib/audio-files.js');
            const plan = isAuthor
                ? await readTextAudioFiles(chosen, { textId, audio: reader })
                : await readAudioFiles(chosen, reader, {
                      splitTimings: isProposal,
                  });
            if (isProposal) {
                checkProposalSize(plan, size, fileCount);
            }
            return plan;
        },
        onSuccess: setPlan,
    });
    const upload = useMutation({
        mutationKey: UPLOAD,
        mutationFn: async ({ files }: AudioFiles) => {
            const total = files.reduce((sum, f) => sum + f.content.size, 0);
            setProgress({ sent: 0, total });
            await uploadFiles(target, files, (sent) => {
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
        if (isAuthor && !isTextId(textId)) {
            setTextError('Say which text it is first, with its ID.');
            document.getElementById(`${id}-text`)?.focus();
            return;
        }
        if (isAuthor ? !isTextId(reader) : !isReader(reader)) {
            setReaderError(
                `${isAuthor ? 'Name the audio' : 'Say who the reader is'} first. Use small letters, digits, - and _.`
            );
            document.getElementById(`${id}-reader`)?.focus();
            return;
        }
        read.mutate(chosen);
    };
    return (
        <div className="flex flex-col gap-4 rounded-lg border border-dashed border-input bg-muted/50 p-4">
            {isAuthor && (
                <Field data-invalid={textError !== null}>
                    <FieldLabel htmlFor={`${id}-text`}>
                        Text of the audio
                    </FieldLabel>
                    <Input
                        id={`${id}-text`}
                        className="bg-background"
                        list={`${id}-texts`}
                        autoCapitalize="none"
                        autoComplete="off"
                        spellCheck={false}
                        aria-invalid={textError !== null}
                        aria-describedby={`${id}-text-hint`}
                        value={textId}
                        disabled={plan !== null || read.isPending}
                        onChange={(e) => {
                            setTypedText(e.target.value.trim());
                            setTextError(null);
                        }}
                    />
                    <datalist id={`${id}-texts`}>
                        {texts.map((t) => (
                            <option key={t} value={t} />
                        ))}
                    </datalist>
                    <FieldDescription id={`${id}-text-hint`}>
                        The ID of the text, such as “on-prayer”. It’s part of
                        its address in the API.
                    </FieldDescription>
                    {textError && <FieldError>{textError}</FieldError>}
                </Field>
            )}
            <Field data-invalid={readerError !== null}>
                <FieldLabel htmlFor={`${id}-reader`}>
                    {isAuthor ? 'Name of the audio' : 'Reader'}
                </FieldLabel>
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
                    {isAuthor
                        ? 'An ID such as “original” for the recording that the text was written down from, or the name of who reads it.'
                        : 'An ID such as “hays”. Apps show it, and remember which one people chose, so don’t change it later.'}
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
                    {isAuthor
                        ? 'MP3 files with one part each, or a zip of them. If the text has more than one part, their names have to have its number, such as “2.mp3”. Timings are JSON files that say when each word is spoken.'
                        : 'MP3 files with one chapter each, or a zip of them. Their names have to say the book and the chapter, such as “GEN 1.mp3” or “1 John 3.mp3”. Timings are JSON files like the ones of the API, for one chapter or a list of many.'}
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
                        because the name doesn’t say what it belongs to:{' '}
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
