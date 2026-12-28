import { z } from '@hono/zod-openapi';
import { GUIDE_NAMES, GUIDES } from '../guides.js';
import { defineTool, type ToolDefinition } from '../tool.js';
import { groupTools } from './groups.js';
import { proposalTools } from './proposals.js';
import { resourceTools } from './resources.js';
import { revisionTools } from './revisions.js';
import { upstreamTools } from './upstreams.js';
import { sourceTools } from './sources.js';

export const TOOLS: readonly ToolDefinition[] = [
    ...groupTools,
    ...resourceTools,
    ...revisionTools,
    ...sourceTools,
    ...upstreamTools,
    ...proposalTools,
    defineTool({
        name: 'get_guide',
        title: 'Read a guide',
        description: `Read a guide before you prepare files: ${GUIDE_NAMES.map((name) => `"${name}" (${GUIDES[name].description})`).join(', ')}.`,
        kind: 'read',
        operations: [],
        input: z.object({ name: z.enum(GUIDE_NAMES) }),
        output: z.object({ text: z.string() }),
        run: (_, { name }) => Promise.resolve({ text: GUIDES[name].text() }),
    }),
];

const SIGNED_IN =
    'It only works while signed in, because it could give an agent more access than it was given.';
const ADMINS =
    'Admins control everything, so only a person can decide who becomes one.';

/** The operations of the REST API that no tool has, and why. */
export const REST_ONLY: Readonly<Record<string, string>> = {
    listTokens: SIGNED_IN,
    createToken: SIGNED_IN,
    revokeToken: SIGNED_IN,
    listConnections: SIGNED_IN,
    revokeConnection: SIGNED_IN,
    acceptInvite: SIGNED_IN,
    listAdmins: ADMINS,
    grantAdmin: ADMINS,
    revokeAdmin: ADMINS,
    getConfig: 'It says how to sign in, which has happened already.',
    getRevisionFile:
        'Agents have just sent these files themselves. get_source_file has the ones of a submitted revision.',
    putProposalFile: 'propose_audio says how to send files to upload URLs.',
    deleteProposalFile:
        'Agents know the files before they send them. They can start a new proposal.',
    getProposalFile: "Agents can't listen to recordings.",
    getHealth: "It's for monitoring, and says nothing about anyone's data.",
};
