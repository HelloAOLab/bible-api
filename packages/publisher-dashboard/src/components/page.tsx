import { useRouterState } from '@tanstack/react-router';
import type { UseQueryResult } from '@tanstack/react-query';
import { useEffect, useRef, type ReactNode } from 'react';
import { errorMessage } from '../api/errors.js';

const SITE = 'Free Use Bible API publisher';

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
        <header className="page-heading">
            {children && <p className="crumbs">{children}</p>}
            <div className="row">
                <h1 ref={heading} tabIndex={-1}>
                    {title}
                </h1>
                {actions && <div className="actions">{actions}</div>}
            </div>
        </header>
    );
}

export type Tone = 'info' | 'good' | 'warning' | 'bad';

/** A message. Screen readers read it when it appears, and errors at once. */
export function Notice({
    tone = 'info',
    children,
}: {
    tone?: Tone;
    children: ReactNode;
}) {
    return (
        <div
            className={`notice ${tone}`}
            role={tone === 'bad' ? 'alert' : 'status'}
        >
            {children}
        </div>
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
            <button type="button" onClick={() => query.refetch()}>
                Try again
            </button>
        </Notice>
    ) : (
        <p className="loading" role="status">
            Loading…
        </p>
    );
}

export function Badge({
    tone = 'info',
    children,
}: {
    tone?: Tone;
    children: ReactNode;
}) {
    return <span className={`badge ${tone}`}>{children}</span>;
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
