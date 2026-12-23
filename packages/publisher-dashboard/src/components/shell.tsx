import { Link, Outlet, useNavigate } from '@tanstack/react-router';
import { createContext, use, useEffect, useMemo, type ReactNode } from 'react';
import { api, queryClient, type Schemas } from '../api/client.js';
import { permissionsOf, type Permissions } from '../auth/permissions.js';
import { getAuth, useSession } from '../auth/session.js';
import { Button } from './action.js';
import { Loaded } from './page.js';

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
            <a className="skip" href="#content">
                Skip to the content
            </a>
            <Header me={query.data} />
            <main id="content">
                <Loaded query={query}>
                    {(me) => (
                        <MeProvider me={me}>
                            <Outlet />
                        </MeProvider>
                    )}
                </Loaded>
            </main>
        </>
    );
}

function MeProvider({ me, children }: { me: Me; children: ReactNode }) {
    const value = useMemo(() => ({ me, can: permissionsOf(me) }), [me]);
    return <MeContext value={value}>{children}</MeContext>;
}

function Header({ me }: { me: Me | undefined }) {
    return (
        <header className="site">
            <Link to="/" className="name">
                Free Use Bible API <span>publisher</span>
            </Link>
            <nav aria-label="Main">
                <Link to="/" activeOptions={{ exact: true }}>
                    Groups
                </Link>
                <Link to="/resources" activeOptions={{ includeSearch: false }}>
                    Translations
                </Link>
                <Link to="/approvals">Approvals</Link>
                {me?.isAdmin && (
                    <>
                        <Link to="/admins">Admins</Link>
                        <Link to="/audit">Activity</Link>
                    </>
                )}
                <Link to="/account">Account</Link>
            </nav>
            <Button
                look="link"
                onClick={() => void getAuth().signOut({ scope: 'local' })}
            >
                Sign out
            </Button>
        </header>
    );
}
