import {
    checkMetadata,
    COMMON_LICENSES,
    type TranslationMetadata,
} from '@helloao/publisher/metadata-schema.js';
import { useSelector } from '@tanstack/react-form';
import { useEffect, useState } from 'react';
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
] as const;
type Values = Record<(typeof TEXTS)[number] | 'license', string>;

/** The license of the file, if it isn't one of the common ones. */
const KEEP = 'keep';
const NOT_SAID = '';

const isSame = (a: object, b: object) =>
    JSON.stringify(Object.entries(a).sort()) ===
    JSON.stringify(Object.entries(b).sort());

function toValues(metadata: Fields): Values {
    const { license } = metadata;
    const texts = Object.fromEntries(
        TEXTS.map((name) => {
            const value = metadata[name];
            return [name, typeof value === 'string' ? value : ''];
        })
    ) as Record<(typeof TEXTS)[number], string>;
    return {
        ...texts,
        direction: texts.direction || 'ltr',
        license:
            typeof license === 'object' && license !== null
                ? (Object.entries(COMMON_LICENSES).find(([, common]) =>
                      isSame(common, license)
                  )?.[0] ?? KEEP)
                : NOT_SAID,
    };
}

/** Makes the fields of metadata.json. Anything that isn't one of its fields is left out, because the API refuses it. */
function toFields(values: Values, original: Fields, id: string): Fields {
    const { license, licenseNotice, ...rest } = values;
    const terms =
        license === KEEP
            ? original.license
            : COMMON_LICENSES[license as keyof typeof COMMON_LICENSES];
    return {
        id,
        ...rest,
        ...(licenseNotice.trim() && { licenseNotice }),
        ...(license !== NOT_SAID && { license: terms }),
    };
}

/** Changes the metadata.json of a translation. It's checked by the same code as in the API. */
export function MetadataForm({
    resourceId,
    metadata,
    onSave,
    onUnsaved,
}: {
    resourceId: string;
    /** What the file has now, which can be wrong or nothing at all. */
    metadata: Fields;
    onSave: (metadata: TranslationMetadata) => Promise<void>;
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
                const { issues } = checkMetadata(
                    toFields(value, initial, resourceId),
                    resourceId
                );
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
            const { metadata } = checkMetadata(
                toFields(value, initial, resourceId),
                resourceId
            );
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
                            hint="In the language of the translation"
                            dir="auto"
                        />
                    )}
                </form.AppField>
                <form.AppField name="englishName">
                    {(field) => <field.TextField label="Name in English" />}
                </form.AppField>
                <form.AppField name="shortName">
                    {(field) => (
                        <field.TextField
                            label="Short name"
                            hint="Such as “BSB”"
                            dir="auto"
                        />
                    )}
                </form.AppField>
                <form.AppField name="language">
                    {(field) => (
                        <field.LanguageField
                            label="Language"
                            suggested={resourceId.split('_')[0]}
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
                            hint="Where people can learn more about the translation"
                        />
                    )}
                </form.AppField>
                <form.AppField name="license">
                    {(field) => (
                        <field.SelectField
                            label="License"
                            options={[
                                {
                                    value: NOT_SAID,
                                    label: 'Something else, or I’m not sure',
                                },
                                ...Object.keys(COMMON_LICENSES).map((name) => ({
                                    value: name,
                                    label: name,
                                })),
                                ...(toValues(initial).license === KEEP
                                    ? [
                                          {
                                              value: KEEP,
                                              label: 'As it is in the file now',
                                          },
                                      ]
                                    : []),
                            ]}
                        />
                    )}
                </form.AppField>
                <form.AppField name="licenseUrl">
                    {(field) => (
                        <field.TextField
                            label="Address of the license"
                            type="url"
                            hint="The page that says what people are allowed to do with the translation"
                        />
                    )}
                </form.AppField>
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
                <ErrorNotice error={result?.error} />
                {isSaved && <Notice tone="good">Saved.</Notice>}
                <form.SubmitButton>Save details</form.SubmitButton>
            </form.Form>
        </form.AppForm>
    );
}
