---
title: Use Seed Bible with AI
description: 'Connect Claude, ChatGPT, VS Code, Cursor, Claude Code, Codex, or another AI assistant to Seed Bible over MCP, step by step: research with exact verses from 1,500+ translations, or sign in and have it build a custom Bible for your ministry.'
---

# Use Seed Bible with AI

Connect Claude, ChatGPT, or any other AI assistant that supports MCP, and it can look up verses, read whole chapters, find the verse of the day, and link you to them on [Seed Bible](https://seedbible.org). It quotes the actual text instead of recalling it from memory.

Seed Bible's MCP server has two addresses, for two kinds of work:

| | Research with the Bible | Build a custom Bible |
|---|---|---|
| **What your assistant can do** | Read exact verses and chapters in 1,500+ translations, including the Hebrew and Greek originals, find translations, give the verse of the day, and link to passages on Seed Bible | All of that, plus act in your Seed Bible account: create and run your ministry or church's own Bible, its branding, and its library of sermons and videos |
| **Address** | `https://mcp.seedbible.io/mcp` | `https://mcp.seedbible.io/account/mcp` |
| **Account** | None: free, no sign-in or API key | Your free Seed Bible account (we email you a code) |
| **Learn more** | [Research with the Bible MCP](./research.md) | [Build a custom Bible with AI](./custom-bible.md) |

Not sure which you need? Start with research: it needs no account, and you can [connect your account](#connect-your-seed-bible-account) later.

## What is MCP?

MCP ([Model Context Protocol](https://modelcontextprotocol.io)) is a standard way to plug tools into an AI assistant, a bit like installing an app on your phone. Once you add Seed Bible, your assistant can fetch Bible text on its own whenever a question needs it.

That matters because a model answering from memory can misquote a verse or mix up translations. With Seed Bible connected, it reads the passage from the [Free Use Bible API](../../guide/getting-started.md) and quotes it word for word.

## Set it up

Pick your app. Each one takes about a minute. Apps marked **No code** can be set up entirely from their settings screens: copy this address and paste it in.

```
https://mcp.seedbible.io/mcp
```

<AppTabs>

<AppTab title="Claude" no-code>

Add it once on claude.ai or in the Claude desktop app, and it's available everywhere you use Claude, including the mobile apps.

1. Go to **Customize → Connectors** (or open [claude.ai/customize/connectors](https://claude.ai/customize/connectors)).
2. Click **+ Add**, then **Add custom connector**.
3. Name it **Seed Bible**, paste the address `https://mcp.seedbible.io/mcp`, and click **Continue**.
4. Under **Authentication**, choose **No sign in**. Leave **Request headers** empty.
5. Click **Add**.
6. In a chat, click **+** at the lower left, open **Connectors**, and turn on Seed Bible.

Free plans can add one custom connector. On Team and Enterprise plans, an owner adds it first under **Organization settings → Connectors**; members then click **Connect** next to it in **Customize → Connectors**.

</AppTab>
<AppTab title="ChatGPT" no-code>

1. Open **Settings → Apps & Connectors → Advanced settings** and turn on **Developer mode**.
2. Back in **Apps & Connectors**, click **Create**.
3. Name it **Seed Bible** and paste the address `https://mcp.seedbible.io/mcp` as the **MCP Server URL**.
4. Set **Authentication** to **No authentication**, confirm that you trust the app, and click **Create**.
5. In a chat, click **+**, open **Developer mode**, and pick Seed Bible.

ChatGPT renames these menus often. If the steps don't match, search ChatGPT's help pages for "developer mode". If your ChatGPT account is through work or church (a Business, Enterprise, or Edu plan), whoever manages the account has to allow Developer mode first.

</AppTab>
<AppTab title="VS Code" no-code>

1. Open the Command Palette (<kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd>, or <kbd>⌘</kbd>+<kbd>Shift</kbd>+<kbd>P</kbd> on a Mac).
2. Run **MCP: Add Server…** and choose **HTTP**.
3. Paste the address `https://mcp.seedbible.io/mcp`.
4. Name it **seed-bible**, then choose **Global** (every project) or **Workspace** (this project only).
5. Open Copilot Chat, switch to **Agent** mode, and ask about a passage.

::: details Or with a config file
Add this to `.vscode/mcp.json` in your project:

```json
{
    "servers": {
        "seed-bible": {
            "type": "http",
            "url": "https://mcp.seedbible.io/mcp"
        }
    }
}
```
:::

</AppTab>
<AppTab title="Cursor">

1. Open **Cursor Settings → Tools & MCP** and click **New MCP Server**. Cursor opens its `mcp.json` file (`~/.cursor/mcp.json`, used in every project).
2. Paste this in and save:

   ```json
   {
       "mcpServers": {
           "seed-bible": {
               "url": "https://mcp.seedbible.io/mcp"
           }
       }
   }
   ```

Back in **Tools & MCP**, Seed Bible should appear with a green dot. To use it in one project only, put the same file at `.cursor/mcp.json` in that project instead.

</AppTab>
<AppTab title="Claude Code">

Run this in your terminal:

```bash
claude mcp add --transport http seed-bible https://mcp.seedbible.io/mcp
```

Add `--scope user` to use it in every project, not just the current one. Run `/mcp` inside Claude Code to check that it's connected.

</AppTab>
<AppTab title="Codex">

Run this in your terminal:

```bash
codex mcp add seed-bible --url https://mcp.seedbible.io/mcp
```

Run `/mcp` inside Codex to check that it's connected. The Codex IDE extension reads the same settings, so this also sets it up there.

::: details Or with a config file
Add this to `~/.codex/config.toml`:

```toml
[mcp_servers.seed-bible]
url = "https://mcp.seedbible.io/mcp"
```
:::

</AppTab>
<AppTab title="Other apps" no-code>

Most apps that support remote MCP servers have a settings screen to add one, often under a name like **Connectors**, **Integrations**, **Tools**, or **MCP servers**. Give it these details:

| Setting | What to enter |
|---|---|
| **Name** | Seed Bible |
| **Address (URL)** | `https://mcp.seedbible.io/mcp` |
| **Type** | Remote / HTTP (Streamable HTTP) |
| **Authentication** | None |

If your app doesn't have any of these settings, it can't connect to Seed Bible yet. You can still give it an [AI system prompt](../guide/integration-reference.md#part-3-ai-system-prompts) so it hands out Seed Bible links.

::: details Or with a config file
If an app only supports local (stdio) servers in a config file, bridge to Seed Bible with [mcp-remote](https://www.npmjs.com/package/mcp-remote):

```json
{
    "mcpServers": {
        "seed-bible": {
            "command": "npx",
            "args": ["-y", "mcp-remote", "https://mcp.seedbible.io/mcp"]
        }
    }
}
```
:::

</AppTab>
</AppTabs>

## Check that it works

Start a new chat and ask: **"What's today's verse of the day? Include a Seed Bible link."**

- **It's working** if your assistant replies with a verse and a link starting with `seedbible.org`. Some apps also show a small note that it used Seed Bible.
- **It's not working** if it apologizes that it can't look things up, or answers without a link. Check that Seed Bible is turned on for that chat, then try again in a new chat.

## Things to try

You don't need special commands. Ask in your own words, and your assistant uses Seed Bible when it helps:

- "What does Psalm 23 say in the World English Bible?"
- "Show me John 1:1 in the original Greek."
- "What's the verse of the day for Christmas?"
- "Which Spanish Bibles can you read from?"
- "Give me a link to read Romans 8 on Seed Bible."

For more, and everything your assistant can do, see [Research with the Bible MCP](./research.md).

## Connect your Seed Bible account

A [Custom Branding](../use-cases.md#give-your-ministry-or-church-its-own-bible) gives your ministry or church its own Seed Bible, with your name, logo, colors, fonts, and default translation, and a library of your sermons, videos, and articles beside the passages they're about. To let your assistant set it up and run it for you, connect this address instead, the same way as above:

```
https://mcp.seedbible.io/account/mcp
```

It has every Bible tool too. Instead of choosing no authentication, let your app sign you in: it opens the Seed Bible sign-in page, where you enter your email and then the code we email you. You don't need an API key or a password. In Claude Code, run:

```bash
claude mcp add --transport http seed-bible-account https://mcp.seedbible.io/account/mcp
```

Then type `/mcp`, choose `seed-bible-account`, and sign in.

Then try: **"Make my church a Custom Branding called Grace Fellowship, with our logo from https://example.org/logo.png and navy and gold colors."** See [Build a custom Bible with AI](./custom-bible.md) for everything it can do.

## Related

- **Writing with AI?** Have your assistant [link every Bible reference](../integrate/README.md#for-ai-assistants) it writes to Seed Bible. That needs no MCP connection.
- **Running a ministry chatbot?** Paste an [AI system prompt](../guide/integration-reference.md#part-3-ai-system-prompts) into it so it hands out reading links.
- **Building an AI assistant inside Seed Bible?** An extension can add a chat assistant beside the passage. See [Build extensions](../extensions/README.md).
- **Running your own server?** See [self-hosting](../../sdks/mcp.md#self-hosting) on the MCP server page.
