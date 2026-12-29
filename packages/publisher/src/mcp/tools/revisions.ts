import { z } from '@hono/zod-openapi';
import { folderOf, indexOf } from '../../api-paths.js';
import {
    CreateRevisionSchema,
    CreateUploadUrlsSchema,
    ImportUrlSchema,
    JobSchema,
    PreviewLinkSchema,
    PublishResultSchema,
    BookDiffSchema,
    BookIdSchema,
    DiffAgainstSchema,
    RevisionDiffSchema,
    RevisionFileSchema,
    RevisionSchema,
    RevisionSummarySchema,
    toJson,
    toRevision,
    toRevisionSummary,
    UpdateRevisionSchema,
    UploadUrlsSchema,
} from '../../api-schemas.js';
import { PublisherError } from '../../errors.js';
import { JobIdSchema } from '../../ids.js';
import { isRecording } from '../../imports/audio-paths.js';
import { authorizeFor } from '../../policy.js';
import { diffRevision, diffRevisionBook } from '../../services/diff.js';
import { getJob } from '../../services/jobs.js';
import { createPreviewLink, readPreview } from '../../services/previews.js';
import { publishRevision } from '../../services/publishing.js';
import { getResource } from '../../services/resources.js';
import {
    createRevision,
    createUploadUrls,
    deleteRevisionFile,
    findRevision,
    getRevision,
    importFromUrl,
    listRevisions,
    putRevisionFile,
    submitRevision,
    updateRevision,
} from '../../services/revisions.js';
import { limitBytes, readAll } from '../../storage/streams.js';
import { describeTargets } from '../../targets.js';
import { confirm, ConfirmationRequired, defineTool } from '../tool.js';
import { DONE, DoneSchema, resourceKey, revisionKey } from './common.js';

const filePath = z
    .string()
    .describe('The path of the file, such as "metadata.json" or "GEN.usfm"');

const streamOf = (content: string | Uint8Array) =>
    new Blob([content]).stream() as ReadableStream<Uint8Array>;

