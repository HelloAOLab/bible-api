import type { ResourceId } from '../ids.js';
import { findLocation } from './locations.js';
import type { ZodType } from 'zod';
import {
    checkMetadata,
    type CommentaryMetadata,
    type TranslationMetadata,
} from './metadata-schema.js';
import { Issues, MAX_ISSUES_PER_FILE } from './report.js';

export {
    CommentaryMetadataSchema,
    TranslationMetadataSchema,
    type CommentaryMetadata,
    type TranslationMetadata,
} from './metadata-schema.js';

export function parseMetadata<
    T extends TranslationMetadata | CommentaryMetadata,
>(
    json: string,
    resourceId: ResourceId,
    schema: ZodType<T>
): { metadata: T | null; issues: Issues } {
    const issues = new Issues(MAX_ISSUES_PER_FILE);
    const invalid = (message: string, location = {}) => {
        issues.error({ code: 'metadata_invalid', message, ...location });
        return { metadata: null, issues };
    };

    let data: unknown;
    try {
        data = JSON.parse(json.replace(/^\uFEFF/, ''));
    } catch (error) {
        const { message, ...location } = findLocation(error, json);
        return invalid(message, location);
    }
    if (typeof data !== 'object' || data === null || Array.isArray(data)) {
        return invalid('It has to be a JSON object');
    }
    // Hashes are always computed from the content.
    const { sha256, ...fields } = data as Record<string, unknown>;
    const result = checkMetadata(fields, resourceId, schema);
    for (const { code, path, message } of result.issues) {
        issues.error({ code, message: path ? `${path}: ${message}` : message });
    }
    return { metadata: result.metadata, issues };
}
