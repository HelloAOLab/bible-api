import { createRoute, z } from '@hono/zod-openapi';
import {
    AdoptResourceSchema,
    ApprovalRequestSchema,
    ApprovalSchema,
    ApprovalStateSchema,
    ApprovedSchema,
    JobSchema,
    PublishResultSchema,
    RejectApprovalSchema,
    ResourceSchema,
    ResourceTargetSchema,
    RevokeApprovalSchema,
    RevokedSchema,
    SetTargetsSchema,
    TargetsResultSchema,
    toJson,
    toResourceTarget,
} from '../api-schemas.js';
import { ApprovalIdSchema, RevisionIdSchema } from '../ids.js';
import {
    approve,
    listApprovals,
    reject,
    revoke,
} from '../services/approvals.js';
import {
    adoptResource,
    listResourceTargets,
    publishRevision,
    restoreResource,
    setTargets,
    unpublishResource,
} from '../services/publishing.js';
import {
    body,
    CONFLICT,
    ERRORS,
    json,
    NOT_FOUND,
    resourceParams,
    security,
    UNAVAILABLE,
    type App,
} from './common.js';

const approvalParams = z.object({ approvalId: ApprovalIdSchema });

export function registerPublishingRoutes(app: App) {
    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/revisions/{revisionId}/publish',
            operationId: 'publishRevision',
            summary:
                'Publish a revision. An earlier one can be published again (rollback)',
            description:
                "The first publish of a resource may need an admin's approval. Then the response has the request instead of a job.",
            security,
            request: { params: z.object({ revisionId: RevisionIdSchema }) },
            responses: {
                202: json(PublishResultSchema, 'The job, or the request'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
                ...UNAVAILABLE,
            },
        }),
        async (c) => {
            const { job, approval } = await publishRevision(
                c.var.service,
                c.req.valid('param').revisionId
            );
            return c.json(
                {
                    job: job && toJson(job),
                    approval: approval && toJson(approval),
                },
                202
            );
        }
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/resources/{kind}/{id}/targets',
            operationId: 'listResourceTargets',
            summary: 'List the APIs, and what they have of a resource',
            security,
            request: { params: resourceParams },
            responses: {
                200: json(
                    z.object({ targets: z.array(ResourceTargetSchema) }),
                    'The APIs'
                ),
                ...ERRORS,
                ...NOT_FOUND,
            },
        }),
        async (c) => {
            const targets = await listResourceTargets(
                c.var.service,
                c.req.valid('param')
            );
            return c.json({ targets: targets.map(toResourceTarget) }, 200);
        }
    );

    app.openapi(
        createRoute({
            method: 'put',
            path: '/v1/resources/{kind}/{id}/targets',
            operationId: 'setResourceTargets',
            summary: 'Choose the APIs that a resource is in',
            description:
                "If it's published, a job adds the live revision to the new ones, and takes it out of the others. Adding the Free Use Bible API to something that was published without it always needs an admin's approval. Then the response has the request, and nothing changes yet.",
            security,
            request: { params: resourceParams, body: body(SetTargetsSchema) },
            responses: {
                200: json(TargetsResultSchema, 'The resource'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
                ...UNAVAILABLE,
            },
        }),
        async (c) => {
            const { resource, job, approval } = await setTargets(
                c.var.service,
                c.req.valid('param'),
                c.req.valid('json').targets
            );
            return c.json(
                {
                    resource: toJson(resource),
                    job: job && toJson(job),
                    approval: approval && toJson(approval),
                },
                200
            );
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/resources/{kind}/{id}/unpublish',
            operationId: 'unpublishResource',
            summary: 'Take a resource out of every API. Its revisions stay',
            security,
            request: { params: resourceParams },
            responses: {
                202: json(JobSchema, 'The job'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
                ...UNAVAILABLE,
            },
        }),
        async (c) =>
            c.json(
                toJson(
                    await unpublishResource(c.var.service, c.req.valid('param'))
                ),
                202
            )
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/resources/{kind}/{id}/restore',
            operationId: 'restoreResource',
            summary: 'Bring back a deleted resource, unpublished (admins only)',
            security,
            request: { params: resourceParams },
            responses: {
                200: json(ResourceSchema, 'The resource'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) =>
            c.json(
                toJson(
                    await restoreResource(c.var.service, c.req.valid('param'))
                ),
                200
            )
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/resources/{kind}/{id}/adopt',
            operationId: 'adoptResource',
            summary:
                'Let a group manage a resource that the CLI publishes (admins only)',
            security,
            request: {
                params: resourceParams,
                body: body(AdoptResourceSchema),
            },
            responses: {
                200: json(ResourceSchema, 'The resource'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) =>
            c.json(
                toJson(
                    await adoptResource(
                        c.var.service,
                        c.req.valid('param'),
                        c.req.valid('json').groupId
                    )
                ),
                200
            )
    );

    app.openapi(
        createRoute({
            method: 'get',
            path: '/v1/approvals',
            operationId: 'listApprovals',
            summary:
                "List the requests to publish new resources: your groups', or all for admins",
            security,
            request: {
                query: z.object({
                    state: ApprovalStateSchema.default('pending'),
                    limit: z.coerce.number().int().min(1).max(200).default(50),
                }),
            },
            responses: {
                200: json(
                    z.object({ approvals: z.array(ApprovalRequestSchema) }),
                    'The requests'
                ),
                ...ERRORS,
            },
        }),
        async (c) => {
            const approvals = await listApprovals(
                c.var.service,
                c.req.valid('query')
            );
            return c.json({ approvals: approvals.map(toJson) }, 200);
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/approvals/{approvalId}/approve',
            operationId: 'approve',
            summary: 'Approve a request, and publish it (admins only)',
            security,
            request: { params: approvalParams },
            responses: {
                202: json(ApprovedSchema, 'The request, and the job'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) => {
            const { approval, job } = await approve(
                c.var.service,
                c.req.valid('param').approvalId
            );
            return c.json(
                { approval: toJson(approval), job: toJson(job) },
                202
            );
        }
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/approvals/{approvalId}/reject',
            operationId: 'reject',
            summary: 'Reject a request (admins only)',
            security,
            request: {
                params: approvalParams,
                body: body(RejectApprovalSchema),
            },
            responses: {
                200: json(ApprovalSchema, 'The request'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
            },
        }),
        async (c) =>
            c.json(
                toJson(
                    await reject(
                        c.var.service,
                        c.req.valid('param').approvalId,
                        c.req.valid('json').reason
                    )
                ),
                200
            )
    );

    app.openapi(
        createRoute({
            method: 'post',
            path: '/v1/approvals/{approvalId}/revoke',
            operationId: 'revokeApproval',
            summary:
                'Take back an approval, and take the resource out of the API (admins only)',
            description:
                'The resource needs a new approval before it can be published again.',
            security,
            request: {
                params: approvalParams,
                body: body(RevokeApprovalSchema),
            },
            responses: {
                202: json(RevokedSchema, 'The request, and the job'),
                ...ERRORS,
                ...NOT_FOUND,
                ...CONFLICT,
                ...UNAVAILABLE,
            },
        }),
        async (c) => {
            const { approval, job } = await revoke(
                c.var.service,
                c.req.valid('param').approvalId,
                c.req.valid('json').reason
            );
            return c.json(
                { approval: toJson(approval), job: job && toJson(job) },
                202
            );
        }
    );
}
