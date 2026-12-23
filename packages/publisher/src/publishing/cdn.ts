import { AwsClient } from 'aws4fetch';

/** The cache in front of the bucket. */
export interface Cdn {
    /**
     * Makes the cache get files from the bucket again. A path can end with a `*`, which costs as much as one file.
     * Never throws, because what was published is right even if some people still get the old files for a while.
     */
    clear(paths: readonly string[]): Promise<void>;
}

const ATTEMPTS = 4;
/** CloudFront only allows 15 paths with a `*` at the same time. */
const MAX_PATHS = 10;

export function createCloudFront(settings: {
    distributionId: string;
    accessKeyId: string;
    secretAccessKey: string;
    fetch: (request: Request) => Promise<Response>;
}): Cdn {
    const { distributionId, accessKeyId, secretAccessKey } = settings;
    const aws = new AwsClient({
        accessKeyId,
        secretAccessKey,
        service: 'cloudfront',
        // CloudFront isn't in a region, but signatures need this one.
        region: 'us-east-1',
    });
    return {
        async clear(paths) {
            if (paths.length === 0) {
                return;
            }
            const items = paths.length > MAX_PATHS ? ['/api/*'] : paths;
            // With the same reference, repeating a request doesn't clear the cache twice.
            const body = `<?xml version="1.0" encoding="UTF-8"?><InvalidationBatch xmlns="http://cloudfront.amazonaws.com/doc/2020-05-31/"><CallerReference>${crypto.randomUUID()}</CallerReference><Paths><Items>${items.map((p) => `<Path>${encodeURI(p).replaceAll('&', '&amp;')}</Path>`).join('')}</Items><Quantity>${items.length}</Quantity></Paths></InvalidationBatch>`;
            let failure: unknown;
            for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
                if (attempt > 0) {
                    await new Promise((resolve) =>
                        setTimeout(resolve, 500 * 2 ** attempt)
                    );
                }
                try {
                    const response = await settings.fetch(
                        await aws.sign(
                            `https://cloudfront.amazonaws.com/2020-05-31/distribution/${distributionId}/invalidation`,
                            {
                                method: 'POST',
                                headers: { 'Content-Type': 'text/xml' },
                                body,
                            }
                        )
                    );
                    const text = await response.text();
                    if (response.ok) {
                        return;
                    }
                    failure = `${response.status} ${text}`;
                    // Missing permissions and wrong settings don't go away. Too many requests at once do.
                    if (
                        response.status < 500 &&
                        response.status !== 429 &&
                        !/Throttling|TooManyInvalidations/.test(text)
                    ) {
                        break;
                    }
                } catch (error) {
                    failure = error;
                }
            }
            console.error('Could not clear the cache', items, failure);
        },
    };
}
