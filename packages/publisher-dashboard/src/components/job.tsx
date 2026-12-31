import { useEffect, useRef, type ReactNode } from 'react';
import { queryClient, useJob, type Job } from '../api/client.js';
import { Spinner } from '@/components/ui/spinner';
import { Loaded, Notice } from './page.js';

const DOING = {
    import: 'Checking the files…',
    publish: 'Publishing… This takes a few minutes for a whole Bible.',
    unpublish: 'Taking it out of the API…',
    delete: 'Deleting it…',
    retarget: 'Changing which APIs it’s in…',
    refresh: 'Updating what other authors have changed…',
} as const satisfies Record<Job['type'], string>;

const FAILED = {
    import: 'The files could not be checked.',
    publish: 'Publishing failed.',
    unpublish: 'It could not be taken out of the API.',
    delete: 'It could not be deleted.',
    retarget: 'It could not be changed in every API.',
    refresh: 'What other authors have changed could not be updated.',
} as const satisfies Record<Job['type'], string>;

/** Shows how a job is going. When it's over, everything that it may have changed is loaded again. */
export function JobProgress({
    jobId,
    children,
}: {
    jobId: string;
    /** What to show when it has succeeded. */
    children?: ReactNode;
}) {
    const query = useJob(jobId);
    const { state } = query.data ?? {};
    const seen = useRef(state);
    useEffect(() => {
        const wasActive = seen.current !== state;
        seen.current = state;
        if (wasActive && (state === 'succeeded' || state === 'failed')) {
            void queryClient.invalidateQueries();
        }
    }, [state]);
    return (
        <Loaded query={query}>
            {(job) =>
                job.state === 'failed' ? (
                    <Notice tone="bad">
                        <p>{FAILED[job.type]}</p>
                        {job.error && <p>{job.error}</p>}
                    </Notice>
                ) : job.state === 'succeeded' ? (
                    <Notice tone="good">{children ?? 'Done.'}</Notice>
                ) : (
                    <Notice
                        icon={<Spinner role={undefined} aria-hidden="true" />}
                    >
                        {DOING[job.type]}
                    </Notice>
                )
            }
        </Loaded>
    );
}
