import { z } from '@hono/zod-openapi';
import type { ApiTranslationBooks } from '@helloao/tools/generation/api.js';
import { folderOf } from '../api-paths.js';
import { PublisherError } from '../errors.js';
import { RevisionIdSchema, type RevisionId } from '../ids.js';
import { authorizeFor } from '../policy.js';
import { Build } from '../publishing/build.js';
import { getBuildSource } from '../publishing/publish.js';
import { replaceText } from '../storage/streams.js';
import { isRestricted } from '../targets.js';
import { mutate, resourceTarget, type ServiceContext } from './context.js';
import { createLinkToken, type LinkType } from './links.js';
import type { Resource } from './resources.js';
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

const TargetSchema = z.object({ revisionId: RevisionIdSchema });

/** Apps such as Seed Bible can't sign in, and people send these links to others who help to check a translation. */
export const PREVIEW_LINK: LinkType<typeof TargetSchema> = {
    prefix: 'fubv_',
    name: 'preview',
    lifetimeS: 7 * 24 * 60 * 60,
    target: TargetSchema,
};

/** Everyone who has a link can read what it leads to, so what can't be redistributed has none. */
function assertShareable(resource: Resource) {
    if (isRestricted(resource)) {
        throw new PublisherError({ code: 'private_only' });
    }
}

const SEED_BIBLE_URL = 'https://seedbible.org/';

/** Makes a link to the preview of a revision, which works without a credential. */
export async function createPreviewLink(
    ctx: ServiceContext,
    revisionId: RevisionId
): Promise<{ booksUrl: string; seedBibleUrl: string; expiresAt: Date }> {
    const { revision, resource } = await findRevision(ctx.db, revisionId);
    assertShareable(resource);
    const folder = folderOf(resource.kind, resource.id);
    const read = async (path: string) =>
        await new Response(
            await readPreview(
                ctx,
                revisionId,
                `/preview/${revisionId}${folder}${path}`
            )
        ).text();
    const { books } = JSON.parse(
        await read('books.json')
    ) as ApiTranslationBooks;
    const [first] = books;
    const chapter = first?.firstChapterNumber ?? 1;
    if (first) {
        // Makes the files now, because Seed Bible only waits a few seconds for them.
        await read(`${first.id}/${chapter}.json`);
    }
    const { token, expiresAt } = await mutate(ctx, async () => ({
        result: await createLinkToken(ctx, PREVIEW_LINK, { revisionId }),
        audit: {
            action: 'revision.share_preview',
            target: resourceTarget(resource.kind, resource.id),
            groupId: resource.groupId,
            details: { revisionId, number: revision.number },
        },
    }));
    const booksUrl = `${ctx.publisherUrl}/preview/${token}${folder}books.json`;
    const seedBibleUrl = new URL(SEED_BIBLE_URL);
    // It takes the address of an API instead of the ID of a translation.
    seedBibleUrl.searchParams.set('translation', booksUrl);
    if (first) {
        seedBibleUrl.searchParams.set('book', first.id);
        seedBibleUrl.searchParams.set('chapter', String(chapter));
    }
    return { booksUrl, seedBibleUrl: seedBibleUrl.href, expiresAt };
}

/** Reads a file of the preview that a link leads to. The links in the file have the same token. */
export async function readLinkedPreview(
    ctx: ServiceContext,
    revisionId: RevisionId,
    token: string,
    /** Starts with `/preview/{token}/api/`. */
    path: string
): Promise<string | ReadableStream<Uint8Array>> {
    // It can have changed since the link was made.
    const { resource } = await findRevision(ctx.db, revisionId);
    assertShareable(resource);
    const own = `/preview/${revisionId}/`;
    const linked = `/preview/${token}/`;
    const file = await readPreview(ctx, revisionId, path.replace(linked, own));
    // Links are whole strings, so they come right after a quote.
    return typeof file === 'string'
        ? file.replaceAll(`"${own}`, `"${linked}`)
        : file.pipeThrough(replaceText(`"${own}`, `"${linked}`));
}
