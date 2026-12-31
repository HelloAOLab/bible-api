import { z } from '@hono/zod-openapi';
import {
    ChangeModesSchema,
    ConfigureProviderSchema,
    ConnectedResourceSchema,
    ConnectMatchingSchema,
    ConnectUpstreamSchema,
    ProviderSchema,
    toJson,
    UpstreamDetailsSchema,
    UpstreamProviderSchema,
    UpstreamSchema,
    UpstreamStateSchema,
    UpstreamTranslationSchema,
} from '../../api-schemas.js';
import { resourceTarget } from '../../services/context.js';
import {
    changeModes,
    checkUpstream,
    configureProvider,
    connectMatching,
    connectUpstream,
    disconnectUpstream,
    dismissUpdate,
    getUpstream,
    listProviders,
    listUpstreams,
    listUpstreamTranslations,
    refreshUpstreams,
} from '../../services/upstreams.js';
import { confirm, ConfirmationRequired, defineTool } from '../tool.js';
import { DONE, DoneSchema, pageSize, resourceKey } from './common.js';

const PUBLISHES =
    'From now on, updates would go to the public API without anyone looking at them first, unless something looks wrong. Ask the user first, then call this again with confirm: true.';

const cursor = z
    .string()
    .max(200)
    .optional()
    .describe('The `next` of the previous page');

