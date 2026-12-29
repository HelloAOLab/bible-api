import { indexOf } from '@helloao/publisher/api-paths.js';
import type {
    ApiAuthorTexts,
    AuthorTextPart,
} from '@helloao/tools/generation/common-types.js';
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

type Text = ApiAuthorTexts['texts'][number];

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
            {canShare && (
                <ShareLink revisionId={revisionId} label="List of texts" />
            )}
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
