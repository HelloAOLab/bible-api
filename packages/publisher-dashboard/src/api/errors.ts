import type { PublisherSchemas } from '@helloao/publisher-client';

export type ApiError = PublisherSchemas['Error'];

/** An error of the API, for code that doesn't use the hooks. */
export class RequestError extends Error {
    override readonly name = 'RequestError';

    constructor(readonly body: unknown) {
        super(errorMessage(body));
    }
}

function isApiError(error: unknown): error is ApiError {
    return (
        typeof error === 'object' &&
        error !== null &&
        'error' in error &&
        typeof error.error === 'object' &&
        error.error !== null &&
        'code' in error.error
    );
}

export function errorCode(
    error: unknown
): ApiError['error']['code'] | undefined {
    const body = error instanceof RequestError ? error.body : error;
    return isApiError(body) ? body.error.code : undefined;
}

/** What to tell people about an error. */
export function errorMessage(error: unknown): string {
    if (isApiError(error)) {
        const { message, issues = [] } = error.error;
        return [
            message,
            ...issues.map((i) =>
                i.path ? `${i.path}: ${i.message}` : i.message
            ),
        ].join('\n');
    }
    if (error instanceof TypeError) {
        return 'The publisher could not be reached. Check your connection, and try again.';
    }
    return error instanceof Error && error.message
        ? error.message
        : 'Something went wrong. Try again.';
}

/** Gets the data of a response, or throws its error. */
export function unwrap<T>({
    data,
    error,
}: {
    data?: T;
    error?: unknown;
}): NonNullable<T> {
    if (error !== undefined || data === undefined || data === null) {
        throw new RequestError(error);
    }
    return data;
}
