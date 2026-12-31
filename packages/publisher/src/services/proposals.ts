import {
    and,
    asc,
    count,
    desc,
    eq,
    gt,
    inArray,
    ne,
    or,
    sql,
} from 'drizzle-orm';
import type { Database, Transaction } from '../db/client.js';
import {
    groupMembers,
    profiles,
    proposalFiles,
    proposals,
    resources,
    revisionFiles,
    revisions,
    sourceVersionFiles,
    sourceVersions,
    type ProposalState,
    type ProposalSummary,
    type ResourceKind,
} from '../db/schema.js';
import { PublisherError } from '../errors.js';
import type { ProposalId, UserId } from '../ids.js';
import {
    audioPathsOf,
    findExceededLimit,
    parseAudioPlace,
} from '../imports/audio-paths.js';
import { parseFilePath } from '../imports/paths.js';
import { LIMITS } from '../limits.js';
import { authorize, authorizeFor, can, readableGroups } from '../policy.js';
import { mapConcurrently } from '../storage/streams.js';
import {
    deleteObjects,
    deleteUploads,
    listUploads,
    newUploadKey,
} from '../storage/uploads.js';
import {
    mutate,
    resourceTarget,
    type AuditAction,
    type ServiceContext,
} from './context.js';
import { getEmails } from './emails.js';
import { lockActiveGroup } from './groups.js';
import { startNewJob, type Job } from './jobs.js';
import {
    assertNotDeleted,
    getResource,
    type Resource,
    type ResourceKey,
} from './resources.js';
import {
    insertRevision,
    queueRevision,
    readInlineFile,
    signUploads,
    toUploads,
    withCleanup,
    type NewFile,
    type RevisionFile,
    type UploadUrl,
} from './revisions.js';

// Anyone can offer audio for what they can see, without access to anything else. Their files stay in the staging bucket,
// and only become a part of the sources if the group accepts them. That makes an ordinary revision, which still has to
// be published. See design decision 18.

export interface Proposal extends Readonly<typeof proposals.$inferSelect> {
    /** Who has made it, so that the group can ask questions. */
    readonly proposer: { displayName: string | null; email: string | null };
}

const byResource = and(
    eq(resources.kind, proposals.kind),
    eq(resources.id, proposals.resourceId)
);

async function withProposers(
    db: Database,
    rows: {
        proposal: typeof proposals.$inferSelect;
        displayName: string | null;
    }[]
): Promise<Proposal[]> {
    const emails = await getEmails(db, [
        ...new Set(rows.map((r) => r.proposal.createdBy)),
    ]);
    return rows.map(({ proposal, displayName }) => ({
        ...proposal,
        proposer: {
            displayName,
            email: emails.get(proposal.createdBy)?.email ?? null,
        },
    }));
}

/** Gets a proposal that the principal may see. For everybody else, it doesn't exist. */
async function findProposal(ctx: ServiceContext, proposalId: ProposalId) {
    authorize(ctx.principal, 'self.read');
    const [row] = await ctx.db
        .select({
            proposal: proposals,
            resource: resources,
            displayName: profiles.displayName,
        })
        .from(proposals)
        .innerJoin(resources, byResource)
        .innerJoin(profiles, eq(profiles.userId, proposals.createdBy))
        .where(eq(proposals.id, proposalId));
    if (row) {
        const isProposer = row.proposal.createdBy === ctx.principal.userId;
        const isReviewer =
            row.proposal.state !== 'open' &&
            can(ctx.principal, 'resource.read_draft', row.resource).allowed;
        if (isProposer || isReviewer) {
            return { ...row, isProposer, isReviewer };
        }
    }
    throw new PublisherError({ code: 'not_found', what: 'proposal' });
}

