import { describeTargets } from '@helloao/publisher/targets.js';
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
    VersionNote,
} from '../components/page.js';
import { capitalize, countEntities, WORDS, type Words } from '../lib/words.js';
import {
    BookTable,
    describe,
    describeEntities,
    FieldChanges,
} from '../components/diff.js';
import {
    needsPublish,
    publishability,
    useResourceTargets,
} from './resource.js';

type Diff = Schemas['RevisionDiff'];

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
    const targets = useResourceTargets({ kind, id });
    // It can still be missing in one of the APIs, if that failed. Then it can be published again.
    const isLive =
        resource.data?.liveRevisionId === revisionId &&
        !targets.data?.targets.some((t) => needsPublish(t, revisionId));
    // Publishing changes this, but the page is still about the same thing afterwards. Until then it follows the revision,
    // because the first one can be an old copy from the cache.
    const [startedAs, setStartedAs] =
        useState<ReturnType<typeof publishability>>(null);
    const isEarlier =
        (startedAs ?? publishability(revision)) === 'earlier' &&
        !(resource.data?.liveRevisionId === revisionId && !publish.data);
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
            <VersionNote message={revision.message} />
            {jobId ? (
                <JobProgress jobId={jobId}>
                    Version {number} is in the API now. It can take a few
                    minutes until everyone gets it.
                </JobProgress>
            ) : isWaiting ? (
                <Notice>
                    An admin has to approve {id} first. This version is
                    published as soon as they do.
                </Notice>
            ) : isLive ? (
                <Notice tone="good">This version is in the API now.</Notice>
            ) : publishability(revision) ? (
                <>
                    <Changes revisionId={revisionId} kind={kind} />
                    <ConfirmButton
                        look="main"
                        label={label}
                        title={`${title}?`}
                        action={publish}
                        onConfirm={(close) => {
                            setStartedAs(isEarlier ? 'earlier' : 'new');
                            publish.mutate(
                                { params: { path: { revisionId } } },
                                { onSuccess: close }
                            );
                        }}
                    >
                        {resource.data && (
                            <p>
                                It is published to{' '}
                                {describeTargets(resource.data.targets)}.
                            </p>
                        )}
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
            <ErrorNotice error={resource.error ?? targets.error} />
        </>
    );
}

function Changes({
    revisionId,
    kind,
}: Pick<Schemas['Revision'], 'kind'> & { revisionId: string }) {
    const words = WORDS[kind];
    const query = api.useQuery('get', '/v1/revisions/{revisionId}/diff', {
        params: { path: { revisionId } },
    });
    return (
        <Loaded query={query}>
            {(diff) => (
                <Section title="What changes">
                    <p>{summarize(diff, words)}</p>
                    {diff.comparedWith === 'live_revision' && (
                        <>
                            {diff.metadata.length > 0 && (
                                <>
                                    <h3>Details</h3>
                                    <FieldChanges fields={diff.metadata} />
                                </>
                            )}
                            {diff.books.length > 0 && (
                                <>
                                    <h3>{capitalize(words.book)}s</h3>
                                    <BookTable kind={kind} books={diff.books} />
                                </>
                            )}
                            {diff.changedVerses.length > 0 && (
                                <details>
                                    <summary className="font-medium">
                                        {diff.changedVerses.length <
                                        diff.verses.changed
                                            ? `The first ${words.verse}s that change`
                                            : `The ${words.verse}s that change`}
                                    </summary>
                                    <p className="mt-2">
                                        {diff.changedVerses.join(', ')}
                                    </p>
                                </details>
                            )}
                            {diff.books.length > 0 && (
                                <p>
                                    <Link
                                        to="/revisions/$revisionId/changes"
                                        params={{ revisionId }}
                                        search={{ against: 'live' }}
                                    >
                                        See every change
                                    </Link>
                                </p>
                            )}
                        </>
                    )}
                </Section>
            )}
        </Loaded>
    );
}

function summarize(
    { comparedWith, books, verses, metadata, profiles, entities }: Diff,
    { book, verse }: Words
): string {
    switch (comparedWith) {
        case 'nothing':
            return `It isn’t in the API yet. ${[
                (verses.added > 0 || entities.length === 0) &&
                    count(verses.added, verse),
                ...entities.map((e) => countEntities(e.counts.added, e.type)),
            ]
                .filter(Boolean)
                .join(', ')} are added.`;
        case 'unknown':
            return 'AO Lab’s tools published what is in the API now, so it can’t be compared. All of it is replaced.';
        case 'previous_revision':
        case 'live_revision': {
            // Not all changes are in verses, such as the ones of audio, headings and introductions.
            const text = [
                describe(verses, verse) ||
                    (books.length > 0 &&
                        `${count(books.length, book)} changed`),
                profiles.length > 0 &&
                    `${count(profiles.length, 'profile')} changed`,
                ...entities.map(describeEntities),
            ]
                .filter(Boolean)
                .join(', ');
            return text
                ? `Compared to what is in the API now: ${text}.`
                : metadata.length > 0
                  ? 'The text stays the same. Only the details change.'
                  : 'Nothing. It’s the same as what is in the API now.';
        }
    }
}
