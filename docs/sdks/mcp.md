---
title: AI & MCP Server
description: 'Connect Claude, ChatGPT, Cursor, VS Code, Claude Code, and Codex to 1,500+ Bible translations, deterministic verse of the day, and Seed Bible links over MCP.'
---

# AI & MCP Server

The Free Use Bible MCP server gives AI assistants and coding agents direct, word-for-word access to 1,500+ Bible translations, deterministic verses of the day, and [Seed Bible](https://seedbible.org) reading links over the [Model Context Protocol](https://modelcontextprotocol.io). Instead of quoting Scripture from model memory or guessing chapter numbers, connected models fetch exact verses from the Free Use Bible API with no API key or account.

- **Hosted MCP endpoint:** `https://mcp.seedbible.io/mcp` (Streamable HTTP, stateless, free to use)
- **Interactive setup page:** [`https://mcp.seedbible.io/`](https://mcp.seedbible.io/)
- **Source:** [`workers/seed-bible-mcp`](https://github.com/HelloAOLab/seed-bible/tree/develop/workers/seed-bible-mcp) in the Seed Bible repository

## Connect your AI tool

Choose your client to add the hosted server:

### Claude Code

Run this command in your terminal:

```bash
claude mcp add --transport http bible https://mcp.seedbible.io/mcp
```

### OpenAI Codex CLI

Run this command in your terminal:

```bash
codex mcp add bible --url https://mcp.seedbible.io/mcp
```

### Cursor, VS Code, Windsurf, and `mcp.json` clients

Add the server URL to your MCP configuration file (`.cursor/mcp.json`, `.vscode/mcp.json`, or equivalent):

```json
{
    "mcpServers": {
        "bible": {
            "url": "https://mcp.seedbible.io/mcp"
        }
    }
}
```

### Claude Desktop, claude.ai, and ChatGPT

In **Settings -> Connectors** (or **Integrations**), add a custom remote MCP connector pointing to `https://mcp.seedbible.io/mcp`. No authentication token is required.

## Available MCP tools

The server registers six tools:

| Tool | Parameters | What it returns |
|---|---|---|
| `listTranslations` | Optional `language` (such as `spa` or `Spanish`), `name` (such as `Reina` or `BSB`), and `limit` | Matching translations from the 1,500+ translation catalog with their `id`, language, and names |
| `fetchVerse` | `reference` (such as `John 3:16`, `Romans 8:38-9:2`, or `1 Cor 15:3-8, 20`), optional `translation` and `language` | Exact text for a passage: a verse, a verse range (including one that runs into the next chapter), a verse list, or whole chapters (such as [John 3:16](https://seedbible.org/?translation=BSB&book=JHN&chapter=3&verse=16)) |
| `getBibleReference` | `query` (such as `John 3:16`, `Ps 23`, or `Romans 1-16`), optional `translation` and `language` | A passage result ID for the reference, to pass to `fetchChapter`, or one per book when a short name could mean more than one (`Phil 1` is Philippians 1 or Philemon 1) |
| `fetchChapter` | `id` (from `getBibleReference`) | The text of the passage the ID names: a verse, verses, a chapter, or several chapters, such as a whole book |
| `getSeedBibleLink` | `reference`, optional `translation` | Direct reading URL on [Seed Bible](https://seedbible.org) for the passage's chapter (for example, [Psalm 23](https://seedbible.org/?translation=BSB&book=PSA&chapter=23)) |
| `getVerseOfTheDay` | Optional `date` (`YYYY-MM-DD`), `category`, `seed`, `translation`, `language` | Deterministic [verse of the day](../reference/datasets/verse-of-the-day-convention.md) with text, categories, holiday name (when applicable), and Seed Bible link |

References are read the way Seed Bible reads them, so abbreviations (`Matt 5:3`, `1 Cor 13:4`), multi-word names (`Song of Solomon 2:1`), and book names in the chosen translation's language (`Génesis 1:1` in a Spanish translation) all work. Lists can name other chapters (`John 3:16-18, 4:1`) or list whole chapters (`Genesis 1, 3`). A book on its own, such as `Romans`, gives its first chapter, with a note giving the range for the whole book (`Romans 1-16`). When a passage covers more than one chapter, each verse is numbered with its chapter (`9:1.`).

A result can include a `note` with something the assistant should know, such as other references a sentence mentioned that weren't read, or listed verses past the end of a chapter that were left out.

Choose a translation with the `translation` parameter: any `id` returned by `listTranslations` (such as `eng_kjv` or `spa_onbv`), or `BSB`, `WEB`, Hebrew `WLC`, or Greek `SBL`. An unknown translation gets an error that suggests matching ids (`KJV` → `eng_kjv`) rather than text from another translation.

Without a translation, the server reads from the one [Seed Bible](https://seedbible.org) shows in the reader's `language`, given as a code such as `es`, `pt-BR` or `spa`: the Accessible Ancients Bible (`AAB`) in English, which is also the default with no `language`, `spa_onbv` in Spanish, `ARBNAV` in Arabic, and so on. A language Seed Bible has no default translation for gets Seed Bible's fallback (Mongolian gets the Russian Synodal Bible), with a `note` saying so and suggesting `listTranslations` for one in that language. Some translations are partial: when one doesn't have the book (Genesis in the Japanese New Testament), the error says so and suggests finding another translation in that language with `listTranslations`. For the verse of the day, the result has no text and gives that message as its `note`.

`getSeedBibleLink` doesn't take a `language`: without a `translation`, it links to the AAB.

## Use your Seed Bible account

The same server has a second endpoint, `https://mcp.seedbible.io/account/mcp`, that signs in with a Seed Bible account and lets your assistant do things in Seed Bible for you, such as setting up and running a Bible for a ministry or church. See [Connect an AI assistant to your Seed Bible account](../seed-bible/ai-assistant.md).

## Self-hosting

The server is a stateless Cloudflare Worker built on web-standard `Request`/`Response` APIs. It lives in the [Seed Bible repository](https://github.com/HelloAOLab/seed-bible), next to the app whose code it shares. To run it locally from there:

```bash
pnpm install
cd workers/seed-bible-mcp
pnpm dlx wrangler@4.127.1 dev --env alpha   # http://localhost:8787/mcp
```

See its [README](https://github.com/HelloAOLab/seed-bible/tree/develop/workers/seed-bible-mcp) for deploying it.

Set `BIBLE_API_BASE` if you want your MCP instance to read from a self-hosted mirror of the Free Use Bible API instead of `https://bible.helloao.org/api`.
