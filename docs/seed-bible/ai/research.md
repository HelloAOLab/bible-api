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
- "Give me the code to show Psalm 23 on our church's website, in a dark theme."

## What it can do

| Tool | Parameters | What it does |
|---|---|---|
| `listTranslations` | Optional `language` (such as `spa` or `Spanish`), `name` (such as `Reina` or `BSB`), and `limit` | Finds translations from the 1,500+ in the catalog by language or name, with their `id` |
| `fetchVerse` | `reference` (such as `John 3:16`, `Romans 8:38-9:2`, or `1 Cor 15:3-8, 20`), optional `translation` and `language` | Reads the exact text of a passage: a verse, a range of verses (even one that runs into the next chapter), a list of verses, or whole chapters |
| `getBibleReference` | `query` (such as `John 3:16`, `Ps 23`, or `Romans 1-16`), optional `translation` and `language` | Understands a reference and finds the passage, for `fetchChapter`. When a short name could mean more than one book (`Phil 1` is Philippians 1 or Philemon 1), it finds each |
| `fetchChapter` | `id` (from `getBibleReference`) | Reads the passage, from one verse up to several chapters, such as a whole book |
| `getSeedBibleLink` | `reference` (one or several, separated by `;`), optional `translation`, `language`, `theme`, `fontSize`, `uiSize`, `keepScreenAwake`, `settingsView`, `sessionId`, `embed`, `extensions`, and `extensionSet` | Gives a link that opens each passage on [Seed Bible](https://seedbible.org) with its verses highlighted, set up the way you ask: in your language, with a dark theme or larger text, in a shared reading session, or with extensions to install. With `embed`, it also gives the code to put the passage on your website |
| `getVerseOfTheDay` | Optional `date` (`YYYY-MM-DD`), `category`, `seed`, `translation`, `language` | Gives the [verse of the day](../../reference/datasets/verse-of-the-day-convention.md) for today or any date, with a holiday verse on Christian holidays |

Your assistant can write a reference the way you would: abbreviated (`Matt 5:3`), in full (`Song of Solomon 2:1`), with the book's name in the translation's language (`Génesis 1:1` in a Spanish translation), as a list (`John 3:16-18, 4:1`), or as whole chapters (`Genesis 1, 3`). A book on its own, such as `Romans`, gives its first chapter, with a note on how to ask for the whole book (`Romans 1-16`). Other notes tell your assistant about anything it didn't read, such as a second reference in the same question.

### Which translation it reads

Your assistant can pick any translation by the `id` that `listTranslations` gives (such as `eng_kjv` or `spa_onbv`), or by the short names `BSB`, `WEB`, the Hebrew `WLC`, and the Greek `SBL`. If it asks for one that doesn't exist, it's told which ids come close (`KJV` → `eng_kjv`) instead of getting text from a different translation.

Without one, it reads the translation [Seed Bible](https://seedbible.org) uses for your language, which your assistant passes as a code such as `es`, `pt-BR`, or `spa`: the Accessible Ancients Bible (`AAB`) in English, which is also what it reads when no language is given, `spa_onbv` in Spanish, `ARBNAV` in Arabic, and so on. For a language Seed Bible has no translation for yet, it reads Seed Bible's fallback (Mongolian gets the Russian Synodal Bible), says so, and suggests looking for one in that language with `listTranslations`.

Some translations have only part of the Bible. If one doesn't have the book you asked about (Genesis in a Japanese New Testament), your assistant is told so and can find another translation in your language. For the verse of the day, it gets that message instead of the verse.

A link from `getSeedBibleLink` leaves the translation to Seed Bible unless your assistant names one, so it opens in the reader's own translation, or Seed Bible's translation for their language. Links can also open the licensed `NASB95`, `NASB2020`, and `AMP`, whose text your assistant can't read through the server. Seed Bible shows one chapter at a time, so a link to a passage that runs into the next chapter opens at its start, and your assistant is told where it ends.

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
