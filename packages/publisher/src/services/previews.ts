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

async function openBuild(
    ctx: ServiceContext,
    revisionId: RevisionId
): Promise<Build> {
    const { revision, resource } = await findRevision(ctx.db, revisionId);
    authorizeFor(ctx.principal, 'resource.read_draft', resource);
    const source = getBuildSource(revision, ctx.sources, ctx.db);
    if (!source) {
        throw new PublisherError({ code: 'not_publishable' });
    }
    return new Build(ctx.staging, source, ctx.codeHashes, {
        pathPrefix: `/preview/${revisionId}`,
        origin: ctx.publisherUrl,
    });
}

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
    const file = await (await openBuild(ctx, revisionId)).readFile(path);
    if (file === null) {
        throw new PublisherError({ code: 'not_found', what: 'file' });
    }
    return file;
}

export interface PreviewRecording {
    body: ReadableStream;
    size: number;
    /** The part that was asked for. Null for all of it. */
    range: { offset: number; length: number } | null;
}

/** Reads a recording of a preview, or a part of it. Safari doesn't play audio without that, and nobody could skip ahead. */
export async function readPreviewRecording(
    ctx: ServiceContext,
    revisionId: RevisionId,
    path: string,
    rangeHeader: string | undefined
): Promise<PreviewRecording> {
    const build = await openBuild(ctx, revisionId);
    const recording = await build.findRecording(path);
    if (!recording) {
        throw new PublisherError({ code: 'not_found', what: 'file' });
    }
    const { sha256, size } = recording;
    const range = parseRange(rangeHeader, size);
    const { body } = await ctx.sources.readBlob(sha256, range ?? undefined);
    return { body, size, range };
}

/** Anything that isn't one part of the file counts as all of it, which servers may always send. */
export function parseRange(
    header: string | undefined,
    size: number
): PreviewRecording['range'] {
    const [, first = '', last = ''] =
        /^bytes=(\d*)-(\d*)$/.exec(header ?? '') ?? [];
    if (!first && !last) {
        return null;
    }
    // Without a start, it's the number of bytes at the end.
    const offset = first ? Number(first) : Math.max(0, size - Number(last));
    const end = first && last ? Math.min(Number(last) + 1, size) : size;
    return offset < end ? { offset, length: end - offset } : null;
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
    const own = `/preview/${revisionId}/`;
    const linked = `/preview/${token}/`;
    await assertStillShareable(ctx, revisionId);
    let file = await readPreview(ctx, revisionId, path.replace(linked, own));
    // Links are whole strings, so they come right after a quote. The ones of audio have the address too.
    for (const start of ['"', `"${ctx.publisherUrl}`]) {
        const [from, to] = [start + own, start + linked];
        file =
            typeof file === 'string'
                ? file.replaceAll(from, to)
                : file.pipeThrough(replaceText(from, to));
    }
    return file;
}

/** The same for a recording. */
export async function readLinkedRecording(
    ctx: ServiceContext,
    revisionId: RevisionId,
    token: string,
    path: string,
    range: string | undefined
): Promise<PreviewRecording> {
    await assertStillShareable(ctx, revisionId);
    return await readPreviewRecording(
        ctx,
        revisionId,
        path.replace(`/preview/${token}/`, `/preview/${revisionId}/`),
        range
    );
}

/** It can have changed since the link was made. */
async function assertStillShareable(
    ctx: ServiceContext,
    revisionId: RevisionId
) {
    const { resource } = await findRevision(ctx.db, revisionId);
    assertShareable(resource);
}
