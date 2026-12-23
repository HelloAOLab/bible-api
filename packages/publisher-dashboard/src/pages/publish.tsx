import { Link } from '@tanstack/react-router';
import { useState } from 'react';
import { api, isActive, useRevision, type Schemas } from '../api/client.js';
import { ConfirmButton } from '../components/action.js';
import { JobProgress } from '../components/job.js';
import {
    count,
    ErrorNotice,
    Loaded,
    Notice,
    PageHeading,
    Section,
} from '../components/page.js';
import { columnsFor, DataTable } from '../components/table.js';
import { publishability } from './resource.js';

type Diff = Schemas['RevisionDiff'];
type Change = Diff['verses'];

/** Shows what publishing a revision changes, and then does it. Going back to an earlier version is the same. */
export function PublishPage({ revisionId }: { revisionId: string }) {
    const details = useRevision(revisionId);
    return (
        <Loaded query={details}>
            {({ revision, job }) => (
                <Publish
                    revision={revision}
                    activeJobId={
                        job?.type === 'publish' && isActive(job) ? job.id : null
                    }
                />
            )}
        </Loaded>
    );
}

function Publish({
    revision,
    activeJobId,
}: {
    revision: Schemas['Revision'];
    /** If it was started before, or somewhere else. */
    activeJobId: string | null;
}) {
    const { id: revisionId, kind, resourceId: id, number } = revision;
    const publish = api.useMutation(
        'post',
        '/v1/revisions/{revisionId}/publish'
    );
    const resource = api.useQuery('get', '/v1/resources/{kind}/{id}', {
        params: { path: { kind, id } },
    });
    const approvals = api.useQuery('get', '/v1/approvals');
    const isWaiting = approvals.data?.approvals.some(
        (a) => a.revisionId === revisionId
    );
    const jobId = publish.data?.job?.id ?? activeJobId;
    const isLive = resource.data?.liveRevisionId === revisionId;
    // Publishing changes this, but the page is still about the same thing afterwards. Until then it follows the revision,
    // because the first one can be an old copy from the cache.
    const [startedAs, setStartedAs] =
        useState<ReturnType<typeof publishability>>(null);
    const isEarlier =
        (startedAs ?? publishability(revision)) === 'earlier' &&
        !(isLive && !publish.data);
    const title = isEarlier
        ? `Go back to version ${number} of ${id}`
        : `Publish version ${number} of ${id}`;
    const label = isEarlier ? 'Go back to this version' : 'Publish';
    return (
        <>
            <PageHeading title={title}>
                <Link to="/resources/$kind/$id" params={{ kind, id }}>
                    {id}
                </Link>
            </PageHeading>
            {jobId ? (
                <JobProgress jobId={jobId}>
                    Version {number} is in the API now. It can take a few
                    minutes until everyone gets it.
                </JobProgress>
            ) : isWaiting ? (
                <Notice>
                    An admin has to approve it first, because it’s the first
                    time that {id} is published. It is published as soon as they
                    do.
                </Notice>
            ) : isLive ? (
                <Notice tone="good">This version is in the API now.</Notice>
            ) : publishability(revision) ? (
                <>
                    <Changes revisionId={revisionId} />
                    <ConfirmButton
                        look="main"
                        label={label}
                        title={`${title}?`}
                        action={publish}
                        onConfirm={(close) => {
                            setStartedAs(publishability(revision));
                            publish.mutate(
                                { params: { path: { revisionId } } },
                                { onSuccess: close }
                            );
                        }}
                    >
                        <p>
                            Every app that uses {id} gets this version. You can
                            go back to an earlier version at any time.
                        </p>
                    </ConfirmButton>
                </>
            ) : (
                <Notice tone="warning">
                    <p>
                        This version can’t be published.{' '}
                        <Link
                            to="/revisions/$revisionId"
                            params={{ revisionId }}
                        >
                            See why
                        </Link>
                    </p>
                </Notice>
            )}
            <ErrorNotice error={resource.error} />
        </>
    );
}

const describe = (change: Change, one: string) =>
    [
        change.added && `${count(change.added, one)} added`,
        change.changed && `${count(change.changed, one)} changed`,
        change.removed && `${count(change.removed, one)} removed`,
    ]
        .filter(Boolean)
        .join(', ');

const BOOK_CHANGES = {
    added: 'New',
    changed: 'Changed',
    removed: 'Removed',
} as const satisfies Record<Diff['books'][number]['change'], string>;

const books = columnsFor<Diff['books'][number]>();
const BOOK_COLUMNS = books.columns([
    books.accessor('id', { header: 'Book' }),
    books.accessor((b) => BOOK_CHANGES[b.change], {
        id: 'change',
        header: 'Change',
    }),
    books.accessor((b) => describe(b.chapters, 'chapter'), {
        id: 'chapters',
        header: 'Chapters',
    }),
    books.accessor((b) => describe(b.verses, 'verse'), {
        id: 'verses',
        header: 'Verses',
    }),
]);

const toText = (value: unknown) =>
    value === undefined || value === null
        ? '–'
        : typeof value === 'string'
          ? value
          : JSON.stringify(value);

const fields = columnsFor<Diff['metadata'][number]>();
const FIELD_COLUMNS = fields.columns([
    fields.accessor('field', { header: 'Field' }),
    fields.accessor((f) => toText(f.before), { id: 'before', header: 'Now' }),
    fields.accessor((f) => toText(f.after), {
        id: 'after',
        header: 'Afterwards',
    }),
]);

function Changes({ revisionId }: { revisionId: string }) {
    const query = api.useQuery('get', '/v1/revisions/{revisionId}/diff', {
        params: { path: { revisionId } },
    });
    return (
        <Loaded query={query}>
            {(diff) => (
                <Section title="What changes">
                    <p>{summarize(diff)}</p>
                    {diff.comparedWith === 'live_revision' && (
                        <>
                            {diff.metadata.length > 0 && (
                                <>
                                    <h3>Details</h3>
                                    <DataTable
                                        caption="Details that change"
                                        columns={FIELD_COLUMNS}
                                        data={diff.metadata}
                                        empty=""
                                    />
                                </>
                            )}
                            {diff.books.length > 0 && (
                                <>
                                    <h3>Books</h3>
                                    <DataTable
                                        caption="Books that change"
                                        columns={BOOK_COLUMNS}
                                        data={diff.books}
                                        empty=""
                                    />
                                </>
                            )}
                            {diff.changedVerses.length > 0 && (
                                <details>
                                    <summary className="font-medium">
                                        {diff.changedVerses.length <
                                        diff.verses.changed
                                            ? 'The first verses that change'
                                            : 'The verses that change'}
                                    </summary>
                                    <p className="mt-2">
                                        {diff.changedVerses.join(', ')}
                                    </p>
                                </details>
                            )}
                        </>
                    )}
                </Section>
            )}
        </Loaded>
    );
}

function summarize({ comparedWith, verses, metadata }: Diff): string {
    switch (comparedWith) {
        case 'nothing':
            return `It isn’t in the API yet. ${count(verses.added, 'verse')} are added.`;
        case 'unknown':
            return 'AO Lab’s tools published what is in the API now, so it can’t be compared. All of it is replaced.';
        case 'live_revision': {
            const text = describe(verses, 'verse');
            return text
                ? `Compared to what is in the API now: ${text}.`
                : metadata.length > 0
                  ? 'The text stays the same. Only the details change.'
                  : 'Nothing. It’s the same as what is in the API now.';
        }
    }
}
