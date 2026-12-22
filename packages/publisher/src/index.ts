import type { OAuthProvider } from '@cloudflare/workers-oauth-provider';
import { createApp } from './app.js';
import { runSchedule } from './maintenance/scheduled.js';
import { registerAuthorizePage } from './oauth/authorize.js';
import { createOAuthProvider } from './oauth/provider.js';

export { ImportRevision } from './workflows/import-revision.js';
export { PublishRevision } from './workflows/publish-revision.js';

const app = createApp();
registerAuthorizePage(app);

/** Made with the first request, because its settings are in the environment. */
let provider: OAuthProvider<Env> | undefined;

export default {
    fetch: (request, env, ctx) => {
        provider ??= createOAuthProvider(env, {
            fetch: (request, env, ctx) => app.fetch(request, env, ctx),
        });
        return provider.fetch(request, env, ctx);
    },
    scheduled: ({ cron }, env) => runSchedule(cron, env),
} satisfies ExportedHandler<Env>;