/** Lists the proposals of the principal, and the ones for their groups. The oldest that are waiting come first. */
export async function listProposals(
    ctx: ServiceContext,
    {
        state,
        role,
        limit,
    }: {
        state?: ProposalState | undefined;
        role?: 'proposer' | 'reviewer' | undefined;
        limit: number;
    }
): Promise<Proposal[]> {
    authorize(ctx.principal, 'self.read');
    const readable = readableGroups(ctx.principal);
    const own = eq(proposals.createdBy, ctx.principal.userId);
    const toReview = and(
        ne(proposals.state, 'open'),
        readable === 'all' ? undefined : inArray(resources.groupId, readable)
    );
    const rows = await ctx.db
        .select({ proposal: proposals, displayName: profiles.displayName })
        .from(proposals)
        .innerJoin(resources, byResource)
        .innerJoin(profiles, eq(profiles.userId, proposals.createdBy))
        .where(
            and(
                role === 'proposer'
                    ? own
                    : role === 'reviewer'
                      ? toReview
                      : or(own, toReview),
                state && eq(proposals.state, state)
            )
        )
        .orderBy(
            state === 'submitted'
                ? asc(proposals.submittedAt)
                : desc(proposals.createdAt)
        )
        .limit(limit);
    return await withProposers(ctx.db, rows);
}

/** What accepting a proposal would do. */
export interface ProposalEffect {
    /** The version that the new one starts from. */
    fromVersion: number;
    /** How many of its files would be replaced. */
    replaces: number;
}

export async function getProposal(
    ctx: ServiceContext,
    proposalId: ProposalId
): Promise<{
    proposal: Proposal;
    files: RevisionFile[];
    effect: ProposalEffect | null;
}> {
    const found = await findProposal(ctx, proposalId);
    const { resource, isReviewer } = found;
    const files = await ctx.db
        .select({ path: proposalFiles.path, size: proposalFiles.size })
        .from(proposalFiles)
        .where(eq(proposalFiles.proposalId, proposalId))
        .orderBy(asc(proposalFiles.path));
    const [proposal] = await withProposers(ctx.db, [found]);
    if (!proposal) {
        throw new PublisherError({ code: 'internal' });
    }
    const base =
        isReviewer && proposal.state === 'submitted'
            ? await findBase(ctx.db, resource)
            : null;
    return {
        proposal,
        files,
        effect:
            base !== null
                ? {
                      fromVersion: base,
                      replaces: await countReplaced(
                          ctx.db,
                          resource,
                          base,
                          proposalId
                      ),
                  }
                : null,
    };
}

/** Finds the newest version that can be published. The audio is added to that one. */
async function findBase(
    db: Database | Transaction,
    { kind, id }: ResourceKey
): Promise<number | null> {
    const [version] = await db
        .select({ number: sourceVersions.number })
        .from(sourceVersions)
        .leftJoin(revisions, eq(revisions.id, sourceVersions.revisionId))
        .where(
            and(
                eq(sourceVersions.kind, kind),
                eq(sourceVersions.resourceId, id),
                sql`${sourceVersions.purgedAt} is null`,
                // After a restore, there are versions without revisions.
                sql`coalesce(${revisions.state}, 'ready') in ('ready', 'published', 'superseded')`
            )
        )
        .orderBy(desc(sourceVersions.number))
        .limit(1);
    return version?.number ?? null;
}

async function countReplaced(
    db: Database,
    { kind, id }: ResourceKey,
    number: number,
    proposalId: ProposalId
): Promise<number> {
    const [row] = await db
        .select({ files: count() })
        .from(sourceVersionFiles)
        .innerJoin(
            proposalFiles,
            eq(proposalFiles.path, sourceVersionFiles.path)
        )
        .where(
            and(
                eq(sourceVersionFiles.kind, kind),
                eq(sourceVersionFiles.resourceId, id),
                eq(sourceVersionFiles.number, number),
                eq(proposalFiles.proposalId, proposalId)
            )
        );
    return row?.files ?? 0;
}

/** Starts a proposal, for something that the principal can see. */
export async function createProposal(
    ctx: ServiceContext,
    key: ResourceKey,
    { message }: { message: string }
): Promise<Proposal> {
    authorize(ctx.principal, 'proposal.create');
    const resource = await getResource(ctx, key);
    assertNotDeleted(resource);
    // They have no audio.
    if (key.kind === 'dataset') {
        throw new PublisherError({ code: 'unsupported_kind', kind: key.kind });
    }
    if (resource.origin === 'cli') {
        throw new PublisherError({ code: 'cli_managed' });
    }
    const { userId } = ctx.principal;
    const id = await mutate(ctx, async (tx) => {
        await lockActiveGroup(tx, resource.groupId, 'share');
        // So that two requests at the same time can't both be the last one that is allowed.
        await tx
            .select({ userId: profiles.userId })
            .from(profiles)
            .where(eq(profiles.userId, userId))
            .for('update');
        await assertNotTooMany(tx, userId);
        const [proposal] = await tx
            .insert(proposals)
            .values({
                kind: key.kind,
                resourceId: key.id,
                message,
                createdBy: userId,
            })
            .returning({ id: proposals.id });
        if (!proposal) {
            throw new PublisherError({ code: 'internal' });
        }
        return {
            result: proposal.id,
            audit: {
                action: 'proposal.create',
                target: resourceTarget(key.kind, key.id),
                // The group can't see it before it's submitted.
                groupId: null,
                details: { proposalId: proposal.id },
            },
        };
    });
    return (await getProposal(ctx, id)).proposal;
}

