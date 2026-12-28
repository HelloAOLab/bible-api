import type { Schemas } from '../api/client.js';
import { count, formatNumber, Notice, Section } from './page.js';
import { columnsFor, DataTable } from './table.js';

type Report = Schemas['Report'];
type Problem = Report['errors'][number] | Report['warnings'][number];

const helper = columnsFor<Report['books'][number]>();
const COLUMNS = helper.columns([
    helper.accessor('name', { header: 'Book' }),
    helper.accessor('chapters', {
        header: 'Chapters',
        cell: ({ getValue }) => formatNumber(getValue()),
    }),
    helper.accessor('verses', {
        header: 'Verses',
        cell: ({ getValue }) => formatNumber(getValue()),
    }),
    helper.accessor('path', { header: 'File' }),
]);

const readers = columnsFor<NonNullable<Report['audio']>[number]>();
const READER_COLUMNS = readers.columns([
    readers.accessor('reader', { header: 'Reader' }),
    readers.accessor('chapters', {
        header: 'Chapters with audio',
        cell: ({ getValue }) => formatNumber(getValue()),
    }),
    readers.accessor('timings', {
        header: 'Chapters with timings',
        cell: ({ getValue }) => formatNumber(getValue()),
    }),
]);

/** What was found when the files were checked. */
export function ReportView({ report }: { report: Report }) {
    return (
        <Section title="Report">
            <Notice tone={report.errorCount > 0 ? 'bad' : 'good'}>
                {report.errorCount > 0
                    ? `${count(report.errorCount, 'error')} to fix before it can be published.`
                    : `${count(report.books.length, 'book')}, ${count(report.chapterCount, 'chapter')} and ${count(report.verseCount, 'verse')} are ready.`}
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
                        columns={READER_COLUMNS}
                        data={report.audio}
                        empty=""
                    />
                </>
            )}
            {report.books.length > 0 && (
                <>
                    <h3>Books</h3>
                    <DataTable
                        caption="Books"
                        columns={COLUMNS}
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
