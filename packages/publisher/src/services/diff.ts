import type {
    DatasetAuthorText,
    DatasetCommentaryBook,
    DatasetDatasetBook,
    DatasetTranslationBook,
} from '@helloao/tools/generation/dataset.js';
import { and, desc, eq, isNotNull, lt } from 'drizzle-orm';
import type { z } from 'zod';
import type {
    BookDiffSchema,
    DiffAgainstSchema,
    RevisionDiffSchema,
} from '../api-schemas.js';
import { revisions } from '../db/schema.js';
import { PublisherError } from '../errors.js';
import type { RevisionId } from '../ids.js';
import { isCollection } from '../imports/parse-dataset.js';
import {
    loadBook as loadParsedBook,
    loadParsedText,
    loadProfiles,
} from '../imports/parsed-files.js';
import type { ReportBook } from '../imports/report.js';
import { authorizeFor } from '../policy.js';
import type { BuildSource } from '../publishing/build.js';
import { getBuildSource } from '../publishing/publish.js';
import { mapConcurrently } from '../storage/streams.js';
import {
    describeVerse,
    diffChapters,
    diffCommentaryChapters,
    diffDatasetChapters,
    readersOf,
    shorten,
    toComparable,
    toComparableDataset,
    type ComparableBook,
} from './chapter-diff.js';
import type { ServiceContext } from './context.js';
import { diffEntities, diffEntityFields } from './entity-diff.js';
import { findRevision, type Revision } from './revisions.js';
import { countDifferences, diffParts } from './text-diff.js';

export type RevisionDiff = z.infer<typeof RevisionDiffSchema>;
type BookDetails = z.infer<typeof BookDiffSchema>;
type Counts = RevisionDiff['chapters'];

/** Each book is in memory twice. */
const BOOKS_AT_ONCE = 4;
const MAX_CHANGED_VERSES = 100;

interface Side {
    revision: Revision;
    source: BuildSource;
}

type Against = z.infer<typeof DiffAgainstSchema>;
type ComparedWith = RevisionDiff['comparedWith'];

/** Finds out what publishing a revision would change, or what is different from the version before it. */
export async function diffRevision(
    ctx: ServiceContext,
    revisionId: RevisionId,
    against: Against = 'live'
): Promise<RevisionDiff> {
    const { before, after, comparedWith, resource } = await getSides(
        ctx,
        revisionId,
        against
    );
    const [metadata, books, profiles, entities] = await Promise.all([
        diffMetadata(before, after),
        diffBooks(ctx.staging, before, after),
        diffProfiles(ctx.staging, before, after),
        diffEntities(ctx.staging, before?.source, after.source),
    ]);
    return {
        revisionId,
        comparedWith,
        base: describeBase(before),
        liveRevisionId: resource.liveRevisionId,
        metadata,
        books: books.map(({ changedVerses, ...book }) => book),
        profiles,
        entities,
        chapters: sum(books.map((b) => b.chapters)),
        verses: sum(books.map((b) => b.verses)),
        changedVerses: books
            .flatMap((b) => b.changedVerses)
            .slice(0, MAX_CHANGED_VERSES),
    };
}

