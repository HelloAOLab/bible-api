---
title: Research with the Bible MCP
description: 'Connect the free Seed Bible MCP server to your AI assistant to study with exact verses from 1,500+ translations, the Hebrew and Greek texts, the verse of the day, and Seed Bible links. No account or key.'
---

# Research with the Bible MCP

Connect the free Seed Bible MCP server, and your AI assistant reads the Bible word for word whenever it helps: it quotes exact verses instead of guessing, reads whole chapters with you, compares translations, and hands you a link to keep reading on Seed Bible. It's free, with no account, sign-in, or API key.

```
https://mcp.seedbible.io/mcp
```

## Connect your AI tool

- **Claude, ChatGPT, and other AI apps:** add a custom connector with the address above, and choose **No authentication** if asked. The [integration reference](../guide/integration-reference.md#part-4-connecting-your-ai-to-the-seed-bible-mcp-server) has step-by-step instructions for each app, and how to check it works.
- **Claude Code, Codex, Cursor, VS Code, and other coding tools:** see [Connect your AI tool](../../sdks/mcp.md#connect-your-ai-tool) on the MCP server page.

## What to ask

You don't need special commands. Ask in your own words, and your assistant uses Seed Bible when it helps. For example:

- "What does John 3:16 say? Quote it exactly and link to it."
- "Read Psalm 23 with me, and explain the shepherd imagery."
- "Compare Romans 8:28 in the BSB, the WEB, and a Spanish translation."
- "Show me Genesis 1:1 in the Hebrew, and John 1:1 in the Greek."
- "What's the verse of the day for Easter this year?"
- "Write a four-week small group plan on the Sermon on the Mount, with a Seed Bible link for each passage."

## What it can do

| Tool | What it does |
|---|---|
| `listTranslations` | Finds translations from the 1,500+ in the catalog by language or name |
| `fetchVerse` | Reads the exact text of a verse or a range of verses in one chapter |
| `getBibleReference`, `fetchChapter` | Reads a whole chapter |
| `getSeedBibleLink` | Gives a link to read the chapter on [Seed Bible](https://seedbible.org) |
| `getVerseOfTheDay` | Gives the [verse of the day](../../reference/datasets/verse-of-the-day-convention.md) for today or any date, with a holiday verse on Christian holidays |

References can name `BSB`, `WEB`, the Hebrew `WLC`, or the Greek `SBL` directly; for any other translation, your assistant finds its ID with `listTranslations`. Without one, it reads the `BSB`. Parameters and self-hosting are on the [MCP server page](../../sdks/mcp.md).

## Tips for good research

- **Ask for links.** Links let you, and anyone you share the answer with, read each passage in context.
- **Ask it to quote, not paraphrase,** when the exact wording matters, and to name the translation it quoted.
- **Check the license before you republish.** Some translations are public domain and some carry restrictions. Ask your assistant to check a translation's license before you publish its text, or use a public-domain translation such as the `BSB`.
- **Go further with the Free Use Bible API.** Commentaries, cross-references, an interlinear, a lexicon, and other study datasets are in the [Free Use Bible API](../../guide/getting-started.md), which your assistant can read directly.

## Next: build with it

Sign in with your Seed Bible account at `https://mcp.seedbible.io/account/mcp`, and the same assistant can turn your research into a Bible for your ministry or church: your branding, and your sermons, videos, and articles beside the passages they're about. See [Build a custom Bible with AI](./custom-bible.md).
