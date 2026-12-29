import { z } from '@hono/zod-openapi';
import {
    AdoptResourceSchema,
    ApprovalRequestSchema,
    ApprovalSchema,
    ApprovalStateSchema,
    ApprovedSchema,
    CreateResourceSchema,
    JobSchema,
    MoveResourceSchema,
    RejectApprovalSchema,
    ResourceKindSchema,
    ResourceSchema,
    ResourceStatusSchema,
    ResourceTargetSchema,
    RevokeApprovalSchema,
    RevokedSchema,
    SetTargetsSchema,
    TargetsResultSchema,
    toJson,
    toResourceTarget,
    UpdateResourceSchema,
} from '../../api-schemas.js';
import { ApprovalIdSchema, GroupIdSchema } from '../../ids.js';
import { authorizeFor, type GroupAction } from '../../policy.js';
import {
    approve,
    getRevocable,
    listApprovals,
    reject,
    revoke,
} from '../../services/approvals.js';
import { resourceTarget, type ServiceContext } from '../../services/context.js';
import {
    adoptResource,
    deleteResource,
    listResourceTargets,
    restoreResource,
    setTargets,
    unpublishResource,
} from '../../services/publishing.js';
import {
    createResource,
    getResource,
    listResources,
    moveResource,
    updateResource,
    type ResourceKey,
} from '../../services/resources.js';
import { confirm, ConfirmationRequired, defineTool } from '../tool.js';
import { pageSize, resourceKey } from './common.js';

/** Says what would happen, but only to those who could do it. */
async function askFirst(
    service: ServiceContext,
    key: ResourceKey,
    action: GroupAction,
    message: string
): Promise<never> {
    const resource = await getResource(service, key);
    authorizeFor(service.principal, action, resource);
    throw new ConfirmationRequired(message, { resource: toJson(resource) });
}