/** Finds every difference in one book, with the text before and after. */
export async function diffRevisionBook(
    ctx: ServiceContext,
    revisionId: RevisionId,
    bookId: string,
    against: Against = 'live'
): Promise<BookDetails> {
    const { before, after, comparedWith } = await getSides(
        ctx,
        revisionId,
        against
    );
    if (after.source.kind === 'dataset' && isCollection(bookId)) {
        const { change, fields } = await diffEntityFields(
            ctx.staging,
            before?.source,
            after.source,
            bookId
        );
        return {
            revisionId,
            comparedWith,
            base: describeBase(before),
            bookId,
            change,
            fields: fields.map(shortenField),
            chapters: [],
        };
    }
    const a = booksOf(before).get(bookId);
    const b = booksOf(after).get(bookId);
    if (!a && !b) {
        throw new PublisherError({ code: 'not_found', what: 'book' });
    }
    const result = {
        revisionId,
        comparedWith,
        base: describeBase(before),
        bookId,
        fields: [],
        chapters: [],
    };
    if (!before || !a || !b) {
        return { ...result, change: b ? 'added' : 'removed' };
    }
    if (a.sha256 === b.sha256) {
        return { ...result, change: null };
    }
    if (after.source.kind === 'author') {
        const [old, current] = await Promise.all([
            loadText(ctx.staging, before, bookId),
            loadText(ctx.staging, after, bookId),
        ]);
        return {
            ...result,
            change: 'changed',
            fields: diffFields(fieldsOfText(old), fieldsOfText(current)),
            chapters: diffParts(old, current),
        };
    }
    if (after.source.kind === 'commentary') {
        const [old, current] = await Promise.all([
            loadBook<DatasetCommentaryBook>(ctx.staging, before, bookId),
            loadBook<DatasetCommentaryBook>(ctx.staging, after, bookId),
        ]);
        return {
            ...result,
            change: 'changed',
            fields: diffFields(fieldsOf(old), fieldsOf(current)).map(
                shortenField
            ),
            chapters: diffCommentaryChapters(old, current),
        };
    }
    if (after.source.kind === 'dataset') {
        const [old, current] = await Promise.all([
            loadBook<DatasetDatasetBook>(ctx.staging, before, bookId),
            loadBook<DatasetDatasetBook>(ctx.staging, after, bookId),
        ]);
        return {
            ...result,
            change: 'changed',
            chapters: diffDatasetChapters(old, current),
        };
    }
    const [old, current] = await Promise.all([
        loadBook<DatasetTranslationBook>(ctx.staging, before, bookId),
        loadBook<DatasetTranslationBook>(ctx.staging, after, bookId),
    ]);
    return {
        ...result,
        change: 'changed',
        fields: diffFields(fieldsOf(old), fieldsOf(current)),
        chapters: diffChapters(old, current),
    };
}

/** Its translations belong to others. */
const fieldsOfText = (text: DatasetAuthorText) => ({
    ...text,
    parts: undefined,
    translations: undefined,
});

/** What people can change about a book. The hash says no more than that something is different. */
const fieldsOf = (book: DatasetTranslationBook | DatasetCommentaryBook) => ({
    ...book,
    chapters: undefined,
    sha256: undefined,
});

type FieldChange = RevisionDiff['metadata'][number];

/** Introductions can be very long. */
function shortenField({ field, before, after }: FieldChange): FieldChange {
    if (typeof before !== 'string' || typeof after !== 'string') {
        const cut = (value: unknown) =>
            typeof value === 'string' ? shorten('', value)[1] : value;
        return { field, before: cut(before), after: cut(after) };
    }
    const [a, b] = shorten(before, after);
    return { field, before: a, after: b };
}

const describeBase = (side: Side | null): RevisionDiff['base'] =>
    side && { revisionId: side.revision.id, number: side.revision.number };

async function getSides(
    ctx: ServiceContext,
    revisionId: RevisionId,
    against: Against
) {
    const { revision, resource } = await findRevision(ctx.db, revisionId);
    authorizeFor(ctx.principal, 'resource.read_draft', resource);
    const after = toSide(ctx, revision);
    if (!after) {
        throw new PublisherError({ code: 'not_publishable' });
    }
    const before =
        against === 'previous'
            ? await getPrevious(ctx, revision)
            : await getLive(ctx, resource.liveRevisionId);
    const comparedWith: ComparedWith = before
        ? `${against}_revision`
        : against === 'live' && resource.status === 'published'
          ? 'unknown'
          : 'nothing';
    return { before, after, comparedWith, resource };
}

function toSide(ctx: ServiceContext, revision: Revision): Side | null {
    const source = getBuildSource(revision, ctx.sources, ctx.db);
    return source && { revision, source };
}

