import { UPSTREAM_PROVIDERS } from '@helloao/publisher/upstreams.js';
import {
    createRootRouteWithContext,
    createRoute,
    createRouter,
    Link,
    Outlet,
    redirect,
} from '@tanstack/react-router';
import { z } from 'zod';
import type { Config } from './auth/session.js';
import { isSignedIn } from './auth/session.js';
import { ErrorNotice, PageHeading, Main } from './components/page.js';
import { Shell } from './components/shell.js';
import { AccountPage, PasswordPage } from './pages/account.js';
import { AdminsPage } from './pages/admins.js';
import { ApprovalsPage } from './pages/approvals.js';
import { AuditPage } from './pages/audit.js';
import { ChangesPage } from './pages/changes.js';
import {
    GroupAuditPage,
    GroupMembersPage,
    GroupResourcesPage,
    GroupSettingsPage,
} from './pages/group.js';
import { GroupsPage, NewGroupPage } from './pages/groups.js';
import { InvitePage } from './pages/invite.js';
import { PreviewPage } from './pages/preview.js';
import { ProposalPage, ProposalsPage } from './pages/proposals.js';
import { PublishPage } from './pages/publish.js';
import { NewResourcePage, ResourcesPage } from './pages/resources.js';
import { ResourcePage, ResourceSettingsPage } from './pages/resource.js';
import { RevisionPage } from './pages/revision.js';
import { SignInPage } from './pages/sign-in.js';
import { SourcePage } from './pages/source.js';
import {
    AvailablePage,
    UpdateSettingsPage,
    UpdatesPage,
} from './pages/updates.js';

// Every address, with its parameters. Links to anything else don't compile.

interface RouterContext {
    config: Config;
    /** What went wrong with the link that led here, if anything did. */
    signInProblem: string | null;
}

/** A path in the dashboard. Anything else could lead people away after they sign in. */
const localPath = z.string().refine((path) => {
    const { origin } = window.location;
    return path.startsWith('/') && new URL(path, origin).origin === origin;
});

const kind = z.enum(['translation', 'commentary', 'dataset', 'author']);
const provider = z.enum(UPSTREAM_PROVIDERS);

const rootRoute = createRootRouteWithContext<RouterContext>()({
    component: Outlet,
    errorComponent: ({ error }) => (
        <Main>
            <h1>Something went wrong</h1>
            <ErrorNotice error={error} />
            <p>
                <a href="/">Start again</a>
            </p>
        </Main>
    ),
    notFoundComponent: () => (
        <Main>
            <h1>There is no such page</h1>
            <p>
                <Link to="/">Go to your groups</Link>
            </p>
        </Main>
    ),
});

const signInRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: '/sign-in',
    // Supabase adds its own parameters to the links that it sends.
    validateSearch: z.object({
        redirect: localPath.optional().catch(undefined),
        mode: z.enum(['sign-up', 'link', 'reset']).optional().catch(undefined),
    }),
    beforeLoad: ({ search }) => {
        if (isSignedIn()) {
            throw redirect({ href: search.redirect ?? '/', replace: true });
        }
    },
    component: function SignIn() {
        const { config, signInProblem } = signInRoute.useRouteContext();
        const { mode, redirect } = signInRoute.useSearch();
        return (
            <SignInPage
                key={mode ?? 'sign-in'}
                config={config}
                problem={signInProblem}
                mode={mode ?? 'sign-in'}
                redirect={redirect}
            />
        );
    },
});

/** Everything that people have to be signed in for. */
const appRoute = createRoute({
    getParentRoute: () => rootRoute,
    id: 'app',
    beforeLoad: ({ location }) => {
        if (!isSignedIn()) {
            throw redirect({
                to: '/sign-in',
                search:
                    location.href === '/' ? {} : { redirect: location.href },
                replace: true,
            });
        }
    },
    component: Shell,
});

const page = { getParentRoute: () => appRoute } as const;

const groupsRoute = createRoute({ ...page, path: '/', component: GroupsPage });

const newGroupRoute = createRoute({
    ...page,
    path: '/groups/new',
    component: NewGroupPage,
});

const groupRoute = createRoute({
    ...page,
    path: '/groups/$groupId',
    component: function Group() {
        return <GroupResourcesPage {...groupRoute.useParams()} />;
    },
});

