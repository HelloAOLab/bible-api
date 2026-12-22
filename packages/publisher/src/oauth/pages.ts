import type { ConsentDescription } from '@cloudflare/workers-oauth-provider';
import { html } from 'hono/html';
import type { Scope } from '../db/schema.js';
import type { Me } from '../services/users.js';

// The pages that people see when they connect an MCP client. They work without JavaScript.
// `html` escapes everything that is put into it. Apps choose their own names, so that matters.

type Html = ReturnType<typeof html>;

const STYLE = `
:root { color-scheme: light dark; --line: #8886; --accent: #1f5fbf; }
@media (prefers-color-scheme: dark) { :root { --accent: #3d7de0; } }
* { box-sizing: border-box; }
body { font: 16px/1.5 system-ui, sans-serif; margin: 0 auto; max-width: 30rem; padding: 2.5rem 1.25rem; }
h1 { font-size: 1.4rem; line-height: 1.3; overflow-wrap: anywhere; }
fieldset { border: 1px solid var(--line); border-radius: .5rem; margin: 1.25rem 0; padding: .5rem 1rem 1rem; }
legend { font-weight: 600; padding: 0 .35rem; }
label { display: block; margin-top: .6rem; overflow-wrap: anywhere; }
label small { display: block; margin-left: 1.6rem; opacity: .75; }
input:not([type=checkbox]) { display: block; width: 100%; font: inherit; padding: .55rem .7rem; margin-top: .25rem; border: 1px solid var(--line); border-radius: .4rem; }
input[type=checkbox] { width: 1rem; height: 1rem; margin: 0 .35rem 0 0; vertical-align: -.1rem; }
button { font: inherit; padding: .6rem 1.2rem; border: 1px solid var(--line); border-radius: .4rem; background: none; color: inherit; cursor: pointer; }
button.main { background: var(--accent); border-color: var(--accent); color: #fff; }
button.link { border: 0; padding: 0; text-decoration: underline; }
.buttons { display: flex; gap: .75rem; margin-top: 1.25rem; }
.note { border-left: 3px solid var(--accent); padding: .1rem 0 .1rem .9rem; }
[role=alert] { border-left: 3px solid #c33; padding: .1rem 0 .1rem .9rem; }
`;

function page(title: string, content: Html | Promise<Html>) {
    return html`<!doctype html>
        <html lang="en">
            <head>
                <meta charset="utf-8" />
                <meta
                    name="viewport"
                    content="width=device-width, initial-scale=1"
                />
                <meta name="robots" content="noindex" />
                <title>${title} – Free Use Bible API</title>
                <link rel="stylesheet" href="/oauth/style.css" />
            </head>
            <body>
                <main>${content}</main>
            </body>
        </html>`;
}
export { STYLE };

export function messagePage(title: string, message: string) {
    return page(
        title,
        html`<h1>${title}</h1>
            <p>${message}</p>`
    );
}

export function signInPage(app: ConsentDescription, error?: string) {
    return page(
        'Sign in',
        html`<h1>Sign in to the Free Use Bible API publisher</h1>
            <p>
                <strong>${app.clientName}</strong> wants to use your account.
                You can decide what it may do in the next step.
            </p>
            ${error ? html`<p role="alert">${error}</p>` : ''}
            <form method="post">
                <label
                    >Email address
                    <input
                        type="email"
                        name="email"
                        autocomplete="username"
                        required
                        autofocus
                /></label>
                <label
                    >Password
                    <input
                        type="password"
                        name="password"
                        autocomplete="current-password"
                        required
                /></label>
                <div class="buttons">
                    <button class="main" name="action" value="sign-in">
                        Sign in
                    </button>
                </div>
            </form>`
    );
}

const SCOPES: Record<Scope, { label: string; description: string }> = {
    read: {
        label: 'Read',
        description: 'Your groups, their translations and who changed what',
    },
    write: {
        label: 'Edit',
        description: 'Create translations and upload new versions',
    },
    publish: {
        label: 'Publish',
        description:
            'Put versions into the public API, take them out, and delete them',
    },
    members: {
        label: 'Manage members',
        description: 'Invite and remove people in groups that you own',
    },
    admin: {
        label: 'Administer everything',
        description:
            'Everything that you can do as an admin, in every group. Only allow this if the app needs it right now',
    },
};

export interface ConsentOptions {
    app: ConsentDescription;
    handle: string;
    me: Me;
    scopes: { scope: Scope; checked: boolean }[];
    groups: { id: string; name: string }[];
}

export function consentPage({
    app,
    handle,
    me,
    scopes,
    groups,
}: ConsentOptions) {
    return page(
        'Connect an app',
        html`<h1>Let ${app.clientName} use your account?</h1>
            <p>
                ${
                    app.clientDomain
                        ? html`It is published by
                              <strong>${app.clientDomain}</strong>.`
                        : 'The app chose this name itself, and nobody has checked it.'
                }
                It gets access at <strong>${app.redirectHost}</strong>.
            </p>
            ${
                app.redirectIsLoopback
                    ? html`<p class="note">
                          This gives access to an app on your computer. Only
                          continue if you have just started connecting it
                          yourself.
                      </p>`
                    : ''
            }
            <form method="post">
                <input type="hidden" name="handle" value="${handle}" />
                <fieldset>
                    <legend>It may</legend>
                    ${scopes.map(
                        ({ scope, checked }) =>
                            html`<label
                                ><input
                                    type="checkbox"
                                    name="scope"
                                    value="${scope}"
                                    ${checked ? 'checked' : ''}
                                    ${scope === 'read' ? 'disabled' : ''}
                                />${SCOPES[scope].label}<small
                                    >${SCOPES[scope].description}</small
                                ></label
                            >`
                    )}
                </fieldset>
                <fieldset>
                    <legend>In these groups</legend>
                    <label
                        ><input
                            type="checkbox"
                            name="all-groups"
                            value="yes"
                            checked
                        />All of them<small
                            >Also the ones that you join later. If you tick any
                            below, it only gets those</small
                        ></label
                    >
                    ${groups.map(
                        ({ id, name }) =>
                            html`<label
                                ><input
                                    type="checkbox"
                                    name="group"
                                    value="${id}"
                                />${name}</label
                            >`
                    )}
                </fieldset>
                <div class="buttons">
                    <button class="main" name="action" value="allow">
                        Allow
                    </button>
                    <button name="action" value="deny">Don't allow</button>
                </div>
                <p>
                    You are signed in as
                    ${me.email ?? me.displayName ?? me.userId}.
                    <button class="link" name="action" value="sign-out">
                        Use another account
                    </button>
                </p>
            </form>`
    );
}
