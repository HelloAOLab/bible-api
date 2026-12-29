import { diffWords } from '../lib/word-diff.js';
import { capitalize, countEntities, WORDS, type Words } from '../lib/words.js';
import type { Schemas } from '../api/client.js';
import { count } from './page.js';
import { columnsFor, DataTable } from './table.js';

type Diff = Schemas['RevisionDiff'];
type Change = Diff['verses'];

/** Such as "2 added, 1 changed". */
export const describe = (change: Change, one: string) =>
    [
        change.added && `${count(change.added, one)} added`,
        change.changed && `${count(change.changed, one)} changed`,
        change.removed && `${count(change.removed, one)} removed`,
    ]
        .filter(Boolean)
        .join(', ');

/** Such as "2 people added, 1 person changed". */
export const describeEntities = ({ type, counts }: Diff['entities'][number]) =>
    (['added', 'changed', 'removed'] as const)
        .filter((change) => counts[change] > 0)
        .map((change) => `${countEntities(counts[change], type)} ${change}`)
        .join(', ');

export const CHANGES = {
    added: 'New',
    changed: 'Changed',
    removed: 'Removed',
} as const satisfies Record<Diff['books'][number]['change'], string>;

const books = columnsFor<Diff['books'][number]>();
const toBookColumns = ({ book, chapter, verse }: Words) =>
    books.columns([
        books.accessor('name', { header: capitalize(book) }),
        books.accessor((b) => CHANGES[b.change], {
            id: 'change',
            header: 'Change',
        }),
        books.accessor((b) => describe(b.chapters, chapter), {
            id: 'chapters',
            header: capitalize(`${chapter}s`),
        }),
        books.accessor((b) => describe(b.verses, verse), {
            id: 'verses',
            header: capitalize(`${verse}s`),
        }),
    ]);
const BIBLE_COLUMNS = toBookColumns(WORDS.translation);
const TEXT_COLUMNS = toBookColumns(WORDS.author);

/** What changes in each book, or in each text of an author. */
export function BookTable({
    kind,
    books,
}: {
    kind: Schemas['Resource']['kind'];
    books: Diff['books'];
}) {
    return (
        <DataTable
            caption={`${capitalize(WORDS[kind].book)}s that change`}
            columns={kind === 'author' ? TEXT_COLUMNS : BIBLE_COLUMNS}
            data={books}
            empty=""
        />
    );
}

const toText = (value: unknown) =>
    value === undefined || value === null
        ? '–'
        : typeof value === 'string'
          ? value
          : JSON.stringify(value);

const fields = columnsFor<Diff['metadata'][number]>();
const FIELD_COLUMNS = fields.columns([
    fields.accessor('field', { header: 'Field' }),
    fields.accessor((f) => toText(f.before), {
        id: 'before',
        header: 'Before',
    }),
    fields.accessor((f) => toText(f.after), {
        id: 'after',
        header: 'After',
    }),
]);

/** The details of a version or a book that change. */
export function FieldChanges({ fields }: { fields: Diff['metadata'] }) {
    return (
        <DataTable
            caption="Details that change"
            columns={FIELD_COLUMNS}
            data={fields}
            empty=""
        />
    );
}

/** A text, with the words that were removed and added. */
export function TextChange({
    before,
    after,
}: {
    before: string | null;
    after: string | null;
}) {
    return (
        <span className="whitespace-pre-line">
            {diffWords(before ?? '', after ?? '').map(({ type, text }, i) =>
                type === 'same' ? (
                    <span key={i}>{text}</span>
                ) : type === 'removed' ? (
                    <del
                        key={i}
                        className="rounded-xs bg-destructive/10 text-destructive"
                    >
                        <span className="sr-only">[Removed: </span>
                        {text}
                        <span className="sr-only">]</span>
                    </del>
                ) : (
                    <ins
                        key={i}
                        className="rounded-xs bg-success/10 text-success"
                    >
                        <span className="sr-only">[Added: </span>
                        {text}
                        <span className="sr-only">]</span>
                    </ins>
                )
            )}
        </span>
    );
}
