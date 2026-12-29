import { useSelector } from '@tanstack/react-form';
import { useEffect, useState } from 'react';
import type { Checked, Values } from '../lib/text-metadata.js';
import { checkOnSubmit, useAppForm } from './form.js';
import { ErrorNotice, Notice } from './page.js';

export interface DetailsField {
    name: string;
    label: string;
    hint?: string;
    type?: 'text' | 'url' | 'multiline' | 'language' | { options: Option[] };
}
type Option = { value: string; label: string };

/** Changes a file with details that is checked by the same code as in the API. */
export function DetailsForm({
    label,
    fields,
    values,
    check,
    onSave,
    onUnsaved,
}: {
    label: string;
    fields: readonly DetailsField[];
    /** What the file has now. Every field has one. */
    values: Values;
    check: (values: Values) => Checked;
    onSave: (file: object) => Promise<void>;
    /** Says whether there are changes that aren't saved. */
    onUnsaved: (unsaved: boolean) => void;
}) {
    const [result, setResult] = useState<{ error?: unknown } | null>(null);
    // The form goes back to these when it's drawn again, so they have to be what was saved last.
    const [saved, setSaved] = useState(values);
    const form = useAppForm({
        defaultValues: saved,
        validationLogic: checkOnSubmit,
        validators: {
            onDynamic: ({ value }) => {
                const issues = check(value).issues.filter((i) => i.path);
                return issues.length > 0
                    ? {
                          fields: Object.fromEntries(
                              issues.map(({ path, message }) => [path, message])
                          ),
                      }
                    : undefined;
            },
        },
        onSubmit: async ({ value, formApi }) => {
            setResult(null);
            try {
                const { file, issues } = check(value);
                if (!file) {
                    // Something that was uploaded, and that the form doesn't have.
                    throw new Error(issues.map((i) => i.message).join('\n'));
                }
                await onSave(file);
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
        onUnsaved(unsaved);
    }, [unsaved, onUnsaved]);
    const isSaved = result !== null && result.error === undefined && !unsaved;
    return (
        <form.AppForm>
            <form.Form label={label}>
                {fields.map(({ name, type = 'text', ...texts }) => (
                    <form.AppField key={name} name={name}>
                        {(field) =>
                            typeof type === 'object' ? (
                                <field.SelectField {...texts} {...type} />
                            ) : type === 'language' ? (
                                <field.LanguageField {...texts} />
                            ) : (
                                <field.TextField
                                    {...texts}
                                    type={type === 'url' ? 'url' : 'text'}
                                    multiline={type === 'multiline'}
                                    {...(type !== 'url' && { dir: 'auto' })}
                                />
                            )
                        }
                    </form.AppField>
                ))}
                <ErrorNotice error={result?.error} />
                {isSaved && <Notice tone="good">Saved.</Notice>}
                <form.SubmitButton>Save details</form.SubmitButton>
            </form.Form>
        </form.AppForm>
    );
}
