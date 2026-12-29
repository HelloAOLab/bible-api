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
import { ErrorNotice, Loaded, Section, Time } from '../components/page.js';
import { Player } from './proposals.js';

// What the previews of authors, commentaries and datasets have in common. Translations are shown in Seed Bible.

/** Reads a file of the preview. It can't change. */
export function usePreviewFile<T>(path: string) {
    return useQuery({
        queryKey: ['preview', path],
        queryFn: async () => (await (await readPreview(path)).json()) as T,
        staleTime: Infinity,
    });
}

/** Browsers only know the short code if a language has one, such as "en" for "eng". */
export const toLanguageTag = (code: string) =>
    /^[a-z]{3}$/.test(code) ? new Intl.Locale(code).language : code;

export function Select({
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

/** A recording. The ones that were uploaded need a credential, so they're loaded once somebody wants to listen. */
export function Audio({ audio, url }: { audio: string; url: string }) {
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

export function ShareLink({
    revisionId,
    label,
}: {
    revisionId: string;
    label: string;
}) {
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
                    <CopyField label={label} value={booksUrl} />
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
