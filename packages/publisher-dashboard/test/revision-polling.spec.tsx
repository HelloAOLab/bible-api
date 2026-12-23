// @vitest-environment jsdom
import { QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { queryClient, useRevision } from '../src/api/client.js';

// The client takes the function when it's imported.
const fetch = vi.hoisted(() => {
    const fetch = vi.fn<() => Promise<Response>>();
    vi.stubGlobal('fetch', fetch);
    return fetch;
});

afterEach(cleanup);

function State() {
    return useRevision('a').data?.revision.state;
}

it('asks again if the job is over but the revision is not', async () => {
    const states = ['processing', 'ready'];
    fetch.mockImplementation(() =>
        Promise.resolve(
            Response.json({
                revision: { state: states.shift() ?? 'ready' },
                job: { state: 'succeeded' },
                files: [],
            })
        )
    );
    render(
        <QueryClientProvider client={queryClient}>
            <State />
        </QueryClientProvider>
    );
    expect(await screen.findByText('processing')).toBeTruthy();
    expect(
        await screen.findByText('ready', {}, { timeout: 5000 })
    ).toBeTruthy();
});
