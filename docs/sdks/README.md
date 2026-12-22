---
title: SDKs
description: 'Official SDKs, React reader components, MCP server for AI assistants, and CLI build tools for the Free Use Bible API.'
---

# SDKs & Integrations

Use an official client library, drop in Seed Bible's React reader components, connect an AI assistant over MCP, or run the static API generator yourself:

::: tip Need to support other Bible providers too?
**[Bible SDK](https://bible-sdk.com)** (`@faith-tools/bible-sdk` on npm) is an open source JavaScript library from faith.tools that connects to five Bible providers: the Free Use Bible API, YouVersion, API.Bible, fetch.bible, and bible-api.com. Choose it as an alternative to our `free-use-bible-api` package if you want your app to be compatible with more than one provider. Some providers require their own API key and have their own terms.
:::

## Client SDKs & UI components

- **[JavaScript / TypeScript](./javascript.md)** (`free-use-bible-api` on npm): typed client for all 30 API operations, in-flight request deduplication, caching, Strong's word offset helpers, and deterministic verse-of-the-day selection.
- **[React](./react.md)** (`free-use-bible-api-react` on npm): `<BibleReader />`, Seed Bible's continuous verse highlight ribbons, light/dark CSS variables, and signal-backed reading state (`BibleReadingState`).
- **[Kotlin](./kotlin.md)** (`org.helloao:free-use-bible-api` on Maven Central): `suspend` functions and `kotlinx.serialization` sealed models for the JVM and Android.
- **[Swift](./swift.md)** (`FreeUseBibleAPI` via Swift Package Manager): native `async`/`await` client and `Codable` models for iOS, macOS, and Linux.

## AI assistants & agents

- **[AI & MCP Server](./mcp.md)** (`https://mcp.seedbible.io/mcp`): connect Claude, ChatGPT, Cursor, VS Code, Claude Code, or Codex to fetch exact verses, chapters, verse of the day, and Seed Bible links across 1,500+ translations.
- **[`llms.txt`](https://bible.helloao.org/llms.txt)** and **[`openapi.json`](https://bible.helloao.org/openapi.json)**: machine-readable index and OpenAPI 3.1 specification for coding agents.

## CLI & static build pipeline

- **[CLI & Build Tools](./cli-and-tools.md)** (`@helloao/cli` and `@helloao/tools` on npm): parse USFM, USX, OSIS, Codex, and SWORD sources, generate static API JSON files, align audio timings, and sync mirrors to S3, zip archives, SQLite, and Typesense.
