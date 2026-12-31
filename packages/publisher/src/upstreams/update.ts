import {
    and,
    asc,
    desc,
    eq,
    gt,
    isNotNull,
    isNull,
    ne,
    notInArray,
    or,
    sql,
} from 'drizzle-orm';
import type { Database } from '../db/client.js';
import {
    resources,
    resourceUpstreams,
    revisions,
    sourceVersionFiles,
    upstreamProviders,
    upstreamTranslations,
} from '../db/schema.js';
import { PublisherError } from '../errors.js';
import { isAudioPath } from '../imports/audio-paths.js';
import type { RevisionId, UserId } from '../ids.js';
import type { ServiceContext } from '../services/context.js';
import { diffRevision } from '../services/diff.js';
import { publishRevision } from '../services/publishing.js';
import {
    createResource,
    type Resource,
    type ResourceKey,
} from '../services/resources.js';
import {
    changeRevisionFiles,
    createRevision,
    findRevision,
    submitRevision,
    type Revision,
} from '../services/revisions.js';
import { connectUpstream, NO_UPDATE } from '../services/upstreams.js';
import { encode } from './hash.js';
import {
    findReasons,
    isSame,
    isSameContents,
    mergeFiles,
    mergeMetadata,
    sortReasons,
} from './merge.js';
import { hashFiles, PROVIDERS } from './providers.js';
import {
    PROVIDER_NAMES,
    type ReviewReason,
    type UpstreamContents,
    type UpstreamProvider,
} from './types.js';

// Keeps translations up to date with the websites that they come from. Each night, the list of every website is
// compared with the one of the night before. What has changed is downloaded, and becomes a normal revision. Once that was
// imported, it's either published, or it waits for someone to look at it. All state is in the database, so whatever
// crashes is done again the next time.

export interface UpdateContext {
    readonly db: Database;
    /** What the services need to do something on behalf of a user. */
    readonly actFor: (userId: UserId) => Promise<ServiceContext>;
}

type Upstream = typeof resourceUpstreams.$inferSelect;

const METADATA_PATH = 'metadata.json';

const byKey = ({ kind, id }: ResourceKey) =>
    and(eq(resourceUpstreams.kind, kind), eq(resourceUpstreams.resourceId, id));

/** Gets the current list of a provider. */
export async function refreshCatalog(
    db: Database,
    provider: UpstreamProvider
): Promise<void> {
    const entries = new Map(
        (await PROVIDERS[provider].loadCatalog()).map((e) => [e.sourceId, e])
    );
    await db.transaction(async (tx) => {
        await tx
            .insert(upstreamProviders)
            .values({ provider })
            .onConflictDoNothing();
        const [row] = await tx
            .select()
            .from(upstreamProviders)
            .where(eq(upstreamProviders.provider, provider))
            .for('update');
        const isPresent = and(
            eq(upstreamTranslations.provider, provider),
            isNull(upstreamTranslations.goneAt)
        );
        const known = await tx.$count(upstreamTranslations, isPresent);
        // Then the list is most likely broken, and not everything is gone.
        if (entries.size < known / 2 || entries.size === 0) {
            throw new PublisherError({
                code: 'download_failed',
                reason: `the list has only ${entries.size} translations, and it had ${known} before`,
            });
        }
        const all = [...entries.values()];
        for (let i = 0; i < all.length; i += 500) {
            await tx
                .insert(upstreamTranslations)
                .values(all.slice(i, i + 500).map((e) => ({ provider, ...e })))
                .onConflictDoUpdate({
                    target: [
                        upstreamTranslations.provider,
                        upstreamTranslations.sourceId,
                    ],
                    set: {
                        translationId: sql`excluded.translation_id`,
                        name: sql`excluded.name`,
                        language: sql`excluded.language`,
                        website: sql`excluded.website`,
                        fingerprint: sql`excluded.fingerprint`,
                        details: sql`excluded.details`,
                        goneAt: null,
                    },
                });
        }
        await tx
            .update(upstreamTranslations)
            .set({ goneAt: sql`now()` })
            .where(
                and(
                    isPresent,
                    notInArray(upstreamTranslations.sourceId, [
                        ...entries.keys(),
                    ])
                )
            );
        await tx
            .update(upstreamProviders)
            .set({
                refreshedAt: sql`now()`,
                error: null,
                // Nothing in the first list is new.
                ...(!row?.refreshedAt && { newSince: sql`now()` }),
            })
            .where(eq(upstreamProviders.provider, provider));
    });
}