export const revisionTools = [
    defineTool({
        name: 'list_revisions',
        title: 'List revisions',
        description: 'List the revisions of a resource, newest first.',
        kind: 'read',
        operations: ['listRevisions'],
        input: z.object(resourceKey),
        output: z.object({ revisions: z.array(RevisionSummarySchema) }),
        run: async (service, key) => ({
            revisions: (await listRevisions(service, key)).map(
                toRevisionSummary
            ),
        }),
    }),
    defineTool({
        name: 'create_revision',
        title: 'Start a revision',
        description:
            'Start a new version of a translation. Then add its files, and submit it. To change only some files, such as metadata.json, use `fromVersion` to start with the files of an earlier version. Say what changes in `message`.',
        kind: 'write',
        operations: ['createRevision'],
        input: CreateRevisionSchema.extend(resourceKey),
        output: RevisionSchema,
        run: async (service, { fromVersion, message, ...key }) =>
            toRevision(
                await createRevision(service, key, { fromVersion, message })
            ),
    }),
    defineTool({
        name: 'update_revision',
        title: 'Say what changed',
        description:
            'Change the `message` of an open revision, which says what changed. People see it in the list of versions, and before they approve or publish it. It can not be changed after submitting.',
        kind: 'write',
        operations: ['updateRevision'],
        input: UpdateRevisionSchema.extend(revisionKey),
        output: RevisionSchema,
        run: async (service, { revisionId, message }) =>
            toRevision(await updateRevision(service, revisionId, { message })),
    }),
    defineTool({
        name: 'put_revision_file',
        title: 'Add a file',
        description:
            'Add a file to an open revision, or replace it. Send either `text` or `base64`. A translation needs one metadata.json (see the guide "metadata-schema"), and usually one file for each book (see the guide "source-formats"). It can have audio (see the guide "audio"). At most 5 MB. Use get_upload_urls for larger files, and import_revision_from_url for files that are on a website.',
        kind: 'upload',
        operations: ['putRevisionFile'],
        input: z.object({
            ...revisionKey,
            path: filePath,
            text: z.string().optional(),
            base64: z.base64().optional(),
        }),
        output: RevisionFileSchema,
        run: async (service, { revisionId, path, text, base64 }) => {
            if ((text === undefined) === (base64 === undefined)) {
                throw new PublisherError({
                    code: 'validation_failed',
                    issues: [
                        { path: 'text', message: 'Send either text or base64' },
                    ],
                });
            }
            const bytes =
                base64 === undefined
                    ? new TextEncoder().encode(text)
                    : Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
            return await putRevisionFile(
                service,
                revisionId,
                path,
                streamOf(bytes)
            );
        },
    }),
    defineTool({
        name: 'get_upload_urls',
        title: 'Get upload URLs',
        description:
            'Get a URL for each file, to send it to with PUT within 15 minutes. For large files, if you can make web requests. Submitting fails until all of them were uploaded.',
        kind: 'write',
        operations: ['createUploadUrls'],
        input: CreateUploadUrlsSchema.extend(revisionKey),
        output: UploadUrlsSchema,
        run: async (service, { revisionId, files }) => {
            const { uploads, expiresAt } = await createUploadUrls(
                service,
                revisionId,
                files
            );
            return { uploads, expiresAt: expiresAt.toISOString() };
        },
    }),
    defineTool({
        name: 'import_revision_from_url',
        title: 'Add files from a website',
        description:
            'Download a zip from a public https URL and add all of its files to an open revision, or add a single file.',
        kind: 'write',
        operations: ['importUrl'],
        input: ImportUrlSchema.extend(revisionKey),
        output: z.object({ files: z.array(RevisionFileSchema) }),
        run: async (service, { revisionId, ...input }) => ({
            files: await importFromUrl(service, revisionId, input),
        }),
    }),
    defineTool({
        name: 'list_revision_files',
        title: 'List files',
        description: 'List the files of a revision.',
        kind: 'read',
        operations: ['getRevision'],
        input: z.object(revisionKey),
        output: z.object({ files: z.array(RevisionFileSchema) }),
        run: async (service, { revisionId }) => ({
            files: (await getRevision(service, revisionId)).files,
        }),
    }),
    defineTool({
        name: 'delete_revision_file',
        title: 'Remove a file',
        description:
            'Remove a file from an open revision, or a folder if the path ends with "/".',
        kind: 'write',
        operations: ['deleteRevisionFile'],
        input: z.object({ ...revisionKey, path: filePath }),
        output: DoneSchema,
        run: async (service, { revisionId, path }) => {
            await deleteRevisionFile(service, revisionId, path);
            return DONE;
        },
    }),
    defineTool({
        name: 'submit_revision',
        title: 'Submit a revision',
        description:
            "Store the files for good, and check them. They can't be changed afterwards. Call get_job until the job is over, then get_revision to read the report.",
        kind: 'write',
        operations: ['submitRevision'],
        input: z.object(revisionKey),
        output: z.object({ job: JobSchema }),
        run: async (service, { revisionId }) => ({
            job: toJson(await submitRevision(service, revisionId)),
        }),
    }),
    defineTool({
        name: 'get_job',
        title: 'Get a job',
        description:
            'Get the state of a job. Call it every few seconds until the state is "succeeded" or "failed". A whole Bible takes about a minute to check, and a few minutes to publish.',
        kind: 'read',
        operations: ['getJob'],
        input: z.object({ jobId: JobIdSchema }),
        output: JobSchema,
        run: async (service, { jobId }) => toJson(await getJob(service, jobId)),
    }),
    defineTool({
        name: 'get_revision',
        title: 'Get a revision',
        description:
            'Get the state of a revision, its latest job, and the report of what was found in its files. If the report has errors, fix them in a new revision (use `fromVersion`). Tell the user about the warnings.',
        kind: 'read',
        operations: ['getRevision'],
        input: z.object(revisionKey),
        output: z.object({
            revision: RevisionSchema,
            job: JobSchema.nullable(),
        }),
        run: async (service, { revisionId }) => {
            const { revision, job } = await getRevision(service, revisionId);
            return { revision: toRevision(revision), job: job && toJson(job) };
        },
    }),
    defineTool({
        name: 'get_preview',
        title: 'Preview a file',
        description:
            'Get a file of the API as it will be. Before publishing, look at "books.json" and a few, such as "GEN/1.json".',
        kind: 'read',
        operations: [],
        input: z.object({
            ...revisionKey,
            path: z
                .string()
                .max(200)
                .optional()
                .describe('Without the ID. "texts.json" for authors'),
        }),
        output: z.object({ path: z.string(), content: z.unknown() }),
        run: async (service, { revisionId, path: input }) => {
            const { resource } = await findRevision(service.db, revisionId);
            const { kind, id } = resource;
            const path =
                input ?? indexOf(kind, id).slice(folderOf(kind, id).length);
            authorizeFor(service.principal, 'resource.read_draft', resource);
            if (isRecording(path)) {
                throw new PublisherError({
                    code: 'validation_failed',
                    issues: [
                        {
                            path: 'path',
                            message:
                                'Recordings can only be listened to. Use get_preview_link for the user',
                        },
                    ],
                });
            }
            const file = await readPreview(
                service,
                revisionId,
                `/preview/${revisionId}${folderOf(kind, id)}${path}`
            );
            // The files with the whole translation can be larger. Nobody can read that much.
            const stream =
                file instanceof ReadableStream ? file : streamOf(file);
            const bytes = await readAll(
                stream.pipeThrough(limitBytes('inline_file_size'))
            );
            return {
                path,
                content: JSON.parse(new TextDecoder().decode(bytes)) as unknown,
            };
        },
    }),
    defineTool({
        name: 'get_preview_link',
        title: 'Get a link to the preview',
        description:
            'Get a link that opens the preview of a revision in Seed Bible, so that people can read it before you publish it. Give `seedBibleUrl` to the user. It works without signing in for a week, so say that everyone who has it can read the text.',
        kind: 'write',
        operations: ['createPreviewLink'],
        input: z.object(revisionKey),
        output: PreviewLinkSchema,
        run: async (service, { revisionId }) =>
            toJson(await createPreviewLink(service, revisionId)),
    }),
    defineTool({
        name: 'diff_revision',
        title: 'Compare a revision',
        description:
            'Get what publishing a revision would change: the metadata, books, and how many chapters and verses. Or what is different from the version before it, with `against: "previous"`. The revision has to be ready.',
        kind: 'read',
        operations: ['diffRevision'],
        input: z.object({ ...revisionKey, against: DiffAgainstSchema }),
        output: RevisionDiffSchema,
        run: (service, { revisionId, against }) =>
            diffRevision(service, revisionId, against),
    }),
    defineTool({
        name: 'diff_revision_book',
        title: 'Compare a book',
        description:
            'Get every difference in one book of a revision, with the text before and after. Use diff_revision first, to know which books change. Pass a `chapter` if there are many differences.',
        kind: 'read',
        operations: ['diffRevisionBook'],
        input: z.object({
            ...revisionKey,
            bookId: BookIdSchema,
            chapter: z.number().int().optional(),
            against: DiffAgainstSchema,
        }),
        output: BookDiffSchema,
        run: async (service, { revisionId, bookId, chapter, against }) => {
            const diff = await diffRevisionBook(
                service,
                revisionId,
                bookId,
                against
            );
            return {
                ...diff,
                chapters: diff.chapters.filter(
                    (c) => chapter === undefined || c.number === chapter
                ),
            };
        },
    }),
    defineTool({
        name: 'publish_revision',
        title: 'Publish a revision',
        description:
            'Publish a revision to the APIs that the resource is for (its `targets`). Everyone can read what is in "free". An earlier one can be published again to go back to it. The first publish of a resource, or the first one to "free", may need an admin\'s approval. Then there is an `approval` instead of a `job`. Needs `confirm`.',
        kind: 'destructive',
        operations: ['publishRevision'],
        input: z.object({ ...revisionKey, confirm }),
        output: PublishResultSchema,
        run: async (service, { revisionId, confirm }) => {
            if (!confirm) {
                const { resource } = await findRevision(service.db, revisionId);
                authorizeFor(service.principal, 'resource.publish', resource);
                throw new ConfirmationRequired(
                    `This would publish ${resource.id} to ${describeTargets(resource.targets)}. Show the user what changes and ask them, then call this again with confirm: true.`,
                    {
                        resource: toJson(await getResource(service, resource)),
                        diff: await diffRevision(service, revisionId),
                    }
                );
            }
            const { job, approval } = await publishRevision(
                service,
                revisionId
            );
            return {
                job: job && toJson(job),
                approval: approval && toJson(approval),
            };
        },
    }),
];
