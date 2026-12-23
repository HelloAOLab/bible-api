import type { AuthError } from '@supabase/auth-js';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { z } from 'zod';
import { loadProviders, PROVIDERS, type Provider } from '../api/config.js';
import { getAuth, type Config } from '../auth/session.js';
import { Button, Buttons } from '../components/action.js';
import { checkOnSubmit, useAppForm } from '../components/form.js';
import { Main, Notice, PageHeading, Section } from '../components/page.js';

type Mode = 'sign-in' | 'sign-up' | 'link' | 'reset';

const TEXTS = {
    'sign-in': { title: 'Sign in', button: 'Sign in' },
    'sign-up': { title: 'Create an account', button: 'Create account' },
    link: { title: 'Sign in with a link', button: 'Send me a link' },
    reset: { title: 'Set a new password', button: 'Send me a link' },
} as const satisfies Record<Mode, { title: string; button: string }>;

const MIN_PASSWORD_LENGTH = 8;
const email = z.email('Enter your email address');
export const newPassword = z
    .string()
    .min(MIN_PASSWORD_LENGTH, `Use at least ${MIN_PASSWORD_LENGTH} characters`);

const schemas = {
    'sign-in': z.object({
        email,
        password: z.string().min(1, 'Enter your password'),
    }),
    'sign-up': z.object({ email, password: newPassword }),
    link: z.object({ email, password: z.string() }),
    reset: z.object({ email, password: z.string() }),
} as const satisfies Record<Mode, z.ZodType>;

const messageOf = ({ code, message }: AuthError) =>
    code === 'invalid_credentials'
        ? 'The email address or the password is wrong.'
        : code === 'email_not_confirmed'
          ? 'Confirm your email address first. We sent you a link when you created your account.'
          : code === 'otp_disabled'
            ? 'There is no account with this email address.'
            : message;

export function SignInPage({
    config,
    problem,
    mode,
    redirect,
}: {
    config: Config;
    problem: string | null;
    mode: Mode;
    redirect: string | undefined;
}) {
    const navigate = useNavigate();
    const [error, setError] = useState<string | null>(problem);
    const [sentTo, setSentTo] = useState<string | null>(null);
    const isSetUp = config.supabasePublishableKey !== '';
    const usesPassword = mode === 'sign-in' || mode === 'sign-up';
    const { title, button } = TEXTS[mode];
    const back = new URL(redirect ?? '/', window.location.origin).href;

    const form = useAppForm({
        defaultValues: { email: '', password: '' },
        validationLogic: checkOnSubmit,
        validators: { onDynamic: schemas[mode] },
        onSubmit: async ({ value: { email, password } }) => {
            setError(null);
            const auth = getAuth();
            const { error, data } = await {
                'sign-in': () => auth.signInWithPassword({ email, password }),
                'sign-up': () =>
                    auth.signUp({
                        email,
                        password,
                        options: { emailRedirectTo: back },
                    }),
                link: () =>
                    auth.signInWithOtp({
                        email,
                        options: {
                            emailRedirectTo: back,
                            shouldCreateUser: false,
                        },
                    }),
                reset: () =>
                    auth.resetPasswordForEmail(email, {
                        redirectTo: `${window.location.origin}/account/password`,
                    }),
            }[mode]();
            if (error) {
                setError(messageOf(error));
            } else if ('session' in data && data.session) {
                await navigate({ href: redirect ?? '/', replace: true });
            } else {
                setSentTo(email);
            }
        },
    });

    return (
        <Main narrow>
            <p className="text-muted-foreground">
                Free Use Bible API publisher
            </p>
            <PageHeading title={title} />
            {redirect?.startsWith('/invites/') && (
                <Notice>
                    <p>
                        You have an invite. Sign in or create an account with
                        the email address that it was sent to.
                    </p>
                </Notice>
            )}
            {error && <Notice tone="bad">{error}</Notice>}
            {!isSetUp ? null : sentTo ? (
                <Notice tone="good">
                    <p>
                        We sent a link to {sentTo}. Open it in this browser. If
                        it isn’t there after a few minutes, look in your spam
                        folder.
                    </p>
                </Notice>
            ) : (
                <>
                    <Section>
                        <form.AppForm>
                            <form.Form>
                                <form.AppField name="email">
                                    {(field) => (
                                        <field.TextField
                                            label="Email address"
                                            type="email"
                                            autoComplete="username"
                                        />
                                    )}
                                </form.AppField>
                                {usesPassword && (
                                    <form.AppField name="password">
                                        {(field) => (
                                            <field.TextField
                                                label="Password"
                                                type="password"
                                                autoComplete={
                                                    mode === 'sign-in'
                                                        ? 'current-password'
                                                        : 'new-password'
                                                }
                                            />
                                        )}
                                    </form.AppField>
                                )}
                                <form.SubmitButton>{button}</form.SubmitButton>
                            </form.Form>
                        </form.AppForm>
                    </Section>
                    {usesPassword && <Providers config={config} back={back} />}
                    <OtherModes mode={mode} redirect={redirect} />
                </>
            )}
        </Main>
    );
}

function Providers({ config, back }: { config: Config; back: string }) {
    const { data = [] } = useQuery({
        queryKey: ['providers'],
        queryFn: () => loadProviders(config),
    });
    return (
        data.length > 0 && (
            <Buttons>
                {data.map((name) => (
                    <Button
                        key={name}
                        onClick={() =>
                            void getAuth().signInWithOAuth({
                                provider: name as Provider,
                                options: { redirectTo: back },
                            })
                        }
                    >
                        Continue with {PROVIDERS[name as Provider]}
                    </Button>
                ))}
            </Buttons>
        )
    );
}

const OTHER_MODES = {
    'sign-in': 'Sign in with a password',
    'sign-up': 'Create an account',
    link: 'Get a link to sign in instead',
    reset: 'Forgot your password?',
} as const satisfies Record<Mode, string>;

function OtherModes({
    mode,
    redirect,
}: {
    mode: Mode;
    redirect: string | undefined;
}) {
    return (
        <ul className="flex flex-col gap-2">
            {(Object.keys(OTHER_MODES) as Mode[])
                .filter((other) => other !== mode)
                .map((other) => (
                    <li key={other}>
                        <Link
                            to="/sign-in"
                            search={{
                                ...(redirect && { redirect }),
                                ...(other !== 'sign-in' && { mode: other }),
                            }}
                        >
                            {OTHER_MODES[other]}
                        </Link>
                    </li>
                ))}
        </ul>
    );
}