async function getLive(
    ctx: ServiceContext,
    revisionId: RevisionId | null
): Promise<Side | null> {
    return revisionId
        ? toSide(ctx, (await findRevision(ctx.db, revisionId)).revision)
        : null;
}

/** Gets the last version before this one that can still be read. Ones with errors, for example, can't. */
async function getPrevious(
    ctx: ServiceContext,
    { kind, resourceId, number }: Revision
): Promise<Side | null> {
    const [previous] = await ctx.db
        .select()
        .from(revisions)
        .where(
            and(
                eq(revisions.kind, kind),
                eq(revisions.resourceId, resourceId),
                lt(revisions.number, number),
                isNotNull(revisions.contentSha256),
                isNotNull(revisions.parsedBooks)
            )
        )
        .orderBy(desc(revisions.number))
        .limit(1);
    return previous ? toSide(ctx, previous) : null;
}

async function diffMetadata(
    before: Side | null,
    after: Side
): Promise<RevisionDiff['metadata']> {
    const [old, current] = await Promise.all([
        before?.source.readMetadata(),
        after.source.readMetadata(),
    ]);
    return diffFields(old ?? {}, current);
}

function diffFields(before: object, after: object): RevisionDiff['metadata'] {
    const old = new Map<string, unknown>(Object.entries(before));
    const current = new Map<string, unknown>(Object.entries(after));
    return [...new Set([...old.keys(), ...current.keys()])].flatMap((field) => {
        const change = {
            field,
            before: old.get(field) ?? null,
            after: current.get(field) ?? null,
        };
        return JSON.stringify(change.before) === JSON.stringify(change.after)
            ? []
            : [change];
    });
}

type BookDiff = RevisionDiff['books'][number] & { changedVerses: string[] };

async function diffBooks(
    staging: R2Bucket,
    before: Side | null,
    after: Side
): Promise<BookDiff[]> {
    const old = booksOf(before);
    const current = booksOf(after);
    const ids = [...new Set([...current.keys(), ...old.keys()])];
    const diffs: (BookDiff | null)[] = ids.map(() => null);
    await mapConcurrently(ids, BOOKS_AT_ONCE, async (id) => {
        const a = old.get(id);
        const b = current.get(id);
        if (a?.sha256 === b?.sha256) {
            return;
        }
        const name = (b ?? a)?.name ?? id;
        diffs[ids.indexOf(id)] =
            before && a && b
                ? {
                      id,
                      name,
                      change: 'changed',
                      ...(after.source.kind === 'author'
                          ? countDifferences(
                                await loadText(staging, before, id),
                                await loadText(staging, after, id)
                            )
                          : diffContents(
                                await loadComparable(staging, before, id),
                                await loadComparable(staging, after, id)
                            )),
                  }
                : {
                      id,
                      name,
                      change: b ? 'added' : 'removed',
                      chapters: count(a?.chapters, b?.chapters),
                      verses: count(a?.verses, b?.verses),
                      changedVerses: [],
                  };
    });
    return diffs.filter((d) => d !== null);
}

const booksOf = (side: Side | null): Map<string, ReportBook> =>
    new Map((side?.revision.report?.books ?? []).map((b) => [b.id, b]));

const count = (removed = 0, added = 0): Counts => ({
    added,
    changed: 0,
    removed,
});

const sum = (all: Counts[]): Counts =>
    all.reduce(
        (a, b) => ({
            added: a.added + b.added,
            changed: a.changed + b.changed,
            removed: a.removed + b.removed,
        }),
        count()
    );

async function loadBook<
    T extends
        DatasetTranslationBook | DatasetCommentaryBook | DatasetDatasetBook,
>(staging: R2Bucket, { source }: Side, id: string): Promise<T> {
    const key = source.parsedBooks.find((b) => b.bookId === id)?.key;
    if (!key) {
        throw new Error(`There is no parsed ${id} of ${source.revisionId}`);
    }
    return await loadParsedBook<T>(staging, key, id);
}

