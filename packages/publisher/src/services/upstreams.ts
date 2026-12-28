import { and, asc, eq, ilike, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import type { Database, Transaction } from '../db/client.js';
import {
    resources,
    resourceUpstreams,
    upstreamProviders,
    upstreamTranslations,
} from '../db/schema.js';
import { PublisherError } from '../errors.js';
import type { GroupId } from '../ids.js';
import { authorize, authorizeFor, readableGroups } from '../policy.js';
import {
    UPSTREAM_PROVIDERS,
    type UpdateMode,
    type UpstreamProvider,
} from '../upstreams/types.js';
import {
    mutate,
    resourceTarget,
    type AuditAction,
    type ServiceContext,
} from './context.js';
import { lockActiveGroup } from './groups.js';
import {
    assertNotDeleted,
    getResource,
    lockResource,
    type ResourceKey,
} from './resources.js';

// Where translations are kept up to date with. The updates themselves are in upstreams/update.ts.

/** What the columns are when no update is on its way. */
export const NO_UPDATE = {
    state: 'idle',
    error: null,
    pending: null,
    pendingRevisionId: null,
    pendingFrom: null,
    reasons: [],
} satisfies Partial<typeof resourceUpstreams.$inferInsert>;

const byKey = ({ kind, id }: ResourceKey) =>
    and(eq(resourceUpstreams.kind, kind), eq(resourceUpstreams.resourceId, id));

/** Decides again about an update that has been waiting, because it may be possible to publish it now. */
const RECONSIDER = sql`case when ${resourceUpstreams.state} = 'waiting'
    then 'importing'::upstream_state else ${resourceUpstreams.state} end`;

const upstreamColumns = {
    provider: resourceUpstreams.provider,
    sourceId: resourceUpstreams.sourceId,
    mode: resourceUpstreams.mode,
    state: resourceUpstreams.state,
    error: resourceUpstreams.error,
    reasons: resourceUpstreams.reasons,
    pendingRevisionId: resourceUpstreams.pendingRevisionId,
    checkedAt: resourceUpstreams.checkedAt,
    name: upstreamTranslations.name,
    website: upstreamTranslations.website,
    goneAt: upstreamTranslations.goneAt,
};

const isItsSource = and(
    eq(upstreamTranslations.provider, resourceUpstreams.provider),
    eq(upstreamTranslations.sourceId, resourceUpstreams.sourceId)
);

async function findUpstream(db: Database, key: ResourceKey) {
    const [upstream] = await db
        .select(upstreamColumns)
        .from(resourceUpstreams)
        .leftJoin(upstreamTranslations, isItsSource)
        .where(byKey(key));
    return upstream ?? null;
}
export type Upstream = NonNullable<Awaited<ReturnType<typeof findUpstream>>>;

/** Gets the source that a resource is kept up to date with, and the ones that have a translation with the same ID. */
export async function getUpstream(ctx: ServiceContext, key: ResourceKey) {
    const resource = await getResource(ctx, key);
    authorizeFor(ctx.principal, 'resource.read_draft', resource);
    const [upstream, suggestions] = await Promise.all([
        findUpstream(ctx.db, key),
        ctx.db
            .select({
                provider: upstreamTranslations.provider,
                sourceId: upstreamTranslations.sourceId,
                name: upstreamTranslations.name,
                website: upstreamTranslations.website,
            })
            .from(upstreamTranslations)
            .where(
                and(
                    eq(upstreamTranslations.translationId, key.id),
                    isNull(upstreamTranslations.goneAt)
                )
            )
            .orderBy(asc(upstreamTranslations.provider)),
    ]);
    return { upstream, suggestions };
}

/** Changes the upstream of a resource, or what happens to it. */
async function change<T>(
    ctx: ServiceContext,
    key: ResourceKey,
    action: AuditAction,
    run: (
        tx: Transaction,
        upstream: typeof resourceUpstreams.$inferSelect | undefined
    ) => Promise<{ details: Record<string, unknown>; result: T }>
): Promise<T> {
    return await mutate(ctx, async (tx) => {
        const resource = await lockResource(tx, key);
        authorizeFor(ctx.principal, 'resource.update', resource);
        assertNotDeleted(resource);
        await lockActiveGroup(tx, resource.groupId, 'share');
        const [upstream] = await tx
            .select()
            .from(resourceUpstreams)
            .where(byKey(key))
            .for('update');
        const { details, result } = await run(tx, upstream);
        return {
            result,
            audit: {
                action,
                target: resourceTarget(key.kind, key.id),
                groupId: resource.groupId,
                details,
            },
        };
    });
}

type Existing = typeof resourceUpstreams.$inferSelect;

function assertConnected(
    upstream: Existing | undefined
): asserts upstream is Existing {
    if (!upstream) {
        throw new PublisherError({ code: 'not_found', what: 'source' });
    }
}

function assertNotBusy(upstream: Existing | undefined) {
    if (upstream?.state === 'importing' || upstream?.state === 'publishing') {
        throw new PublisherError({ code: 'update_in_progress' });
    }
}

/** Chooses where a translation comes from. From then on, updates are made on behalf of this user. */
export async function connectUpstream(
    ctx: ServiceContext,
    key: ResourceKey,
    input: { provider: UpstreamProvider; sourceId: string; mode: UpdateMode },
    { start = true } = {}
): Promise<Upstream> {
    const { provider, sourceId, mode } = input;
    const { userId } = ctx.principal;
    if (key.kind !== 'translation') {
        throw new PublisherError({ code: 'unsupported_kind', kind: key.kind });
    }
    if (mode === 'publish') {
        authorizeFor(
            ctx.principal,
            'resource.publish',
            await getResource(ctx, key)
        );
    }
    const isNew = await change(
        ctx,
        key,
        'upstream.connect',
        async (tx, upstream) => {
            const isSame =
                upstream?.provider === provider &&
                upstream.sourceId === sourceId;
            if (isSame) {
                await tx
                    .update(resourceUpstreams)
                    .set({
                        mode,
                        userId,
                        ...(mode === 'publish' && { state: RECONSIDER }),
                    })
                    .where(byKey(key));
                return { details: input, result: false };
            }
            assertNotBusy(upstream);
            const [entry] = await tx
                .select({ sourceId: upstreamTranslations.sourceId })
                .from(upstreamTranslations)
                .where(
                    and(
                        eq(upstreamTranslations.provider, provider),
                        eq(upstreamTranslations.sourceId, sourceId),
                        isNull(upstreamTranslations.goneAt)
                    )
                );
            if (!entry) {
                throw new PublisherError({ code: 'not_found', what: 'source' });
            }
            await tx.delete(resourceUpstreams).where(byKey(key));
            await tx.insert(resourceUpstreams).values({
                kind: key.kind,
                resourceId: key.id,
                provider,
                sourceId,
                mode,
                userId,
            });
            return { details: input, result: true };
        }
    );
    if (isNew && start && mode !== 'off') {
        await tryToStart(ctx, key);
    }
    const connected = await findUpstream(ctx.db, key);
    if (!connected) {
        throw new PublisherError({ code: 'not_found', what: 'source' });
    }
    return connected;
}

async function tryToStart(ctx: ServiceContext, resource?: ResourceKey) {
    await ctx
        .startUpdate(resource ? { resource } : {})
        .catch((error: unknown) => {
            // It's looked at in the next night anyway.
            console.error('Could not start looking for updates', error);
        });
}

export async function disconnectUpstream(
    ctx: ServiceContext,
    key: ResourceKey
): Promise<void> {
    await change(ctx, key, 'upstream.disconnect', async (tx, upstream) => {
        assertConnected(upstream);
        assertNotBusy(upstream);
        await tx.delete(resourceUpstreams).where(byKey(key));
        const { provider, sourceId } = upstream;
        return { details: { provider, sourceId }, result: undefined };
    });
}

/** Looks for an update now instead of in the next night. Also offers one again that was dismissed. */
export async function checkUpstream(
    ctx: ServiceContext,
    key: ResourceKey
): Promise<void> {
    await change(ctx, key, 'upstream.check', async (tx, upstream) => {
        assertConnected(upstream);
        assertNotBusy(upstream);
        await tx
            .update(resourceUpstreams)
            .set({ seenFingerprint: null })
            .where(byKey(key));
        return { details: {}, result: undefined };
    });
    await tryToStart(ctx, key);
}

/** Decides against an update. The next one is only made once the source has changed again. */
export async function dismissUpdate(
    ctx: ServiceContext,
    key: ResourceKey
): Promise<void> {
    await change(ctx, key, 'upstream.dismiss', async (tx, upstream) => {
        assertConnected(upstream);
        assertNotBusy(upstream);
        await tx.update(resourceUpstreams).set(NO_UPDATE).where(byKey(key));
        return {
            details: { revisionId: upstream.pendingRevisionId },
            result: undefined,
        };
    });
}

export interface ListUpstreams {
    state?: Upstream['state'] | undefined;
    provider?: UpstreamProvider | undefined;
    /** The ID of the last resource of the previous page. */
    after?: string | undefined;
    limit: number;
}

/** Lists the connected resources of every group that the principal can read. */
export async function listUpstreams(ctx: ServiceContext, input: ListUpstreams) {
    authorize(ctx.principal, 'resource.read_public');
    const readable = readableGroups(ctx.principal);
    const rows = await ctx.db
        .select({
            kind: resources.kind,
            id: resources.id,
            groupId: resources.groupId,
            ...upstreamColumns,
        })
        .from(resourceUpstreams)
        .innerJoin(
            resources,
            and(
                eq(resources.kind, resourceUpstreams.kind),
                eq(resources.id, resourceUpstreams.resourceId)
            )
        )
        .leftJoin(upstreamTranslations, isItsSource)
        .where(
            and(
                readable === 'all'
                    ? undefined
                    : inArray(resources.groupId, readable),
                sql`${resources.status} <> 'deleted'`,
                input.state && eq(resourceUpstreams.state, input.state),
                input.provider &&
                    eq(resourceUpstreams.provider, input.provider),
                input.after ? sql`${resources.id} > ${input.after}` : undefined
            )
        )
        .orderBy(asc(resources.id))
        .limit(input.limit + 1);
    const page = rows.slice(0, input.limit);
    return {
        upstreams: page,
        next: rows.length > page.length ? (page.at(-1)?.id ?? null) : null,
    };
}

/** Lists what the providers have. */
export async function listUpstreamTranslations(
    ctx: ServiceContext,
    input: {
        provider?: UpstreamProvider | undefined;
        /** Finds translations whose ID, name or language contains this text. */
        query?: string | undefined;
        /** Only the ones that there is no resource for. */
        isMissing: boolean;
        after?: { provider: UpstreamProvider; sourceId: string } | undefined;
        limit: number;
    }
) {
    authorize(ctx.principal, 'resource.read_public');
    const { provider, query, isMissing, after, limit } = input;
    const pattern = `%${(query ?? '').replace(/[\\%_]/g, '\\$&')}%`;
    const t = upstreamTranslations;
    const rows = await ctx.db
        .select({
            provider: t.provider,
            sourceId: t.sourceId,
            translationId: t.translationId,
            name: t.name,
            language: t.language,
            website: t.website,
            redistributable: sql<boolean>`(${t.details} ->> 'redistributable')::boolean`,
            firstSeenAt: t.firstSeenAt,
        })
        .from(t)
        .where(
            and(
                isNull(t.goneAt),
                provider && eq(t.provider, provider),
                query
                    ? or(
                          ilike(t.sourceId, pattern),
                          ilike(t.translationId, pattern),
                          ilike(t.name, pattern),
                          eq(t.language, query)
                      )
                    : undefined,
                isMissing
                    ? // Whether it's a draft of another group is nobody's business, but the ID is taken.
                      sql`not exists (select from ${resources} where ${resources.kind} = 'translation' and ${resources.id} = ${t.translationId})`
                    : undefined,
                after &&
                    sql`(${t.provider}, ${t.sourceId}) > (${after.provider}::upstream_provider, ${after.sourceId}::text)`
            )
        )
        .orderBy(asc(t.provider), asc(t.sourceId))
        .limit(limit + 1);
    const page = rows.slice(0, limit);
    const last = page.at(-1);
    return {
        translations: page,
        next:
            rows.length > page.length && last
                ? { provider: last.provider, sourceId: last.sourceId }
                : null,
    };
}

export async function listProviders(ctx: ServiceContext) {
    authorize(ctx.principal, 'upstream.manage');
    const [rows, counts] = await Promise.all([
        ctx.db.select().from(upstreamProviders),
        ctx.db
            .select({
                provider: upstreamTranslations.provider,
                count: sql<number>`count(*)::int`,
            })
            .from(upstreamTranslations)
            .where(isNull(upstreamTranslations.goneAt))
            .groupBy(upstreamTranslations.provider),
    ]);
    return UPSTREAM_PROVIDERS.map((provider) => {
        const row = rows.find((r) => r.provider === provider);
        return {
            provider,
            refreshedAt: row?.refreshedAt ?? null,
            error: row?.error ?? null,
            newGroupId: row?.newGroupId ?? null,
            translationCount:
                counts.find((c) => c.provider === provider)?.count ?? 0,
        };
    });
}

/** Chooses the group that gets drafts of translations that are new at a provider. */
export async function configureProvider(
    ctx: ServiceContext,
    provider: UpstreamProvider,
    newGroupId: GroupId | null
) {
    authorize(ctx.principal, 'upstream.manage');
    await mutate(ctx, async (tx) => {
        if (newGroupId) {
            await lockActiveGroup(tx, newGroupId, 'share');
        }
        const values = {
            newGroupId,
            newUserId: newGroupId && ctx.principal.userId,
            newSince: newGroupId && new Date(),
        };
        await tx
            .insert(upstreamProviders)
            .values({ provider, ...values })
            .onConflictDoUpdate({
                target: upstreamProviders.provider,
                set: values,
            });
        return {
            result: undefined,
            audit: {
                action: 'upstream.configure',
                target: `upstream/${provider}`,
                groupId: newGroupId,
                details: { newGroupId },
            },
        };
    });
    return await listProviders(ctx);
}

/** Looks for updates of everything now instead of in the next night. */
export async function refreshUpstreams(ctx: ServiceContext): Promise<void> {
    authorize(ctx.principal, 'upstream.manage');
    await mutate(ctx, () =>
        Promise.resolve({
            result: undefined,
            audit: {
                action: 'upstream.refresh',
                target: 'upstream/all',
                groupId: null,
            },
        })
    );
    await ctx.startUpdate({});
}

/**
 * Connects the published translations of a group that aren't connected yet. A translation belongs to a source if both its
 * ID and its website are the ones that the source has. fetch.bible has changed the websites of many translations, so there
 * the name can be the same instead. eBible has a page for each translation, so there the website is enough.
 */
export async function connectMatching(
    ctx: ServiceContext,
    groupId: GroupId,
    mode: UpdateMode
): Promise<{ connected: number }> {
    authorize(ctx.principal, 'upstream.manage');
    return await mutate(ctx, async (tx) => {
        await lockActiveGroup(tx, groupId, 'share');
        const rows = await tx.execute(sql`
            insert into resource_upstreams (kind, resource_id, provider, source_id, mode, user_id)
            select distinct on (r.id) r.kind, r.id, u.provider, u.source_id,
                ${mode}::update_mode, ${ctx.principal.userId}::uuid
            from resources r
            join upstream_translations u on u.gone_at is null
                and (u.translation_id = r.id or u.provider = 'ebible')
            join lateral (
                select merged -> '/api/available_translations.json' -> 'translations' -> 0 as item
                from publications where kind = r.kind and resource_id = r.id
            ) p on true
            where r.kind = 'translation' and r.group_id = ${groupId}
                and r.status = 'published' and r.origin = 'publisher'
                and (p.item ->> 'website' = u.website
                    or (u.provider = 'fetch-bible' and p.item ->> 'englishName' = u.name))
            order by r.id, u.translation_id = r.id desc, p.item ->> 'website' = u.website desc, u.provider
            on conflict do nothing
            returning resource_id`);
        const connected = rows.length;
        return {
            result: { connected },
            audit: {
                action: 'upstream.connect_all',
                target: `group/${groupId}`,
                groupId,
                details: { mode, connected },
            },
        };
    });
}

/**
 * Changes what happens to the updates of every connected translation of a group. From then on, they are made on behalf
 * of this user, like when they are connected one by one.
 */
export async function changeModes(
    ctx: ServiceContext,
    groupId: GroupId,
    mode: UpdateMode,
    { includeOff }: { includeOff: boolean }
): Promise<{ changed: number }> {
    authorize(ctx.principal, 'upstream.manage');
    return await mutate(ctx, async (tx) => {
        await lockActiveGroup(tx, groupId, 'share');
        const rows = await tx
            .update(resourceUpstreams)
            .set({
                mode,
                userId: ctx.principal.userId,
                ...(mode === 'publish' && { state: RECONSIDER }),
            })
            .from(resources)
            .where(
                and(
                    eq(resources.kind, resourceUpstreams.kind),
                    eq(resources.id, resourceUpstreams.resourceId),
                    eq(resources.groupId, groupId),
                    ne(resources.status, 'deleted'),
                    ne(resourceUpstreams.mode, mode),
                    includeOff ? undefined : ne(resourceUpstreams.mode, 'off')
                )
            )
            .returning({ id: resourceUpstreams.resourceId });
        const changed = rows.length;
        return {
            result: { changed },
            audit: {
                action: 'upstream.change_modes',
                target: `group/${groupId}`,
                groupId,
                details: { mode, includeOff, changed },
            },
        };
    });
}
