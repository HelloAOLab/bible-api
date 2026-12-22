import type { GenerateApiOptions } from '@helloao/tools/generation/api.js';
import { S3FetchUploader } from '@helloao/tools/publishing/s3-fetch-uploader.js';

/** The options that the CLI's sync has by default. With others, the publisher and the CLI would publish different files. */
export const PUBLISH_OPTIONS = {
    generateCompleteTranslationFiles: true,
    generateCompleteCommentaryFiles: true,
    generateSimpleChapterFiles: true,
} as const satisfies GenerateApiOptions;

/** The bucket that the API is served from. */
export interface Destination {
    /** The same URL as in the CLI's sync config, such as `s3://ao-bible-api`. */
    readonly url: string;
    readonly uploader: Pick<S3FetchUploader, 'upload' | 'delete' | 'exists'>;
}

type DestinationSettings = Pick<
    Env,
    'S3_BUCKET' | 'S3_REGION' | 'S3_ACCESS_KEY_ID' | 'S3_SECRET_ACCESS_KEY'
>;

export function destinationUrl({
    S3_BUCKET,
}: Pick<DestinationSettings, 'S3_BUCKET'>): string {
    return `s3://${S3_BUCKET}`;
}

/** Gets the destination, or null if its settings are missing. */
export function getDestination(
    env: DestinationSettings,
    /** Stops the requests that are still running. */
    signal?: AbortSignal
): Destination | null {
    const {
        S3_BUCKET: bucket,
        S3_REGION: region,
        S3_ACCESS_KEY_ID: accessKeyId,
        S3_SECRET_ACCESS_KEY: secretAccessKey,
    } = env;
    // Settings that weren't filled in are missing, or empty.
    if (![bucket, region, accessKeyId, secretAccessKey].every(Boolean)) {
        return null;
    }
    return {
        url: destinationUrl(env),
        uploader: new S3FetchUploader({
            bucket,
            region,
            credentials: { accessKeyId, secretAccessKey },
            retries: 3,
            initialRetryDelayMs: 500,
            fetch: (request) => {
                signal?.throwIfAborted();
                return fetch(request, signal && { signal });
            },
        }),
    };
}
