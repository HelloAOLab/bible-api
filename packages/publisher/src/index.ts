import type { OAuthProvider } from '@cloudflare/workers-oauth-provider';
import { createApp } from './app.js';
import { runSchedule } from './maintenance/scheduled.js';
import { registerAuthorizePage } from './oauth/authorize.js';
import { createOAuthProvider } from './oauth/provider.js';
import { publisherUrlFor } from './publisher-url.js';

export { ImportRevision } from './workflows/import-revision.js';
export { PublishRevision } from './workflows/publish-revision.js';
export { UpdateUpstreams } from './workflows/update-upstreams.js';

const app = createApp();
registerAuthorizePage(app);

/** By the address of the publisher. Made with the first request, because the settings are in the environment. */
const providers = new Map<string, OAuthProvider<Env>>();

export default {
    fetch: (request, env, ctx) => {
        const url = publisherUrlFor(env, request.url);
        let provider = providers.get(url);
        if (!provider) {
            provider = createOAuthProvider(url, {
                fetch: (request, env, ctx) => app.fetch(request, env, ctx),
            });
            providers.set(url, provider);
        }
        // It keeps its helpers in the environment, which would then be the ones for the first address everywhere.
        return provider.fetch(request, { ...env }, ctx);
    },
    scheduled: ({ cron }, env) => runSchedule(cron, env),
} satisfies ExportedHandler<Env>;
