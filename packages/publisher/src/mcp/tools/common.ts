import { z } from '@hono/zod-openapi';
import { ResourceKindSchema } from '../../api-schemas.js';
import { ResourceIdSchema, RevisionIdSchema } from '../../ids.js';

export const resourceKey = {
    kind: ResourceKindSchema.default('translation'),
    id: ResourceIdSchema.describe(
        'The ID in the public API, such as "eng_kjv"'
    ),
};
export const revisionKey = { revisionId: RevisionIdSchema };
export const versionNumber = z
    .number()
    .int()
    .positive()
    .max(2 ** 31 - 1)
    .describe('The number of the source version');

/** For tools that have nothing else to say. */
export const DoneSchema = z.object({ done: z.literal(true) });
export const DONE = { done: true } as const;

export const pageSize = z.number().int().min(1).max(200).default(50);
