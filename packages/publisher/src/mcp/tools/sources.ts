import { z } from '@hono/zod-openapi';
import {
    PurgeSourceSchema,
    SourceDetailsSchema,
    SourceFileSchema,
    SourceVersionSchema,
    toJson,
} from '../../api-schemas.js';
import { authorizeFor } from '../../policy.js';
import { createDownloadUrl } from '../../services/downloads.js';
import { getResource } from '../../services/resources.js';
import {
    getSource,
    getSourceFile,
    listSources,
    purgeSource,
} from '../../services/sources.js';
import { limitBytes, readAll } from '../../storage/streams.js';
import { confirm, ConfirmationRequired, defineTool } from '../tool.js';
import { resourceKey, versionNumber } from './common.js';

const versionKey = { ...resourceKey, number: versionNumber };

function toBase64(bytes: Uint8Array): string {
    let binary = '';
    // All at once would be too many arguments.
    for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    }
    return btoa(binary);
}

function decode(bytes: Uint8Array): string | null {
    try {
        return new TextDecoder('utf-8', {
            fatal: true,
            ignoreBOM: true,
        }).decode(bytes);
    } catch {
        return null;
    }
}

export const sourceTools = [
    defineTool({
        name: 'list_source_versions',
        title: 'List source versions',
        description:
            'List every version of the files that were ever submitted for a resource, newest first.',
        kind: 'read',
        operations: ['listSources'],
        input: z.object(resourceKey),
        output: z.object({ versions: z.array(SourceVersionSchema) }),
        run: async (service, key) => ({
            versions: (await listSources(service, key)).map(toJson),
        }),
    }),
    defineTool({
        name: 'get_source_manifest',
        title: 'List the files of a version',
        description: 'Get a source version, with its files and their hashes.',
        kind: 'read',
        operations: ['getSource'],
        input: z.object(versionKey),
        output: SourceDetailsSchema,
        run: async (service, { number, ...key }) => {
            const { version, files } = await getSource(service, key, number);
            return { version: toJson(version), files };
        },
    }),
    defineTool({
        name: 'get_source_file',
        title: 'Read a source file',
        description:
            "Read one file of a source version. It's in `text`, or in `base64` if it isn't text. At most 5 MB. Use get_source_download_url for larger ones.",
        kind: 'read',
        operations: ['getSourceFile'],
        input: z.object({ ...versionKey, path: z.string() }),
        output: z.object({
            file: SourceFileSchema,
            text: z.string().nullable(),
            base64: z.string().nullable(),
        }),
        run: async (service, { number, path, ...key }) => {
            const { file, body } = await getSourceFile(
                service,
                key,
                number,
                path
            );
            const bytes = await readAll(
                (body as ReadableStream<Uint8Array>).pipeThrough(
                    limitBytes('inline_file_size')
                )
            );
            const text = decode(bytes);
            return {
                file,
                text,
                base64: text === null ? toBase64(bytes) : null,
            };
        },
    }),
    defineTool({
        name: 'get_source_download_url',
        title: 'Get a download link',
        description:
            'Get a link to one file of a source version, or to all of them as a zip. Anyone with the link can use it for 15 minutes.',
        kind: 'read',
        operations: ['getSourceZip'],
        input: z.object({
            ...versionKey,
            path: z
                .string()
                .optional()
                .describe('Leave this out to get a zip of the whole version'),
        }),
        output: z.object({ url: z.url(), expiresAt: z.iso.datetime() }),
        run: async (service, { number, path, ...key }) => {
            const { url, expiresAt } = await createDownloadUrl(
                service,
                key,
                number,
                path ?? null
            );
            return { url, expiresAt: expiresAt.toISOString() };
        },
    }),
    defineTool({
        name: 'purge_source_version',
        title: 'Purge a source version',
        description:
            "Remove the files of a version for good, such as for a takedown. It can't be undone. Admins only. Needs `confirm`.",
        kind: 'destructive',
        operations: ['purgeSource'],
        input: PurgeSourceSchema.extend({ ...versionKey, confirm }),
        output: SourceVersionSchema,
        run: async (service, { number, reason, confirm, ...key }) => {
            if (!confirm) {
                authorizeFor(
                    service.principal,
                    'source.purge',
                    await getResource(service, key)
                );
                const { version, files } = await getSource(
                    service,
                    key,
                    number
                );
                throw new ConfirmationRequired(
                    `The ${files.length} files of version ${number} of ${key.id} would be gone for good. Nobody can undo that. Ask the user first, then call this again with confirm: true.`,
                    { version: toJson(version), files }
                );
            }
            return toJson(await purgeSource(service, key, number, reason));
        },
    }),
];
