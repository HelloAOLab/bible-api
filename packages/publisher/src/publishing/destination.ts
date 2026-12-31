import type { GenerateApiOptions } from '@helloao/tools/generation/api.js';
import { S3FetchUploader } from '@helloao/tools/publishing/s3-fetch-uploader.js';
import { PUBLISH_TARGETS, type PublishTarget } from '../targets.js';
import { createCloudFront, type Cdn } from './cdn.js';

/** The options that the CLI's sync has by default. With others, the publisher and the CLI would publish different files. */
export const PUBLISH_OPTIONS = {
    generateCompleteTranslationFiles: true,
    generateCompleteCommentaryFiles: true,
    generateSimpleChapterFiles: true,
} as const satisfies GenerateApiOptions;

/** The bucket that an API is served from. */
export interface Destination {
    readonly target: PublishTarget;
    /** The same URL as in the CLI's sync config, such as `s3://ao-bible-api`. */
    readonly url: string;
    readonly uploader: Pick<S3FetchUploader, 'upload' | 'delete' | 'exists'>;
    /** Null if the bucket doesn't have one, such as on staging. */
    readonly cdn: Cdn | null;
}

/** The merged files, for clearing the cache. */
export const MERGED_FILES = '/api/available_*';

/**
 * The lists say what there is, so people should get the new ones soon. Clearing the cache of the CDN doesn't reach
 * browsers. Other files don't have a header, so they are cached for as long as the CDN is set to.
 */
const LISTS =
    /^\/api\/(available_\w+|((c|d)\/)?[^/]+\/books|t\/[^/]+\/texts)\.json$/;
const LISTS_CACHE_CONTROL = 'public, max-age=300';

type DestinationSettings = Pick<
    Env,
    | 'S3_BUCKET'
    | 'S3_REGION'
    | 'S3_ACCESS_KEY_ID'
    | 'S3_SECRET_ACCESS_KEY'
    | 'API_URL'
    | 'CLOUDFRONT_DISTRIBUTION_ID'
    | 'PRIVATE_S3_BUCKET'
    | 'PRIVATE_API_URL'
    | 'PRIVATE_CLOUDFRONT_DISTRIBUTION_ID'
>;

/** Settings that weren't filled in are missing, or empty. Without the return type, some always have the value in wrangler.jsonc. */
function settingsOf(
    env: DestinationSettings,
    target: PublishTarget
): { bucket: string; apiUrl: string; distributionId: string } {
    return target === 'free'
        ? {
              bucket: env.S3_BUCKET,
              apiUrl: env.API_URL,
              distributionId: env.CLOUDFRONT_DISTRIBUTION_ID,
          }
        : {
              bucket: env.PRIVATE_S3_BUCKET,
              apiUrl: env.PRIVATE_API_URL,
              distributionId: env.PRIVATE_CLOUDFRONT_DISTRIBUTION_ID,
          };
}

const urlOf = (bucket: string) => `s3://${bucket}`;

/** What is known about a target without credentials. */
export interface TargetInfo {
    readonly target: PublishTarget;
    /** The bucket's URL. See `Destination`. */
    readonly url: string;
    /** Where people get the files. */
    readonly apiUrl: string;
}

/** The targets that this environment has. */
export function listTargets(env: DestinationSettings): TargetInfo[] {
    return PUBLISH_TARGETS.flatMap((target) => {
        const { bucket, apiUrl } = settingsOf(env, target);
        return bucket ? [{ target, url: urlOf(bucket), apiUrl }] : [];
    });
}

/** Gets the destination of a target, or null if its settings are missing. */
export function getDestination(
    env: DestinationSettings,
    target: PublishTarget,
    /** Stops the requests that are still running. */
    signal?: AbortSignal
): Destination | null {
    const {
        S3_REGION: region,
        S3_ACCESS_KEY_ID: accessKeyId,
        S3_SECRET_ACCESS_KEY: secretAccessKey,
    } = env;
    const { bucket, distributionId } = settingsOf(env, target);
    if (![bucket, region, accessKeyId, secretAccessKey].every(Boolean)) {
        return null;
    }
    const send = (request: Request) => {
        signal?.throwIfAborted();
        return fetch(request, signal && { signal });
    };
    return {
        target,
        url: urlOf(bucket),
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
