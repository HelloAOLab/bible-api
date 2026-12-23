import {
    createFormHook,
    createFormHookContexts,
    revalidateLogic,
} from '@tanstack/react-form';
import { useId, type ReactNode } from 'react';
import { Button } from './action.js';

const { fieldContext, formContext, useFieldContext, useFormContext } =
    createFormHookContexts();

/** Forms are checked when they are sent, and from then on with every change. */
export const checkOnSubmit = revalidateLogic();

const messageOf = (error: unknown) =>
    typeof error === 'string'
        ? error
        : ((error as { message?: string } | undefined)?.message ?? '');

interface FieldProps {
    label: string;
    hint?: ReactNode;
}

/** Connects the label, the hint and the errors of a field with its input. */
function useField<T>(hint: ReactNode) {
    const field = useFieldContext<T>();
    const id = useId();
    const messages = [
        ...new Set(field.state.meta.errors.map(messageOf).filter(Boolean)),
    ];
    const invalid = messages.length > 0;
    const describedBy = [hint && `${id}-hint`, invalid && `${id}-error`]
        .filter(Boolean)
        .join(' ');
    return {
        field,
        inputProps: {
            id,
            name: field.name,
            onBlur: field.handleBlur,
            'aria-invalid': invalid,
            'aria-describedby': describedBy || undefined,
        },
        notes: (
            <>
                {hint && (
                    <p className="hint" id={`${id}-hint`}>
                        {hint}
                    </p>
                )}
                {invalid && (
                    <p className="field-error" id={`${id}-error`}>
                        {messages.join(' ')}
                    </p>
                )}
            </>
        ),
    };
}

function TextField({
    label,
    hint,
    type = 'text',
    autoComplete = 'off',
    multiline = false,
    dir,
}: FieldProps & {
    type?: 'text' | 'email' | 'password' | 'url';
    autoComplete?: string;
    multiline?: boolean;
    dir?: 'auto';
}) {
    const { field, inputProps, notes } = useField<string>(hint);
    const props = {
        ...inputProps,
        dir,
        autoComplete,
        value: field.state.value,
        onChange: (e: { target: { value: string } }) => {
            field.handleChange(e.target.value);
        },
    };
    return (
        <div className="field">
            <label htmlFor={props.id}>{label}</label>
            {multiline ? (
                <textarea {...props} rows={3} />
            ) : (
                <input {...props} type={type} />
            )}
            {notes}
        </div>
    );
}

export interface Option {
    value: string;
    label: string;
}

function SelectField({
    label,
    hint,
    options,
}: FieldProps & { options: readonly Option[] }) {
    const { field, inputProps, notes } = useField<string>(hint);
    return (
        <div className="field">
            <label htmlFor={inputProps.id}>{label}</label>
            <select
                {...inputProps}
                value={field.state.value}
                onChange={(e) => {
                    field.handleChange(e.target.value);
                }}
            >
                {options.map(({ value, label }) => (
                    <option key={value} value={value}>
                        {label}
                    </option>
                ))}
            </select>
            {notes}
        </div>
    );
}

function CheckboxField({ label, hint }: FieldProps) {
    const { field, inputProps, notes } = useField<boolean>(hint);
    return (
        <div className="field check">
            <input
                {...inputProps}
                type="checkbox"
                checked={field.state.value}
                onChange={(e) => {
                    field.handleChange(e.target.checked);
                }}
            />
            <label htmlFor={inputProps.id}>{label}</label>
            {notes}
        </div>
    );
}

/** Several checkboxes, whose value is the list of the ones that are ticked. */
function CheckboxesField({
    label,
    hint,
    options,
}: FieldProps & { options: readonly (Option & { hint?: string })[] }) {
    const { field, inputProps, notes } = useField<string[]>(hint);
    const { value: ticked } = field.state;
    return (
        <fieldset aria-describedby={inputProps['aria-describedby']}>
            <legend>{label}</legend>
            {options.map(({ value, label, hint }) => (
                <div className="field check" key={value}>
                    <input
                        id={`${inputProps.id}-${value}`}
                        type="checkbox"
                        checked={ticked.includes(value)}
                        onChange={(e) => {
                            field.handleChange(
                                e.target.checked
                                    ? [...ticked, value]
                                    : ticked.filter((v) => v !== value)
                            );
                        }}
                    />
                    <label htmlFor={`${inputProps.id}-${value}`}>{label}</label>
                    {hint && <p className="hint">{hint}</p>}
                </div>
            ))}
            {notes}
        </fieldset>
    );
}

function SubmitButton({ children }: { children: ReactNode }) {
    const form = useFormContext();
    return (
        <form.Subscribe selector={(state) => state.isSubmitting}>
            {(busy) => (
                <Button type="submit" look="main" busy={busy}>
                    {children}
                </Button>
            )}
        </form.Subscribe>
    );
}

/** The `<form>`. After a failed check, the first field that is wrong gets the focus. */
function Form({ children, label }: { children: ReactNode; label?: string }) {
    const form = useFormContext();
    return (
        <form
            noValidate
            aria-label={label}
            onSubmit={async (event) => {
                event.preventDefault();
                const element = event.currentTarget;
                if (form.state.isSubmitting) {
                    return;
                }
                await form.handleSubmit();
                if (!form.state.isValid) {
                    element
                        .querySelector<HTMLElement>('[aria-invalid=true]')
                        ?.focus();
                }
            }}
        >
            {children}
        </form>
    );
}

export const { useAppForm } = createFormHook({
    fieldContext,
    formContext,
    fieldComponents: {
        TextField,
        SelectField,
        CheckboxField,
        CheckboxesField,
    },
    formComponents: { Form, SubmitButton },
});
