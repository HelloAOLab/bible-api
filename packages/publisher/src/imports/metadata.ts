import { LicenseSchema } from '@helloao/tools/generation/common-types.js';
import { z } from '@hono/zod-openapi';
import type { ResourceId } from '../ids.js';
import { findLocation } from './locations.js';
import { Issues, MAX_ISSUES_PER_FILE } from './report.js';

const text = z.string().trim().min(1);
// Apps show these as links, so no other protocols.
const url = z.url({ protocol: /^https?$/ });

/** The metadata.json of a translation. The same as the CLI's `InputTranslationMetadata`. */
export const TranslationMetadataSchema = z.strictObject({
    id: z.string(),
    name: text,
    englishName: text,
    shortName: text,
    website: url,
    licenseUrl: url,
    licenseNotice: z.string().nullish(),
    license: LicenseSchema.nullish(),
    language: z
        .string()
        .regex(
            /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/,
            'Use a language code, such as "eng"'
        ),
    direction: z.enum(['ltr', 'rtl']),
});
export type TranslationMetadata = z.infer<typeof TranslationMetadataSchema>;

export function parseMetadata(
    json: string,
    resourceId: ResourceId
): { metadata: TranslationMetadata | null; issues: Issues } {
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
    const result = TranslationMetadataSchema.safeParse(fields);
    if (!result.success) {
        for (const issue of result.error.issues) {
            const path = issue.path.join('.');
            if (path === 'licenseUrl' && !fields.licenseUrl) {
                issues.error({
                    code: 'license_required',
                    message: 'licenseUrl: Say where the license can be found',
                });
            } else {
                issues.error({
                    code: 'metadata_invalid',
                    message: path ? `${path}: ${issue.message}` : issue.message,
                });
            }
        }
        return { metadata: null, issues };
    }
    if (result.data.id !== resourceId) {
        issues.error({
            code: 'id_mismatch',
            message: `id: It is "${result.data.id}", but the resource is "${resourceId}"`,
        });
    }
    return { metadata: result.data, issues };
}