/** Remembers why the list of a provider couldn't be loaded. What was known before stays. */
export async function recordCatalogError(
    db: Database,
    provider: UpstreamProvider,
    error: string
): Promise<void> {
    await db
        .insert(upstreamProviders)
        .values({ provider, error })
        .onConflictDoUpdate({
            target: upstreamProviders.provider,
            set: { error },
        });
}

/** Finds the translations that may have changed since they were downloaded. The ones that waited longest are first. */
export async function listDue(
    db: Database,
    limit: number
): Promise<ResourceKey[]> {
    return await db
        .select({ kind: resources.kind, id: resources.id })
        .from(resourceUpstreams)
        .innerJoin(
            resources,
            and(
                eq(resources.kind, resourceUpstreams.kind),
                eq(resources.id, resourceUpstreams.resourceId)
            )
        )
        .innerJoin(
            upstreamTranslations,
            and(
                eq(upstreamTranslations.provider, resourceUpstreams.provider),
                eq(upstreamTranslations.sourceId, resourceUpstreams.sourceId)
            )
        )
        .where(
            and(
                ne(resourceUpstreams.mode, 'off'),
                eq(resources.origin, 'publisher'),
                ne(resources.status, 'deleted'),
                isNull(upstreamTranslations.goneAt),
                sql`${resourceUpstreams.state} not in ('importing', 'publishing')`,
                sql`${upstreamTranslations.fingerprint} is distinct from ${resourceUpstreams.seenFingerprint}`
            )
        )
        .orderBy(
            sql`${resourceUpstreams.checkedAt} nulls first`,
            asc(resources.id)
        )
        .limit(limit);
}

export async function recordFailure(
    db: Database,
    key: ResourceKey,
    error: string
): Promise<void> {
    await db
        .update(resourceUpstreams)
        .set({ state: 'failed', error, checkedAt: sql`now()` })
        // An update that is already on its way isn't affected.
        .where(
            and(
                byKey(key),
                sql`${resourceUpstreams.state} not in ('importing', 'publishing')`
            )
        );
}

/** A version of the resource, and what is in it. */
interface Version {
    revision: Revision;
    files: Record<string, string>;
    metadata: Record<string, unknown> | null;
}

async function loadVersion(
    ctx: ServiceContext,
    revision: Revision
): Promise<Version> {
    const rows = await ctx.db
        .select({
            path: sourceVersionFiles.path,
            sha256: sourceVersionFiles.sha256,
        })
        .from(sourceVersionFiles)
        .where(
            and(
                eq(sourceVersionFiles.kind, revision.kind),
                eq(sourceVersionFiles.resourceId, revision.resourceId),
                eq(sourceVersionFiles.number, revision.number)
            )
        );
    const metadata = rows.find((r) => r.path === METADATA_PATH);
    return {
        revision,
        files: Object.fromEntries(
            rows
                .filter((r) => r !== metadata)
                .map(({ path, sha256 }) => [path, sha256])
        ),
        metadata:
            metadata === undefined
                ? null
                : (JSON.parse(
                      // The import has checked it.
                      (
                          await (
                              await ctx.sources.readBlob(metadata.sha256)
                          ).text()
                      ).replace(/^\uFEFF/, '')
                  ) as Record<string, unknown>),
    };
}

/** The version that updates start from: the live one, or the last one of a draft. */
async function findCurrent(
    ctx: ServiceContext,
    resource: Resource,
    baseRevisionId: RevisionId | null
): Promise<Version | null> {
    const find = async (id: RevisionId) =>
        (await findRevision(ctx.db, id)).revision;
    let current: Revision | undefined;
    if (resource.liveRevisionId) {
        current = await find(resource.liveRevisionId);
    } else if (resource.status !== 'published') {
        [current] = await ctx.db
            .select()
            .from(revisions)
            .where(
                and(
                    eq(revisions.kind, resource.kind),
                    eq(revisions.resourceId, resource.id),
                    isNotNull(revisions.contentSha256),
                    ne(revisions.state, 'purged')
                )
            )
            .orderBy(desc(revisions.number))
            .limit(1);
    }
    if (!current || current.state === 'purged') {
        return null;
    }
    if (baseRevisionId && baseRevisionId !== current.id) {
        // The live one can be the same text from other files. Then the ones of the source are easier to update.
        const base = await find(baseRevisionId);
        if (
            base.state !== 'purged' &&
            base.contentSha256 !== null &&
            base.contentSha256 === current.contentSha256
        ) {
            current = base;
        }
    }
    return await loadVersion(ctx, current);
}

