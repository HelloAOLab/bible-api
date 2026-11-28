# Free Use Bible MCP Server

An [MCP](https://modelcontextprotocol.io) server that exposes the [Free Use Bible API](https://bible.helloao.org) (1,500+ translations, defaulting to BSB, WEB, Hebrew WLC, or SBL Greek NT) through six tools:

- `getBibleReference`: turns a reference such as `John 3:16` or `Gen 1:1-3 WEB` into a passage result ID.
- `fetchChapter`: returns the passage text for a result ID from `getBibleReference`.
- `fetchVerse`: returns the text of a verse or verse range within one chapter, for a reference such as `John 3:16` or `Gen 1:1-3 WEB`.
- `getSeedBibleLink`: returns a link to the chapter on [Seed Bible](https://seedbible.org) (`https://seedbible.org/{translationId}/{bookId}/{chapter}`) for a reference such as `John 3:16` or `Ps 23 WEB`.
- `getVerseOfTheDay`: returns the verse of the day for a date (`YYYY-MM-DD`, defaulting to today in UTC), with its text, categories, and a Seed Bible link. On Christian holidays (such as Christmas and Resurrection Sunday), the verse is one of the holiday's verses, and the result names the holiday. It follows the same [convention](https://bible.helloao.org/docs/reference/datasets/#picking-a-verse-of-the-day) as the SDKs, so it picks the same verse on the same day, and takes an optional `category` and `seed`.
- `listTranslations`: lists the available translations, optionally filtered by language (for example, `spa` or `Spanish`) and by name.

`getBibleReference`, `fetchVerse`, `getSeedBibleLink`, and `getVerseOfTheDay` take an optional `translation` parameter that accepts any translation ID from `listTranslations` (for example, `spa_rv1909` or `AAB`). Without it, the translation is picked from the reference (`BSB`, `WEB`, `WLC`, or `SBL`), defaulting to `BSB`.

A public hosted instance runs at `https://free-use-bible-mcp.ao-lab.workers.dev/mcp` (open [`https://free-use-bible-mcp.ao-lab.workers.dev/`](https://free-use-bible-mcp.ao-lab.workers.dev/) in a browser for client setup instructions). The server speaks the Streamable HTTP transport at `/mcp` and runs statelessly, so the same code runs on Node.js and on Cloudflare Workers.

## Layout

| File                      | Purpose                                                          |
| ------------------------- | ---------------------------------------------------------------- |
| `src/bible.ts`            | Reference parsing and Bible API helpers (web-standard APIs only) |
| `src/mcp.ts`              | `createBibleMcpServer()`: registers the MCP tools                |
| `src/verse-of-the-day.ts` | Picks the verse of the day from the `verse-of-the-day` dataset   |
| `src/handler.ts`          | `handleRequest(Request): Response`: routing, CORS, transport     |
| `src/website.ts`          | The setup page served to browsers                                |
| `src/worker.ts`           | Cloudflare Workers entrypoint                                    |
| `src/node.ts`             | Node.js entrypoint                                               |

## Running on Node.js

```bash
pnpm start        # or: pnpm dev (watch mode)
```

Listens on `PORT` (default `8000`); the MCP endpoint is `http://localhost:8000/mcp`.

## Running on Cloudflare Workers

```bash
pnpm dev:worker   # local dev with wrangler at http://localhost:8787/mcp
pnpm deploy       # deploy to your Cloudflare account
```

Configuration lives in `wrangler.jsonc`.

### Continuous deployment

`.github/workflows/deploy-bible-mcp-worker.yml` deploys the Worker whenever changes to this package are pushed to `main` (it can also be run manually from the Actions tab). Pull requests that touch the package get a type-check and a `wrangler deploy --dry-run`.

The workflow needs two repository secrets:

- `CLOUDFLARE_API_TOKEN`: an API token with the **Edit Cloudflare Workers** permission
- `CLOUDFLARE_ACCOUNT_ID`: the Cloudflare account to deploy to

## Configuration

| Variable         | Default                         | Description                   |
| ---------------- | ------------------------------- | ----------------------------- |
| `BIBLE_API_BASE` | `https://bible.helloao.org/api` | Upstream Free Use Bible API   |
| `PORT`           | `8000`                          | Node.js only: listening port  |

On Workers, set `BIBLE_API_BASE` under `vars` in `wrangler.jsonc` (or with `--var` for `wrangler dev`).

## Setup page

Opening `/` or `/mcp` in a browser shows a page that explains what the server is and how to connect it to Claude, Claude Code, Codex, ChatGPT, VS Code, Cursor, and other apps (`src/website.ts`). Its setup steps use the URL the page was opened from, so they're right wherever the server is deployed.

Only browser page loads get the page: a `GET` that accepts `text/html` and not `text/event-stream`. MCP clients never ask for HTML, so they're unaffected, and other requests to `GET /` (and every request to `GET /health`) still get the JSON status response.