export const upstreamTools = [
    defineTool({
        name: 'get_resource_upstream',
        title: 'See where a translation gets updates from',
        description:
            'Get the source of a translation, and its waiting update. `suggestions` are sources that have its ID.',
        kind: 'read',
        operations: ['getResourceUpstream'],
        input: z.object(resourceKey),
        output: UpstreamDetailsSchema,
        run: async (service, key) => {
            const { upstream, suggestions } = await getUpstream(service, key);
            return { upstream: upstream && toJson(upstream), suggestions };
        },
    }),
    defineTool({
        name: 'connect_resource_upstream',
        title: 'Keep a translation up to date',
        description:
            'Check a source of a translation every night. The mode "publish" needs `confirm`.',
        kind: 'destructive',
        operations: ['connectResourceUpstream'],
        input: ConnectUpstreamSchema.extend({ ...resourceKey, confirm }),
        output: UpstreamSchema,
        run: async (service, { confirm, kind, id, ...input }) => {
            if (input.mode === 'publish' && !confirm) {
                const { upstream } = await getUpstream(service, { kind, id });
                throw new ConfirmationRequired(PUBLISHES, {
                    resource: resourceTarget(kind, id),
                    now: upstream && toJson(upstream),
                    then: input,
                });
            }
            return toJson(await connectUpstream(service, { kind, id }, input));
        },
    }),
    defineTool({
        name: 'disconnect_resource_upstream',
        title: 'Stop updating a translation',
        description: 'Forget the source of a translation. Its revisions stay.',
        kind: 'write',
        operations: ['disconnectResourceUpstream'],
        input: z.object(resourceKey),
        output: DoneSchema,
        run: async (service, key) => {
            await disconnectUpstream(service, key);
            return DONE;
        },
    }),
    defineTool({
        name: 'check_resource_upstream',
        title: 'Look for an update now',
        description:
            'Check now, not at night. After a few minutes, get_resource_upstream says whether there is an update.',
        kind: 'write',
        operations: ['checkResourceUpstream'],
        input: z.object(resourceKey),
        output: DoneSchema,
        run: async (service, key) => {
            await checkUpstream(service, key);
            return DONE;
        },
    }),
    defineTool({
        name: 'dismiss_resource_update',
        title: 'Decide against an update',
        description:
            'Drop the waiting update, until the source changes again. To accept it, use publish_revision with its `pendingRevisionId`.',
        kind: 'write',
        operations: ['dismissResourceUpdate'],
        input: z.object(resourceKey),
        output: DoneSchema,
        run: async (service, key) => {
            await dismissUpdate(service, key);
            return DONE;
        },
    }),
    defineTool({
        name: 'list_upstreams',
        title: 'List the translations that get updates',
        description:
            'List the translations that have a source. The state "waiting" finds updates that someone has to look at.',
        kind: 'read',
        operations: ['listUpstreams'],
        input: z.object({
            state: UpstreamStateSchema.optional(),
            provider: UpstreamProviderSchema.optional(),
            cursor,
            limit: pageSize,
        }),
        output: z.object({
            upstreams: z.array(ConnectedResourceSchema),
            next: z.string().nullable(),
        }),
        run: async (service, { cursor, ...input }) => {
            const { upstreams, next } = await listUpstreams(service, {
                ...input,
                after: cursor,
            });
            return { upstreams: upstreams.map(toJson), next };
        },
    }),
    defineTool({
        name: 'list_upstream_translations',
        title: 'List what the sources have',
        description:
            'To add one, use create_resource with its `translationId`, then connect_resource_upstream.',
        kind: 'read',
        operations: ['listUpstreamTranslations'],
        input: z.object({
            provider: UpstreamProviderSchema.optional(),
            query: z
                .string()
                .max(100)
                .optional()
                .describe('Part of the ID or name, or a language code'),
            missing: z
                .boolean()
                .default(false)
                .describe('Only the ones that are not here yet'),
            after: z
                .object({
                    provider: UpstreamProviderSchema,
                    sourceId: z.string(),
                })
                .optional()
                .describe('The `next` of the previous page'),
            limit: pageSize,
        }),
        output: z.object({
            translations: z.array(UpstreamTranslationSchema),
            next: z
                .object({
                    provider: UpstreamProviderSchema,
                    sourceId: z.string(),
                })
                .nullable(),
        }),
        run: async (service, { missing, ...input }) => {
            const { translations, next } = await listUpstreamTranslations(
                service,
                { ...input, isMissing: missing }
            );
            return { translations: translations.map(toJson), next };
        },
    }),
    defineTool({
        name: 'list_upstream_providers',
        title: 'List the sources',
        description: 'Only for admins.',
        kind: 'read',
        operations: ['listUpstreamProviders'],
        input: z.object({}),
        output: z.object({ providers: z.array(ProviderSchema) }),
        run: async (service) => ({
            providers: (await listProviders(service)).map(toJson),
        }),
    }),
    defineTool({
        name: 'configure_upstream_provider',
        title: 'Choose who gets new translations',
        description: 'Only for admins. `newGroupId` can be null for nobody.',
        kind: 'write',
        operations: ['configureUpstreamProvider'],
        input: ConfigureProviderSchema.extend({
            provider: UpstreamProviderSchema,
        }),
        output: z.object({ providers: z.array(ProviderSchema) }),
        run: async (service, { provider, newGroupId }) => ({
            providers: (
                await configureProvider(service, provider, newGroupId)
            ).map(toJson),
        }),
    }),
    defineTool({
        name: 'refresh_upstreams',
        title: 'Look for all updates now',
        description: 'Only for admins.',
        kind: 'write',
        operations: ['refreshUpstreams'],
        input: z.object({}),
        output: DoneSchema,
        run: async (service) => {
            await refreshUpstreams(service);
            return DONE;
        },
    }),
    defineTool({
        name: 'connect_matching_upstreams',
        title: 'Connect a whole group',
        description:
            'Only for admins. Connects published translations whose ID and website match a source. "publish" needs `confirm`.',
        kind: 'destructive',
        operations: ['connectMatchingUpstreams'],
        input: ConnectMatchingSchema.extend({ confirm }),
        output: z.object({ connected: z.number().int() }),
        run: async (service, { confirm, groupId, mode }) => {
            if (mode === 'publish' && !confirm) {
                throw new ConfirmationRequired(PUBLISHES, { groupId, mode });
            }
            return await connectMatching(service, groupId, mode);
        },
    }),
    defineTool({
        name: 'change_upstream_modes',
        title: 'Change the mode of a whole group',
        description:
            'Only for admins. Changes connected translations. "publish" needs `confirm`.',
        kind: 'destructive',
        operations: ['changeUpstreamModes'],
        input: ChangeModesSchema.extend({ confirm }),
        output: z.object({ changed: z.number().int() }),
        run: async (service, { confirm, groupId, mode, includeOff }) => {
            if (mode === 'publish' && !confirm) {
                throw new ConfirmationRequired(PUBLISHES, { groupId, mode });
            }
            return await changeModes(service, groupId, mode, { includeOff });
        },
    }),
];
