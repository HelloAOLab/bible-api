import { connect } from '../db/client.js';
import { limitRate } from '../limit-rate.js';
import { DOWNLOAD_LINK } from '../services/downloads.js';
import { openLinkToken } from '../services/links.js';
import { getSourceFile, getSourceZip } from '../services/sources.js';
import { SourceRepository } from '../storage/source-repository.js';
import { downloadHeaders, type App } from './common.js';

/** Serves the links that `createDownloadUrl()` makes. They aren't in the OpenAPI document, because nobody has to build them. */
export function registerDownloadRoute(app: App) {
    app.get('/downloads/:token', async (c) => {
        const { env } = c;
        const address = c.req.header('CF-Connecting-IP') ?? 'unknown';
        await limitRate(env.READ_LIMITER, `ip:${address}`);
        const db = connect(env.HYPERDRIVE.connectionString);
        const { principal, target } = await openLinkToken(
            db,
            env.OAUTH_KV,
            DOWNLOAD_LINK,
            c.req.param('token')
        );
        const { number, path, ...key } = target;
        const reader = {
            db,
            principal,
            sources: new SourceRepository(
                db,
                env.SOURCES_BUCKET,
                env.STAGING_BUCKET
            ),
        };
        if (path !== null) {
            const { file, body } = await getSourceFile(
                reader,
                key,
                number,
                path
            );
            return c.body(body, 200, {
                ...downloadHeaders(
                    path.split('/').at(-1) ?? path,
                    'application/octet-stream'
                ),
                'Content-Length': String(file.size),
                'Cache-Control': 'private, no-store',
            });
        }
        const { stream, done } = await getSourceZip(reader, key, number);
        c.executionCtx.waitUntil(
            done.catch((error: unknown) => {
                console.error('Could not send a zip', key, number, error);
            })
        );
        return c.body(stream, 200, {
            ...downloadHeaders(`${key.id}-v${number}.zip`, 'application/zip'),
            'Cache-Control': 'private, no-store',
        });
    });
}
