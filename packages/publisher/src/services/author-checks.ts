import type { Transaction } from '../db/client.js';
import { PublisherError } from '../errors.js';
import {
    findCreditingTexts,
    findLinkProblems,
    loadAuthorIndexes,
    visibleTo,
} from '../publishing/author-links.js';
import type { BuildSource } from '../publishing/build.js';
import type { PublishTarget } from '../targets.js';
import type { ServiceContext } from './context.js';
import type { Resource } from './resources.js';

const urlOf = (ctx: ServiceContext, target: PublishTarget) =>
    ctx.targets.find((t) => t.target === target)?.url ?? '';

/** Makes sure that everyone who is credited, and every text that is translated, is in the APIs too. */
export async function assertLinksWork(
    ctx: ServiceContext,
    tx: Transaction,
    resource: Resource,
    source: BuildSource,
    targets: readonly PublishTarget[]
) {
    if (source.kind !== 'author') {
        return;
    }
    for (const target of targets) {
        const problems = findLinkProblems(
            resource,
            source.index,
            await loadAuthorIndexes(tx, urlOf(ctx, target)),
            target
        );
        if (problems.length > 0) {
            throw new PublisherError({
                code: 'author_links',
                target,
                problems: problems.map((p) => `${p.textId}: ${p.message}`),
            });
        }
    }
}

/** Makes sure that nobody else credits the author in the APIs. Admins can take out anything. */
export async function assertNotCredited(
    ctx: ServiceContext,
    tx: Transaction,
    { kind, id, groupId }: Resource,
    targets: readonly PublishTarget[]
) {
    if (kind !== 'author' || ctx.principal.isAdmin) {
        return;
    }
    for (const target of targets) {
        const others = await loadAuthorIndexes(tx, urlOf(ctx, target));
        if (findCreditingTexts(id, others).length > 0) {
            throw new PublisherError({
                code: 'author_credited',
                target,
                texts: findCreditingTexts(id, visibleTo(groupId, others)),
            });
        }
    }
}
