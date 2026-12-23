import {
    useId,
    useRef,
    type ButtonHTMLAttributes,
    type ReactNode,
} from 'react';
import { ErrorNotice } from './page.js';

/** What a button needs of a mutation. */
interface Action {
    isPending: boolean;
    error: unknown;
    reset: () => void;
}

type ButtonProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'disabled'> & {
    look?: 'main' | 'danger' | 'link' | undefined;
    /** It stays where it is and keeps the focus, but does nothing. */
    busy?: boolean;
};

export function Button({
    look,
    busy = false,
    type = 'button',
    onClick,
    ...props
}: ButtonProps) {
    return (
        <button
            {...props}
            type={type}
            className={look}
            aria-disabled={busy}
            onClick={(event) => {
                if (busy) {
                    event.preventDefault();
                } else {
                    onClick?.(event);
                }
            }}
        />
    );
}

/** A button that asks before it does something that people can't easily undo. */
export function ConfirmButton({
    label,
    look,
    title,
    confirmLabel = label,
    danger = false,
    action,
    onConfirm,
    children,
}: {
    /** Say what it's for if there are several on a page: "Remove Ada" instead of "Remove". */
    label: ReactNode;
    look?: ButtonProps['look'];
    title: string;
    confirmLabel?: ReactNode;
    danger?: boolean;
    action: Action;
    /** Call `close` when it's done. The dialog stays open if something went wrong, and says what. */
    onConfirm: (close: () => void) => void;
    children: ReactNode;
}) {
    const dialog = useRef<HTMLDialogElement>(null);
    const titleId = useId();
    const close = () => dialog.current?.close();
    return (
        <>
            <Button
                look={look}
                onClick={() => {
                    action.reset();
                    dialog.current?.showModal();
                }}
            >
                {label}
            </Button>
            <dialog ref={dialog} aria-labelledby={titleId}>
                <h2 id={titleId}>{title}</h2>
                {children}
                <ErrorNotice error={action.error} />
                <div className="buttons">
                    <Button
                        look={danger ? 'danger' : 'main'}
                        busy={action.isPending}
                        onClick={() => {
                            onConfirm(close);
                        }}
                    >
                        {confirmLabel}
                    </Button>
                    <Button onClick={close}>Cancel</Button>
                </div>
            </dialog>
        </>
    );
}

/** Text to copy, such as a link or a token. */
export function CopyField({ label, value }: { label: string; value: string }) {
    const id = useId();
    const input = useRef<HTMLInputElement>(null);
    const status = useRef<HTMLSpanElement>(null);
    return (
        <div className="field">
            <label htmlFor={id}>{label}</label>
            <div className="copy">
                <input
                    id={id}
                    ref={input}
                    readOnly
                    value={value}
                    onFocus={(e) => {
                        e.target.select();
                    }}
                />
                <Button
                    onClick={async () => {
                        input.current?.select();
                        await navigator.clipboard.writeText(value);
                        if (status.current) {
                            status.current.textContent = 'Copied';
                        }
                    }}
                >
                    Copy
                </Button>
                <span ref={status} role="status" />
            </div>
        </div>
    );
}