async function assertNotTooMany(tx: Transaction, userId: UserId) {
    const own = eq(proposals.createdBy, userId);
    const [waiting, recent] = await Promise.all([
        tx.$count(
            proposals,
            and(own, inArray(proposals.state, ['open', 'submitted']))
        ),
        tx.$count(
            proposals,
            and(own, gt(proposals.createdAt, sql`now() - interval '1 day'`))
        ),
    ]);
    const limit =
        waiting >= LIMITS.proposals_waiting
            ? 'proposals_waiting'
            : recent >= LIMITS.proposals_per_day
              ? 'proposals_per_day'
              : null;
    if (limit) {
        throw new PublisherError({ code: 'limit_exceeded', limit });
    }
}

/** Changes a proposal of the principal that wasn't submitted yet. */
async function changeProposal<T>(
    ctx: ServiceContext,
    proposalId: ProposalId,
    action: AuditAction,
    change: (
        tx: Transaction,
        resource: Resource
    ) => Promise<{ result: T; details?: Record<string, unknown> }>
): Promise<T> {
    const { resource } = await assertOpen(ctx, proposalId);
    return await mutate(ctx, async (tx) => {
        await lockProposal(tx, proposalId, 'open');
        const { result, details } = await change(tx, resource);
        return {
            result,
            audit: {
                action,
                target: resourceTarget(resource.kind, resource.id),
                groupId: action === 'proposal.submit' ? resource.groupId : null,
                details: { proposalId, ...details },
            },
        };
    });
}

/** Fails early, before anything is uploaded. */
async function assertOpen(ctx: ServiceContext, proposalId: ProposalId) {
    authorize(ctx.principal, 'proposal.create');
    const found = await findProposal(ctx, proposalId);
    if (!found.isProposer) {
        throw new PublisherError({ code: 'forbidden' });
    }
    if (found.proposal.state !== 'open') {
        throw new PublisherError({ code: 'proposal_not_open' });
    }
    return found;
}

async function lockProposal(
    tx: Transaction,
    proposalId: ProposalId,
    ...states: ProposalState[]
) {
    const [proposal] = await tx
        .select()
        .from(proposals)
        .where(eq(proposals.id, proposalId))
        .for('update');
    if (!proposal || !states.includes(proposal.state)) {
        throw new PublisherError({
            code: states.includes('submitted')
                ? 'proposal_decided'
                : 'proposal_not_open',
        });
    }
    return proposal;
}

function assertAudio(kind: ResourceKind, path: string) {
    if (!parseAudioPlace(kind, path)) {
        throw new PublisherError({
            code: 'invalid_path',
            path,
            reason: `a proposal can only have ${audioPathsOf(kind)}`,
        });
    }
}

async function addFiles(
    ctx: ServiceContext,
    proposalId: ProposalId,
    files: readonly NewFile[]
) {
    const replaced = await changeProposal(
        ctx,
        proposalId,
        'proposal.update',
        async (tx) => {
            const old = await tx
                .delete(proposalFiles)
                .where(
                    and(
                        eq(proposalFiles.proposalId, proposalId),
                        inArray(
                            proposalFiles.path,
                            files.map((f) => f.path)
                        )
                    )
                )
                .returning({ uploadKey: proposalFiles.uploadKey });
            await tx
                .insert(proposalFiles)
                .values(files.map((file) => ({ proposalId, ...file })));
            const all = await listFiles(tx, proposalId);
            const limit =
                all.length > LIMITS.proposal_file_count
                    ? 'proposal_file_count'
                    : sizeOf(all) > LIMITS.proposal_size
                      ? 'proposal_size'
                      : findExceededLimit(all);
            if (limit) {
                throw new PublisherError({ code: 'limit_exceeded', limit });
            }
            return {
                result: old.map((f) => f.uploadKey),
                details: { files: files.length },
            };
        }
    );
    await deleteObjects(ctx.staging, replaced);
}

