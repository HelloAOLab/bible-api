import { folderOf, indexOf } from '@helloao/publisher/api-paths.js';
import { bookIdMap } from '@helloao/tools/generation/book-order.js';
import type {
    ApiDataset,
    ApiDatasetBookChapter,
    ApiDatasetBooks,
    ApiDatasetEntityBookChapter,
} from '@helloao/tools/generation/api.js';
import { useId, useState } from 'react';
import { Field, FieldLabel } from '@/components/ui/field';
import { Input } from '@/components/ui/input';
import type { Schemas } from '../api/client.js';
import { Button, Buttons } from '../components/action.js';
import { formatNumber, Loaded, Notice, Section } from '../components/page.js';
import { describeValue } from '../lib/dataset-values.js';
import { capitalize } from '../lib/words.js';
import { Select, ShareLink, usePreviewFile } from './preview-parts.js';

type Entities = NonNullable<Schemas['Report']['entities']>;
type EntityType = Entities[number]['type'];
/** What lists have of each entity. The rest depends on its type. */
type Summary = Record<string, unknown> & { id: string };

/** Datasets have no names for their books. */
const bookName = (id: string) =>
    bookIdMap.get('eng')?.get(id)?.commonName ?? id;

/** Nobody looks through more of them. They can search instead. */
const SHOWN = 50;

/** Shows the chapters and entities of a dataset, because Seed Bible can't. */
export function DatasetPreview({
    revisionId,
    id,
    entities,
    canShare,
}: {
    revisionId: string;
    id: string;
    entities: Entities;
    /** Whether there can be a link that works without signing in. */
    canShare: boolean;
}) {
    const query = usePreviewFile<ApiDatasetBooks>(
        `/preview/${revisionId}${indexOf('dataset', id)}`
    );
    return (
        <>
            <Loaded query={query}>
                {({ dataset, books }) => (
                    <>
                        {books.length > 0 && (
                            <Section title={dataset.name}>
                                <Books books={books} />
                            </Section>
                        )}
                        {entities.map(({ type }) => (
                            <Section key={type} title={capitalize(type)}>
                                <Collection
                                    type={type}
                                    path={`/preview/${revisionId}${folderOf('dataset', id)}${type}.json`}
                                />
                            </Section>
                        ))}
                    </>
                )}
            </Loaded>
            {canShare && (
                <ShareLink revisionId={revisionId} label="List of books" />
            )}
        </>
    );
}

function Books({ books }: { books: ApiDatasetBooks['books'] }) {
    const [first] = books;
    const [place, setPlace] = useState({
        book: first?.id ?? '',
        path: first?.firstChapterApiLink ?? '',
    });
    return (
        <>
            <Select
                label="Book"
                options={books.map((b) => [b.id, bookName(b.id)])}
                value={place.book}
                onChange={(id) => {
                    const book = books.find((b) => b.id === id);
                    setPlace({
                        book: id,
                        path: book?.firstChapterApiLink ?? '',
                    });
                }}
            />
            <Chapter
                path={place.path}
                onMove={(path) => {
                    // The next chapter can be in another book.
                    const book = path.split('/').at(-2) ?? '';
                    setPlace({ book, path });
                }}
            />
        </>
    );
}

function Chapter({
    path,
    onMove,
}: {
    path: string;
    onMove: (path: string) => void;
}) {
    const query = usePreviewFile<
        ApiDatasetBookChapter | ApiDatasetEntityBookChapter
    >(path);
    return (
        <Loaded query={query}>
            {({
                book,
                chapter,
                previousChapterApiLink,
                nextChapterApiLink,
            }) => (
                <>
                    <article className="flex flex-col gap-4">
                        <h3>
                            {bookName(book.id)} {chapter.number}
                        </h3>
                        {'content' in chapter
                            ? chapter.content.map(
                                  ({ verse, ...content }, i) => (
                                      <Values
                                          key={i}
                                          title={`${chapter.number}:${verse}`}
                                          values={content}
                                      />
                                  )
                              )
                            : [
                                  ...chapter.people,
                                  ...chapter.places,
                                  ...chapter.events,
                              ].map(({ name, verses }, i) => (
                                  <Values
                                      key={i}
                                      title={name}
                                      values={{ verses }}
                                  />
                              ))}
                    </article>
                    <Buttons>
                        {(
                            [
                                ['Previous chapter', previousChapterApiLink],
                                ['Next chapter', nextChapterApiLink],
                            ] as const
                        ).map(
                            ([label, link]) =>
                                link && (
                                    <Button
                                        key={label}
                                        onClick={() => {
                                            onMove(link);
                                        }}
                                    >
                                        {label}
                                    </Button>
                                )
                        )}
                    </Buttons>
                </>
            )}
        </Loaded>
    );
}

