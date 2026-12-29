import type { Schemas } from '../api/client.js';
import { capitalize, countEntities, WORDS, type Words } from '../lib/words.js';
import { count, formatNumber, Notice, Section } from './page.js';
import { columnsFor, DataTable } from './table.js';

type Report = Schemas['Report'];
type Problem = Report['errors'][number] | Report['warnings'][number];

const helper = columnsFor<Report['books'][number]>();
const toColumns = ({ book, chapter, verse }: Words) =>
    helper.columns([
        helper.accessor('name', { header: capitalize(book) }),
        helper.accessor('chapters', {
            header: capitalize(`${chapter}s`),
            cell: ({ getValue }) => formatNumber(getValue()),
        }),
        helper.accessor('verses', {
            header: capitalize(`${verse}s`),
            cell: ({ getValue }) => formatNumber(getValue()),
        }),
        helper.accessor('path', { header: 'File' }),
    ]);
const BIBLE_COLUMNS = toColumns(WORDS.translation);
const TEXT_COLUMNS = toColumns(WORDS.author);

const readers = columnsFor<NonNullable<Report['audio']>[number]>();
const toReaderColumns = ({ chapter }: Words) =>
    readers.columns([
        readers.accessor('reader', {
            header: chapter === 'part' ? 'Audio' : 'Reader',
        }),
        readers.accessor('chapters', {
            header: capitalize(`${chapter}s with audio`),
            cell: ({ getValue }) => formatNumber(getValue()),
        }),
        readers.accessor('timings', {
            header: capitalize(`${chapter}s with timings`),
            cell: ({ getValue }) => formatNumber(getValue()),
        }),
    ]);
const BIBLE_READER_COLUMNS = toReaderColumns(WORDS.translation);
const TEXT_READER_COLUMNS = toReaderColumns(WORDS.author);

/** Datasets have only some of these, such as "2 people, 1 place". */
const describeDataset = ({ books, chapterCount, entities = [] }: Report) =>
    [
        ...(books.length > 0
            ? [count(books.length, 'book'), count(chapterCount, 'chapter')]
            : []),
        ...entities.map(({ type, count: n }) => countEntities(n, type)),
    ].join(', ');

/** What was found when the files were checked. */
export function ReportView({
    report,
    kind,
}: {
    report: Report;
    kind: Schemas['Resource']['kind'];
}) {
    const words = WORDS[kind];
    const isAuthor = kind === 'author';
    return (
        <Section title="Report">
            <Notice tone={report.errorCount > 0 ? 'bad' : 'good'}>
                {report.errorCount > 0
                    ? `${count(report.errorCount, 'error')} to fix before it can be published.`
                    : kind === 'dataset'
                      ? `${describeDataset(report)} are ready.`
                      : `${count(report.books.length, words.book)}, ${count(report.chapterCount, words.chapter)} and ${count(report.verseCount, words.verse)}${report.profileCount ? `, and ${count(report.profileCount, 'profile')},` : ''} are ready.`}
            </Notice>
            <Problems
                title="Errors"
                problems={report.errors}
                total={report.errorCount}
            />
            <Problems
                title="Warnings"
                hint="It can be published with these, but check if they are right."
                problems={report.warnings}
                total={report.warningCount}
            />
            {report.audio && report.audio.length > 0 && (
                <>
                    <h3>Audio</h3>
                    <DataTable
                        caption="Audio"
                        columns={
                            isAuthor
                                ? TEXT_READER_COLUMNS
                                : BIBLE_READER_COLUMNS
                        }
                        data={report.audio}
                        empty=""
                    />
                </>
            )}
            {report.books.length > 0 && (
                <>
                    <h3>{capitalize(words.book)}s</h3>
                    <DataTable
                        caption={`${capitalize(words.book)}s`}
                        columns={isAuthor ? TEXT_COLUMNS : BIBLE_COLUMNS}
                        data={report.books}
                        empty=""
                    />
                </>
            )}
        </Section>
    );
}

function Problems({
    title,
    hint,
    problems,
    total,
}: {
    title: string;
    hint?: string;
    problems: Problem[];
    total: number;
}) {
    return (
        total > 0 && (
            <>
                <h3>
                    {title} ({formatNumber(total)})
                </h3>
                {hint && <p>{hint}</p>}
                <ul className="flex list-disc flex-col gap-2 pl-5">
                    {problems.map((problem, i) => (
                        <li key={i}>
                            {problem.message}
                            <Where {...problem} />
                        </li>
                    ))}
                </ul>
                {total > problems.length && (
                    <p>Only the first {problems.length} are listed.</p>
                )}
            </>
        )
    );
}

function Where({ path, line, column, book, chapter }: Problem) {
    const place = [
        path,
        line !== undefined &&
            `line ${line}${column === undefined ? '' : `, column ${column}`}`,
        book && `${book}${chapter === undefined ? '' : ` ${chapter}`}`,
    ].filter(Boolean);
    return (
        place.length > 0 && (
            <small className="block text-xs text-muted-foreground">
                {place.join(' · ')}
            </small>
        )
    );
}