const groupMembersRoute = createRoute({
    ...page,
    path: '/groups/$groupId/members',
    component: function GroupMembers() {
        return <GroupMembersPage {...groupMembersRoute.useParams()} />;
    },
});

const groupSettingsRoute = createRoute({
    ...page,
    path: '/groups/$groupId/settings',
    component: function GroupSettings() {
        return <GroupSettingsPage {...groupSettingsRoute.useParams()} />;
    },
});

const auditSearch = z.object({
    before: z.number().int().positive().optional().catch(undefined),
    target: z.string().max(200).optional().catch(undefined),
});

const groupAuditRoute = createRoute({
    ...page,
    path: '/groups/$groupId/audit',
    validateSearch: auditSearch,
    component: function GroupAudit() {
        return (
            <GroupAuditPage
                {...groupAuditRoute.useParams()}
                {...groupAuditRoute.useSearch()}
            />
        );
    },
});

const resourcesRoute = createRoute({
    ...page,
    path: '/resources',
    validateSearch: z.object({
        q: z.string().max(100).optional().catch(undefined),
        kind: kind.optional().catch(undefined),
        status: z
            .enum(['draft', 'published', 'unpublished', 'deleted'])
            .optional()
            .catch(undefined),
        cursor: z.string().optional().catch(undefined),
    }),
    component: function Resources() {
        return <ResourcesPage search={resourcesRoute.useSearch()} />;
    },
});

const newResourceRoute = createRoute({
    ...page,
    path: '/resources/new',
    validateSearch: z.object({
        kind: z
            .enum(['commentary', 'dataset', 'author'])
            .optional()
            .catch(undefined),
        group: z.uuid().optional().catch(undefined),
        id: z.string().max(100).optional().catch(undefined),
        /** Where its text comes from. */
        provider: provider.optional().catch(undefined),
        sourceId: z.string().max(100).optional().catch(undefined),
    }),
    component: function NewResource() {
        const { config } = newResourceRoute.useRouteContext();
        const {
            kind = 'translation',
            group,
            id,
            provider,
            sourceId,
        } = newResourceRoute.useSearch();
        return (
            <NewResourcePage
                // The form starts again with the other kind.
                key={kind}
                kind={kind}
                group={group}
                id={id}
                source={
                    provider && sourceId ? { provider, sourceId } : undefined
                }
                available={config.targets}
            />
        );
    },
});

const resourceParams = {
    parse: (params: { kind: string; id: string }) => ({
        ...params,
        kind: kind.parse(params.kind),
    }),
    stringify: ({ kind, id }: { kind: string; id: string }) => ({ kind, id }),
};

const resourceRoute = createRoute({
    ...page,
    path: '/resources/$kind/$id',
    params: resourceParams,
    component: function Resource() {
        return <ResourcePage {...resourceRoute.useParams()} />;
    },
});

const resourceSettingsRoute = createRoute({
    ...page,
    path: '/resources/$kind/$id/settings',
    params: resourceParams,
    component: function ResourceSettings() {
        const { config } = resourceSettingsRoute.useRouteContext();
        return (
            <ResourceSettingsPage
                {...resourceSettingsRoute.useParams()}
                available={config.targets}
            />
        );
    },
});

const sourceRoute = createRoute({
    ...page,
    path: '/resources/$kind/$id/sources/$number',
    params: {
        parse: ({
            number,
            ...params
        }: {
            kind: string;
            id: string;
            number: string;
        }) => ({
            ...resourceParams.parse(params),
            number: z.coerce.number().int().positive().parse(number),
        }),
        stringify: ({
            kind,
            id,
            number,
        }: {
            kind: string;
            id: string;
            number: number;
        }) => ({ kind, id, number: String(number) }),
    },
    component: function Source() {
        return <SourcePage {...sourceRoute.useParams()} />;
    },
});

const revisionRoute = createRoute({
    ...page,
    path: '/revisions/$revisionId',
    component: function Revision() {
        const { revisionId } = revisionRoute.useParams();
        return <RevisionPage key={revisionId} revisionId={revisionId} />;
    },
});

const previewRoute = createRoute({
    ...page,
    path: '/revisions/$revisionId/preview',
    component: function Preview() {
        return <PreviewPage {...previewRoute.useParams()} />;
    },
});

