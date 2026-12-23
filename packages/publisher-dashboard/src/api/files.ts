import type {
    ApiTranslationBookChapter,
    ApiTranslationBooks,
} from '@helloao/tools/generation/api.js';
import { LIMITS } from '@helloao/publisher/limits.js';
import { useQuery } from '@tanstack/react-query';
import { getAccessToken } from '../auth/session.js';
import { client } from './client.js';
import { errorCode, RequestError, unwrap } from './errors.js';

// Requests that aren't JSON, or aren't in the OpenAPI document.

const UPLOADS_AT_ONCE = 6;

export interface NewFile {
    path: string;
    content: Blob;
}

/** Uploads files to an open revision, straight to R2 if that is set up. */
export async function uploadFiles(
    revisionId: string,
    files: readonly NewFile[],
    onProgress: (sentBytes: number) => void
): Promise<void> {
    const sent = files.map(() => 0);
    const progress = (index: number, bytes: number) => {
        sent[index] = bytes;
        onProgress(sent.reduce((a, b) => a + b, 0));
    };
    const urls = await getUploadUrls(revisionId, files);
    const waiting = [...files.entries()];
    const work = async () => {
        for (let next = waiting.shift(); next; next = waiting.shift()) {
            const [index, { path, content }] = next;
            const url = urls?.get(path);
            if (url) {
                await putToBucket(url, content, (bytes) => {
                    progress(index, bytes);
                });
            } else {
                await putThroughApi(revisionId, { path, content });
            }
            progress(index, content.size);
        }
    };
    await Promise.all(Array.from({ length: UPLOADS_AT_ONCE }, work));
}

/** Gets where to upload each file to, or null if they have to go through the API. */
async function getUploadUrls(
    revisionId: string,
    files: readonly NewFile[]
): Promise<Map<string, string> | null> {
    // There can be more files than fit in one request.
    const urls = new Map<string, string>();
    for (let i = 0; i < files.length; i += 500) {
        const result = await client.POST(
            '/v1/revisions/{revisionId}/upload-urls',
            {
                params: { path: { revisionId } },
                body: {
                    files: files.slice(i, i + 500).map((f) => ({
                        path: f.path,
                        size: f.content.size,
                    })),
                },
            }
        );
        if (errorCode(result.error) === 'uploads_unavailable') {
            return null;
        }
        unwrap(result).uploads.forEach(({ path, url }) => urls.set(path, url));
    }
    return urls;
}

/** Only XMLHttpRequest says how much of an upload was sent. */
function putToBucket(
    url: string,
    content: Blob,
    onProgress: (sentBytes: number) => void
): Promise<void> {
    return new Promise((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open('PUT', url);
        request.upload.onprogress = (event) => {
            onProgress(event.loaded);
        };
        request.onload = () => {
            if (request.status >= 200 && request.status < 300) {
                resolve();
            } else {
                reject(
                    new Error(
                        `A file could not be uploaded (error ${request.status}). Try again.`
                    )
                );
            }
        };
        request.onerror = () => {
            reject(
                new Error(
                    'The upload was interrupted. Check your connection, and try again.'
                )
            );
        };
        // Without a type, because the browser would send it as a header.
        request.send(new Blob([content]));
    });
}

async function putThroughApi(revisionId: string, { path, content }: NewFile) {
    if (content.size > LIMITS.inline_file_size) {
        throw new Error(`${path} is too large.`);
    }
    unwrap(
        await client.PUT('/v1/revisions/{revisionId}/files/{path}', {
            params: { path: { revisionId, path } },
            body: content as unknown as string,
            bodySerializer: (body) => body,
            headers: { 'Content-Type': 'application/octet-stream' },
        })
    );
}

const METADATA = 'metadata.json';

/** Saves the metadata.json of an open revision. */
export async function putMetadata(revisionId: string, metadata: object) {
    await putThroughApi(revisionId, {
        path: METADATA,
        content: new Blob([JSON.stringify(metadata, null, 2)]),
    });
}

/** Reads the metadata.json of an open revision. Null if there is none, or it isn't a JSON object. */
export function useMetadata(revisionId: string, exists: boolean) {
    return useQuery({
        queryKey: ['metadata', revisionId, exists],
        queryFn: async () => {
            if (!exists) {
                return null;
            }
            const result = await client.GET(
                '/v1/revisions/{revisionId}/files/{path}',
                {
                    params: { path: { revisionId, path: METADATA } },
                    parseAs: 'text',
                }
            );
            // It was announced, but the upload didn't finish.
            if (errorCode(result.error) === 'upload_missing') {
                return null;
            }
            const text = unwrap(result);
            try {
                const data: unknown = JSON.parse(text.replace(/^\uFEFF/, ''));
                return typeof data === 'object' && !Array.isArray(data)
                    ? (data as Record<string, unknown> | null)
                    : null;
            } catch {
                return null;
            }
        },
    });
}

interface Version {
    kind: 'translation' | 'commentary' | 'dataset';
    id: string;
    number: number;
}

/** Downloads one file of a source version, or all of them as a zip. */
export async function downloadSource(version: Version, path?: string) {
    const blob = unwrap(
        path === undefined
            ? await client.GET(
                  '/v1/resources/{kind}/{id}/sources/{number}/zip',
                  { params: { path: version }, parseAs: 'blob' }
              )
            : await client.GET(
                  '/v1/resources/{kind}/{id}/sources/{number}/files/{path}',
                  { params: { path: { ...version, path } }, parseAs: 'blob' }
              )
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download =
        path?.split('/').at(-1) ?? `${version.id}-v${version.number}.zip`;
    link.click();
    setTimeout(() => {
        URL.revokeObjectURL(url);
    }, 60_000);
}

/** Gets a file of the preview. They are the same as in the public API, so the types are too. */
function usePreview<T>(revisionId: string, path: string | null) {
    return useQuery({
        queryKey: ['preview', revisionId, path],
        enabled: path !== null,
        staleTime: Infinity,
        queryFn: async ({ signal }) => {
            const response = await fetch(
                `/preview/${revisionId}/api/${path ?? ''}`,
                {
                    signal,
                    headers: {
                        Authorization: `Bearer ${(await getAccessToken()) ?? ''}`,
                    },
                }
            );
            const body: unknown = await response.json();
            if (!response.ok) {
                throw new RequestError(body);
            }
            return body as T;
        },
    });
}

export const usePreviewBooks = (revisionId: string, id: string) =>
    usePreview<ApiTranslationBooks>(revisionId, `${id}/books.json`);

export const usePreviewChapter = (
    revisionId: string,
    id: string,
    book: string | undefined,
    chapter: number
) =>
    usePreview<ApiTranslationBookChapter>(
        revisionId,
        book === undefined ? null : `${id}/${book}/${chapter}.json`
    );