async function loadUpstream(db: Database, key: ResourceKey) {
    const [row] = await db
        .select({
            upstream: resourceUpstreams,
            resource: resources,
            entry: upstreamTranslations,
        })
        .from(resourceUpstreams)
        .innerJoin(
            resources,
            and(
                eq(resources.kind, resourceUpstreams.kind),
                eq(resources.id, resourceUpstreams.resourceId)
            )
        )
        .leftJoin(
            upstreamTranslations,
            and(
                eq(upstreamTranslations.provider, resourceUpstreams.provider),
                eq(upstreamTranslations.sourceId, resourceUpstreams.sourceId)
            )
        )
        .where(byKey(key));
    return row ?? null;
}

/** Downloads a translation, and creates a revision if there is something new in it. */
export async function pullUpstream(
    { db, actFor }: UpdateContext,
    key: ResourceKey
): Promise<void> {
    const row = await loadUpstream(db, key);
    if (
        !row ||
        row.upstream.mode === 'off' ||
        row.upstream.state === 'importing' ||
        row.upstream.state === 'publishing' ||
        row.resource.status === 'deleted'
    ) {
        return;
    }
    const { upstream, resource, entry } = row;
    const { provider, sourceId } = upstream;
    if (!entry || entry.goneAt) {
        await recordFailure(
            db,
            key,
            `${PROVIDER_NAMES[provider]} doesn't have "${sourceId}" any more.`
        );
        return;
    }
    const ctx = await actFor(upstream.userId);
    const download = await PROVIDERS[provider].download(entry);
    if (download.files.size === 0) {
        throw new PublisherError({ code: 'no_files' });
    }
    const contents: UpstreamContents = {
        files: await hashFiles(download.files),
        metadata: { ...download.metadata, id: resource.id },
    };
    const save = async (
        values: Partial<typeof resourceUpstreams.$inferInsert>
    ) => {
        await db
            .update(resourceUpstreams)
            .set({
                error: null,
                seenFingerprint: entry.fingerprint,
                checkedAt: sql`now()`,
                ...values,
            })
            // Someone may have chosen another source in the meantime.
            .where(
                and(
                    byKey(key),
                    eq(resourceUpstreams.provider, provider),
                    eq(resourceUpstreams.sourceId, sourceId)
                )
            );
    };
    if (isSameContents(upstream.base, contents)) {
        // Also if there was an update, and the source has taken it back.
        await save(NO_UPDATE);
        return;
    }
    if (
        upstream.state === 'waiting' &&
        isSameContents(upstream.pending, contents)
    ) {
        await save({});
        return;
    }

    const current = await findCurrent(ctx, resource, upstream.baseRevisionId);
    const files = mergeFiles(
        upstream.base?.files ?? null,
        // The sources have none, so the audio always comes from here. It says nothing about the text.
        Object.fromEntries(
            Object.entries(current?.files ?? {}).filter(
                ([path]) => !isAudioPath(path)
            )
        ),
        contents.files
    );
    const { metadata, licenseChanged } = mergeMetadata(
        upstream.base?.metadata ?? null,
        current?.metadata ?? null,
        contents.metadata
    );
    const added = new Map(
        files.taken.flatMap((path) => {
            const bytes = download.files.get(path);
            return bytes ? [[path, bytes] as const] : [];
        })
    );
    if (!current?.metadata || !isSame(current.metadata, metadata)) {
        added.set(METADATA_PATH, encode(JSON.stringify(metadata, null, 4)));
    }
    if (current && added.size === 0 && files.removed.length === 0) {
        // Someone has made the same changes here already.
        await save({
            ...NO_UPDATE,
            base: contents,
            baseRevisionId: current.revision.id,
        });
        return;
    }

    const revision = await openRevision(ctx, key, upstream, current);
    await db
        .update(resourceUpstreams)
        .set({ pendingRevisionId: revision.id })
        .where(byKey(key));
    await changeRevisionFiles(ctx, revision.id, {
        added,
        removed: files.removed,
    });
    await submitRevision(ctx, revision.id);
    await save({
        state: 'importing',
        pending: contents,
        pendingRevisionId: revision.id,
        pendingFrom: resource.liveRevisionId,
        reasons: sortReasons([
            ...(resource.status === 'published' && !upstream.base
                ? (['first'] as const)
                : []),
            ...(files.edited ? (['edited'] as const) : []),
            ...(files.conflict ? (['conflict'] as const) : []),
            ...(licenseChanged ? (['license'] as const) : []),
        ]),
    });
}

