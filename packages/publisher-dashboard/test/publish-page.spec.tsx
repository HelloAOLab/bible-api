// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import {
    createMemoryHistory,
    createRootRoute,
    createRouter,
    RouterProvider,
} from '@tanstack/react-router';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { api, queryClient } from '../src/api/client.js';
import { PublishPage } from '../src/pages/publish.js';

// The client takes the function when it's imported.
const fetch = vi.hoisted(() => {
    const fetch = vi.fn<(request: Request) => Promise<Response>>();
    vi.stubGlobal('fetch', fetch);
    return fetch;
});

afterEach(cleanup);

const details = (state: string) => ({
    revision: {
        id: 'a',
        kind: 'translation',
        resourceId: 'eng_test',
        number: 1,
        state,
        contentSha256: 'hash',
    },
    job: null,
    files: [],
});

it('offers to go back to a version that the cache has from before it was published', async () => {
    window.scrollTo = () => undefined;
    fetch.mockImplementation(({ url }) => {
        const { pathname } = new URL(url);
        return Promise.resolve(
            pathname === '/v1/revisions/a'
                ? Response.json(details('superseded'))
                : pathname === '/v1/approvals'
                  ? Response.json({ approvals: [] })
                  : pathname.endsWith('/targets')
                    ? Response.json({ targets: [] })
                    : pathname.startsWith('/v1/resources/')
                      ? Response.json({
                            liveRevisionId: 'b',
                            targets: ['free'],
                        })
                      : new Response(null, { status: 404 })
        );
    });
    const { queryKey } = api.queryOptions('get', '/v1/revisions/{revisionId}', {
        params: { path: { revisionId: 'a' } },
    });
    queryClient.setQueryData(queryKey, details('ready'), { updatedAt: 1 });

    const router = createRouter({
        routeTree: createRootRoute({
            component: () => <PublishPage revisionId="a" />,
        }),
        history: createMemoryHistory(),
    });
    render(
        <QueryClientProvider client={queryClient}>
            <RouterProvider router={router as never} />
        </QueryClientProvider>
    );
    expect(
        await screen.findByRole('button', { name: 'Go back to this version' })
    ).toBeTruthy();
});
