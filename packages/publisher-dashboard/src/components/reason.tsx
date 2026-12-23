import { reason as reasonSchema } from '@helloao/publisher/inputs.js';
import { useId, useState, type ComponentProps } from 'react';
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
            <div className="field">
                <label htmlFor={id}>Reason</label>
                <textarea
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
                    <p className="field-error" id={`${id}-error`}>
                        {error}
                    </p>
                )}
            </div>
        </ConfirmButton>
    );
}