/** Creates the revision of an update, or goes on with the one of an attempt that has crashed. */
async function openRevision(
    ctx: ServiceContext,
    key: ResourceKey,
    { provider, pendingRevisionId }: Upstream,
    current: Version | null
): Promise<Revision> {
    const fromVersion = current?.revision.number;
    if (pendingRevisionId) {
        const { revision } = await findRevision(ctx.db, pendingRevisionId);
        if (
            revision.state === 'open' &&
            revision.fromVersion === (fromVersion ?? null)
        ) {
            return revision;
        }
    }
    return await createRevision(ctx, key, {
        fromVersion,
        message: `Update from ${PROVIDER_NAMES[provider]}`,
    });
}

/** Decides what happens to the updates that were imported, or that someone has published. */
export async function settleUpstreams(
    context: UpdateContext,
    limit = 25
): Promise<void> {
    const rows = await context.db
        .select({
            upstream: resourceUpstreams,
            resource: resources,
            revision: revisions,
        })
        .from(resourceUpstreams)
        .innerJoin(
            resources,
            and(
                eq(resources.kind, resourceUpstreams.kind),
                eq(resources.id, resourceUpstreams.resourceId)
            )
        )
        .innerJoin(
            revisions,
            eq(revisions.id, resourceUpstreams.pendingRevisionId)
        )
        .where(
            or(
                and(
                    eq(resourceUpstreams.state, 'importing'),
                    sql`${revisions.state} not in ('queued', 'processing')`
                ),
                and(
                    eq(resourceUpstreams.state, 'publishing'),
                    sql`not exists (select from jobs where jobs.kind = ${resources.kind}
                        and jobs.resource_id = ${resources.id} and jobs.state in ('queued', 'running'))`
                ),
                and(
                    eq(resourceUpstreams.state, 'waiting'),
                    or(
                        ne(revisions.state, 'ready'),
                        sql`${resources.liveRevisionId} is distinct from ${resourceUpstreams.pendingFrom}`
                    )
                )
            )
        )
        .orderBy(asc(revisions.createdAt))
        .limit(limit);
    for (const row of rows) {
        const key = { kind: row.resource.kind, id: row.resource.id };
        try {
            await settle(context, row);
        } catch (error) {
            // Go on with the others. The next run tries this one again, unless that can't help.
            console.error('Could not settle an update', key, error);
            if (error instanceof PublisherError && !isTemporary(error)) {
                await setPending(context.db, row.upstream, {
                    state: 'failed',
                    error: error.message,
                });
            }
        }
    }
}

const TEMPORARY = [
    'internal',
    'job_in_progress',
    'destination_busy',
    'download_failed',
    'publishing_unavailable',
];
export const isTemporary = (error: PublisherError) =>
    TEMPORARY.includes(error.info.code);

/** Changes the row, unless there is another update by now. */
async function setPending(
    db: Database,
    { kind, resourceId, pendingRevisionId }: Upstream,
    values: Partial<typeof resourceUpstreams.$inferInsert>
) {
    await db
        .update(resourceUpstreams)
        .set(values)
        .where(
            and(
                byKey({ kind, id: resourceId }),
                pendingRevisionId
                    ? eq(resourceUpstreams.pendingRevisionId, pendingRevisionId)
                    : isNull(resourceUpstreams.pendingRevisionId)
            )
        );
}

