import { QueryClientProvider } from '@tanstack/react-query';
import { RouterProvider } from '@tanstack/react-router';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { z } from 'zod';
import { queryClient } from './api/client.js';
import { loadConfig } from './api/config.js';
import { ErrorNotice, Main } from './components/page.js';
import { startAuth } from './auth/session.js';
import { router } from './router.js';
import './styles.css';

// The Content-Security-Policy doesn't allow the code that Zod would make to be faster.
z.config({ jitless: true });

const element = document.getElementById('root');
if (!element) {
    throw new Error('There is no root element');
}
const root = createRoot(element);

try {
    const config = await loadConfig();
    const signInProblem = await startAuth(config);
    // The page that needs these is only shown to people who aren't signed in.
    router.update({ context: { config, signInProblem } });
    root.render(
        <StrictMode>
            <QueryClientProvider client={queryClient}>
                <RouterProvider router={router} />
            </QueryClientProvider>
        </StrictMode>
    );
} catch (error) {
    root.render(
        <Main>
            <h1>Free Use Bible API publisher</h1>
            <ErrorNotice error={error} />
        </Main>
    );
}
