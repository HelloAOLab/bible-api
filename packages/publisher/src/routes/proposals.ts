import { createRoute, z } from '@hono/zod-openapi';
import {
    AcceptedProposalSchema,
    CreateProposalSchema,
    CreateUploadUrlsSchema,
    ProposalDetailsSchema,
    ProposalSchema,
    ProposalStateSchema,
    RejectProposalSchema,
    RevisionFileSchema,
    toJson,
    UploadUrlsSchema,
} from '../api-schemas.js';
import { ProposalIdSchema } from '../ids.js';
import { LIMITS } from '../limits.js';
import {
    acceptProposal,
    createProposal,
    createProposalUploadUrls,
    deleteProposalFile,
    getProposal,
    listProposals,
    putProposalFile,
    readProposalFile,
    rejectProposal,
    submitProposal,
    withdrawProposal,
} from '../services/proposals.js';
import {
    body,
    CONFLICT,
    downloadHeaders,
    ERRORS,
    file,
    json,
    NO_CONTENT,
    NOT_FOUND,
    resourceParams,
    security,
    TOO_LARGE,
    type App,
} from './common.js';

const proposalParams = z.object({ proposalId: ProposalIdSchema });
const fileParams = proposalParams.extend({
    path: z.string().openapi({
        description: 'The path of the file. Encode slashes as %2F',
        example: 'audio/hays/GEN/1.mp3',
    }),
});

