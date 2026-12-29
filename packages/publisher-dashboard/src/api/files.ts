import { LIMITS } from '@helloao/publisher/limits.js';
import { useQuery } from '@tanstack/react-query';
import { getAccessToken } from '../auth/session.js';
import { client } from './client.js';
import { errorCode, RequestError, unwrap } from './errors.js';

// Requests that aren't JSON, or aren't in the OpenAPI document.

/** The key of the mutations that upload files. */
export const UPLOAD = ['upload'];

const UPLOADS_AT_ONCE = 6;
/** The addresses to upload to only work for 15 minutes, so slow connections can't have too many of them at once. */
const BATCH_COUNT = 100;
const BATCH_BYTES = 100 * 1024 * 1024;

/** What files are uploaded to. */
export type UploadTarget = { revisionId: string } | { proposalId: string };

export interface NewFile {
    path: string;
    content: Blob;
}

/** Uploads files to an open revision or proposal, straight to R2 if that is set up. */
export async function uploadFiles(
    target: UploadTarget,
    files: readonly NewFile[],
    onProgress: (sentBytes: number) => void
): Promise<void> {
    let before = 0;
    for (const batch of toBatches(files)) {
        await uploadBatch(target, batch, (sent) => {
            onProgress(before + sent);
        });
        before += sizeOf(batch);
    }
}

const sizeOf = (files: readonly NewFile[]) =>
    files.reduce((sum, f) => sum + f.content.size, 0);

function toBatches(files: readonly NewFile[]): NewFile[][] {
    const batches: NewFile[][] = [];
    for (const file of files) {
        const last = batches.at(-1);
        if (
            last &&
            last.length < BATCH_COUNT &&
            sizeOf(last) + file.content.size <= BATCH_BYTES
        ) {
            last.push(file);
        } else {
            batches.push([file]);
        }
    }
    return batches;
}

async function uploadBatch(
    target: UploadTarget,
    files: readonly NewFile[],
    onProgress: (sentBytes: number) => void
) {
    const sent = files.map(() => 0);
    const progress = (index: number, bytes: number) => {
        sent[index] = bytes;
        onProgress(sent.reduce((a, b) => a + b, 0));
    };
    const urls = await getUploadUrls(target, files);
    const waiting = [...files.entries()];
    const work = async () => {
        for (let next = waiting.shift(); next; next = waiting.shift()) {
            const [index, { path, content }] = next;
            const url = urls?.get(path);
            if (url) {
                await putWithRetries(url, content, (bytes) => {
                    progress(index, bytes);
                });
            } else {
                await putThroughApi(target, { path, content });
            }
            progress(index, content.size);
        }
    };
    await Promise.all(Array.from({ length: UPLOADS_AT_ONCE }, work));
}

/** Gets where to upload each file to, or null if they have to go through the API. */
async function getUploadUrls(
    target: UploadTarget,
    files: readonly NewFile[]
): Promise<Map<string, string> | null> {
    const body = {
        files: files.map((f) => ({ path: f.path, size: f.content.size })),
    };
    const result =
        'revisionId' in target
            ? await client.POST('/v1/revisions/{revisionId}/upload-urls', {
                  params: { path: target },
                  body,
              })
            : await client.POST('/v1/proposals/{proposalId}/upload-urls', {
                  params: { path: target },
                  body,
              });
    if (errorCode(result.error) === 'uploads_unavailable') {
        return null;
    }
    return new Map(unwrap(result).uploads.map(({ path, url }) => [path, url]));
}

/** There can be thousands of files, so one hiccup shouldn't end all of it. */
async function putWithRetries(...args: Parameters<typeof putToBucket>) {
    for (let attempt = 1; ; attempt++) {
        try {
            await putToBucket(...args);
            return;
        } catch (error) {
            if (attempt === 3) {
                throw error;
            }
            await new Promise((resolve) => setTimeout(resolve, attempt * 2000));
        }
    }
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

/** Removes a file, or a folder if the path ends with a slash. */
export async function removeFile(target: UploadTarget, path: string) {
    const { error } =
        'revisionId' in target
            ? await client.DELETE('/v1/revisions/{revisionId}/files/{path}', {
                  params: { path: { ...target, path } },
              })
            : await client.DELETE('/v1/proposals/{proposalId}/files/{path}', {
                  params: { path: { ...target, path } },
              });
    if (error) {
        throw new RequestError(error);
    }
}

async function putThroughApi(target: UploadTarget, { path, content }: NewFile) {
    if (content.size > LIMITS.inline_file_size) {
        throw new Error(`${path} is too large.`);
    }
    const request = {
        body: content as unknown as string,
        bodySerializer: (body: unknown) => body as string,
        headers: { 'Content-Type': 'application/octet-stream' },
    };
    unwrap(
        'revisionId' in target
            ? await client.PUT('/v1/revisions/{revisionId}/files/{path}', {
                  params: { path: { ...target, path } },
                  ...request,
              })
            : await client.PUT('/v1/proposals/{proposalId}/files/{path}', {
                  params: { path: { ...target, path } },
                  ...request,
              })
    );
}

/** Reads a file of the API as it will be once a revision is published. Its path starts with a slash. */
export async function readPreview(path: string): Promise<Response> {
    const response = await fetch(path, {
        headers: { Authorization: `Bearer ${await getAccessToken()}` },
    });
    if (!response.ok) {
        throw new RequestError(await response.json().catch(() => null));
    }
    return response;
}

/** Gets a recording that was proposed, to listen to it. */
export async function getProposedRecording(
    proposalId: string,
    path: string
): Promise<Blob> {
    const blob = unwrap(
        await client.GET('/v1/proposals/{proposalId}/files/{path}', {
            params: { path: { proposalId, path } },
            parseAs: 'blob',
        })
    );
    return new Blob([blob], { type: 'audio/mpeg' });
}

/** Saves a file with details of an open revision, such as its metadata.json. */
export async function putMetadata(
    revisionId: string,
    path: string,
    metadata: object
) {
    await putThroughApi(
        { revisionId },
        {
            path,
            content: new Blob([JSON.stringify(metadata, null, 2)]),
        }
    );
}

/** Reads a file with details of an open revision. Null if there is none, or it isn't a JSON object. */
export function useMetadata(revisionId: string, path: string, exists: boolean) {
    return useQuery({
        queryKey: ['metadata', revisionId, path, exists],
        queryFn: async () => {
            if (!exists) {
                return null;
            }
            const result = await client.GET(
                '/v1/revisions/{revisionId}/files/{path}',
                {
                    params: { path: { revisionId, path } },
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
    kind: 'translation' | 'commentary' | 'dataset' | 'author';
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
