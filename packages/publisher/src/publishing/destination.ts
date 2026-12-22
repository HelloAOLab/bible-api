import type { GenerateApiOptions } from '@helloao/tools/generation/api.js';
import { S3FetchUploader } from '@helloao/tools/publishing/s3-fetch-uploader.js';
import type { ResourceKind } from '../db/schema.js';
import { createCloudFront, type Cdn } from './cdn.js';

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
    /** Null if the bucket doesn't have one, such as on staging. */
    readonly cdn: Cdn | null;
}

/** The merged files, for clearing the cache. */
export const MERGED_FILES = '/api/available_*';

const FOLDERS = {
    translation: '/api/',
    commentary: '/api/c/',
    dataset: '/api/d/',
} as const satisfies Record<ResourceKind, string>;

/** The folder that all files of a resource are in. */
export const folderOf = (kind: ResourceKind, id: string) =>
    `${FOLDERS[kind]}${id}/`;

/**
 * The lists say what there is, so people should get the new ones soon. Clearing the cache of the CDN doesn't reach
 * browsers. Other files don't have a header, so they are cached for as long as the CDN is set to.
 */
const LISTS = /^\/api\/(available_\w+|((c|d)\/)?[^/]+\/books)\.json$/;
const LISTS_CACHE_CONTROL = 'public, max-age=300';

type DestinationSettings = Pick<
    Env,
    | 'S3_BUCKET'
    | 'S3_REGION'
    | 'S3_ACCESS_KEY_ID'
    | 'S3_SECRET_ACCESS_KEY'
    | 'CLOUDFRONT_DISTRIBUTION_ID'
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
    // Without the type, it's always the value in wrangler.jsonc.
    const distributionId: string = env.CLOUDFRONT_DISTRIBUTION_ID;
    const send = (request: Request) => {
        signal?.throwIfAborted();
        return fetch(request, signal && { signal });
    };
    return {
        url: destinationUrl(env),
        cdn: distributionId
            ? createCloudFront({
                  distributionId,
                  accessKeyId,
                  secretAccessKey,
                  fetch: send,
              })
            : null,
        uploader: new S3FetchUploader({
            bucket,
            region,
            credentials: { accessKeyId, secretAccessKey },
            retries: 3,
            initialRetryDelayMs: 500,
            cacheControl: (path) =>
                LISTS.test(path) ? LISTS_CACHE_CONTROL : undefined,
            fetch: send,
        }),
    };
}
