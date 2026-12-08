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

Follow the [step-by-step setup](./README.md#set-it-up) for Claude, ChatGPT, VS Code, Cursor, Claude Code, Codex, or any other app. It takes about a minute, and most apps need no code.

## What to ask

You don't need special commands. Ask in your own words, and your assistant uses Seed Bible when it helps. For example:

- "What does John 3:16 say? Quote it exactly and link to it."
- "Read Psalm 23 with me, and explain the shepherd imagery."
- "Compare Romans 8:28 in the BSB, the WEB, and a Spanish translation."
- "Show me Genesis 1:1 in the Hebrew, and John 1:1 in the Greek."
- "What's the verse of the day for Easter this year?"
- "Write a four-week small group plan on the Sermon on the Mount, with a Seed Bible link for each passage."

## What it can do

| Tool | Parameters | What it does |
|---|---|---|
| `listTranslations` | Optional `language` (such as `spa` or `Spanish`) and `query` | Finds translations from the 1,500+ in the catalog by language or name, with their `id` |
| `fetchVerse` | `reference` (such as `John 3:16` or `Gen 1:1-3 WEB`), optional `translation` | Reads the exact text of a verse or a range of verses in one chapter |
| `getBibleReference` | `reference`, optional `translation` | Understands a reference and finds the passage, for `fetchChapter` |
| `fetchChapter` | `id` (from `getBibleReference`) | Reads a whole chapter |
| `getSeedBibleLink` | `reference`, optional `translation` | Gives a link to read the chapter on [Seed Bible](https://seedbible.org) |
| `getVerseOfTheDay` | Optional `date` (`YYYY-MM-DD`), `category`, `seed`, `translation` | Gives the [verse of the day](../../reference/datasets/verse-of-the-day-convention.md) for today or any date, with a holiday verse on Christian holidays |

References can name `BSB`, `WEB`, the Hebrew `WLC`, or the Greek `SBL` directly; for any other translation, your assistant finds its ID with `listTranslations` (such as `AAB` or `spa_onbv`). Without one, it reads the `BSB`.

## Tips for good research

- **Ask for links.** Links let you, and anyone you share the answer with, read each passage in context.
- **Ask it to quote, not paraphrase,** when the exact wording matters, and to name the translation it quoted.
- **Check the license before you republish.** Some translations are public domain and some carry restrictions. Ask your assistant to check a translation's license before you publish its text, or use a public-domain translation such as the `BSB`.
- **Go further with the Free Use Bible API.** Commentaries, cross-references, an interlinear, a lexicon, and other study datasets are in the [Free Use Bible API](../../guide/getting-started.md), which your assistant can read directly.

## Next: build with it

Sign in with your Seed Bible account at `https://mcp.seedbible.io/account/mcp`, and the same assistant can turn your research into a Bible for your ministry or church: your branding, and your sermons, videos, and articles beside the passages they're about. See [Build a custom Bible with AI](./custom-bible.md).

## Run your own server

The server is a stateless Cloudflare Worker built on web-standard `Request`/`Response` APIs. It lives in the [Seed Bible repository](https://github.com/HelloAOLab/seed-bible), next to the app whose code it shares. To run it locally from there:

```bash
pnpm install
cd workers/seed-bible-mcp
pnpm dlx wrangler@4.127.1 dev --env alpha   # http://localhost:8787/mcp
```

See its [README](https://github.com/HelloAOLab/seed-bible/tree/develop/workers/seed-bible-mcp) for deploying it. Set `BIBLE_API_BASE` if you want your server to read from a self-hosted mirror of the Free Use Bible API instead of `https://bible.helloao.org/api`.