export function registerProposalRoutes(app: App) {
    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/resources/{kind}/{id}/proposals',
            operationId: 'createProposal',
            summary: 'Propose audio for a translation of any group',
            description:
                'Anyone who can see it can do this. Upload the files, then submit it. Its group decides within 60 days, or it expires.',
            security,
            request: {
                params: resourceParams,
                body: body(CreateProposalSchema),
            },
            responses: {
                201: json(ProposalSchema, 'The proposal, without files'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
                ...TOO_LARGE,
            },
        }),
        async (c) => {
            return c.json(
                toJson(
                    await createProposal(
                        c.var.service,
                        c.req.valid('param'),
                        c.req.valid('json')
                    )
                ),
                201
            );
        }
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/proposals',
            operationId: 'listProposals',
            summary: 'List your proposals, and the ones for your groups',
            security,
            request: {
                query: z.object({
                    state: ProposalStateSchema.optional(),
                    role: z.enum(['proposer', 'reviewer']).optional().openapi({
                        description:
                            'Only the ones that you have made, or only the ones for your groups',
                    }),
                    limit: z.coerce.number().int().min(1).max(200).default(50),
                }),
            },
            responses: {
                200: json(
                    z.object({ proposals: z.array(ProposalSchema) }),
                    'The proposals'
                ),
                ...ERRORS,
            },
        }),
        async (c) => {
            const proposals = await listProposals(
                c.var.service,
                c.req.valid('query')
            );
            return c.json({ proposals: proposals.map(toJson) }, 200);
        }
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/proposals/{proposalId}',
            operationId: 'getProposal',
            summary: 'Get a proposal and its files',
            security,
            request: { params: proposalParams },
            responses: {
                200: json(ProposalDetailsSchema, 'The proposal'),
                ...ERRORS,
                ...NOT_FOUND,
            },
        }),
        async (c) => {
            const { proposal, ...details } = await getProposal(
                c.var.service,
                c.req.valid('param').proposalId
            );
            return c.json({ proposal: toJson(proposal), ...details }, 200);
        }
    );

    app.openapi(
        createRoute({
            method: 'put',
            path: '/v1/proposals/{proposalId}/files/{path}',
            operationId: 'putProposalFile',
            summary: 'Add or replace a file of a proposal',
            description: `The body is the file. It can have at most ${LIMITS.inline_file_size} bytes. Use upload URLs for larger ones.`,
            security,
            request: {
                params: fileParams,
                body: {
                    required: true,
                    content: file('', 'application/octet-stream').content,
                },
            },
            responses: {
                200: json(RevisionFileSchema, 'The file'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
                ...TOO_LARGE,
            },
        }),
        async (c) => {
            const { proposalId, path } = c.req.valid('param');
            return c.json(
                await putProposalFile(
                    c.var.service,
                    proposalId,
                    path,
                    c.req.raw.body
                ),
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/proposals/{proposalId}/files/{path}',
            operationId: 'getProposalFile',
            summary: 'Read a file of a proposal that is not decided yet',
            security,
            request: { params: fileParams },
            responses: {
                200: file('The file', 'application/octet-stream'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            const { proposalId, path } = c.req.valid('param');
            const { file, body } = await readProposalFile(
                c.var.service,
                proposalId,
                path
            );
            return c.body(body, 200, {
                ...downloadHeaders(
                    path.split('/').at(-1) ?? path,
                    'application/octet-stream'
                ),
                'Content-Length': String(file.size),
                'Cache-Control': 'private, no-store',
            });
        }
    );

    app.openapi(
        createRoute({
            method: 'delete',
            path: '/v1/proposals/{proposalId}/files/{path}',
            operationId: 'deleteProposalFile',
            summary: 'Remove a file from a proposal',
            description:
                'If the path ends with "/", such as "audio/hays/", everything in that folder is removed.',
            security,
            request: { params: fileParams },
            responses: { ...NO_CONTENT, ...ERRORS, ...NOT_FOUND, ...CONFLICT },
        }),
        async (c) => {
            const { proposalId, path } = c.req.valid('param');
            await deleteProposalFile(c.var.service, proposalId, path);
            return c.body(null, 204);
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/proposals/{proposalId}/upload-urls',
            operationId: 'createProposalUploadUrls',
            summary:
                'Get URLs to upload files to, which are valid for 15 minutes',
            security,
            request: {
                params: proposalParams,
                body: body(CreateUploadUrlsSchema),
            },
            responses: {
                200: json(UploadUrlsSchema, 'A URL for each file'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
                ...TOO_LARGE,
                503: { ...ERRORS[422], description: 'Not set up' },
            },
        }),
        async (c) => {
            const { uploads, expiresAt } = await createProposalUploadUrls(
                c.var.service,
                c.req.valid('param').proposalId,
                c.req.valid('json').files
            );
            return c.json({ uploads, expiresAt: expiresAt.toISOString() }, 200);
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/proposals/{proposalId}/submit',
            operationId: 'submitProposal',
            summary:
                'Send a proposal to the group. Its files cannot change afterwards',
            security,
            request: { params: proposalParams },
            responses: {
                200: json(ProposalSchema, 'The proposal'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            return c.json(
                toJson(
                    await submitProposal(
                        c.var.service,
                        c.req.valid('param').proposalId
                    )
                ),
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/proposals/{proposalId}/accept',
            operationId: 'acceptProposal',
            summary: 'Accept a proposal',
            description:
                'Adds its files to the newest version, in a new revision. That one is checked, and has to be published like any other.',
            security,
            request: { params: proposalParams },
            responses: {
                200: json(
                    AcceptedProposalSchema,
                    'The proposal, and the job that checks the revision'
                ),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
                ...TOO_LARGE,
            },
        }),
        async (c) => {
            const { proposal, job } = await acceptProposal(
                c.var.service,
                c.req.valid('param').proposalId
            );
            return c.json(
                { proposal: toJson(proposal), job: toJson(job) },
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/proposals/{proposalId}/reject',
            operationId: 'rejectProposal',
            summary: 'Reject a proposal. The person who made it can read why',
            security,
            request: {
                params: proposalParams,
                body: body(RejectProposalSchema),
            },
            responses: {
                200: json(ProposalSchema, 'The proposal'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            return c.json(
                toJson(
                    await rejectProposal(
                        c.var.service,
                        c.req.valid('param').proposalId,
                        c.req.valid('json').reason
                    )
                ),
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/proposals/{proposalId}/withdraw',
            operationId: 'withdrawProposal',
            summary: 'Take back your own proposal',
            security,
            request: { params: proposalParams },
            responses: {
                200: json(ProposalSchema, 'The proposal'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            return c.json(
                toJson(
                    await withdrawProposal(
                        c.var.service,
                        c.req.valid('param').proposalId
                    )
                ),
                200
            );
        }
    );
}
