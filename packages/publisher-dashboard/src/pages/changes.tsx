import { cn } from 'cn';
import { Link } from '@tanstack/react-router';
import { useState, type ReactNode } from 'react';
import { api, useRevision, type Schemas } from '../api/client.js';
import {
    CHANGES,
    describe,
    describeEntities,
    FieldChanges,
    TextChange,
} from '../components/diff.js';
import { capitalize, WORDS, type Words } from '../lib/words.js';
import {
    Badge,
    count,
    Loaded,
    Notice,
    PageHeading,
    Section,
    VersionNote,
    type Tone,
} from '../components/page.js';

type Diff = Schemas['RevisionDiff'];
type Book = Diff['books'][number];
type Chapter = Schemas['BookDiff']['chapters'][number];
type Difference = Chapter['differences'][number];
type Change = Book['change'];

export type Against = 'live' | 'previous';

const TONES = {
    added: 'good',
    changed: 'warning',
    removed: 'bad',
} as const satisfies Record<Change, Tone>;

/** With more than this, people first choose what to look at. */
const OPEN_AT_FIRST = 5;

/** Shows everything that is different from the version before, or from the one in the API. */
export function ChangesPage({
    revisionId,
    against,
}: {
    revisionId: string;
    against: Against;
}) {
    const details = useRevision(revisionId);
    const diff = api.useQuery('get', '/v1/revisions/{revisionId}/diff', {
        params: { path: { revisionId }, query: { against } },
    });
    return (
        <Loaded query={details}>
            {({ revision: { kind, resourceId, number, message } }) => (
                <>
                    <PageHeading
                        title={`Changes in ${resourceId}, version ${number}`}
                    >
                        <Link
                            to="/revisions/$revisionId"
                            params={{ revisionId }}
                        >
                            Version {number}
                        </Link>
                    </PageHeading>
                    <VersionNote message={message} />
                    <Loaded query={diff}>
                        {(diff) => (
                            <Changes
                                diff={diff}
                                against={against}
                                words={WORDS[kind]}
                            />
                        )}
                    </Loaded>
                </>
            )}
        </Loaded>
    );
}

function Changes({
    diff,
    against,
    words,
}: {
    diff: Diff;
    against: Against;
    words: Words;
}) {
    const { base, books, metadata, profiles, entities } = diff;
    if (!base) {
        return (
            <Notice>
                {against === 'previous'
                    ? 'There is no earlier version to compare it with.'
                    : 'There is no version in the API to compare it with.'}
            </Notice>
        );
    }
    const chapters = describe(diff.chapters, words.chapter);
    const verses = describe(diff.verses, words.verse);
    /** What isn't in a book. */
    const others = [
        ...(profiles.length > 0 ? [count(profiles.length, 'profile')] : []),
        ...entities.map(describeEntities),
    ];
    return (
        <>
            <p>
                Compared with{' '}
                <Link
                    to="/revisions/$revisionId"
                    params={{ revisionId: base.revisionId }}
                >
                    version {base.number}
                </Link>
                {against === 'live' && ', which is in the API now'}
                {books.length > 0
                    ? `: ${[count(books.length, words.book), chapters, verses, ...others].filter(Boolean).join('; ')}.`
                    : others.length > 0
                      ? `: ${others.join('; ')}.`
                      : metadata.length > 0
                        ? ': only the details are different.'
                        : ': nothing is different.'}
            </p>
            {metadata.length > 0 && (
                <Section title="Details">
                    <FieldChanges fields={metadata} />
                </Section>
            )}
            {books.length > 0 && (
                <Section title={`${capitalize(words.book)}s`}>
                    {books.map((book) => (
                        <BookChanges
                            key={book.id}
                            revisionId={diff.revisionId}
                            against={against}
                            book={book}
                            words={words}
                            isOpen={books.length === 1}
                        />
                    ))}
                </Section>
            )}
            {profiles.length > 0 && (
                <Section title="Profiles">
                    <ul className="flex flex-col gap-1">
                        {profiles.map(({ id, subject, change }) => (
                            <li key={id}>
                                <Badge tone={TONES[change]}>
                                    {CHANGES[change]}
                                </Badge>{' '}
                                {subject}
                            </li>
                        ))}
                    </ul>
                </Section>
            )}
            {entities.map((collection) => (
                <Section
                    key={collection.type}
                    title={capitalize(collection.type)}
                >
                    <EntityChanges
                        revisionId={diff.revisionId}
                        against={against}
                        collection={collection}
                    />
                </Section>
            ))}
        </>
    );
}