const loadComparable = async (
    staging: R2Bucket,
    side: Side,
    id: string
): Promise<ComparableBook> =>
    side.source.kind === 'commentary'
        ? toComparable(await loadBook<DatasetCommentaryBook>(staging, side, id))
        : side.source.kind === 'dataset'
          ? toComparableDataset(
                await loadBook<DatasetDatasetBook>(staging, side, id)
            )
          : await loadBook<DatasetTranslationBook>(staging, side, id);

/** Finds the profiles of a commentary that are different. */
async function diffProfiles(
    staging: R2Bucket,
    before: Side | null,
    after: Side
): Promise<RevisionDiff['profiles']> {
    const [old, current] = await Promise.all(
        [before, after].map(async (side) => {
            const key =
                side?.source.kind === 'commentary'
                    ? side.source.parsedProfiles
                    : null;
            const profiles = key ? await loadProfiles(staging, key) : [];
            return new Map(profiles.map((p) => [p.id, p]));
        })
    );
    return [...new Set([...(current?.keys() ?? []), ...(old?.keys() ?? [])])]
        .sort()
        .flatMap((id) => {
            const a = old?.get(id);
            const b = current?.get(id);
            const { subject = id } = b ?? a ?? {};
            return JSON.stringify(a) === JSON.stringify(b)
                ? []
                : [
                      {
                          id,
                          subject,
                          change: a && b ? 'changed' : b ? 'added' : 'removed',
                      },
                  ];
        });
}

async function loadText(
    staging: R2Bucket,
    { source }: Side,
    id: string
): Promise<DatasetAuthorText> {
    const key = source.parsedBooks.find((b) => b.bookId === id)?.key;
    if (!key) {
        throw new Error(`There is no parsed ${id} of ${source.revisionId}`);
    }
    return await loadParsedText(staging, key);
}

/** Compares two versions of a book. Headings, footnotes and audio only count as a change of their chapter. */
export function diffContents(
    before: ComparableBook,
    after: ComparableBook
): Pick<BookDiff, 'chapters' | 'verses' | 'changedVerses'> {
    const chapters = compare(chaptersOf(before), chaptersOf(after));
    const changed = new Set(chapters.changes);
    const verses = compare(versesOf(before, changed), versesOf(after, changed));
    return {
        chapters: chapters.counts,
        verses: verses.counts,
        changedVerses: verses.changes.map((v) => `${after.id} ${v}`),
    };
}

const chaptersOf = (book: ComparableBook) =>
    new Map(
        book.chapters.map((c) => [
            String(c.chapter.number),
            JSON.stringify([c.chapter, ...readersOf(c)]),
        ])
    );

const versesOf = (book: ComparableBook, chapters: ReadonlySet<string>) =>
    new Map(
        book.chapters
            .filter(({ chapter }) => chapters.has(String(chapter.number)))
            .flatMap(({ chapter }) =>
                chapter.content.flatMap((c) =>
                    c.type === 'verse'
                        ? [
                              [
                                  `${chapter.number}:${c.number}`,
                                  // Not its JSON, because that has the numbers of the footnotes, which depend on the
                                  // verses before it.
                                  JSON.stringify(describeVerse(c.content)),
                              ] as const,
                          ]
                        : []
                )
            )
    );

function compare(
    before: ReadonlyMap<string, string>,
    after: ReadonlyMap<string, string>
) {
    const counts = count();
    const changes: string[] = [];
    for (const [key, value] of after) {
        if (!before.has(key)) {
            counts.added += 1;
        } else if (before.get(key) !== value) {
            counts.changed += 1;
        } else {
            continue;
        }
        changes.push(key);
    }
    for (const key of before.keys()) {
        if (!after.has(key)) {
            counts.removed += 1;
            changes.push(key);
        }
    }
    return { counts, changes };
}