const listFiles = (tx: Transaction, proposalId: ProposalId) =>
    tx
        .select()
        .from(proposalFiles)
        .where(eq(proposalFiles.proposalId, proposalId));

const sizeOf = (files: readonly RevisionFile[]) =>
    files.reduce((sum, f) => sum + f.size, 0);

/** Adds a file that was sent through the API. */
export async function putProposalFile(
    ctx: ServiceContext,
    proposalId: ProposalId,
    inputPath: string,
    body: ReadableStream<Uint8Array> | null
): Promise<RevisionFile> {
    const path = parseFilePath(inputPath);
    const { proposal } = await assertOpen(ctx, proposalId);
    assertAudio(proposal.kind, path);
    const bytes = await readInlineFile(body);
    const file = { path, size: bytes.byteLength };
    const uploadKey = newUploadKey(proposalId);
    await withCleanup(ctx, async (created) => {
        created.push(uploadKey);
        await ctx.staging.put(uploadKey, bytes);
        await addFiles(ctx, proposalId, [{ ...file, uploadKey }]);
    });
    return file;
}

/** Adds files that the client is about to upload to the returned URLs. */
export async function createProposalUploadUrls(
    ctx: ServiceContext,
    proposalId: ProposalId,
    input: readonly RevisionFile[]
): Promise<{ uploads: UploadUrl[]; expiresAt: Date }> {
    const files = toUploads(proposalId, input);
    const { proposal } = await assertOpen(ctx, proposalId);
    files.forEach(({ path }) => {
        assertAudio(proposal.kind, path);
    });
    const urls = await signUploads(ctx, files);
    await addFiles(ctx, proposalId, files);
    return urls;
}

/** Removes a file, or everything in a folder if the path ends with a slash. */
export async function deleteProposalFile(
    ctx: ServiceContext,
    proposalId: ProposalId,
    path: string
): Promise<void> {
    const keys = await changeProposal(
        ctx,
        proposalId,
        'proposal.update',
        async (tx) => {
            const deleted = await tx
                .delete(proposalFiles)
                .where(
                    and(
                        eq(proposalFiles.proposalId, proposalId),
                        path.endsWith('/')
                            ? sql`starts_with(${proposalFiles.path}, ${path})`
                            : eq(proposalFiles.path, path)
                    )
                )
                .returning({ uploadKey: proposalFiles.uploadKey });
            if (deleted.length === 0) {
                throw new PublisherError({ code: 'not_found', what: 'file' });
            }
            return {
                result: deleted.map((f) => f.uploadKey),
                details: { deleted: path },
            };
        }
    );
    await deleteObjects(ctx.staging, keys);
}

/** Reads a file, so that the group can listen to it before they decide. */
export async function readProposalFile(
    ctx: ServiceContext,
    proposalId: ProposalId,
    path: string
): Promise<{ file: RevisionFile; body: ReadableStream }> {
    await findProposal(ctx, proposalId);
    const [file] = await ctx.db
        .select()
        .from(proposalFiles)
        .where(
            and(
                eq(proposalFiles.proposalId, proposalId),
                eq(proposalFiles.path, path)
            )
        );
    if (!file) {
        throw new PublisherError({ code: 'not_found', what: 'file' });
    }
    const object = await ctx.staging.get(file.uploadKey);
    if (!object) {
        throw new PublisherError({ code: 'upload_missing', paths: [path] });
    }
    return { file: { path, size: object.size }, body: object.body };
}

async function assertUploaded(
    { staging }: ServiceContext,
    proposalId: ProposalId,
    files: readonly NewFile[]
) {
    const uploads = await listUploads(staging, proposalId);
    const missing = files.filter((f) => uploads.get(f.uploadKey) !== f.size);
    if (missing.length > 0) {
        throw new PublisherError({
            code: 'upload_missing',
            paths: missing.map((f) => f.path),
        });
    }
}

