import { PublisherError } from '../errors.js';
import type { RevisionId } from '../ids.js';
import { authorizeFor } from '../policy.js';
import { Build } from '../publishing/build.js';
import { getBuildSource } from '../publishing/publish.js';
import type { ServiceContext } from './context.js';
import { findRevision } from './revisions.js';

/**
 * Reads a file of the API as it will be once the revision is published, except that its links lead to the preview.
 * The files are made when someone asks for them. The first one takes a few seconds.
 */
export async function readPreview(
    ctx: ServiceContext,
    revisionId: RevisionId,
    /** Starts with `/preview/{revision}/api/`. */
    path: string
): Promise<string | ReadableStream<Uint8Array>> {
    const { revision, resource } = await findRevision(ctx.db, revisionId);
    authorizeFor(ctx.principal, 'resource.read_draft', resource);
    const source = getBuildSource(revision, ctx.sources, ctx.db);
    if (!source) {
        throw new PublisherError({ code: 'not_publishable' });
    }
    const build = new Build(
        ctx.staging,
        source,
        ctx.codeHashes,
        `/preview/${revisionId}`
    );
    const file = await build.readFile(path);
    if (file === null) {
        throw new PublisherError({ code: 'not_found', what: 'file' });
    }
    return file;
}
