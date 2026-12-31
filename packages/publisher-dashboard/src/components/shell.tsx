import { createLink, Link, Outlet, useNavigate } from '@tanstack/react-router';
import {
    createContext,
    use,
    useEffect,
    useMemo,
    type ComponentProps,
    type ReactNode,
} from 'react';
import { api, queryClient, type Schemas } from '../api/client.js';
import { permissionsOf, type Permissions } from '../auth/permissions.js';
import { getAuth, useSession } from '../auth/session.js';
import { Button } from './action.js';
import { Loaded, Main } from './page.js';

type Me = Schemas['Me'];
const MeContext = createContext<{ me: Me; can: Permissions } | null>(null);

/** Gets who is signed in, and what they can do. */
export function useMe() {
    const value = use(MeContext);
    if (!value) {
        throw new Error('Nobody is signed in');
    }
    return value;
}

/** What is around every page for people who are signed in. */
export function Shell() {
    const session = useSession();
    const navigate = useNavigate();
    useEffect(() => {
        // Also if it happened in another tab, or the session has ended.
        if (!session) {
            queryClient.clear();
            void navigate({ to: '/sign-in' });
        }
    }, [session, navigate]);
    return session && <SignedIn key={session.user.id} />;
}

function SignedIn() {
    const query = api.useQuery('get', '/v1/me');
    return (
        <>
            <a
                className="absolute -top-40 left-4 z-10 bg-background px-3 py-2 focus:top-2"
                href="#content"
            >
                Skip to the content
            </a>
            <Header me={query.data} />
            <Main>
                <Loaded query={query}>
                    {(me) => (
                        <MeProvider me={me}>
                            <Outlet />
                        </MeProvider>
                    )}
                </Loaded>
            </Main>
        </>
    );
}

function MeProvider({ me, children }: { me: Me; children: ReactNode }) {
    const value = useMemo(() => ({ me, can: permissionsOf(me) }), [me]);
    return <MeContext value={value}>{children}</MeContext>;
}

const NAV_LINK =
    'rounded-md px-2.5 py-1.5 font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground data-[status=active]:bg-muted data-[status=active]:text-foreground';

/** Links to the parts of the dashboard, or of a page. The one that people are on stands out. */
export function Nav({
    label,
    children,
}: {
    label: string;
    children: ReactNode;
}) {
    return (
        <nav aria-label={label} className="flex flex-wrap gap-1">
            {children}
        </nav>
    );
}

export const NavLink = createLink((props: ComponentProps<'a'>) => (
    <a {...props} data-slot="nav-link" className={NAV_LINK} />
));

function Header({ me }: { me: Me | undefined }) {
    return (
        <header className="border-b">
            <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-2.5">
                <Link
                    to="/"
                    data-slot="name"
                    className="mr-auto font-semibold sm:mr-0"
                >
                    Free Use Bible API{' '}
                    <span className="font-normal text-muted-foreground">
                        publisher
                    </span>
                </Link>
                <div className="order-last basis-full sm:order-none sm:flex-1 sm:basis-auto">
                    <Nav label="Main">
                        <NavLink to="/" activeOptions={{ exact: true }}>
                            Groups
                        </NavLink>
                        <NavLink
                            to="/resources"
                            activeOptions={{ includeSearch: false }}
                        >
                            Translations
                        </NavLink>
                        <NavLink
                            to="/updates"
                            activeOptions={{ includeSearch: false }}
                        >
                            Updates
                        </NavLink>
                        <NavLink
                            to="/proposals"
                            activeOptions={{ includeSearch: false }}
                        >
                            Proposals
                        </NavLink>
                        <NavLink to="/approvals">Approvals</NavLink>
                        {me?.isAdmin && (
                            <>
                                <NavLink to="/admins">Admins</NavLink>
                                <NavLink to="/audit">Activity</NavLink>
                            </>
                        )}
                        <NavLink to="/account">Account</NavLink>
                    </Nav>
                </div>
                <Button
                    onClick={() => void getAuth().signOut({ scope: 'local' })}
                >
                    Sign out
                </Button>
            </div>
        </header>
    );
}
