import {
    createPublisherClient,
    type paths,
    type PublisherSchemas,
} from '@helloao/publisher-client';
import {
    MutationCache,
    QueryClient,
    type UseQueryResult,
} from '@tanstack/react-query';
import createQueryHooks from 'openapi-react-query';
import { getAccessToken } from '../auth/session.js';
import { errorCode } from './errors.js';

export type Schemas = PublisherSchemas;

/** The dashboard is served by the publisher, so they have the same address. */
export const client = createPublisherClient({
    baseUrl: window.location.origin,
    token: getAccessToken,
});

/** The hooks for the operations of the API. */
export const api = createQueryHooks<paths>(client);

export const queryClient: QueryClient = new QueryClient({
    defaultOptions: {
        queries: {
            staleTime: 5000,
            // Asking again doesn't help if the API has refused something.
            retry: (count, error) => !errorCode(error) && count < 2,
        },
    },
    mutationCache: new MutationCache({
        // A change can show up on many screens, and there is little to load again.
        onSuccess: () => queryClient.invalidateQueries(),
    }),
});

export type Job = Schemas['Job'];

export const isActive = (job: Pick<Job, 'state'> | null | undefined) =>
    job?.state === 'queued' || job?.state === 'running';

const isBeingChecked = (revision: Schemas['Revision'] | undefined) =>
    revision?.state === 'queued' || revision?.state === 'processing';

const POLL_MS = 1500;

/** Gets a job, again and again until it's over. */
export const useJob = (jobId: string): UseQueryResult<Job, unknown> =>
    api.useQuery(
        'get',
        '/v1/jobs/{jobId}',
        { params: { path: { jobId } } },
        {
            refetchInterval: ({ state }) =>
                isActive(state.data) ? POLL_MS : false,
        }
    );

/** Gets a revision, again and again while something is happening to it. */
export const useRevision = (revisionId: string) =>
    api.useQuery(
        'get',
        '/v1/revisions/{revisionId}',
        { params: { path: { revisionId } } },
        {
            refetchInterval: ({ state }) =>
                // The job can already be over in the response when the revision isn't, because they are read one after the other.
                isActive(state.data?.job) ||
                isBeingChecked(state.data?.revision)
                    ? POLL_MS
                    : false,
        }
    );
