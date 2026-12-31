import { HTTPException } from 'hono/http-exception';
import type { z } from 'zod';
import type { ErrorSchema } from './api-schemas.js';
import { PublisherError } from './errors.js';

/** What clients get to see of an error. The same for the REST API and the MCP tools. */
export function errorBody(error: PublisherError): z.input<typeof ErrorSchema> {
    const { info } = error;
    return {
        error: {
            code: info.code,
            message: error.message,
            ...('issues' in info && { issues: info.issues }),
            ...('requiredScope' in info && {
                requiredScope: info.requiredScope,
            }),
            ...('limit' in info && { limit: info.limit }),
            ...('jobId' in info && { jobId: info.jobId }),
            ...('paths' in info && { paths: info.paths }),
        },
    };
}

/** Unexpected errors are logged, and clients only learn that something went wrong. */
export function toPublisherError(error: Error): PublisherError {
    if (error instanceof PublisherError) {
        return error;
    }
    // Thrown by Hono for a body that isn't JSON.
    if (error instanceof HTTPException && error.status < 500) {
        return new PublisherError({ code: 'bad_request' });
    }
    console.error('Unexpected error', error);
    return new PublisherError({ code: 'internal' });
}
