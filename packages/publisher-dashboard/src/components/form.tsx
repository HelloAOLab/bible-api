import {
    createFormHook,
    createFormHookContexts,
    revalidateLogic,
} from '@tanstack/react-form';
import { cn } from 'cn';
import { useId, useMemo, useState, type ReactNode } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import {
    Field,
    FieldContent,
    FieldDescription,
    FieldError,
    FieldGroup,
    FieldLabel,
    FieldLegend,
    FieldSet,
} from '@/components/ui/field';
import {
    Combobox,
    ComboboxContent,
    ComboboxEmpty,
    ComboboxInput,
    ComboboxItem,
    ComboboxList,
} from '@/components/ui/combobox';
import { Input } from '@/components/ui/input';
import {
    NativeSelect,
    NativeSelectOption,
} from '@/components/ui/native-select';
import { Textarea } from '@/components/ui/textarea';
import {
    findLanguages,
    getLanguage,
    labelOf,
    type Language,
} from '../lib/languages.js';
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
                    <FieldDescription id={`${id}-hint`}>
                        {hint}
                    </FieldDescription>
                )}
                {/* The input gets the focus and has this as its description, so it doesn't have to be an alert too. */}
                {invalid && (
                    <FieldError role={undefined} id={`${id}-error`}>
                        {messages.join(' ')}
                    </FieldError>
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
        <Field data-invalid={props['aria-invalid']}>
            <FieldLabel htmlFor={props.id}>{label}</FieldLabel>
            {multiline ? (
                <Textarea {...props} rows={3} />
            ) : (
                <Input {...props} type={type} />
            )}
            {notes}
        </Field>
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
        <Field data-invalid={inputProps['aria-invalid']}>
            <FieldLabel htmlFor={inputProps.id}>{label}</FieldLabel>
            <NativeSelect
                {...inputProps}
                className="w-full"
                value={field.state.value}
                onChange={(e) => {
                    field.handleChange(e.target.value);
                }}
            >
                {options.map(({ value, label }) => (
                    <NativeSelectOption key={value} value={value}>
                        {label}
                    </NativeSelectOption>
                ))}
            </NativeSelect>
            {notes}
        </Field>
    );
}

/** More of them would be slow, and nobody reads that many. */
const LANGUAGES_SHOWN = 50;

/** Chooses a language by its name or its code. The value is the code. */
function LanguageField({
    label,
    hint,
    suggested,
}: FieldProps & {
    /** The code of the language that comes first until people search. */
    suggested?: string | undefined;
}) {
    const { field, inputProps, notes } = useField<string>(hint);
    const { name: _, onBlur, ...props } = inputProps;
    const { value } = field.state;
    const selected = useMemo(
        () => (value ? getLanguage(value) : null),
        [value]
    );
    const [text, setText] = useState('');
    // The input has the name of the chosen language until people type something else.
    const query = selected && text === labelOf(selected) ? '' : text;
    const languages = useMemo(() => {
        const found = findLanguages(query, LANGUAGES_SHOWN);
        const first = query ? null : (selected ?? getLanguage(suggested ?? ''));
        return first?.name
            ? [first, ...found.filter((l) => l !== first)]
            : found;
    }, [query, selected, suggested]);
    return (
        <Field data-invalid={props['aria-invalid']}>
            <FieldLabel htmlFor={props.id}>{label}</FieldLabel>
            <Combobox<Language>
                filteredItems={languages}
                value={selected}
                onValueChange={(language) => {
                    field.handleChange(language?.code ?? '');
                }}
                onInputValueChange={setText}
                itemToStringLabel={labelOf}
                autoHighlight
            >
                <ComboboxInput
                    {...props}
                    className="w-full"
                    placeholder="Search by name or code"
                    onBlur={onBlur}
                />
                <ComboboxContent>
                    <ComboboxEmpty>
                        No language has this name or code.
                    </ComboboxEmpty>
                    <ComboboxList>
                        {(language: Language) => (
                            <ComboboxItem key={language.code} value={language}>
                                <span>
                                    {language.name || language.code}
                                    {language.ownName && (
                                        <>
                                            {' '}
                                            <bdi className="text-muted-foreground">
                                                {language.ownName}
                                            </bdi>
                                        </>
                                    )}
                                </span>
                                <span className="ms-auto text-muted-foreground">
                                    {language.code}
                                </span>
                            </ComboboxItem>
                        )}
                    </ComboboxList>
                </ComboboxContent>
            </Combobox>
            {notes}
        </Field>
    );
}

function CheckboxField({ label, hint }: FieldProps) {
    const { field, inputProps, notes } = useField<boolean>(hint);
    return (
        <Field orientation="horizontal">
            <Checkbox
                {...inputProps}
                checked={field.state.value}
                onCheckedChange={(checked) => {
                    field.handleChange(checked);
                }}
            />
            <FieldContent>
                <FieldLabel htmlFor={inputProps.id}>{label}</FieldLabel>
                {notes}
            </FieldContent>
        </Field>
    );
}

/** Several checkboxes, whose value is the list of the ones that are ticked. */
function CheckboxesField({
    label,
    hint,
    options,
    adjust = (next) => next,
}: FieldProps & {
    options: readonly (Option & { hint?: string })[];
    /** Changes what is ticked, for choices that depend on each other. */
    adjust?: (next: string[], previous: string[]) => string[];
}) {
    const { field, inputProps, notes } = useField<string[]>(hint);
    const { value: ticked } = field.state;
    return (
        <FieldSet aria-describedby={inputProps['aria-describedby']}>
            <FieldLegend variant="label">{label}</FieldLegend>
            <FieldGroup className="gap-3">
                {options.map(({ value, label, hint }) => {
                    const id = `${inputProps.id}-${value}`;
                    return (
                        <Field orientation="horizontal" key={value}>
                            <Checkbox
                                id={id}
                                aria-invalid={inputProps['aria-invalid']}
                                aria-describedby={
                                    hint ? `${id}-hint` : undefined
                                }
                                checked={ticked.includes(value)}
                                onCheckedChange={(checked) => {
                                    field.handleChange(
                                        adjust(
                                            checked
                                                ? [...ticked, value]
                                                : ticked.filter(
                                                      (v) => v !== value
                                                  ),
                                            ticked
                                        )
                                    );
                                }}
                            />
                            <FieldContent>
                                <FieldLabel htmlFor={id}>{label}</FieldLabel>
                                {hint && (
                                    <FieldDescription id={`${id}-hint`}>
                                        {hint}
                                    </FieldDescription>
                                )}
                            </FieldContent>
                        </Field>
                    );
                })}
            </FieldGroup>
            {notes}
        </FieldSet>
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
function Form({
    children,
    label,
    inline = false,
}: {
    children: ReactNode;
    label?: string;
    /** The fields are next to each other, such as for a search. */
    inline?: boolean;
}) {
    const form = useFormContext();
    return (
        <form
            noValidate
            className={inline ? undefined : 'max-w-xl'}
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
            <FieldGroup
                className={cn(
                    '[&>[data-slot=button]]:self-start',
                    inline &&
                        'flex-row flex-wrap items-end gap-3 *:data-[slot=field]:max-w-60 *:data-[slot=field]:flex-[1_1_10rem] [&>[data-slot=button]]:self-end'
                )}
            >
                {children}
            </FieldGroup>
        </form>
    );
}

export const { useAppForm } = createFormHook({
    fieldContext,
    formContext,
    fieldComponents: {
        TextField,
        SelectField,
        LanguageField,
        CheckboxField,
        CheckboxesField,
    },
    formComponents: { Form, SubmitButton },
});
