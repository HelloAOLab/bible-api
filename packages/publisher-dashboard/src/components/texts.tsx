import { TEXT_METADATA, isTextId } from '@helloao/publisher/text-paths.js';
import { useMutation } from '@tanstack/react-query';
import { useCallback, useId, useState } from 'react';
import { z } from 'zod';
import { Field, FieldDescription, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { queryClient } from '../api/client.js';
import {
    putMetadata,
    removeFile,
    UPLOAD,
    uploadFiles,
    useMetadata,
} from '../api/files.js';
import { findLicense } from '../lib/licenses.js';
import { listTexts } from '../lib/list-texts.js';
import {
    authorValues,
    checkAuthor,
    checkText,
    textValues,
    type Fields,
} from '../lib/text-metadata.js';
import { ConfirmButton } from './action.js';
import { DetailsForm, type DetailsField } from './details-form.js';
import { checkOnSubmit, useAppForm } from './form.js';
import { count, ErrorNotice, Loaded, Notice } from './page.js';

type Unsaved = (path: string, unsaved: boolean) => void;

const AUTHOR_FORM: DetailsField[] = [
    { name: 'name', label: 'Name' },
    {
        name: 'description',
        label: 'About the author (optional)',
        type: 'multiline',
    },
    { name: 'website', label: 'Website (optional)', type: 'url' },
    {
        name: 'imageUrl',
        label: 'Address of a picture (optional)',
        type: 'url',
    },
];

/** Changes the author.json. */
export function AuthorForm({
    metadata,
    onSave,
    onUnsaved,
}: {
    metadata: Fields;
    onSave: (file: object) => Promise<void>;
    onUnsaved: (unsaved: boolean) => void;
}) {
    return (
        <DetailsForm
            label="Details of the author"
            fields={AUTHOR_FORM}
            values={authorValues(metadata)}
            check={(values) => checkAuthor(values, metadata)}
            onSave={onSave}
            onUnsaved={onUnsaved}
        />
    );
}

const textForm = (metadata: Fields): DetailsField[] => [
    { name: 'title', label: 'Title' },
    { name: 'language', label: 'Language', type: 'language' },
    { name: 'description', label: 'Description (optional)', type: 'multiline' },
    {
        name: 'date',
        label: 'Date (optional)',
        hint: 'When it was written or spoken, such as “1741”, “1741-07” or “1741-07-08”',
    },
    {
        name: 'license',
        label: 'License',
        type: { options: findLicense(metadata.license).options },
    },
    {
        name: 'licenseUrl',
        label: 'Address of the license',
        type: 'url',
        hint: 'The page that says what people are allowed to do with the text',
    },
    {
        name: 'licenseNotice',
        label: 'Notice (optional)',
        type: 'multiline',
        hint: 'What apps have to show with the text, such as who has the copyright',
    },
    {
        name: 'translationOf',
        label: 'Translation of (optional)',
        hint: 'The IDs of the author and the text that this is a translation of, such as “martin-luther/95-theses”. That author has to be in the API already.',
    },
];

/** Adds and changes the texts of an author. */
export function TextsEditor({
    revisionId,
    files,
    uploads,
    onUnsaved,
}: {
    revisionId: string;
    files: readonly { path: string }[];
    /** How often each file was uploaded. The form starts again if its file is replaced. */
    uploads: ReadonlyMap<string, number>;
    /** Says whether the form for a file has changes that aren't saved. */
    onUnsaved: Unsaved;
}) {
    /** The ones that have no files yet. */
    const [added, setAdded] = useState<string[]>([]);
    const found = listTexts(files);
    const texts = [
        ...found,
        ...added
            .filter((id) => !found.some((t) => t.id === id))
            .map((id) => ({ id, hasMetadata: false, parts: [] })),
    ];
    const form = useAppForm({
        defaultValues: { id: '' },
        validationLogic: checkOnSubmit,
        validators: {
            onDynamic: z.object({
                id: z
                    .string()
                    .trim()
                    .refine(
                        isTextId,
                        'Use small letters, digits, - and _, such as “on-prayer”'
                    )
                    .refine(
                        (id) => !texts.some((t) => t.id === id),
                        'There is a text with this ID already'
                    ),
            }),
        },
        onSubmit: ({ value, formApi }) => {
            setAdded((ids) => [...ids, value.id.trim()]);
            formApi.reset();
        },
    });
    return (
        <>
            <p>
                A text is a sermon, an essay or a book, with one or more parts.
                Someone who is only credited in texts of other authors doesn’t
                need any.
            </p>
            {texts.map((text) => (
                <TextEditor
                    key={text.id}
                    revisionId={revisionId}
                    text={text}
                    uploads={uploads.get(`${text.id}/${TEXT_METADATA}`) ?? 0}
                    isOpenAtFirst={added.includes(text.id)}
                    onUnsaved={onUnsaved}
                    onRemoved={() => {
                        setAdded((ids) => ids.filter((id) => id !== text.id));
                    }}
                />
            ))}
            <form.AppForm>
                <form.Form label="Add a text">
                    <form.AppField name="id">
                        {(field) => (
                            <field.TextField
                                label="ID of a new text"
                                hint="It becomes part of the address in the API, and can’t be changed after publishing, such as “on-prayer”."
                            />
                        )}
                    </form.AppField>
                    <form.SubmitButton>Add text</form.SubmitButton>
                </form.Form>
            </form.AppForm>
        </>
    );
}

function TextEditor({
    revisionId,
    text: { id, hasMetadata, parts },
    uploads,
    isOpenAtFirst,
    onUnsaved,
    onRemoved,
}: {
    revisionId: string;
    text: { id: string; hasMetadata: boolean; parts: number[] };
    uploads: number;
    isOpenAtFirst: boolean;
    onUnsaved: Unsaved;
    onRemoved: () => void;
}) {
    // What was typed stays when it's closed again.
    const [wasOpen, setWasOpen] = useState(isOpenAtFirst);
    const path = `${id}/${TEXT_METADATA}`;
    const onUnsavedText = useCallback(
        (unsaved: boolean) => {
            onUnsaved(path, unsaved);
        },
        [onUnsaved, path]
    );
    const remove = useMutation({
        mutationKey: UPLOAD,
        mutationFn: () => removeFile({ revisionId }, `${id}/`),
        onSuccess: onRemoved,
    });
    const isNew = !hasMetadata && parts.length === 0;
    return (
        <details
            open={isOpenAtFirst || undefined}
            className="rounded-lg border p-4"
            onToggle={(e) => {
                if (e.currentTarget.open) {
                    setWasOpen(true);
                }
            }}
        >
            <summary className="cursor-pointer font-medium wrap-anywhere">
                {id}{' '}
                <span className="font-normal text-muted-foreground">
                    {[
                        count(parts.length, 'part'),
                        !hasMetadata && 'needs details',
                    ]
                        .filter(Boolean)
                        .join(', ')}
                </span>
            </summary>
            {wasOpen && (
                <div className="mt-4 flex flex-col gap-6">
                    <TextDetails
                        key={uploads}
                        revisionId={revisionId}
                        path={path}
                        exists={hasMetadata}
                        onUnsaved={onUnsavedText}
                    />
                    <Parts revisionId={revisionId} id={id} parts={parts} />
                    {!isNew && (
                        <ConfirmButton
                            danger
                            label={`Remove ${id}`}
                            title={`Remove ${id}?`}
                            action={remove}
                            onConfirm={(close) => {
                                remove.mutate(undefined, {
                                    onSuccess: close,
                                });
                            }}
                        >
                            <p>
                                This version won’t have this text or its audio.
                                Earlier versions still do.
                            </p>
                        </ConfirmButton>
                    )}
                </div>
            )}
        </details>
    );
}

function TextDetails({
    revisionId,
    path,
    exists,
    onUnsaved,
}: {
    revisionId: string;
    path: string;
    exists: boolean;
    onUnsaved: (unsaved: boolean) => void;
}) {
    // Saving makes the file, but the form is already there then.
    const [existed] = useState(exists);
    const query = useMetadata(revisionId, path, existed);
    return (
        <Loaded query={query}>
            {(metadata) => (
                <TextForm
                    label={`Details of ${path.split('/')[0]}`}
                    isBroken={existed && metadata === null}
                    metadata={metadata ?? {}}
                    onSave={async (file) => {
                        await putMetadata(revisionId, path, file);
                        await queryClient.invalidateQueries();
                    }}
                    onUnsaved={onUnsaved}
                />
            )}
        </Loaded>
    );
}

function TextForm({
    label,
    isBroken,
    metadata,
    onSave,
    onUnsaved,
}: {
    label: string;
    isBroken: boolean;
    metadata: Fields;
    onSave: (file: object) => Promise<void>;
    onUnsaved: (unsaved: boolean) => void;
}) {
    // It's loaded again after saving, but the choices have to stay.
    const [initial] = useState(metadata);
    return (
        <>
            {isBroken && (
                <Notice tone="warning">
                    The {TEXT_METADATA} can’t be read. Saving this replaces it.
                </Notice>
            )}
            <DetailsForm
                label={label}
                fields={textForm(initial)}
                values={textValues(initial)}
                check={(values) => checkText(values, initial)}
                onSave={onSave}
                onUnsaved={onUnsaved}
            />
        </>
    );
}

function Parts({
    revisionId,
    id,
    parts,
}: {
    revisionId: string;
    id: string;
    parts: number[];
}) {
    const inputId = useId();
    const upload = useMutation({
        mutationKey: UPLOAD,
        mutationFn: async (chosen: File[]) => {
            const { readParts } = await import('../lib/text-files.js');
            const files = readParts(id, chosen);
            await uploadFiles({ revisionId }, files, () => undefined);
            return files.length;
        },
        onSettled: () => queryClient.invalidateQueries(),
    });
    return (
        <Field>
            <FieldLabel htmlFor={inputId}>Parts of {id}</FieldLabel>
            <Input
                id={inputId}
                type="file"
                multiple
                accept=".txt"
                disabled={upload.isPending}
                aria-describedby={`${inputId}-hint`}
                onChange={(e) => {
                    const chosen = [...(e.target.files ?? [])];
                    if (chosen.length > 0) {
                        upload.mutate(chosen);
                    }
                    // So that the same files can be chosen again.
                    e.target.value = '';
                }}
            />
            <FieldDescription id={`${inputId}-hint`}>
                Plain text files, with an empty line between paragraphs. If
                there is more than one part, call them “1.txt”, “2.txt” and so
                on. Parts with the same number are replaced.
            </FieldDescription>
            {parts.length > 0 && <p>It has {listParts(parts)} now.</p>}
            <ErrorNotice error={upload.error} />
            {upload.isSuccess && (
                <Notice tone="good">
                    {count(upload.data, 'part was', 'parts were')} added.
                </Notice>
            )}
        </Field>
    );
}

/** Such as "part 1" or "parts 1–3, 5". */
function listParts(parts: readonly number[]): string {
    const ranges: [number, number][] = [];
    for (const part of parts) {
        const last = ranges.at(-1);
        if (last?.[1] === part - 1) {
            last[1] = part;
        } else {
            ranges.push([part, part]);
        }
    }
    const text = ranges
        .map(([from, to]) => (from === to ? `${from}` : `${from}–${to}`))
        .join(', ');
    return `${parts.length === 1 ? 'part' : 'parts'} ${text}`;
}