/** The people, places and so on of a dataset. */
function EntityChanges({
    revisionId,
    against,
    collection: { type, counts, changes },
}: {
    revisionId: string;
    against: Against;
    collection: Diff['entities'][number];
}) {
    const total = counts.added + counts.changed + counts.removed;
    return (
        <>
            <ul className="flex flex-col gap-1">
                {changes.map(({ id, name, change }) => (
                    <li key={id}>
                        <Badge tone={TONES[change]}>{CHANGES[change]}</Badge>{' '}
                        <span dir="auto">{name}</span>{' '}
                        {name !== id && (
                            <span className="text-muted-foreground">{id}</span>
                        )}
                    </li>
                ))}
            </ul>
            {total > changes.length && (
                <p>Only the first {changes.length} are listed.</p>
            )}
            {counts.changed > 0 && (
                <Fold
                    summary="What is different in them"
                    isOpen={counts.changed <= OPEN_AT_FIRST}
                >
                    {() => (
                        <EntityFields
                            revisionId={revisionId}
                            against={against}
                            type={type}
                        />
                    )}
                </Fold>
            )}
        </>
    );
}

function EntityFields({
    revisionId,
    against,
    type,
}: {
    revisionId: string;
    against: Against;
    type: Diff['entities'][number]['type'];
}) {
    const query = api.useQuery(
        'get',
        '/v1/revisions/{revisionId}/diff/{bookId}',
        {
            params: {
                path: { revisionId, bookId: type },
                query: { against },
            },
        }
    );
    return (
        <Loaded query={query}>
            {({ fields }) => <FieldChanges fields={fields} />}
        </Loaded>
    );
}

/** Something that is only loaded or drawn once people open it. */
function Fold({
    summary,
    isOpen: isOpenAtFirst,
    className,
    children,
}: {
    summary: ReactNode;
    isOpen: boolean;
    className?: string;
    children: () => ReactNode;
}) {
    const [isOpen, setIsOpen] = useState(isOpenAtFirst);
    return (
        <details
            open={isOpen}
            className={className}
            onToggle={(e) => {
                setIsOpen(e.currentTarget.open);
            }}
        >
            <summary className="cursor-pointer py-1 font-medium">
                {summary}
            </summary>
            {isOpen && children()}
        </details>
    );
}

function BookChanges({
    revisionId,
    against,
    book,
    words,
    isOpen,
}: {
    revisionId: string;
    against: Against;
    book: Book;
    words: Words;
    isOpen: boolean;
}) {
    const summary = (
        <>
            <Badge tone={TONES[book.change]}>{CHANGES[book.change]}</Badge>{' '}
            {book.name}{' '}
            <span className="font-normal text-muted-foreground">
                {[
                    describe(book.chapters, words.chapter),
                    describe(book.verses, words.verse),
                ]
                    .filter(Boolean)
                    .join('; ')}
            </span>
        </>
    );
    // All of it is new or gone, so there is nothing to compare.
    return book.change === 'changed' ? (
        <Fold summary={summary} isOpen={isOpen}>
            {() => (
                <Chapters
                    revisionId={revisionId}
                    against={against}
                    book={book}
                    words={words}
                />
            )}
        </Fold>
    ) : (
        <p className="py-1 ps-4 font-medium">{summary}</p>
    );
}

