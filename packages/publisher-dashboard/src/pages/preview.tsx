import { isRestricted } from '@helloao/publisher/targets.js';
import { Link } from '@tanstack/react-router';
import { api, useRevision, type Schemas } from '../api/client.js';
import { CopyField } from '../components/action.js';
import { AuthorPreview } from './author-preview.js';
import { CommentaryPreview } from './commentary-preview.js';
import { DatasetPreview } from './dataset-preview.js';
import { Loaded, Notice, PageHeading, Time } from '../components/page.js';

/** Shows a revision with the files that would be published. Translations are shown in Seed Bible. */
export function PreviewPage({ revisionId }: { revisionId: string }) {
    const query = useRevision(revisionId);
    return (
        <Loaded query={query}>
            {({ revision: { kind, resourceId, number, report } }) => (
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
                    <Preview
                        revisionId={revisionId}
                        kind={kind}
                        id={resourceId}
                        entities={report?.entities ?? []}
                    />
                </>
            )}
        </Loaded>
    );
}

function Preview({
    revisionId,
    kind,
    id,
    entities,
}: Pick<Schemas['Resource'], 'kind' | 'id'> & {
    revisionId: string;
    entities: NonNullable<Schemas['Report']['entities']>;
}) {
    const query = api.useQuery('get', '/v1/resources/{kind}/{id}', {
        params: { path: { kind, id } },
    });
    return (
        <Loaded query={query}>
            {(resource) =>
                kind === 'author' ? (
                    <AuthorPreview
                        revisionId={revisionId}
                        id={id}
                        canShare={!isRestricted(resource)}
                    />
                ) : kind === 'commentary' ? (
                    <CommentaryPreview
                        revisionId={revisionId}
                        id={id}
                        canShare={!isRestricted(resource)}
                    />
                ) : kind === 'dataset' ? (
                    <DatasetPreview
                        revisionId={revisionId}
                        id={id}
                        entities={entities}
                        canShare={!isRestricted(resource)}
                    />
                ) : isRestricted(resource) ? (
                    <Notice>
                        <p>
                            Seed Bible needs a link that everyone can open. That
                            isn’t possible for {id}, because it isn’t approved
                            for the Free Use Bible API.{' '}
                            <Link
                                to="/revisions/$revisionId/changes"
                                params={{ revisionId }}
                            >
                                See the changes instead
                            </Link>
                        </p>
                    </Notice>
                ) : (
                    <SeedBible revisionId={revisionId} />
                )
            }
        </Loaded>
    );
}

function SeedBible({ revisionId }: { revisionId: string }) {
    // Seed Bible can't sign in here, so it needs a link that works without that.
    const query = api.useQuery(
        'post',
        '/v1/revisions/{revisionId}/preview-link',
        { params: { path: { revisionId } } },
        // Another link would start the reader again.
        { staleTime: Infinity, gcTime: Infinity }
    );
    return (
        <Loaded query={query}>
            {({ seedBibleUrl, expiresAt }) =>
                // Only translations have one.
                seedBibleUrl && (
                    <>
                        <iframe
                            title="The preview in Seed Bible"
                            className="h-[75vh] min-h-96 w-full rounded-lg border"
                            src={embedded(seedBibleUrl)}
                            allow="fullscreen; clipboard-write"
                        />
                        <p>
                            <a
                                href={seedBibleUrl}
                                target="_blank"
                                rel="noreferrer"
                            >
                                Open in Seed Bible
                            </a>
                        </p>
                        <CopyField
                            label="Link for others who check it"
                            value={seedBibleUrl}
                        />
                        <p>
                            Everyone who has this link can read this version
                            until <Time value={expiresAt} />, without signing
                            in.
                        </p>
                    </>
                )
            }
        </Loaded>
    );
}

/** The layout of Seed Bible that is made for other websites. */
function embedded(seedBibleUrl: string): string {
    const url = new URL(seedBibleUrl);
    url.searchParams.set('embed', 'minimal');
    url.searchParams.set('app.themeId', 'system');
    return url.href;
}
