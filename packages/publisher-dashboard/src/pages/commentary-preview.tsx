import { folderOf, indexOf } from '@helloao/publisher/api-paths.js';
import type {
    ApiCommentaryBookChapter,
    ApiCommentaryBooks,
    ApiCommentaryProfileContent,
    ApiCommentaryProfiles,
} from '@helloao/tools/generation/api.js';
import { useId, useState } from 'react';
import { Field, FieldLabel } from '@/components/ui/field';
import {
    NativeSelect,
    NativeSelectOption,
} from '@/components/ui/native-select';
import { Button, Buttons } from '../components/action.js';
import { Loaded, Notice, Section } from '../components/page.js';
import {
    Audio,
    ShareLink,
    toLanguageTag,
    usePreviewFile,
} from './preview-parts.js';

type Commentary = ApiCommentaryBooks['commentary'];
type Book = ApiCommentaryBooks['books'][number];

/** Shows the notes and profiles of a commentary, because Seed Bible can't. */
export function CommentaryPreview({
    revisionId,
    id,
    canShare,
}: {
    revisionId: string;
    id: string;
    /** Whether there can be a link that works without signing in. */
    canShare: boolean;
}) {
    const query = usePreviewFile<ApiCommentaryBooks>(
        `/preview/${revisionId}${indexOf('commentary', id)}`
    );
    return (
        <>
            <Loaded query={query}>
                {({ commentary, books }) => (
                    <>
                        <Section title={commentary.name}>
                            <Books commentary={commentary} books={books} />
                        </Section>
                        {commentary.totalNumberOfProfiles > 0 && (
                            <Section title="Profiles">
                                <Profiles
                                    revisionId={revisionId}
                                    commentary={commentary}
                                />
                            </Section>
                        )}
                    </>
                )}
            </Loaded>
            {canShare && (
                <ShareLink revisionId={revisionId} label="List of books" />
            )}
        </>
    );
}

function Select({
    label,
    options,
    value,
    onChange,
}: {
    label: string;
    options: readonly (readonly [value: string, label: string])[];
    value: string;
    onChange: (value: string) => void;
}) {
    const id = useId();
    return (
        <Field className="max-w-xl">
            <FieldLabel htmlFor={id}>{label}</FieldLabel>
            <NativeSelect
                id={id}
                className="w-full"
                value={value}
                onChange={(e) => {
                    onChange(e.target.value);
                }}
            >
                {options.map(([value, label]) => (
                    <NativeSelectOption key={value} value={value}>
                        {label}
                    </NativeSelectOption>
                ))}
            </NativeSelect>
        </Field>
    );
}

const textProps = ({ language, textDirection }: Commentary) => ({
    lang: toLanguageTag(language),
    dir: textDirection,
    className: 'flex max-w-prose flex-col gap-4 whitespace-pre-line',
});

function Books({
    commentary,
    books,
}: {
    commentary: Commentary;
    books: Book[];
}) {
    const [first] = books;
    // Null for the introduction of the book.
    const [place, setPlace] = useState<{ book: string; path: string | null }>({
        book: first?.id ?? '',
        path: first?.firstChapterApiLink ?? null,
    });
    const book = books.find((b) => b.id === place.book);
    if (!book) {
        return <Notice>There are no books.</Notice>;
    }
    return (
        <>
            <Select
                label="Book"
                options={books.map((b) => [b.id, b.name])}
                value={book.id}
                onChange={(id) => {
                    setPlace({
                        book: id,
                        path:
                            books.find((b) => b.id === id)
                                ?.firstChapterApiLink ?? null,
                    });
                }}
            />
            {book.introduction && (
                <details key={book.id} open={place.path === null}>
                    <summary className="cursor-pointer py-1 font-medium">
                        Introduction to the book
                    </summary>
                    <div {...textProps(commentary)}>
                        {book.introductionSummary && (
                            <p>{book.introductionSummary}</p>
                        )}
                        <p>{book.introduction}</p>
                    </div>
                </details>
            )}
            {place.path === null ? (
                <p>There are no notes on the chapters of this book.</p>
            ) : (
                <Chapter
                    path={place.path}
                    onMove={(book, path) => {
                        setPlace({ book, path });
                    }}
                />
            )}
        </>
    );
}

function Chapter({
    path,
    onMove,
}: {
    path: string;
    onMove: (book: string, path: string) => void;
}) {
    const query = usePreviewFile<ApiCommentaryBookChapter>(path);
    return (
        <Loaded query={query}>
            {({ commentary, book, chapter, ...links }) => (
                <>
                    <article {...textProps(commentary)}>
                        <h3>
                            {book.name} {chapter.number}
                        </h3>
                        {chapter.introduction && <p>{chapter.introduction}</p>}
                        {chapter.content.map((verse, i) => (
                            <div key={i}>
                                <h4>
                                    {chapter.number}:{verse.number}
                                </h4>
                                {verse.content.map((text, j) => (
                                    <p key={j}>
                                        {typeof text === 'string' ? text : ''}
                                    </p>
                                ))}
                            </div>
                        ))}
                    </article>
                    {Object.entries(links.thisChapterAudioLinks ?? {}).map(
                        ([reader, url]) => (
                            <Audio key={url} audio={reader} url={url} />
                        )
                    )}
                    <Buttons>
                        {(
                            [
                                [
                                    'Previous chapter',
                                    links.previousChapterReference,
                                    links.previousChapterApiLink,
                                ],
                                [
                                    'Next chapter',
                                    links.nextChapterReference,
                                    links.nextChapterApiLink,
                                ],
                            ] as const
                        ).map(
                            ([label, reference, link]) =>
                                reference &&
                                link && (
                                    <Button
                                        key={label}
                                        onClick={() => {
                                            onMove(reference.book, link);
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

function Profiles({
    revisionId,
    commentary,
}: {
    revisionId: string;
    commentary: Commentary;
}) {
    const query = usePreviewFile<ApiCommentaryProfiles>(
        `/preview/${revisionId}${folderOf('commentary', commentary.id)}profiles.json`
    );
    return (
        <Loaded query={query}>
            {({ profiles }) => (
                <ProfileList commentary={commentary} profiles={profiles} />
            )}
        </Loaded>
    );
}

function ProfileList({
    commentary,
    profiles,
}: {
    commentary: Commentary;
    profiles: ApiCommentaryProfiles['profiles'];
}) {
    const [path, setPath] = useState(profiles[0]?.thisProfileLink ?? '');
    const query = usePreviewFile<ApiCommentaryProfileContent>(path);
    return (
        <>
            <Select
                label="Profile"
                options={profiles.map((p) => [p.thisProfileLink, p.subject])}
                value={path}
                onChange={setPath}
            />
            <Loaded query={query}>
                {({ profile, content }) => (
                    <article {...textProps(commentary)}>
                        <h3>{profile.subject}</h3>
                        {content.map((text, i) => (
                            <p key={i}>{text}</p>
                        ))}
                    </article>
                )}
            </Loaded>
        </>
    );
}