function summarize(
    kind: ResourceKind,
    files: readonly RevisionFile[]
): ProposalSummary {
    const readers = new Map<string, ProposalSummary['readers'][number]>();
    for (const { path } of files) {
        const at = parseAudioPlace(kind, path);
        if (at) {
            const reader = readers.get(at.reader) ?? {
                reader: at.reader,
                chapters: 0,
                timings: 0,
            };
            reader[at.type === 'recording' ? 'chapters' : 'timings'] += 1;
            readers.set(at.reader, reader);
        }
    }
    return { readers: [...readers.values()], size: sizeOf(files) };
}

/** Sends a proposal to the group. From then on, its files can't change. */
export async function submitProposal(
    ctx: ServiceContext,
    proposalId: ProposalId
): Promise<Proposal> {
    const resource = await changeProposal(
        ctx,
        proposalId,
        'proposal.submit',
        async (tx, resource) => {
            const files = await listFiles(tx, proposalId);
            if (files.length === 0) {
                throw new PublisherError({ code: 'no_files' });
            }
            await assertUploaded(ctx, proposalId, files);
            const summary = summarize(resource.kind, files);
            await tx
                .update(proposals)
                .set({ state: 'submitted', submittedAt: new Date(), summary })
                .where(eq(proposals.id, proposalId));
            return { result: resource, details: { files: files.length } };
        }
    );
    await tellGroup(ctx, resource, proposalId);
    return (await getProposal(ctx, proposalId)).proposal;
}

const linkTo = (ctx: ServiceContext, proposalId: ProposalId) =>
    `${ctx.dashboardUrl}/proposals/${proposalId}`;

/** What the proposal says isn't in the email, because anyone can write it. */
async function tellGroup(
    ctx: ServiceContext,
    { id, groupId }: Resource,
    proposalId: ProposalId
) {
    const members = await ctx.db
        .select({ userId: groupMembers.userId })
        .from(groupMembers)
        .where(
            and(
                eq(groupMembers.groupId, groupId),
                ne(groupMembers.userId, ctx.principal.userId)
            )
        );
    const emails = await getEmails(
        ctx.db,
        members.map((m) => m.userId)
    );
    await mapConcurrently([...emails.values()], 4, async ({ email }) => {
        if (email) {
            await ctx.mailer.send({
                to: email,
                subject: `Someone proposes audio for ${id}`,
                text: [
                    `Someone has recorded audio for ${id}, and proposes to add it. Nothing changes until your group accepts it.`,
                    `Listen to it and decide here: ${linkTo(ctx, proposalId)}`,
                    `You get this email because you're in the group that manages ${id}.`,
                ].join('\n\n'),
            });
        }
    });
}

async function tellProposer(
    ctx: ServiceContext,
    { id, resourceId, createdBy, reason }: typeof proposals.$inferSelect,
    isAccepted: boolean
) {
    const email = (await getEmails(ctx.db, [createdBy])).get(createdBy)?.email;
    if (!email || createdBy === ctx.principal.userId) {
        return;
    }
    await ctx.mailer.send({
        to: email,
        subject: `Your audio for ${resourceId} was ${isAccepted ? 'accepted' : 'declined'}`,
        text: [
            isAccepted
                ? `Thank you! Your audio for ${resourceId} was accepted. It will be in the API once the group publishes the version that it is in.`
                : `The group that manages ${resourceId} has declined your audio. The reason: ${reason ?? ''}`,
            `See your proposal here: ${linkTo(ctx, id)}`,
        ].join('\n\n'),
    });
}

async function closeProposal(
    tx: Transaction,
    proposalId: ProposalId,
    values: Pick<
        Partial<typeof proposals.$inferInsert>,
        'state' | 'reason' | 'revisionId' | 'decidedBy'
    >
) {
    await tx
        .delete(proposalFiles)
        .where(eq(proposalFiles.proposalId, proposalId));
    const [closed] = await tx
        .update(proposals)
        .set({ ...values, decidedAt: new Date() })
        .where(eq(proposals.id, proposalId))
        .returning();
    if (!closed) {
        throw new PublisherError({ code: 'internal' });
    }
    return closed;
}

