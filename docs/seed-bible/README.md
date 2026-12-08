---
title: Seed Bible
description: 'Link to and embed Seed Bible on your site, use it from your AI assistant over MCP, or build sandboxed extensions for it. Start here to find the right guide.'
---

# Seed Bible docs

[Seed Bible](https://seedbible.org) is AO Lab's free, open-source Bible. Because faith is lived together, it's also collaborative and extensible, and it's built especially for small communities: the groups of 3, 4 or 12 where people do life together, such as house churches and small groups. Anyone can read it from a link, with no app to install and no account.

These docs are organized by what you want to do. Pick the one that fits:

## Link to and embed Seed Bible

**For ministries, churches, websites, writers, and the AI assistants that help them.** Send people into Scripture from your own content: link every Bible reference, embed a compact reader on your site, print a QR code, or give your ministry its own branded Bible with your content beside the passages. No code, accounts, or API keys needed to link and embed.

```
https://seedbible.org/?book=JHN&chapter=3&verse=16
```

[Link and embed →](./integrate/README.md)

## Use Seed Bible in your AI assistant

**For anyone using Claude, ChatGPT, Cursor, Claude Code, or another AI tool.** Connect the Seed Bible MCP server and your assistant reads exact verses from 1,500+ translations instead of quoting from memory. Sign in with your Seed Bible account and it can also build and run a Bible for your ministry or church for you, from plain-language requests.

```
https://mcp.seedbible.io/mcp
```

[Use with AI →](./ai/README.md)

## Build a Seed Bible extension

**For developers, with or without a coding agent.** An extension adds a toolbar button, a pane, study content, or a chat assistant to the reader. It runs in a sandboxed iframe, is published with one command, and installs from a link.

```bash
npm create seed-bible-extension@latest my-extension
```

[Build extensions →](./extensions/README.md)

## Not sure yet?

[Use cases](./use-cases.md) is a tour of what Seed Bible does today (links, playlists, live sessions, and ministry Bibles) with ideas for each. To build your own app on the same Scripture instead of on Seed Bible, use the [Free Use Bible API](../guide/getting-started.md) and its [SDKs](../sdks/README.md).