function Values({ title, values }: { title: string; values: object }) {
    return (
        <div>
            <h4 dir="auto">{title}</h4>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
                {Object.entries(values).map(
                    ([name, value]) =>
                        // The API has them for apps.
                        !/ApiLink$/i.test(name) &&
                        value !== null && (
                            <div key={name} className="contents">
                                <dt className="text-muted-foreground">
                                    {name}
                                </dt>
                                <dd
                                    dir="auto"
                                    className="min-w-0 break-words whitespace-pre-line"
                                >
                                    {describeValue(value)}
                                </dd>
                            </div>
                        )
                )}
            </dl>
        </div>
    );
}

/** Entries of a lexicon have no name, only the words of their senses. */
function nameOf({ id, name, senses }: Summary): string {
    const [sense] = Array.isArray(senses)
        ? (senses as { lemma?: string }[])
        : [];
    return typeof name === 'string' ? name : (sense?.lemma ?? id);
}

function Collection({ type, path }: { type: EntityType; path: string }) {
    const query = usePreviewFile<Record<string, unknown>>(path);
    return (
        <Loaded query={query}>
            {({ dataset, ...lists }) => (
                <EntityList
                    type={type}
                    entities={
                        (Object.values(lists).find((v) => Array.isArray(v)) ??
                            []) as Summary[]
                    }
                />
            )}
        </Loaded>
    );
}

function EntityList({
    type,
    entities,
}: {
    type: EntityType;
    entities: Summary[];
}) {
    const id = useId();
    const [search, setSearch] = useState('');
    const [path, setPath] = useState<string | null>(null);
    const wanted = search.trim().toLowerCase();
    const found = entities.filter((e) =>
        `${e.id} ${nameOf(e)}`.toLowerCase().includes(wanted)
    );
    return (
        <>
            <Field className="max-w-xl">
                <FieldLabel htmlFor={id}>Search the {type}</FieldLabel>
                <Input
                    id={id}
                    type="search"
                    dir="auto"
                    value={search}
                    onChange={(e) => {
                        setSearch(e.target.value);
                    }}
                />
            </Field>
            {found.length === 0 && <Notice>Nothing was found.</Notice>}
            <ul className="flex flex-wrap gap-2">
                {found.slice(0, SHOWN).map((entity) => {
                    const link = linkOf(entity);
                    return (
                        <li key={entity.id}>
                            <Button
                                aria-pressed={link === path}
                                onClick={() => {
                                    setPath(link === path ? null : link);
                                }}
                            >
                                {nameOf(entity)}
                            </Button>
                        </li>
                    );
                })}
            </ul>
            {found.length > SHOWN && (
                <p>
                    These are the first {SHOWN} of {formatNumber(found.length)}.
                </p>
            )}
            {path && <Entity path={path} />}
        </>
    );
}

/** The address of its file. Its name depends on the type. */
const linkOf = (entity: Summary) =>
    Object.entries(entity).find(
        (e): e is [string, string] =>
            /ApiLink$/i.test(e[0]) && typeof e[1] === 'string'
    )?.[1] ?? null;

function Entity({ path }: { path: string }) {
    const query = usePreviewFile<{ dataset: ApiDataset }>(path);
    return (
        <Loaded query={query}>
            {({ dataset, ...rest }) => {
                const [entity] = Object.values<Summary>(rest);
                return (
                    entity && (
                        <article>
                            <Values title={nameOf(entity)} values={entity} />
                        </article>
                    )
                );
            }}
        </Loaded>
    );
}
