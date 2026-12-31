import {
    checkMetadata,
    CommentaryMetadataSchema,
    DatasetMetadataSchema,
    TranslationMetadataSchema,
    type Metadata,
} from '@helloao/publisher/metadata-schema.js';
import { useSelector } from '@tanstack/react-form';
import { useEffect, useState } from 'react';
import { findLicense } from '../lib/licenses.js';
import { checkOnSubmit, useAppForm } from './form.js';
import { ErrorNotice, Notice } from './page.js';

type Fields = Readonly<Record<string, unknown>>;
const TEXTS = [
    'name',
    'englishName',
    'shortName',
    'language',
    'direction',
    'website',
    'licenseUrl',
    'licenseNotice',
    'licenseNotes',
] as const;

const SCHEMAS = {
    translation: TranslationMetadataSchema,
    commentary: CommentaryMetadataSchema,
    dataset: DatasetMetadataSchema,
} as const;
type Kind = keyof typeof SCHEMAS;
type Values = Record<(typeof TEXTS)[number] | 'license', string>;

function toValues(metadata: Fields): Values {
    const texts = Object.fromEntries(
        TEXTS.map((name) => {
            const value = metadata[name];
            return [name, typeof value === 'string' ? value : ''];
        })
    ) as Record<(typeof TEXTS)[number], string>;
    return {
        ...texts,
        direction: texts.direction || 'ltr',
        license: findLicense(metadata.license).value,
    };
}

/** Makes the fields of metadata.json. Anything that isn't one of its fields is left out, because the API refuses it. */
function toFields(
    kind: Kind,
    values: Values,
    original: Fields,
    id: string
): Fields {
    const { license, licenseNotice, licenseNotes, shortName, ...rest } = values;
    const terms = findLicense(original.license).choose(license);
    return {
        id,
        ...rest,
        ...(kind === 'translation' && { shortName }),
        ...(kind !== 'translation' && licenseNotes.trim() && { licenseNotes }),
        // The API has no fields for them in datasets.
        ...(kind !== 'dataset' && {
            ...(licenseNotice.trim() && { licenseNotice }),
            ...(terms !== undefined && { license: terms }),
        }),
    };
}

/** Checks what is in the form. */
const check = (kind: Kind, values: Values, original: Fields, id: string) =>
    checkMetadata<Metadata>(
        toFields(kind, values, original, id),
        id,
        SCHEMAS[kind]
    );

/** Changes the metadata.json of a translation, commentary or dataset. It's checked by the same code as in the API. */
export function MetadataForm({
    kind,
    resourceId,
    metadata,
    onSave,
    onUnsaved,
}: {
    kind: Kind;
    resourceId: string;
    /** What the file has now, which can be wrong or nothing at all. */
    metadata: Fields;
    onSave: (metadata: Metadata) => Promise<void>;
    /** Says whether there are changes that aren't saved. */
    onUnsaved?: (unsaved: boolean) => void;
}) {
    const [result, setResult] = useState<{ error?: unknown } | null>(null);
    const [initial] = useState(metadata);
    // The form goes back to these when it's drawn again, so they have to be what was saved last.
    const [saved, setSaved] = useState(() => toValues(initial));
    const form = useAppForm({
        defaultValues: saved,
        validationLogic: checkOnSubmit,
        validators: {
            onDynamic: ({ value }) => {
                const { issues } = check(kind, value, initial, resourceId);
                return issues.length > 0
                    ? {
                          fields: Object.fromEntries(
                              issues.map(({ path, message }) => [
                                  path.split('.')[0] ?? '',
                                  message,
                              ])
                          ),
                      }
                    : undefined;
            },
        },
        onSubmit: async ({ value, formApi }) => {
            setResult(null);
            const { metadata } = check(kind, value, initial, resourceId);
            if (!metadata) {
                return;
            }
            try {
                await onSave(metadata);
                setSaved(value);
                formApi.reset(value);
                setResult({});
            } catch (error) {
                setResult({ error });
            }
        },
    });
    const unsaved = useSelector(form.store, (state) => !state.isDefaultValue);
    useEffect(() => {
        onUnsaved?.(unsaved);
    }, [unsaved, onUnsaved]);
    const isSaved = result !== null && result.error === undefined && !unsaved;

    return (
        <form.AppForm>
            <form.Form label="Details">
                <form.AppField name="name">
                    {(field) => (
                        <field.TextField
                            label="Name"
                            hint={`In the language of the ${kind}`}
                            dir="auto"
                        />
                    )}
                </form.AppField>
                <form.AppField name="englishName">
                    {(field) => <field.TextField label="Name in English" />}
                </form.AppField>
                {kind === 'translation' && (
                    <form.AppField name="shortName">
                        {(field) => (
                            <field.TextField
                                label="Short name"
                                hint="Such as “BSB”"
                                dir="auto"
                            />
                        )}
                    </form.AppField>
                )}
                <form.AppField name="language">
                    {(field) => (
                        <field.LanguageField
                            label="Language"
                            suggested={
                                kind === 'translation'
                                    ? resourceId.split('_')[0]
                                    : undefined
                            }
                        />
                    )}
                </form.AppField>
                <form.AppField name="direction">
                    {(field) => (
                        <field.SelectField
                            label="Direction of the text"
                            options={[
                                { value: 'ltr', label: 'Left to right' },
                                { value: 'rtl', label: 'Right to left' },
                            ]}
                        />
                    )}
                </form.AppField>
                <form.AppField name="website">
                    {(field) => (
                        <field.TextField
                            label="Website"
                            type="url"
                            hint={`Where people can learn more about the ${kind}`}
                        />
                    )}
                </form.AppField>
                {kind !== 'dataset' && (
                    <form.AppField name="license">
                        {(field) => (
                            <field.SelectField
                                label="License"
                                options={findLicense(initial.license).options}
                            />
                        )}
                    </form.AppField>
                )}
                <form.AppField name="licenseUrl">
                    {(field) => (
                        <field.TextField
                            label="Address of the license"
                            type="url"
                            hint={`The page that says what people are allowed to do with the ${kind}`}
                        />
                    )}
                </form.AppField>
                {kind !== 'dataset' && (
                    <form.AppField name="licenseNotice">
                        {(field) => (
                            <field.TextField
                                label="Notice (optional)"
                                hint="What apps have to show with the text, such as who has the copyright"
                                multiline
                                dir="auto"
                            />
                        )}
                    </form.AppField>
                )}
                {kind !== 'translation' && (
                    <form.AppField name="licenseNotes">
                        {(field) => (
                            <field.TextField
                                label="Notes about the license (optional)"
                                hint="Such as where it comes from, and why it can be used"
                                multiline
                                dir="auto"
                            />
                        )}
                    </form.AppField>
                )}
                <ErrorNotice error={result?.error} />
                {isSaved && <Notice tone="good">Saved.</Notice>}
                <form.SubmitButton>Save details</form.SubmitButton>
            </form.Form>
        </form.AppForm>
    );
}
