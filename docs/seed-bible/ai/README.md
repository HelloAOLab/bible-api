---
title: Use Seed Bible with AI
description: 'Connect Claude, ChatGPT, Cursor, Claude Code, or another AI assistant to Seed Bible over MCP: research with exact verses from 1,500+ translations, or sign in and have it build a custom Bible for your ministry.'
---

# Use Seed Bible with AI

Seed Bible has an [MCP](https://modelcontextprotocol.io) server, so the AI assistant you already use (Claude, ChatGPT, Cursor, VS Code, Claude Code, Codex, and others) can work with the Bible directly instead of quoting it from memory. It has two addresses, for two kinds of work:

| | Research with the Bible MCP | Build a custom Bible |
|---|---|---|
| **What your assistant can do** | Read exact verses and chapters in 1,500+ translations, find translations, give the verse of the day, and link to passages on Seed Bible | All of that, plus act in your Seed Bible account: create and run your ministry or church's own Bible, its branding, and its content library |
| **Address** | `https://mcp.seedbible.io/mcp` | `https://mcp.seedbible.io/account/mcp` |
| **Account** | None: free, no sign-in or key | Your free Seed Bible account (email sign-in) |
| **Guide** | [Research with the Bible MCP](./research.md) | [Build a custom Bible with AI](./custom-bible.md) |

Not sure which you need? Start with research: it needs no account, and you can add the account address later.

## Quick start

In Claude, ChatGPT, and most other AI apps, add a custom connector (in Claude and ChatGPT, under **Settings → Connectors**) with one of the addresses above. In Claude Code, run:

```bash
claude mcp add --transport http seed-bible https://mcp.seedbible.io/mcp
```

Then ask in your own words, such as **"What's today's verse of the day? Include a Seed Bible link."** Step-by-step setup for each app, written for people who have never added a connector, is in the [integration reference](../guide/integration-reference.md#part-4-connecting-your-ai-to-the-seed-bible-mcp-server). Configuration for coding tools (Codex, Cursor, VS Code, Gemini CLI) is on the [MCP server page](../../sdks/mcp.md#connect-your-ai-tool).

## Related

- **Writing with AI?** Have your assistant [link every Bible reference](../integrate/README.md#for-ai-assistants) it writes to Seed Bible. That needs no MCP connection.
- **Running a ministry chatbot?** Paste an [AI system prompt](../guide/integration-reference.md#part-3-ai-system-prompts) into it so it hands out reading links.
- **Building an AI assistant inside Seed Bible?** An extension can add a chat assistant beside the passage. See [Build extensions](../extensions/README.md).