async function settle(
    { db, actFor }: UpdateContext,
    {
        upstream,
        resource,
        revision,
    }: { upstream: Upstream; resource: Resource; revision: Revision }
): Promise<void> {
    const isDone = {
        ...NO_UPDATE,
        base: upstream.pending,
        baseRevisionId: revision.id,
    };
    if (resource.liveRevisionId === revision.id || revision.unchanged) {
        await setPending(db, upstream, isDone);
        return;
    }
    if (revision.state === 'failed') {
        await setPending(db, upstream, {
            state: 'failed',
            error: `The update has errors: ${revision.report?.errors[0]?.message ?? 'its files could not be stored'}`,
        });
        return;
    }
    if (
        revision.state !== 'ready' ||
        resource.liveRevisionId !== upstream.pendingFrom
    ) {
        // Someone has published something else, or renamed the draft. The update has to be made again from that.
        await setPending(db, upstream, { ...NO_UPDATE, seenFingerprint: null });
        return;
    }
    if (upstream.state === 'publishing') {
        await setPending(db, upstream, {
            state: 'waiting',
            reasons: sortReasons([...upstream.reasons, 'publish_failed']),
        });
        return;
    }
    if (resource.status !== 'published') {
        // A person has to publish it for the first time. The next update of the draft starts from this one.
        await setPending(db, upstream, isDone);
        return;
    }

    const ctx = await actFor(upstream.userId);
    const reasons = new Set<ReviewReason>(upstream.reasons);
    if (resource.liveRevisionId && revision.report) {
        const live = (await findRevision(db, resource.liveRevisionId)).revision;
        if (live.report && live.contentSha256 && live.parsedBooks) {
            findReasons(
                await diffRevision(ctx, revision.id),
                live.report,
                revision.report
            ).forEach((r) => reasons.add(r));
        }
    } else {
        reasons.add('first');
    }
    if (upstream.mode === 'publish' && reasons.size === 0) {
        const { approval } = await publishRevision(ctx, revision.id);
        if (!approval) {
            await setPending(db, upstream, {
                state: 'publishing',
                reasons: [],
            });
            return;
        }
        reasons.add('approval');
    }
    await setPending(db, upstream, {
        state: 'waiting',
        reasons: sortReasons(reasons),
    });
}

/** Creates drafts of what is new at the providers, for the groups that want them. Returns how many. */
export async function createDrafts(
    { db, actFor }: UpdateContext,
    limit: number
): Promise<number> {
    const isTaken = sql`exists (select from ${resources}
        where ${resources.kind} = 'translation' and ${resources.id} = ${upstreamTranslations.translationId})`;
    // fetch.bible has much of what eBible has.
    const isAtEBible = sql`${upstreamTranslations.provider} = 'fetch-bible' and exists (
        select from upstream_translations other where other.provider = 'ebible' and other.gone_at is null
        and (other.translation_id = ${upstreamTranslations.translationId}
            or other.source_id = ${upstreamTranslations.details} ->> 'ebibleId'))`;
    const found = await db
        .select({
            entry: upstreamTranslations,
            groupId: upstreamProviders.newGroupId,
            userId: upstreamProviders.newUserId,
        })
        .from(upstreamTranslations)
        .innerJoin(
            upstreamProviders,
            eq(upstreamProviders.provider, upstreamTranslations.provider)
        )
        .where(
            and(
                isNotNull(upstreamProviders.newGroupId),
                gt(
                    upstreamTranslations.firstSeenAt,
                    upstreamProviders.newSince
                ),
                isNull(upstreamTranslations.goneAt),
                sql`(${upstreamTranslations.details} ->> 'redistributable')::boolean`,
                sql`not (${isTaken})`,
                sql`not (${isAtEBible})`
            )
        )
        .orderBy(asc(upstreamTranslations.firstSeenAt));
    let created = 0;
    for (const { entry, groupId, userId } of found) {
        if (created >= limit || !groupId || !userId) {
            break;
        }
        try {
            const ctx = await actFor(userId);
            const { kind, id } = await createResource(ctx, {
                kind: 'translation',
                id: entry.translationId,
                groupId,
                targets: ctx.targets.map((t) => t.target),
            });
            await connectUpstream(
                ctx,
                { kind, id },
                {
                    provider: entry.provider,
                    sourceId: entry.sourceId,
                    mode: 'review',
                },
                { start: false }
            );
            created += 1;
        } catch (error) {
            // Such as an ID that can't be used. An admin can still add it by hand.
            if (!(error instanceof PublisherError)) {
                throw error;
            }
            console.warn('No draft', entry.provider, entry.sourceId, error);
        }
    }
    return created;
}
