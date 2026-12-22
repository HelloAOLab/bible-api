import type { DatasetTranslationBook } from '@helloao/tools/generation/dataset.js';
import type { z } from 'zod';
import type { RevisionDiffSchema } from '../api-schemas.js';
import { PublisherError } from '../errors.js';
import type { RevisionId } from '../ids.js';
import type { TranslationMetadata } from '../imports/metadata.js';
import { loadBooks } from '../imports/parsed-files.js';
import type { ReportBook } from '../imports/report.js';
import { authorizeFor } from '../policy.js';
import type { BuildSource } from '../publishing/build.js';
import { getBuildSource } from '../publishing/publish.js';
import { mapConcurrently } from '../storage/streams.js';
import type { ServiceContext } from './context.js';
import { findRevision, type Revision } from './revisions.js';

export type RevisionDiff = z.infer<typeof RevisionDiffSchema>;
type Counts = RevisionDiff['chapters'];

/** Each book is in memory twice. */
const BOOKS_AT_ONCE = 4;
const MAX_CHANGED_VERSES = 100;

interface Side {
    revision: Revision;
    source: BuildSource;
}

/** Finds out what publishing a revision would change. */
export async function diffRevision(
    ctx: ServiceContext,
    revisionId: RevisionId
): Promise<RevisionDiff> {
    const { revision, resource } = await findRevision(ctx.db, revisionId);
    authorizeFor(ctx.principal, 'resource.read_draft', resource);
    const source = getBuildSource(revision, ctx.sources, ctx.db);
    if (!source) {
        throw new PublisherError({ code: 'not_publishable' });
    }
    const after: Side = { revision, source };
    const before = await getLive(ctx, resource.liveRevisionId);

    const [metadata, books] = await Promise.all([
        diffMetadata(before, after),
        diffBooks(ctx.staging, before, after),
    ]);
    return {
        revisionId,
        comparedWith: before
            ? 'live_revision'
            : resource.status === 'published'
              ? 'unknown'
              : 'nothing',
        liveRevisionId: resource.liveRevisionId,
        metadata,
        books: books.map(({ changedVerses, ...book }) => book),
        chapters: sum(books.map((b) => b.chapters)),
        verses: sum(books.map((b) => b.verses)),
        changedVerses: books
            .flatMap((b) => b.changedVerses)
            .slice(0, MAX_CHANGED_VERSES),
    };
}

async function getLive(
    ctx: ServiceContext,
    revisionId: RevisionId | null
): Promise<Side | null> {
    if (!revisionId) {
        return null;
    }
    const { revision } = await findRevision(ctx.db, revisionId);
    const source = getBuildSource(revision, ctx.sources, ctx.db);
    return source && { revision, source };
}

async function diffMetadata(
    before: Side | null,
    after: Side
): Promise<RevisionDiff['metadata']> {
    const [old, current] = await Promise.all([
        before?.source.readMetadata(),
        after.source.readMetadata(),
    ]);
    const fields = new Set([
        ...Object.keys(old ?? {}),
        ...Object.keys(current),
    ]) as Set<keyof TranslationMetadata>;
    return [...fields].flatMap((field) => {
        const change = {
            field,
            before: old?.[field] ?? null,
            after: current[field] ?? null,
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
        diffs[ids.indexOf(id)] =
            before && a && b
                ? {
                      id,
                      change: 'changed',
                      ...diffContents(
                          await loadBook(staging, before, id),
                          await loadBook(staging, after, id)
                      ),
                  }
                : {
                      id,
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

async function loadBook(
    staging: R2Bucket,
    { source }: Side,
    id: string
): Promise<DatasetTranslationBook> {
    const key = source.parsedBooks.find((b) => b.bookId === id)?.key;
    const book =
        key && (await loadBooks(staging, key)).find((b) => b.id === id);
    if (!book) {
        throw new Error(`There is no parsed ${id} of ${source.revisionId}`);
    }
    return book;
}

/** Compares two versions of a book. Headings and footnotes only count as a change of their chapter. */
export function diffContents(
    before: DatasetTranslationBook,
    after: DatasetTranslationBook
): Pick<BookDiff, 'chapters' | 'verses' | 'changedVerses'> {
    const chapters = compare(chaptersOf(before), chaptersOf(after));
    const verses = compare(versesOf(before), versesOf(after));
    return {
        chapters: chapters.counts,
        verses: verses.counts,
        changedVerses: verses.changes.map((v) => `${after.id} ${v}`),
    };
}

const chaptersOf = (book: DatasetTranslationBook) =>
    new Map(
        book.chapters.map(({ chapter }) => [
            String(chapter.number),
            JSON.stringify(chapter),
        ])
    );

const versesOf = (book: DatasetTranslationBook) =>
    new Map(
        book.chapters.flatMap(({ chapter }) =>
            chapter.content.flatMap((c) =>
                c.type === 'verse'
                    ? [
                          [
                              `${chapter.number}:${c.number}`,
                              JSON.stringify(c.content),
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
