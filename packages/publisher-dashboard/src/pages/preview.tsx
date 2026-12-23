import type { ApiTranslationBookChapter } from '@helloao/tools/generation/api.js';
import { Link, useNavigate } from '@tanstack/react-router';
import { Fragment, useId } from 'react';
import { useRevision } from '../api/client.js';
import { usePreviewBooks, usePreviewChapter } from '../api/files.js';
import { Loaded, PageHeading } from '../components/page.js';

type Chapter = ApiTranslationBookChapter['chapter'];
type Content = Chapter['content'][number];
type Inline = Extract<Content, { type: 'verse' }>['content'][number];

/** Shows a revision as apps would, from the files that would be published. */
export function PreviewPage({
    revisionId,
    ...search
}: {
    revisionId: string;
    book?: string | undefined;
    chapter?: number | undefined;
}) {
    const query = useRevision(revisionId);
    return (
        <Loaded query={query}>
            {({ revision: { resourceId, number } }) => (
                <>
                    <PageHeading
                        title={`Preview of ${resourceId}, version ${number}`}
                    >
                        <Link
                            to="/revisions/$revisionId"
                            params={{ revisionId }}
                        >
                            Version {number}
                        </Link>
                    </PageHeading>
                    <Books
                        revisionId={revisionId}
                        resourceId={resourceId}
                        {...search}
                    />
                </>
            )}
        </Loaded>
    );
}

function Books({
    revisionId,
    resourceId,
    ...search
}: {
    revisionId: string;
    resourceId: string;
    book?: string | undefined;
    chapter?: number | undefined;
}) {
    const id = useId();
    const navigate = useNavigate();
    const query = usePreviewBooks(revisionId, resourceId);
    const books = query.data?.books ?? [];
    const book = books.find((b) => b.id === search.book) ?? books[0];
    const chapter = search.chapter ?? book?.firstChapterNumber ?? 1;
    const text = usePreviewChapter(revisionId, resourceId, book?.id, chapter);
    const go = (book: string, chapter?: number) =>
        void navigate({
            to: '/revisions/$revisionId/preview',
            params: { revisionId },
            search: { book, chapter },
        });
    return (
        <Loaded query={query}>
            {({ translation }) =>
                book && (
                    <>
                        <div className="filters">
                            <div className="field">
                                <label htmlFor={`${id}-book`}>Book</label>
                                <select
                                    id={`${id}-book`}
                                    value={book.id}
                                    onChange={(e) => {
                                        go(e.target.value);
                                    }}
                                >
                                    {books.map((b) => (
                                        <option key={b.id} value={b.id}>
                                            {b.name}
                                        </option>
                                    ))}
                                </select>
                            </div>
                            <div className="field">
                                <label htmlFor={`${id}-chapter`}>Chapter</label>
                                <select
                                    id={`${id}-chapter`}
                                    value={chapter}
                                    onChange={(e) => {
                                        go(book.id, Number(e.target.value));
                                    }}
                                >
                                    {chaptersOf(book).map((number) => (
                                        <option key={number}>{number}</option>
                                    ))}
                                </select>
                            </div>
                        </div>
                        <Loaded query={text}>
                            {({ chapter }) => (
                                <article
                                    className="chapter"
                                    lang={toLanguageTag(translation.language)}
                                    dir={translation.textDirection}
                                >
                                    <h2>
                                        {book.name} {chapter.number}
                                    </h2>
                                    <ChapterText chapter={chapter} />
                                </article>
                            )}
                        </Loaded>
                    </>
                )
            }
        </Loaded>
    );
}

/** Browsers know languages by their shorter codes, if they have one: "en" instead of "eng". */
function toLanguageTag(code: string): string | undefined {
    try {
        return Intl.getCanonicalLocales(code)[0];
    } catch {
        return undefined;
    }
}

function chaptersOf({
    firstChapterNumber,
    lastChapterNumber,
}: {
    firstChapterNumber: number | null;
    lastChapterNumber: number | null;
}): number[] {
    const first = firstChapterNumber ?? 1;
    const last = lastChapterNumber ?? first;
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

function ChapterText({ chapter }: { chapter: Chapter }) {
    return (
        <>
            {chapter.content.map((content, i) => (
                <Fragment key={i}>
                    <ContentText content={content} />{' '}
                </Fragment>
            ))}
            {chapter.footnotes.length > 0 && (
                <>
                    <h3>Footnotes</h3>
                    <ul className="footnotes">
                        {chapter.footnotes.map((note) => (
                            <li key={note.noteId}>
                                <sup>{note.noteId + 1}</sup> {note.text}
                            </li>
                        ))}
                    </ul>
                </>
            )}
        </>
    );
}

function ContentText({ content }: { content: Content }) {
    switch (content.type) {
        case 'heading':
            return <h3>{content.content.join(' ')}</h3>;
        case 'line_break':
            return <br />;
        case 'hebrew_subtitle':
            return (
                <p className="subtitle">
                    <InlineText content={content.content} />
                </p>
            );
        case 'verse':
            return (
                <span className="verse">
                    <sup>{content.number}</sup>{' '}
                    <InlineText content={content.content} />
                </span>
            );
    }
}

function InlineText({ content }: { content: readonly Inline[] }) {
    return content.map((part, i) => (
        <Fragment key={i}>
            {i > 0 && !(typeof part === 'object' && 'noteId' in part) && ' '}
            {typeof part === 'string' ? (
                part
            ) : 'noteId' in part ? (
                <sup className="note">{part.noteId + 1}</sup>
            ) : 'lineBreak' in part ? (
                <br />
            ) : 'heading' in part ? (
                <strong className="heading">{part.heading}</strong>
            ) : (
                <span
                    className={[
                        part.poem !== undefined &&
                            `poem poem-${Math.min(part.poem, 4)}`,
                        part.wordsOfJesus && 'jesus',
                    ]
                        .filter(Boolean)
                        .join(' ')}
                >
                    {part.text}
                </span>
            )}
        </Fragment>
    ));
}
