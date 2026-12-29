import { isValid } from 'all-iso-language-codes';
import type { ResourceKind } from '../db/schema.js';
import { PublisherError } from '../errors.js';
import { isTextId } from '../imports/text-paths.js';
import { ResourceIdSchema, type ResourceId } from '../ids.js';

/**
 * Checks the ID that someone wants for a new resource. It becomes part of the public API's URLs.
 */
export function parseResourceId(kind: ResourceKind, id: string): ResourceId {
    const reason = invalidReason(kind, id);
    if (reason) {
        throw new PublisherError({ code: 'invalid_id', reason });
    }
    return ResourceIdSchema.parse(id);
}

function invalidReason(kind: ResourceKind, id: string): string | null {
    if (kind === 'author') {
        return isTextId(id)
            ? null
            : 'Use at most 64 lowercase letters, digits, dashes and underscores, and start with a letter or digit, such as "charles-spurgeon".';
    }
    if (kind !== 'translation') {
        return /^[a-z0-9][a-z0-9-]{1,63}$/.test(id)
            ? null
            : 'Use 2 to 64 lowercase letters, digits and dashes, and start with a letter or digit.';
    }
    if (!/^[a-z]{3}_[a-z0-9]{2,12}$/.test(id)) {
        return 'Use a three-letter language code, an underscore, and 2 to 12 lowercase letters or digits, such as "eng_kjv".';
    }
    const language = id.slice(0, 3);
    return isValid(language, ['639-3'])
        ? null
        : `"${language}" is not an ISO 639-3 language code.`;
}