function Chapters({
    revisionId,
    against,
    book,
    words,
}: {
    revisionId: string;
    against: Against;
    book: Book;
    words: Words;
}) {
    const query = api.useQuery(
        'get',
        '/v1/revisions/{revisionId}/diff/{bookId}',
        {
            params: {
                path: { revisionId, bookId: book.id },
                query: { against },
            },
        }
    );
    return (
        <Loaded query={query}>
            {({ fields, chapters }) => (
                <div className="flex flex-col gap-2 border-s ps-4">
                    {fields.length > 0 && <FieldChanges fields={fields} />}
                    {chapters.map((chapter) =>
                        chapter.change === 'changed' ? (
                            <Fold
                                key={chapter.number}
                                summary={
                                    <ChapterSummary
                                        book={book}
                                        chapter={chapter}
                                        words={words}
                                    />
                                }
                                isOpen={chapters.length <= OPEN_AT_FIRST}
                            >
                                {() => (
                                    <ul className="flex flex-col gap-2 py-2 ps-4">
                                        {chapter.differences.map((d, i) => (
                                            <DifferenceView
                                                key={i}
                                                difference={d}
                                                words={words}
                                            />
                                        ))}
                                    </ul>
                                )}
                            </Fold>
                        ) : (
                            <p
                                key={chapter.number}
                                className="py-1 ps-4 font-medium"
                            >
                                <ChapterSummary
                                    book={book}
                                    chapter={chapter}
                                    words={words}
                                />
                            </p>
                        )
                    )}
                </div>
            )}
        </Loaded>
    );
}

const TYPES = {
    introduction: ['Introduction', 'introduction'],
    subtitle: ['Subtitle', 'subtitle'],
    heading: ['Heading', 'heading'],
    verse: ['Verse', 'verse'],
    formatting: ['Formatting', 'formatting change'],
    footnote: ['Footnote', 'footnote'],
    audio: ['Audio', 'audio change'],
    details: ['Details', 'change of the details'],
} as const satisfies Record<Difference['type'], [string, string]>;

/** The API says "verse" for a paragraph too. */
const typeName = (type: Difference['type'], { verse }: Words) =>
    type === 'verse' ? [capitalize(verse), verse] : TYPES[type];

function ChapterSummary({
    book,
    chapter,
    words,
}: {
    book: Book;
    chapter: Chapter;
    words: Words;
}) {
    const counts = (Object.keys(TYPES) as Difference['type'][]).flatMap(
        (type) => {
            const n = chapter.differences.filter((d) => d.type === type).length;
            const [, one = type] = typeName(type, words);
            return n > 0 ? count(n, one) : [];
        }
    );
    return (
        <>
            <Badge tone={TONES[chapter.change]}>
                {CHANGES[chapter.change]}
            </Badge>{' '}
            {book.name}
            {words.chapter === 'part' && ', part'} {chapter.number}{' '}
            <span className="font-normal text-muted-foreground">
                {counts.join(', ')}
            </span>
        </>
    );
}

/** The borders have the colors of the words. */
const BORDERS = {
    added: 'border-success',
    changed: 'border-warning',
    removed: 'border-destructive',
} as const satisfies Record<Change, string>;

function DifferenceView({
    difference: { type, verse, change, before, after },
    words,
}: {
    difference: Difference;
    words: Words;
}) {
    const [name] = typeName(type, words);
    const label =
        verse === null
            ? name
            : type === 'verse'
              ? `${name} ${verse}`
              : type === 'heading' || type === 'subtitle'
                ? `${name} at ${words.verse} ${verse}`
                : `${name} of ${words.verse} ${verse}`;
    return (
        <li className={cn('border-s-2 ps-3', BORDERS[change])}>
            <span className="block text-sm text-muted-foreground">
                {label}, {CHANGES[change].toLowerCase()}
            </span>
            {type === 'formatting' ? (
                <>
                    {after && <span className="block">{after}</span>}
                    <span className="text-sm text-muted-foreground italic">
                        The words are the same, but not the paragraphs, poetry,
                        words of Jesus or places of footnotes.
                    </span>
                </>
            ) : type === 'audio' && before === after ? (
                <>
                    <span className="block">{after}</span>
                    <span className="text-sm text-muted-foreground italic">
                        The recording or its timings are different.
                    </span>
                </>
            ) : (
                <TextChange before={before} after={after} />
            )}
        </li>
    );
}