export const resourceTools = [
    defineTool({
        name: 'list_resources',
        title: 'List resources',
        description:
            "List the translations, commentaries, datasets and authors of the free API, and everything of the user's groups.",
        kind: 'read',
        operations: ['listResources'],
        input: z.object({
            groupId: GroupIdSchema.optional(),
            kind: ResourceKindSchema.optional(),
            status: ResourceStatusSchema.optional(),
            query: z.string().max(100).optional().describe('Part of the ID'),
            after: z
                .object(resourceKey)
                .optional()
                .describe('The `next` of the previous page'),
            limit: pageSize,
        }),
        output: z.object({
            resources: z.array(ResourceSchema),
            next: z.object(resourceKey).nullable(),
        }),
        run: async (service, input) => {
            const { resources, next } = await listResources(service, input);
            return { resources: resources.map(toJson), next };
        },
    }),
    defineTool({
        name: 'get_resource',
        title: 'Get a resource',
        description:
            'Get a resource: its group, its status and the revision that is live.',
        kind: 'read',
        operations: ['getResource'],
        input: z.object(resourceKey),
        output: ResourceSchema,
        run: async (service, key) => toJson(await getResource(service, key)),
    }),
    defineTool({
        name: 'create_resource',
        title: 'Create a resource',
        description:
            'Create a draft in a group. The ID is what people use in the public API, so choose it with the user. It can\'t be changed after the first publish. Ask the user which APIs it is for: `targets` is ["free", "private"] if everyone may use it, and ["private"] if it can\'t be redistributed. Only translations and authors can have revisions.',
        kind: 'write',
        operations: ['createResource'],
        input: CreateResourceSchema,
        output: ResourceSchema,
        run: async (service, input) =>
            toJson(await createResource(service, input)),
    }),
    defineTool({
        name: 'update_resource',
        title: 'Change a resource',
        description:
            'Change who can download the sources, or the ID of a resource that was never published.',
        kind: 'write',
        operations: ['updateResource'],
        input: z.object({
            ...resourceKey,
            changes: UpdateResourceSchema,
        }),
        output: ResourceSchema,
        run: async (service, { changes, ...key }) =>
            toJson(await updateResource(service, key, changes)),
    }),
    defineTool({
        name: 'list_resource_targets',
        title: 'See where a resource is',
        description:
            'List the APIs, whether the resource should be in them, which revision they have, and the address of its books.json there.',
        kind: 'read',
        operations: ['listResourceTargets'],
        input: z.object(resourceKey),
        output: z.object({ targets: z.array(ResourceTargetSchema) }),
        run: async (service, key) => ({
            targets: (await listResourceTargets(service, key)).map(
                toResourceTarget
            ),
        }),
    }),
    defineTool({
        name: 'set_resource_targets',
        title: 'Choose the APIs of a resource',
        description:
            "Choose the APIs that a resource is in. If it's published, a job adds the live revision to the new ones, and takes it out of the others. Adding the free API to something that was only private always needs an admin's approval. Needs `confirm` if it's published.",
        kind: 'destructive',
        operations: ['setResourceTargets'],
        input: SetTargetsSchema.extend({ ...resourceKey, confirm }),
        output: TargetsResultSchema,
        run: async (service, { confirm, targets, ...key }) => {
            const { status, liveTargets } = await getResource(service, key);
            if (status === 'published' && !confirm) {
                return await askFirst(
                    service,
                    key,
                    'resource.publish',
                    `${resourceTarget(key.kind, key.id)} is in these APIs now: ${liveTargets.join(', ')}. It would be in these instead: ${targets.join(', ')}. Everyone can read what is in "free", and apps stop working with what is taken out of an API. Ask the user first, then call this again with confirm: true.`
                );
            }
            const { resource, job, approval } = await setTargets(
                service,
                key,
                targets
            );
            return {
                resource: toJson(resource),
                job: job && toJson(job),
                approval: approval && toJson(approval),
            };
        },
    }),
    defineTool({
        name: 'unpublish_resource',
        title: 'Unpublish a resource',
        description:
            'Take a resource out of every API. Apps that use it stop working. Its revisions stay, so it can be published again. Needs `confirm`.',
        kind: 'destructive',
        operations: ['unpublishResource'],
        input: z.object({ ...resourceKey, confirm }),
        output: z.object({ job: JobSchema }),
        run: async (service, { confirm, ...key }) =>
            confirm
                ? { job: toJson(await unpublishResource(service, key)) }
                : await askFirst(
                      service,
                      key,
                      'resource.publish',
                      `${resourceTarget(key.kind, key.id)} would be removed from every API. Apps that use it would stop working. Ask the user first, then call this again with confirm: true.`
                  ),
    }),
    defineTool({
        name: 'delete_resource',
        title: 'Delete a resource',
        description:
            "Delete a resource. If it's published, a job takes it out of the public API first. Its ID can't be used again, and only an admin can restore it. Needs `confirm`.",
        kind: 'destructive',
        operations: ['deleteResource'],
        input: z.object({ ...resourceKey, confirm }),
        output: z.object({
            job: JobSchema.nullable().describe(
                "The job that unpublishes it, or null if it's deleted already"
            ),
        }),
        run: async (service, { confirm, ...key }) => {
            if (!confirm) {
                return await askFirst(
                    service,
                    key,
                    'resource.delete',
                    `${resourceTarget(key.kind, key.id)} would be deleted, and taken out of the public API if it's published. Its ID could never be used for something else. Ask the user first, then call this again with confirm: true.`
                );
            }
            const job = await deleteResource(service, key);
            return { job: job && toJson(job) };
        },
    }),
    defineTool({
        name: 'restore_resource',
        title: 'Restore a resource',
        description:
            "Bring back a deleted resource. It isn't published again by itself. Admins only.",
        kind: 'write',
        operations: ['restoreResource'],
        input: z.object(resourceKey),
        output: ResourceSchema,
        run: async (service, key) =>
            toJson(await restoreResource(service, key)),
    }),
    defineTool({
        name: 'move_resource',
        title: 'Move a resource',
        description: 'Move a resource to another group. Admins only.',
        kind: 'write',
        operations: ['moveResource'],
        input: MoveResourceSchema.extend(resourceKey),
        output: ResourceSchema,
        run: async (service, { groupId, ...key }) =>
            toJson(await moveResource(service, key, groupId)),
    }),
    defineTool({
        name: 'adopt_resource',
        title: 'Adopt a resource',
        description:
            "Let a group manage a resource that HelloAO's own sync has published so far. The sync skips it from then on. Admins only.",
        kind: 'write',
        operations: ['adoptResource'],
        input: AdoptResourceSchema.extend(resourceKey),
        output: ResourceSchema,
        run: async (service, { groupId, ...key }) =>
            toJson(await adoptResource(service, key, groupId)),
    }),
    defineTool({
        name: 'list_approvals',
        title: 'List approval requests',
        description:
            "List the requests to publish new resources: the ones of the user's groups, or all for admins.",
        kind: 'read',
        operations: ['listApprovals'],
        input: z.object({
            state: ApprovalStateSchema.default('pending'),
            limit: pageSize,
        }),
        output: z.object({ approvals: z.array(ApprovalRequestSchema) }),
        run: async (service, input) => ({
            approvals: (await listApprovals(service, input)).map(toJson),
        }),
    }),
    defineTool({
        name: 'approve_publish',
        title: 'Approve a request',
        description:
            'Approve a request, which publishes the revision right away. Look at its preview and its license first, and ask the user. Admins only.',
        kind: 'destructive',
        operations: ['approve'],
        input: z.object({ approvalId: ApprovalIdSchema }),
        output: ApprovedSchema,
        run: async (service, { approvalId }) => {
            const { approval, job } = await approve(service, approvalId);
            return { approval: toJson(approval), job: toJson(job) };
        },
    }),
    defineTool({
        name: 'reject_publish',
        title: 'Reject a request',
        description:
            'Reject a request. The group can see the reason. Admins only.',
        kind: 'write',
        operations: ['reject'],
        input: RejectApprovalSchema.extend({ approvalId: ApprovalIdSchema }),
        output: ApprovalSchema,
        run: async (service, { approvalId, reason }) =>
            toJson(await reject(service, approvalId, reason)),
    }),
    defineTool({
        name: 'revoke_approval',
        title: 'Revoke an approval',
        description:
            'Take back an approval. The resource is taken out of the public API, and needs a new approval before it can be published again. The group can see the reason. Admins only. Needs `confirm`.',
        kind: 'destructive',
        operations: ['revokeApproval'],
        input: RevokeApprovalSchema.extend({
            approvalId: ApprovalIdSchema,
            confirm,
        }),
        output: RevokedSchema,
        run: async (service, { approvalId, reason, confirm }) => {
            if (!confirm) {
                const { approval, resource } = await getRevocable(
                    service,
                    approvalId
                );
                throw new ConfirmationRequired(
                    `This would take back the approval of ${resourceTarget(resource.kind, resource.id)}, and take it out of the public API if it's published. Apps that use it would stop working with it. Ask the user first, then call this again with confirm: true.`,
                    { approval: toJson(approval), resource: toJson(resource) }
                );
            }
            const { approval, job } = await revoke(service, approvalId, reason);
            return { approval: toJson(approval), job: job && toJson(job) };
        },
    }),
];
