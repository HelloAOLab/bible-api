import type { DatasetEntityType } from '@helloao/tools/generation/common-types.js';
import type { z } from 'zod';
import type { BookDiffSchema, RevisionDiffSchema } from '../api-schemas.js';
import { entityPartId, type DatasetIndex } from '../imports/datasets.js';
import {
    COLLECTION_NAMES,
    type Entity,
    type EntitySummary,
} from '../imports/parse-dataset.js';
import { loadDatasetIndex, loadEntities } from '../imports/parsed-files.js';
import type { BuildSource } from '../publishing/build.js';
import { shorten } from './chapter-diff.js';

// Which people, places and so on of a dataset are different. The index has a hash for each of them, so only the ones that
// changed have to be loaded.

type EntityChanges = z.infer<typeof RevisionDiffSchema>['entities'];
type Change = EntityChanges[number]['changes'][number];
type BookDiff = z.infer<typeof BookDiffSchema>;

/** A first version adds all of them. */
const MAX_CHANGES = 100;
const MAX_FIELDS = 200;

type Indexed = NonNullable<DatasetIndex['entities'][DatasetEntityType]>[number];

const loadIndex = async (
    staging: R2Bucket,
    source: BuildSource | undefined
): Promise<DatasetIndex['entities']> =>
    source?.kind === 'dataset'
        ? (await loadDatasetIndex(staging, source.parsedIndex)).entities
        : {};

/** Lexicon entries have no name, only the ones of their senses. */
function nameOf({ id, name, senses }: EntitySummary): string {
    const [sense] = Array.isArray(senses)
        ? (senses as { lemma?: string }[])
        : [];
    return typeof name === 'string' ? name : (sense?.lemma ?? id);
}

function compare(
    before: readonly Indexed[] = [],
    after: readonly Indexed[] = []
): (Change & { before?: Indexed | undefined; after?: Indexed | undefined })[] {
    const old = new Map(before.map((e) => [e.summary.id, e]));
    const current = new Map(after.map((e) => [e.summary.id, e]));
    return [...new Set([...current.keys(), ...old.keys()])]
        .sort()
        .flatMap((id) => {
            const [a, b] = [old.get(id), current.get(id)];
            const { summary } = b ?? a ?? {};
            return a?.sha256 === b?.sha256 || !summary
                ? []
                : [
                      {
                          id,
                          name: nameOf(summary),
                          change: a && b ? 'changed' : b ? 'added' : 'removed',
                          before: a,
                          after: b,
                      } as const,
                  ];
        });
}

/** Finds out which entities are different. */
export async function diffEntities(
    staging: R2Bucket,
    before: BuildSource | undefined,
    after: BuildSource
): Promise<EntityChanges> {
    const old = await loadIndex(staging, before);
    const current = await loadIndex(staging, after);
    return COLLECTION_NAMES.flatMap((type) => {
        const changes = compare(old[type], current[type]);
        const count = (change: Change['change']) =>
            changes.filter((c) => c.change === change).length;
        return changes.length === 0
            ? []
            : [
                  {
                      type,
                      counts: {
                          added: count('added'),
                          changed: count('changed'),
                          removed: count('removed'),
                      },
                      changes: changes
                          .slice(0, MAX_CHANGES)
                          .map(({ id, name, change }) => ({
                              id,
                              name,
                              change,
                          })),
                  },
              ];
    });
}

/** Finds what is different about the entities of a collection that are there before and after. */
export async function diffEntityFields(
    staging: R2Bucket,
    before: BuildSource | undefined,
    after: BuildSource,
    collection: DatasetEntityType
): Promise<Pick<BookDiff, 'change' | 'fields'>> {
    const old = (await loadIndex(staging, before))[collection];
    const current = (await loadIndex(staging, after))[collection];
    const changes = compare(old, current);
    if (changes.length === 0) {
        return { change: null, fields: [] };
    }
    if (!old || !current) {
        return { change: current ? 'added' : 'removed', fields: [] };
    }
    const loadOld = createLoader(staging, before, collection);
    const loadCurrent = createLoader(staging, after, collection);
    const fields: BookDiff['fields'] = [];
    // The ones of a part come after each other, so that each part is only loaded once or twice.
    for (const { id, before: a, after: b } of changes) {
        if (!a || !b) {
            continue;
        }
        if (fields.length >= MAX_FIELDS) {
            break;
        }
        const x = await loadOld(a);
        const y = await loadCurrent(b);
        for (const key of new Set([...Object.keys(x), ...Object.keys(y)])) {
            const [from, to] = [toText(x[key]), toText(y[key])];
            if (from !== to) {
                const [before, after] =
                    typeof from === 'string' && typeof to === 'string'
                        ? shorten(from, to)
                        : [from, to];
                fields.push({ field: `${id}: ${key}`, before, after });
            }
        }
    }
    return { change: 'changed', fields: fields.slice(0, MAX_FIELDS) };
}

/** Lists can be very long. As texts, they can be shortened. */
const toText = (value: unknown) =>
    typeof value === 'object' && value !== null
        ? JSON.stringify(value)
        : (value ?? null);

/** Loads entities, and remembers the last part that one was in. */
function createLoader(
    staging: R2Bucket,
    source: BuildSource | undefined,
    collection: DatasetEntityType
) {
    let last: { id: string; entities: Map<string, Entity> } | null = null;
    return async ({ part, summary }: Indexed): Promise<Entity> => {
        const id = entityPartId(collection, part);
        if (last?.id !== id) {
            const key = source?.parsedBooks.find((b) => b.bookId === id)?.key;
            if (!key) {
                throw new Error(`There is no ${id}`);
            }
            const entities = await loadEntities(staging, key);
            last = { id, entities: new Map(entities.map((e) => [e.id, e])) };
        }
        const entity = last.entities.get(summary.id);
        if (!entity) {
            throw new Error(`There is no ${summary.id} in ${id}`);
        }
        return entity;
    };
}