/** Accepts a proposal. Its files are added to the newest version, which makes a new one that can be published. */
export async function acceptProposal(
    ctx: ServiceContext,
    proposalId: ProposalId
): Promise<{ proposal: Proposal; job: Job }> {
    const { resource } = await assertCanDecide(ctx, proposalId);
    await assertUploaded(
        ctx,
        proposalId,
        await ctx.db
            .select()
            .from(proposalFiles)
            .where(eq(proposalFiles.proposalId, proposalId))
    );
    const key = { kind: resource.kind, id: resource.id };
    const { closed, job } = await mutate(ctx, async (tx) => {
        const { message } = await lockProposal(tx, proposalId, 'submitted');
        const fromVersion = await findBase(tx, key);
        if (fromVersion === null) {
            throw new PublisherError({ code: 'not_found', what: 'version' });
        }
        const { revision, resource } = await insertRevision(ctx, tx, key, {
            fromVersion,
            message: `Proposed audio: ${message}`.slice(0, 2000),
        });
        await tx.execute(sql`
            insert into revision_files (revision_id, path, upload_key, size)
            select ${revision.id}::uuid, path, upload_key, size from proposal_files
            where proposal_id = ${proposalId}
            on conflict (revision_id, path) do update
            set upload_key = excluded.upload_key, sha256 = null, size = excluded.size`);
        const limit = findExceededLimit(
            await tx
                .select({ path: revisionFiles.path, size: revisionFiles.size })
                .from(revisionFiles)
                .where(eq(revisionFiles.revisionId, revision.id))
        );
        if (limit) {
            throw new PublisherError({ code: 'limit_exceeded', limit });
        }
        const job = await queueRevision(ctx, tx, key, revision.id);
        return {
            result: {
                closed: await closeProposal(tx, proposalId, {
                    state: 'accepted',
                    revisionId: revision.id,
                    decidedBy: ctx.principal.userId,
                }),
                job,
            },
            audit: {
                action: 'proposal.accept',
                target: resourceTarget(key.kind, key.id),
                groupId: resource.groupId,
                details: {
                    proposalId,
                    number: revision.number,
                    fromVersion,
                    jobId: job.id,
                },
            },
        };
    });
    await startNewJob(ctx, job);
    await tellProposer(ctx, closed, true);
    return { proposal: (await getProposal(ctx, proposalId)).proposal, job };
}

async function assertCanDecide(ctx: ServiceContext, proposalId: ProposalId) {
    const found = await findProposal(ctx, proposalId);
    authorizeFor(ctx.principal, 'resource.update', found.resource);
    if (found.proposal.state !== 'submitted') {
        throw new PublisherError({ code: 'proposal_decided' });
    }
    return found;
}

/** Declines a proposal. The person who made it can read why. */
export async function rejectProposal(
    ctx: ServiceContext,
    proposalId: ProposalId,
    reason: string
): Promise<Proposal> {
    const { resource } = await assertCanDecide(ctx, proposalId);
    const closed = await mutate(ctx, async (tx) => {
        await lockProposal(tx, proposalId, 'submitted');
        return {
            result: await closeProposal(tx, proposalId, {
                state: 'rejected',
                reason,
                decidedBy: ctx.principal.userId,
            }),
            audit: {
                action: 'proposal.reject',
                target: resourceTarget(resource.kind, resource.id),
                groupId: resource.groupId,
                details: { proposalId, reason },
            },
        };
    });
    await deleteUploads(ctx.staging, proposalId);
    await tellProposer(ctx, closed, false);
    return (await getProposal(ctx, proposalId)).proposal;
}

/** Takes back a proposal of the principal that nobody has decided on. */
export async function withdrawProposal(
    ctx: ServiceContext,
    proposalId: ProposalId
): Promise<Proposal> {
    authorize(ctx.principal, 'proposal.create');
    const { proposal, resource, isProposer } = await findProposal(
        ctx,
        proposalId
    );
    if (!isProposer) {
        throw new PublisherError({ code: 'forbidden' });
    }
    await mutate(ctx, async (tx) => {
        await lockProposal(tx, proposalId, 'open', 'submitted');
        await closeProposal(tx, proposalId, { state: 'withdrawn' });
        return {
            result: undefined,
            audit: {
                action: 'proposal.withdraw',
                target: resourceTarget(resource.kind, resource.id),
                groupId: proposal.state === 'open' ? null : resource.groupId,
                details: { proposalId },
            },
        };
    });
    await deleteUploads(ctx.staging, proposalId);
    return (await getProposal(ctx, proposalId)).proposal;
}
