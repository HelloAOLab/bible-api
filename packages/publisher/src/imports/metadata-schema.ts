import {
    LicenseSchema,
    type License,
} from '@helloao/tools/generation/common-types.js';
import { z } from 'zod';

// The dashboard checks its form with this file too, so it can only use what browsers have.

const text = z.string().trim().min(1, 'This is required');
// Apps show these as links, so no other protocols.
const url = z.url({
    protocol: /^https?$/,
    error: (issue) =>
        issue.input === undefined
            ? undefined
            : 'Use a full web address, such as "https://example.org"',
});

const common = {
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
};

/** The metadata.json of a translation. The same as the CLI's `InputTranslationMetadata`. */
export const TranslationMetadataSchema = z.strictObject({
    id: z.string(),
    name: text,
    englishName: text,
    shortName: text,
    ...common,
});
export type TranslationMetadata = z.infer<typeof TranslationMetadataSchema>;

/** The metadata.json of a commentary. The same as the CLI's `InputCommentaryMetadata`. */
export const CommentaryMetadataSchema = z.strictObject({
    id: z.string(),
    name: text,
    englishName: text,
    ...common,
    /** The API has no field for it. It's allowed because the CLI writes it for the commentaries of CrossWire. */
    license: LicenseSchema.nullish(),
    licenseNotes: z.string().nullish(),
});
export type CommentaryMetadata = z.infer<typeof CommentaryMetadataSchema>;

/** The metadata.json of a dataset. The API has fewer fields for them. */
export const DatasetMetadataSchema = z.strictObject({
    id: z.string(),
    name: text,
    englishName: text,
    website: common.website,
    licenseUrl: common.licenseUrl,
    licenseNotes: z.string().nullish(),
    language: common.language,
    direction: common.direction,
});
export type DatasetMetadata = z.infer<typeof DatasetMetadataSchema>;

export type Metadata =
    TranslationMetadata | CommentaryMetadata | DatasetMetadata;

export interface MetadataIssue {
    code: 'metadata_invalid' | 'license_required' | 'id_mismatch';
    /** The field that is wrong, or empty if it's not about one of them. */
    path: string;
    message: string;
}

/** Checks the fields of a metadata.json. */
export function checkMetadata<T extends Metadata>(
    fields: Readonly<Record<string, unknown>>,
    resourceId: string,
    schema: z.ZodType<T>
): { metadata: T | null; issues: MetadataIssue[] } {
    const result = schema.safeParse(fields);
    if (!result.success) {
        return {
            metadata: null,
            issues: result.error.issues.map((issue) => {
                const path = issue.path.join('.');
                return path === 'licenseUrl' && !fields.licenseUrl
                    ? {
                          code: 'license_required',
                          path,
                          message: 'Say where the license can be found',
                      }
                    : {
                          code: 'metadata_invalid',
                          path,
                          message: issue.message,
                      };
            }),
        };
    }
    const { id } = result.data;
    const license = 'license' in result.data ? result.data.license : null;
    return {
        metadata: {
            ...result.data,
            ...(license && { license: inOrderOf(fields.license, license) }),
        },
        issues:
            id === resourceId
                ? []
                : [
                      {
                          code: 'id_mismatch',
                          path: 'id',
                          message: `It is "${id}", but the resource is "${resourceId}"`,
                      },
                  ],
    };
}

/**
 * The schema puts the fields in its own order. The hash of a translation depends on the order, and the CLI keeps the one
 * of the file.
 */
function inOrderOf(input: unknown, license: License): License {
    return Object.fromEntries(
        Object.keys(input as License).map((key) => [
            key,
            license[key as keyof License],
        ])
    ) as License;
}

const free = {
    attribution: 'required',
    commercialUse: 'allowed',
    derivatives: 'allowed',
    copyleft: false,
    publicDomain: false,
} as const satisfies License;

/** The `license` of the common ones. */
export const COMMON_LICENSES = {
    'Public domain, CC0': {
        ...free,
        attribution: 'not-required',
        publicDomain: true,
    },
    'CC BY': free,
    'CC BY-SA': { ...free, copyleft: true },
    'CC BY-ND': { ...free, derivatives: 'not-allowed' },
    'CC BY-NC': { ...free, commercialUse: 'not-allowed' },
    'CC BY-NC-SA': { ...free, commercialUse: 'not-allowed', copyleft: true },
    'CC BY-NC-ND': {
        ...free,
        commercialUse: 'not-allowed',
        derivatives: 'not-allowed',
    },
} as const satisfies Record<string, License>;
