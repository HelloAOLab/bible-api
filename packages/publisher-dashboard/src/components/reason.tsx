import { reason as reasonSchema } from '@helloao/publisher/inputs.js';
import { useId, useState, type ComponentProps } from 'react';
import { Field, FieldError, FieldLabel } from '@/components/ui/field';
import { Textarea } from '@/components/ui/textarea';
import { ConfirmButton } from './action.js';

type Props = Omit<
    ComponentProps<typeof ConfirmButton>,
    'onConfirm' | 'danger'
> & { onConfirm: (reason: string, close: () => void) => void };

/** Asks why before it does something. */
export function ReasonButton({ onConfirm, children, ...props }: Props) {
    const id = useId();
    const [reason, setReason] = useState('');
    const [error, setError] = useState<string | null>(null);
    return (
        <ConfirmButton
            {...props}
            danger
            onConfirm={(close) => {
                const result = reasonSchema.safeParse(reason);
                setError(result.error?.issues[0]?.message ?? null);
                if (result.success) {
                    onConfirm(result.data, close);
                } else {
                    document.getElementById(id)?.focus();
                }
            }}
        >
            {children}
            <Field data-invalid={error !== null}>
                <FieldLabel htmlFor={id}>Reason</FieldLabel>
                <Textarea
                    id={id}
                    rows={3}
                    value={reason}
                    aria-invalid={error !== null}
                    aria-describedby={error ? `${id}-error` : undefined}
                    onChange={(e) => {
                        setReason(e.target.value);
                    }}
                />
                {error && (
                    <FieldError role={undefined} id={`${id}-error`}>
                        {error}
                    </FieldError>
                )}
            </Field>
        </ConfirmButton>
    );
}
