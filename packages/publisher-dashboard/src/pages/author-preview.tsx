import { indexOf } from '@helloao/publisher/api-paths.js';
import type {
    ApiAuthorTexts,
    AuthorTextPart,
} from '@helloao/tools/generation/common-types.js';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Field, FieldLabel } from '@/components/ui/field';
import {
    NativeSelect,
    NativeSelectOption,
} from '@/components/ui/native-select';
import { api } from '../api/client.js';
import { readPreview } from '../api/files.js';
import { Button, Buttons, CopyField } from '../components/action.js';
import {
    ErrorNotice,
    Loaded,
    Notice,
    Section,
    Time,
} from '../components/page.js';
import { Player } from './proposals.js';

type Text = ApiAuthorTexts['texts'][number];

/** Reads a file of the preview. It can't change. */
function usePreviewFile<T>(path: string) {
    return useQuery({
        queryKey: ['preview', path],
        queryFn: async () => (await (await readPreview(path)).json()) as T,
        staleTime: Infinity,
    });
}

/** Shows the texts of an author, because Seed Bible can't. */
export function AuthorPreview({
    revisionId,
    id,
    canShare,
}: {
    revisionId: string;
    id: string;
    /** Whether there can be a link that works without signing in. */
    canShare: boolean;
}) {
    const query = usePreviewFile<ApiAuthorTexts>(
        `/preview/${revisionId}${indexOf('author', id)}`
    );
    return (
        <>
            <Loaded query={query}>
                {({ author, texts }) => (
                    <Section title={author.name}>
                        {author.description && (
                            <p dir="auto" className="whitespace-pre-line">
                                {author.description}
                            </p>
                        )}
                        {texts.length > 0 ? (
                            <Texts texts={texts} />
                        ) : (
                            <Notice>There are no texts.</Notice>
                        )}
                    </Section>
                )}
            </Loaded>
            {canShare && <ShareLink revisionId={revisionId} />}
        </>
    );
}

function Texts({ texts }: { texts: Text[] }) {
    const id = useId();
    const [index, setIndex] = useState(0);
    const text = texts[index];
    return (
        <>
            <Field className="max-w-xl">
                <FieldLabel htmlFor={id}>Text</FieldLabel>
                <NativeSelect
                    id={id}
                    className="w-full"
                    value={String(index)}
                    onChange={(e) => {
                        setIndex(Number(e.target.value));
                    }}
                >
                    {texts.map((t, i) => (
                        <NativeSelectOption key={t.id} value={String(i)}>
                            {t.title}
                        </NativeSelectOption>
                    ))}
                </NativeSelect>
            </Field>
            {text && <TextPreview key={text.id} text={text} />}
        </>
    );
}

/** Browsers only know the short code if a language has one, such as "en" for "eng". */
const toLanguageTag = (code: string) =>
    /^[a-z]{3}$/.test(code) ? new Intl.Locale(code).language : code;

function TextPreview({ text }: { text: Text }) {
    const [path, setPath] = useState(text.firstPartApiLink);
    const query = usePreviewFile<AuthorTextPart>(path);
    return (
        <Loaded query={query}>
            {(part) => (
                <>
                    <article
                        lang={toLanguageTag(text.language)}
                        dir={text.textDirection}
                        className="flex max-w-prose flex-col gap-4"
                    >
                        <h3>
                            {text.title}
                            {text.numberOfParts > 1 && `, part ${part.number}`}
                            {part.title && `: ${part.title}`}
                        </h3>
                        {part.content.map((block, i) => (
                            <p key={i}>
                                {block.content.map((item, j) =>
                                    typeof item === 'string' ? (
                                        <span key={j}>{item}</span>
                                    ) : (
                                        <br key={j} />
                                    )
                                )}
                            </p>
                        ))}
                    </article>
                    {!part.hasText && <p>This part only has audio.</p>}
                    {Object.entries(part.thisPartAudioLinks).map(
                        ([audio, url]) => (
                            <Audio key={url} audio={audio} url={url} />
                        )
                    )}
                    <Buttons>
                        {part.previousPartApiLink && (
                            <Button
                                onClick={() => {
                                    setPath(part.previousPartApiLink ?? path);
                                }}
                            >
                                Previous part
                            </Button>
                        )}
                        {part.nextPartApiLink && (
                            <Button
                                onClick={() => {
                                    setPath(part.nextPartApiLink ?? path);
                                }}
                            >
                                Next part
                            </Button>
                        )}
                    </Buttons>
                </>
            )}
        </Loaded>
    );
}

/** A recording. The ones that were uploaded need a credential, so they're loaded once somebody wants to listen. */
function Audio({ audio, url }: { audio: string; url: string }) {
    const [isWanted, setIsWanted] = useState(false);
    // The publisher can have another address than this page, but it serves both.
    const { pathname } = new URL(url, window.location.origin);
    const isUploaded = pathname.startsWith('/preview/');
    const recording = useQuery({
        queryKey: ['preview recording', pathname],
        queryFn: async () => {
            const blob = await (await readPreview(pathname)).blob();
            return new Blob([blob], { type: 'audio/mpeg' });
        },
        enabled: isWanted,
        staleTime: Infinity,
        gcTime: 0,
    });
    if (!isUploaded) {
        return (
            <p>
                <a href={url} target="_blank" rel="noreferrer">
                    Listen to {audio}
                </a>
            </p>
        );
    }
    if (recording.data) {
        return <Player recording={recording.data} label={audio} />;
    }
    return (
        <>
            <Buttons>
                <Button
                    busy={recording.isFetching}
                    onClick={() => {
                        setIsWanted(true);
                        if (recording.isError) {
                            void recording.refetch();
                        }
                    }}
                >
                    Listen to {audio}
                </Button>
            </Buttons>
            <ErrorNotice error={recording.error} />
        </>
    );
}

function ShareLink({ revisionId }: { revisionId: string }) {
    const query = api.useQuery(
        'post',
        '/v1/revisions/{revisionId}/preview-link',
        { params: { path: { revisionId } } },
        { staleTime: Infinity, gcTime: Infinity }
    );
    return (
        <Loaded query={query}>
            {({ booksUrl, expiresAt }) => (
                <Section title="Try it in an app">
                    <CopyField label="List of texts" value={booksUrl} />
                    <p>
                        It works like the address in the API. Everyone who has
                        this link can read this version until{' '}
                        <Time value={expiresAt} />, without signing in.
                    </p>
                </Section>
            )}
        </Loaded>
    );
}
