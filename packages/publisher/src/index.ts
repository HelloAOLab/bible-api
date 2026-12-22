import { createApp } from './app.js';
import { runSchedule } from './maintenance/scheduled.js';

export { ImportRevision } from './workflows/import-revision.js';
export { PublishRevision } from './workflows/publish-revision.js';

const app = createApp();

export default {
    fetch: (request, env, ctx) => app.fetch(request, env, ctx),
    scheduled: ({ cron }, env) => runSchedule(cron, env),
} satisfies ExportedHandler<Env>;
