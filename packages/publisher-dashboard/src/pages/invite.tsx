import { useNavigate } from '@tanstack/react-router';
import { api } from '../api/client.js';
import { Button } from '../components/action.js';
import { ErrorNotice, PageHeading } from '../components/page.js';
import { useMe } from '../components/shell.js';

export function InvitePage({ token }: { token: string }) {
    const { me } = useMe();
    const navigate = useNavigate();
    const accept = api.useMutation('post', '/v1/invites/{token}/accept', {
        onSuccess: ({ groupId }) =>
            navigate({ to: '/groups/$groupId', params: { groupId } }),
    });
    return (
        <>
            <PageHeading title="You’re invited to a group" />
            <p>
                The members of a group publish translations together. You are
                signed in as <strong>{me.email}</strong>. The invite only works
                for the email address that it was sent to.
            </p>
            <ErrorNotice error={accept.error} />
            <Button
                look="main"
                busy={accept.isPending}
                onClick={() => {
                    accept.mutate({ params: { path: { token } } });
                }}
            >
                Join the group
            </Button>
        </>
    );
}