const changesRoute = createRoute({
    ...page,
    path: '/revisions/$revisionId/changes',
    validateSearch: z.object({
        against: z.enum(['live']).optional().catch(undefined),
    }),
    component: function Changes() {
        const { revisionId } = changesRoute.useParams();
        const { against = 'previous' } = changesRoute.useSearch();
        return (
            <ChangesPage
                key={`${revisionId} ${against}`}
                revisionId={revisionId}
                against={against}
            />
        );
    },
});

const publishRoute = createRoute({
    ...page,
    path: '/revisions/$revisionId/publish',
    component: function Publish() {
        const { revisionId } = publishRoute.useParams();
        return <PublishPage key={revisionId} revisionId={revisionId} />;
    },
});

const approvalsRoute = createRoute({
    ...page,
    path: '/approvals',
    validateSearch: z.object({
        state: z
            .enum(['approved', 'rejected', 'withdrawn', 'revoked'])
            .optional()
            .catch(undefined),
    }),
    component: function Approvals() {
        return (
            <ApprovalsPage
                state={approvalsRoute.useSearch().state ?? 'pending'}
            />
        );
    },
});

const proposalsRoute = createRoute({
    ...page,
    path: '/proposals',
    validateSearch: z.object({
        show: z
            .enum(['own', 'accepted', 'rejected', 'expired'])
            .optional()
            .catch(undefined),
    }),
    component: function Proposals() {
        return (
            <ProposalsPage
                show={proposalsRoute.useSearch().show ?? 'submitted'}
            />
        );
    },
});

const proposalRoute = createRoute({
    ...page,
    path: '/proposals/$proposalId',
    component: function Proposal() {
        const { proposalId } = proposalRoute.useParams();
        return <ProposalPage key={proposalId} proposalId={proposalId} />;
    },
});

const updatesRoute = createRoute({
    ...page,
    path: '/updates',
    validateSearch: z.object({
        state: z.enum(['failed', 'all']).optional().catch(undefined),
        cursor: z.string().max(200).optional().catch(undefined),
    }),
    component: function Updates() {
        const { state = 'waiting', cursor } = updatesRoute.useSearch();
        return <UpdatesPage state={state} cursor={cursor} />;
    },
});

const availableRoute = createRoute({
    ...page,
    path: '/updates/available',
    validateSearch: z.object({
        q: z.string().max(100).optional().catch(undefined),
        cursor: z.string().max(200).optional().catch(undefined),
    }),
    component: function Available() {
        return <AvailablePage search={availableRoute.useSearch()} />;
    },
});

const updateSettingsRoute = createRoute({
    ...page,
    path: '/updates/settings',
    component: UpdateSettingsPage,
});

const inviteRoute = createRoute({
    ...page,
    path: '/invites/$token',
    component: function Invite() {
        return <InvitePage {...inviteRoute.useParams()} />;
    },
});

const accountRoute = createRoute({
    ...page,
    path: '/account',
    component: function Account() {
        const { config } = accountRoute.useRouteContext();
        return <AccountPage mcpUrl={config.mcpUrl} />;
    },
});

const passwordRoute = createRoute({
    ...page,
    path: '/account/password',
    component: PasswordPage,
});

const adminsRoute = createRoute({
    ...page,
    path: '/admins',
    component: AdminsPage,
});

const auditRoute = createRoute({
    ...page,
    path: '/audit',
    validateSearch: auditSearch,
    component: function Audit() {
        return (
            <>
                <PageHeading title="Activity" />
                <AuditPage {...auditRoute.useSearch()} />
            </>
        );
    },
});

export const router = createRouter({
    routeTree: rootRoute.addChildren([
        signInRoute,
        appRoute.addChildren([
            groupsRoute,
            newGroupRoute,
            groupRoute,
            groupMembersRoute,
            groupSettingsRoute,
            groupAuditRoute,
            resourcesRoute,
            newResourceRoute,
            resourceRoute,
            resourceSettingsRoute,
            sourceRoute,
            revisionRoute,
            previewRoute,
            changesRoute,
            publishRoute,
            approvalsRoute,
            proposalsRoute,
            proposalRoute,
            updatesRoute,
            availableRoute,
            updateSettingsRoute,
            inviteRoute,
            accountRoute,
            passwordRoute,
            adminsRoute,
            auditRoute,
        ]),
    ]),
    // main.tsx sets it before anything is shown.
    context: undefined as unknown as RouterContext,
    scrollRestoration: true,
});

declare module '@tanstack/react-router' {
    interface Register {
        router: typeof router;
    }
}
