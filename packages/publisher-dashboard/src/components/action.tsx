import { createLink } from '@tanstack/react-router';
import { cn } from 'cn';
import {
    useId,
    useRef,
    useState,
    type ComponentProps,
    type ReactNode,
} from 'react';
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button as BaseButton, buttonVariants } from '@/components/ui/button';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import { Spinner } from '@/components/ui/spinner';
import { ErrorNotice } from './page.js';

/** What a button needs of a mutation. */
interface Action {
    isPending: boolean;
    error: unknown;
    reset: () => void;
}

/** How important a button is. Without one, it's one of several that people can choose. */
type Look = 'main' | 'danger' | 'link' | undefined;

const VARIANTS = {
    main: 'default',
    danger: 'destructive',
    link: 'link',
} as const;
const variantOf = (look: Look) => (look ? VARIANTS[look] : 'outline');
/** Looks like the text around it, such as in tables. */
const INLINE = 'h-auto p-0 text-left whitespace-normal underline';

type ButtonProps = Omit<
    ComponentProps<typeof BaseButton>,
    'disabled' | 'variant' | 'size' | 'className'
> & {
    look?: Look;
    /** It stays where it is and keeps the focus, but does nothing. */
    busy?: boolean;
};

export function Button({
    look,
    busy = false,
    onClick,
    children,
    ...props
}: ButtonProps) {
    return (
        <BaseButton
            {...props}
            variant={variantOf(look)}
            className={cn(
                look === 'link' && INLINE,
                busy && 'cursor-progress opacity-70'
            )}
            aria-disabled={busy}
            onClick={(event) => {
                if (busy) {
                    event.preventDefault();
                } else {
                    onClick?.(event);
                }
            }}
        >
            {busy && <Spinner role={undefined} aria-hidden="true" />}
            {children}
        </BaseButton>
    );
}

/** A link that looks like a button. */
export const ButtonLink = createLink(
    ({ look, ...props }: ComponentProps<'a'> & { look?: Look }) => (
        <a
            {...props}
            data-slot="button"
            className={buttonVariants({ variant: variantOf(look) })}
        />
    )
);

/** Several buttons next to each other. */
export function Buttons({ children }: { children: ReactNode }) {
    return (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {children}
        </div>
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
    const [isOpen, setIsOpen] = useState(false);
    return (
        <>
            <Button
                look={look}
                onClick={() => {
                    action.reset();
                    setIsOpen(true);
                }}
            >
                {label}
            </Button>
            <AlertDialog open={isOpen} onOpenChange={setIsOpen}>
                <AlertDialogContent className="data-[size=default]:max-w-[calc(100%-2rem)] data-[size=default]:sm:max-w-md">
                    <AlertDialogHeader className="place-items-start text-left">
                        <AlertDialogTitle>{title}</AlertDialogTitle>
                    </AlertDialogHeader>
                    {children}
                    <ErrorNotice error={action.error} />
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <Button
                            look={danger ? 'danger' : 'main'}
                            busy={action.isPending}
                            onClick={() => {
                                onConfirm(() => {
                                    setIsOpen(false);
                                });
                            }}
                        >
                            {confirmLabel}
                        </Button>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}

/** Text to copy, such as a link or a token. */
export function CopyField({ label, value }: { label: string; value: string }) {
    const id = useId();
    const input = useRef<HTMLInputElement>(null);
    const status = useRef<HTMLSpanElement>(null);
    return (
        <Field>
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            <div className="flex flex-wrap items-center gap-2">
                <Input
                    className="flex-[1_1_14rem] font-mono"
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
        </Field>
    );
}
