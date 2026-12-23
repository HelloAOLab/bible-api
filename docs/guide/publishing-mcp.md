---
description: 'Let Claude or another MCP client upload, check, and publish Bible translations in the Free Use Bible API for you. Connect with a sign-in page or a personal access token.'
---

# Publish with an agent

The publisher has an MCP server, so Claude and other agents can do what you can do in the [dashboard](./publishing.md): create a translation, upload its files, explain the report, publish it, and go back to an earlier version.

This is a different server from the [Seed Bible MCP server](../sdks/mcp.md), which is for reading the Bible.

::: warning The publisher is being tested
What you publish goes to a test copy of the API for now, not to `bible.helloao.org`. The address below will change.
:::

## Before you start

- You need an account and a group. See [Join a group](./publishing.md#_1-join-a-group).
- Your account needs a password, because the page that connects an agent asks for it. If you sign in with a link or with another account such as Google, set one under **Account** → **Change your password**. Or use [a token](#connect-with-a-token) instead.

The address of the server is also under **Account** in the dashboard:

```text
https://fubapi-publisher-staging.ao-lab.workers.dev/mcp
```

## Connect Claude

In Claude on the web or in the desktop app:

1. Open the settings and go to **Connectors**.
2. Add a custom connector with the address above.
3. Choose **Connect**. A page of the publisher opens.
4. Sign in, and choose what Claude can do and in which groups.

In Claude Code, run this command. Then enter `/mcp` in Claude Code, and choose `publisher` to sign in.

```bash
claude mcp add --transport http publisher https://fubapi-publisher-staging.ao-lab.workers.dev/mcp
```

Other clients that support remote MCP servers with OAuth work in the same way. Enter the address as a "Streamable HTTP" server.

## Choose what the agent can do

| Permission | What it allows                                                       |
| ---------- | -------------------------------------------------------------------- |
| Read       | See your groups, their translations and files                        |
| Upload     | Create translations and versions, without publishing them            |
| Publish    | Publish versions, go back to earlier ones, and take translations out |
| Members    | Invite and remove people                                             |

An agent can never do more than you can. If you want to look at everything before it's published, leave out **Publish**, and publish in the dashboard yourself.

The agent has to confirm each step that changes what the public sees, or that can't be undone. The activity of your group shows what was done by an agent, and by which one.

## Try it

Ask for one of these:

- "Which translations does my group have, and which of them are published?"
- "Create the translation `hau_example` in my group from the USFM files at https://example.org/files.zip. Don't publish it."
- "Explain the errors in the last version of `hau_example`, and how to fix them."
- "What would change if I published version 3?"
- "Go back to version 2 of `hau_example`."

Agents that can't reach your files need an address to download them from, or you can upload them in the dashboard and let the agent do the rest.

The agent asks you for the license if you don't say what it is. Check what it enters before you publish.

## Connect with a token

Use a personal access token for scripts, and for agents that can't open a page to sign in.

1. In the dashboard, go to **Account** and choose what the token can do, and for how long.
2. Choose **Create token**, and copy it. It's only shown once.
3. Send it with every request, as the header `Authorization: Bearer fubp_…`.

In Claude Code, put the token in the environment variable `PUBLISHER_TOKEN` first, and run:

```bash
claude mcp add --transport http publisher https://fubapi-publisher-staging.ao-lab.workers.dev/mcp --header "Authorization: Bearer $PUBLISHER_TOKEN"
```

In PowerShell, write `$env:PUBLISHER_TOKEN` instead of `$PUBLISHER_TOKEN`.

Treat the token like a password. Don't paste it into a chat, and don't put it in files that you share. The same token works for the REST API of the publisher.

## Disconnect

Under **Account** in the dashboard, disconnect an agent or revoke a token. It stops working right away.
