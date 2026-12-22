import { RevisionIdSchema } from '../ids.js';
import { PublisherError } from '../errors.js';
import { readPreview } from '../services/previews.js';
import type { App } from './common.js';

/**
 * Serves the preview of a revision. It isn't in the OpenAPI document, because its files are the ones of the public API.
 */
export function registerPreviewRoute(app: App) {
    app.get('/preview/:revisionId/api/*', async (c) => {
        const revisionId = RevisionIdSchema.safeParse(
            c.req.param('revisionId')
        );
        if (!revisionId.success) {
            throw new PublisherError({ code: 'not_found', what: 'revision' });
        }
        const file = await readPreview(
            c.var.service,
            revisionId.data,
            c.req.path
        );
        return c.body(file, 200, {
            'Content-Type': 'application/json',
            // The text comes from users, so no browser should ever take it for a page or a script.
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'none'; sandbox",
            'Cache-Control': 'private, no-store',
        });
    });
}
