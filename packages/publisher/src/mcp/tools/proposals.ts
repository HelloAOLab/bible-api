import { z } from '@hono/zod-openapi';
import {
    AcceptedProposalSchema,
    CreateProposalSchema,
    CreateUploadUrlsSchema,
    ProposalDetailsSchema,
    ProposalSchema,
    ProposalStateSchema,
    RejectProposalSchema,
    toJson,
    UploadUrlsSchema,
} from '../../api-schemas.js';
import { ProposalIdSchema } from '../../ids.js';
import {
    acceptProposal,
    createProposal,
    createProposalUploadUrls,
    getProposal,
    listProposals,
    rejectProposal,
    submitProposal,
    withdrawProposal,
} from '../../services/proposals.js';
import { defineTool } from '../tool.js';
import { pageSize, resourceKey } from './common.js';

const proposalKey = { proposalId: ProposalIdSchema };

export const proposalTools = [
    defineTool({
        name: 'propose_audio',
        title: 'Propose audio',
        description:
            'Offer recordings for a translation of any group. Then get_proposal_upload_urls and submit_proposal. See the guide "audio".',
        kind: 'write',
        operations: ['createProposal'],
        input: CreateProposalSchema.extend({ id: resourceKey.id }),
        output: ProposalSchema,
        run: async (service, { message, id }) =>
            toJson(
                await createProposal(
                    service,
                    { kind: 'translation', id },
                    { message }
                )
            ),
    }),
    defineTool({
        name: 'get_proposal_upload_urls',
        title: 'Get upload URLs for a proposal',
        description: 'Like get_upload_urls. Only for audio.',
        kind: 'write',
        operations: ['createProposalUploadUrls'],
        input: CreateUploadUrlsSchema.extend(proposalKey),
        output: UploadUrlsSchema,
        run: async (service, { proposalId, files }) => {
            const { uploads, expiresAt } = await createProposalUploadUrls(
                service,
                proposalId,
                files
            );
            return { uploads, expiresAt: expiresAt.toISOString() };
        },
    }),
    defineTool({
        name: 'submit_proposal',
        title: 'Submit a proposal',
        description: 'Send it to the group, which decides on it.',
        kind: 'write',
        operations: ['submitProposal'],
        input: z.object(proposalKey),
        output: ProposalSchema,
        run: async (service, { proposalId }) =>
            toJson(await submitProposal(service, proposalId)),
    }),
    defineTool({
        name: 'withdraw_proposal',
        title: 'Withdraw a proposal',
        description: "Take back the user's own proposal.",
        kind: 'destructive',
        operations: ['withdrawProposal'],
        input: z.object(proposalKey),
        output: ProposalSchema,
        run: async (service, { proposalId }) =>
            toJson(await withdrawProposal(service, proposalId)),
    }),
    defineTool({
        name: 'list_proposals',
        title: 'List proposals',
        description:
            "List the user's proposals, and the ones for their groups.",
        kind: 'read',
        operations: ['listProposals'],
        input: z.object({
            state: ProposalStateSchema.optional(),
            role: z.enum(['proposer', 'reviewer']).optional(),
            limit: pageSize,
        }),
        output: z.object({ proposals: z.array(ProposalSchema) }),
        run: async (service, input) => ({
            proposals: (await listProposals(service, input)).map(toJson),
        }),
    }),
    defineTool({
        name: 'get_proposal',
        title: 'Get a proposal',
        description: 'Get a proposal, its files, and what accepting would do.',
        kind: 'read',
        operations: ['getProposal'],
        input: z.object(proposalKey),
        output: ProposalDetailsSchema,
        run: async (service, { proposalId }) => {
            const { proposal, ...details } = await getProposal(
                service,
                proposalId
            );
            return { proposal: toJson(proposal), ...details };
        },
    }),
    defineTool({
        name: 'accept_proposal',
        title: 'Accept a proposal',
        description:
            "Add the audio to a new revision, which isn't published yet. Ask the user to listen to it first.",
        kind: 'write',
        operations: ['acceptProposal'],
        input: z.object(proposalKey),
        output: AcceptedProposalSchema,
        run: async (service, { proposalId }) => {
            const { proposal, job } = await acceptProposal(service, proposalId);
            return { proposal: toJson(proposal), job: toJson(job) };
        },
    }),
    defineTool({
        name: 'reject_proposal',
        title: 'Reject a proposal',
        description: 'The person who made it gets the reason. Ask the user.',
        kind: 'destructive',
        operations: ['rejectProposal'],
        input: RejectProposalSchema.extend(proposalKey),
        output: ProposalSchema,
        run: async (service, { proposalId, reason }) =>
            toJson(await rejectProposal(service, proposalId, reason)),
    }),
];
