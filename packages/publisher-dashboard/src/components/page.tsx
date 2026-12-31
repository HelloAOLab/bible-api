import { useRouterState } from '@tanstack/react-router';
import type { UseQueryResult } from '@tanstack/react-query';
import { cn } from 'cn';
import {
    CircleAlertIcon,
    CircleCheckIcon,
    InfoIcon,
    TriangleAlertIcon,
} from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge as BaseBadge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { errorMessage } from '../api/errors.js';

const SITE = 'Free Use Bible API publisher';

/** Things below each other. Buttons are only as wide as they need to be. */
const STACK = 'flex flex-col [&>[data-slot=button]]:self-start';

/** What is on a page. */
export function Main({
    narrow = false,
    children,
}: {
    narrow?: boolean;
    children: ReactNode;
}) {
    return (
        <main
            id="content"
            className={cn(
                STACK,
                'mx-auto w-full gap-6 px-4 pt-8 pb-16 wrap-anywhere',
                narrow ? 'max-w-md' : 'max-w-5xl'
            )}
        >
            {children}
        </main>
    );
}

/** A part of a page. */
export function Section({
    title,
    children,
}: {
    title?: string;
    children: ReactNode;
}) {
    return (
        <section>
            <Card>
                {title && (
                    <CardHeader>
                        <h2>{title}</h2>
                    </CardHeader>
                )}
                <CardContent className={cn(STACK, 'gap-4')}>
                    {children}
                </CardContent>
            </Card>
        </section>
    );
}

/** The heading of a page, which is also its title. It gets the focus, so that screen readers read the new page. */
export function PageHeading({
    title,
    actions,
    children,
}: {
    title: string;
    actions?: ReactNode;
    /** What is above the heading, such as where the page belongs. */
    children?: ReactNode;
}) {
    const heading = useRef<HTMLHeadingElement>(null);
    const isFirst = useRouterState({
        select: (s) => s.resolvedLocation === undefined,
    });
    const first = useRef(isFirst);
    useEffect(() => {
        document.title = `${title} – ${SITE}`;
    }, [title]);
    useEffect(() => {
        if (!first.current) {
            heading.current?.focus();
        }
    }, []);
    return (
        <header className="flex flex-col gap-1">
            {children && <p className="text-muted-foreground">{children}</p>}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h1 ref={heading} tabIndex={-1} className="outline-none">
                    {title}
                </h1>
                {actions}
            </div>
        </header>
    );
}

export type Tone = 'info' | 'good' | 'warning' | 'bad';

const NOTICES = {
    info: { icon: <InfoIcon />, look: '' },
    good: {
        icon: <CircleCheckIcon className="text-success!" />,
        look: 'border-success/40 bg-success/5',
    },
    warning: {
        icon: <TriangleAlertIcon className="text-warning!" />,
        look: 'border-warning/40 bg-warning/5',
    },
    bad: {
        icon: <CircleAlertIcon />,
        look: 'border-destructive/40 bg-destructive/5',
    },
} as const satisfies Record<Tone, { icon: ReactNode; look: string }>;

/** A message. Screen readers read it when it appears, and errors at once. */
/** What people wrote about the changes of a version. */
export function VersionNote({ message }: { message: string }) {
    return (
        message && (
            <p className="whitespace-pre-line" dir="auto">
                {message}
            </p>
        )
    );
}

export function Notice({
    tone = 'info',
    icon = NOTICES[tone].icon,
    children,
}: {
    tone?: Tone;
    icon?: ReactNode;
    children: ReactNode;
}) {
    return (
        <Alert
            variant={tone === 'bad' ? 'destructive' : 'default'}
            className={NOTICES[tone].look}
            role={tone === 'bad' ? 'alert' : 'status'}
        >
            {icon}
            <AlertDescription
                className={cn(
                    STACK,
                    'min-w-0 gap-2 text-pretty whitespace-pre-line [&_p:not(:last-child)]:mb-0',
                    tone !== 'bad' && 'text-foreground'
                )}
            >
                {children}
            </AlertDescription>
        </Alert>
    );
}

export function ErrorNotice({ error }: { error: unknown }) {
    return error ? <Notice tone="bad">{errorMessage(error)}</Notice> : null;
}

/** Shows the data of a query, or that it's loading, or what went wrong. */
export function Loaded<T>({
    query,
    children,
}: {
    query: Pick<UseQueryResult<T, unknown>, 'data' | 'error'> & {
        refetch: () => unknown;
    };
    children: (data: T) => ReactNode;
}) {
    if (query.data !== undefined) {
        return children(query.data);
    }
    return query.error ? (
        <Notice tone="bad">
            <p>{errorMessage(query.error)}</p>
            <Button variant="outline" onClick={() => query.refetch()}>
                Try again
            </Button>
        </Notice>
    ) : (
        <p
            className="flex items-center gap-2 text-muted-foreground"
            role="status"
        >
            <Spinner role={undefined} aria-hidden="true" />
            Loading…
        </p>
    );
}

const BADGES = {
    info: 'bg-secondary text-secondary-foreground',
    good: 'bg-success/10 text-success',
    warning: 'bg-warning/10 text-warning',
    bad: 'bg-destructive/10 text-destructive',
} as const satisfies Record<Tone, string>;

export function Badges({ children }: { children: ReactNode }) {
    return <p className="flex flex-wrap gap-2">{children}</p>;
}

export function Badge({
    tone = 'info',
    children,
}: {
    tone?: Tone;
    children: ReactNode;
}) {
    return <BaseBadge className={BADGES[tone]}>{children}</BaseBadge>;
}

const DATE = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const DATE_TIME = new Intl.DateTimeFormat(undefined, {
    dateStyle: 'medium',
    timeStyle: 'short',
});

export function Time({
    value,
    withTime = false,
}: {
    value: string;
    withTime?: boolean;
}) {
    const date = new Date(value);
    return (
        <time dateTime={value} title={DATE_TIME.format(date)}>
            {(withTime ? DATE_TIME : DATE).format(date)}
        </time>
    );
}

const NUMBER = new Intl.NumberFormat();
export const formatNumber = (n: number) => NUMBER.format(n);

/** Such as "1 verse" or "1,200 verses". */
export const count = (n: number, one: string, many = `${one}s`) =>
    `${formatNumber(n)} ${n === 1 ? one : many}`;

export function formatSize(bytes: number): string {
    return bytes < 1000
        ? `${bytes} B`
        : bytes < 1_000_000
          ? `${(bytes / 1000).toFixed(0)} kB`
          : `${(bytes / 1_000_000).toFixed(1)} MB`;
}
