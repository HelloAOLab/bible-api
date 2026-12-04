# Free Use Bible MCP Server

An [MCP](https://modelcontextprotocol.io) server that exposes the [Free Use Bible API](https://bible.helloao.org) (1,500+ translations, defaulting to BSB, WEB, Hebrew WLC, or SBL Greek NT) through six tools, and lets people signed in with Seed Bible manage their Custom Brandings and their content libraries (see [below](#custom-brandings-signed-in)):

- `getBibleReference`: turns a reference such as `John 3:16` or `Gen 1:1-3 WEB` into a passage result ID.
- `fetchChapter`: returns the passage text for a result ID from `getBibleReference`.
- `fetchVerse`: returns the text of a verse or verse range within one chapter, for a reference such as `John 3:16` or `Gen 1:1-3 WEB`.
- `getSeedBibleLink`: returns a link to the chapter on [Seed Bible](https://seedbible.org) (`https://seedbible.org/{translationId}/{bookId}/{chapter}`) for a reference such as `John 3:16` or `Ps 23 WEB`.
- `getVerseOfTheDay`: returns the verse of the day for a date (`YYYY-MM-DD`, defaulting to today in UTC), with its text, categories, and a Seed Bible link. On Christian holidays (such as Christmas and Resurrection Sunday), the verse is one of the holiday's verses, and the result names the holiday. It follows the same [convention](https://bible.helloao.org/docs/reference/datasets/#picking-a-verse-of-the-day) as the SDKs, so it picks the same verse on the same day, and takes an optional `category` and `seed`.
- `listTranslations`: lists the available translations, optionally filtered by language (for example, `spa` or `Spanish`) and by name.

`getBibleReference`, `fetchVerse`, `getSeedBibleLink`, and `getVerseOfTheDay` take an optional `translation` parameter that accepts any translation ID from `listTranslations` (for example, `spa_rv1909` or `AAB`). Without it, the translation is picked from the reference (`BSB`, `WEB`, `WLC`, or `SBL`), defaulting to `BSB`.

## Custom Brandings (signed in)

A second endpoint, `/account/mcp`, signs people in with their [Seed Bible](https://seedbible.org) account and adds tools for managing their [Custom Brandings](https://bible.helloao.org/docs/seed-bible/use-cases.html#give-your-ministry-or-church-its-own-bible) (a ministry's own Seed Bible, with its name, logo, colors, fonts, and default translation). It has every Bible tool above as well, plus:

- `getSeedBibleAccount`: shows which account the connection is signed in as.
- `listCustomBrandings`: lists the brandings the person made and the ones shared with them (through a studio), with their share links.
- `getCustomBranding`: shows one branding's name, logo, icons, default translation, themes (with the colors, fonts, and highlight colors each sets and which are the Light, Dark, and fallback defaults), and extension settings.
- `createCustomBranding`: makes a new branding, in its own studio as the app does.
- `updateCustomBranding`: changes its name and default translation.
- `setCustomBrandingLogo`: uploads a logo (PNG, JPEG, WebP, GIF, or SVG, up to 5 MB) from a public URL or base64, or removes it.
- `setCustomBrandingIcon`: replaces a navigation icon (`books`, `search`, `today`, `share`, `chat`, `discover`) with an SVG, or restores the app's own.
- `getThemeOptions`: lists the color keys, fonts, presets, highlight colors, and the Light and Dark base themes' values.
- `addCustomBrandingTheme`, `updateCustomBrandingTheme`, `deleteCustomBrandingTheme`: add, configure, and delete a branding's themes. Setting `primaryColor` moves `secondaryColor` and `tertiaryColor` along with it unless they were set by hand, as in the app's editor.

### Content libraries

A branding's content library holds links (sermons, videos, articles, podcasts) tied to Bible passages; Seed Bible shows published items to readers beside those passages. These tools manage it:

- `getContentLibrary`: shows the library's name, default author, categories, item counts by status, how many of the Bible's 1,189 chapters its published items cover, and any background import.
- `createContentLibrary`: creates a library for a branding that has none (in the branding's studio, so only its owner or a studio admin can), and links it to the branding.
- `updateContentLibrary`: changes the name, default author, and automatic publishing of imports, and adds, renames, hides, or removes categories (removing one takes it off every item).
- `listContent`, `getContentItem`: list items, filtered by status (`draft`, `needs_review`, `published`, `pending`, `failed`), category, passage (`John 3` finds items on any part of it), or text; and show one in full.
- `addContent`: adds one link with its passages (`John 3:16-21`, `Acts 1:13-2:4`, `Psalm 23`). Title, description, image, and author come from Seed Bible's link preview of the page unless given; without passages, the ones its title and description name are used. It's a draft unless `publish` is set.
- `updateContent`: changes an item's link, text, image, author, passages (replace, add, or remove), categories, or status.
- `publishContent`, `unpublishContent`, `deleteContent`: publish items (by id, or everything waiting for review), take them down, or delete them. `publishContent` with `rebuildAll` rewrites every chapter record from the items.
- `addContentFromLinks`: adds many links, skipping ones already in the library. Up to 25 are added right away (for review, or published with `publish`). With the import service configured, more (up to 10,000) are imported in the background, where Seed Bible reads each page to suggest passages; `getContentImportStatus` and `cancelContentImport` follow and stop it.
- `importYouTubePlaylist`: reads a playlist and matches each video to the passage its title names (`Romans 8`, `Gospel of Mark - Chapter 3`, or `Chapter 3` in a playlist whose title names one book). `preview` shows the matches without adding anything; `passages` sets them for particular videos. Up to 200 new videos are added at a time, or more through the import service.

Libraries use the app's format (`docs/custom-content-database.md` in the seed-bible repo): a record of their own holding a public `manifest` and `chapters` index, a private `item.{id}` entry per item, and a public `ch.{BOOK}.{chapter}` entry per chapter with what readers see. Publishing rebuilds the chapters an edit touches, with the app's code ported to `src/content-library.ts`; with `CONTENT_IMPORT_URL` set, it goes through the import service instead, which is the library's single writer, as in the app. Reading playlists needs either the import service or `YOUTUBE_API_KEY`.

Brandings are read from and saved to Seed Bible's records server (`https://auth.seedbible.org`, CasualOS) in the same format the app uses (`src/branding.ts` mirrors the app's `CustomizationsManager`), so changes show up in the app and on the branding's link right away. Each edit reads the branding fresh and changes only the fields it's about, so fields the server doesn't know about are kept.

### How sign-in works

MCP clients sign in with OAuth 2.1: an unauthenticated request to `/account/mcp` gets a `401` pointing at `/.well-known/oauth-protected-resource/account/mcp`, and the client registers itself (`/oauth/register`), sends the person to `/oauth/authorize`, and trades the code at `/oauth/token`. PKCE (S256) is required.

On the authorize page the person enters their email, Seed Bible emails them a code (the same sign-in as the app), and they enter it. The server then holds a Seed Bible session for them, encrypted (AES-GCM) inside the tokens it gives the client. Nothing is stored on the server: registered clients, a sign-in in progress, authorization codes (5 minutes), access tokens (1 hour), and refresh tokens are all sealed with `AUTH_SECRET`. Refreshing near the end of the Seed Bible session swaps it for a new one. Signing out of Seed Bible ends access for every token made from that session, and changing `AUTH_SECRET` signs everyone out.

Seed Bible's records server checks that a sign-in code is entered from the same IP address that asked for it. Both steps run on this server, so that holds whenever the server's outgoing IP address stays the same between them.

A public hosted instance runs at `https://free-use-bible-mcp.ao-lab.workers.dev/mcp` (open [`https://free-use-bible-mcp.ao-lab.workers.dev/`](https://free-use-bible-mcp.ao-lab.workers.dev/) in a browser for client setup instructions). The server speaks the Streamable HTTP transport at `/mcp` and runs statelessly, so the same code runs on Node.js and on Cloudflare Workers.

## Layout

| File                        | Purpose                                                               |
| --------------------------- | --------------------------------------------------------------------- |
| `src/bible.ts`              | Reference parsing and Bible API helpers (web-standard APIs only)      |
| `src/mcp.ts`                | `createBibleMcpServer()`: registers the MCP tools                     |
| `src/verse-of-the-day.ts`   | Picks the verse of the day from the `verse-of-the-day` dataset        |
| `src/handler.ts`            | `handleRequest(Request): Response`: routing, CORS, transport          |
| `src/oauth.ts`              | OAuth for `/account/mcp`: metadata, registration, sign-in pages       |
| `src/sealed.ts`             | Encrypted, expiring tokens that carry the OAuth state                 |
| `src/seed-bible-records.ts` | Client for Seed Bible's accounts and records server (CasualOS)        |
| `src/branding.ts`           | Custom Branding records and the edits the tools make                  |
| `src/branding-service.ts`   | Finds, reads and saves a signed-in user's brandings                   |
| `src/branding-tools.ts`     | The Custom Branding MCP tools                                         |
| `src/images.ts`             | Loads and checks logos and icons before upload                        |
| `src/content-library.ts`    | Content library records, and rebuilding the chapters readers see      |
| `src/content-service.ts`    | Opens, reads and saves a branding's content library                   |
| `src/content-tools.ts`      | The content library MCP tools                                         |
| `src/content-import.ts`     | Client for Seed Bible's content import service, and YouTube playlists |
| `src/scripture.ts`          | Reads, finds and writes Bible passages ("John 3:16-18")               |
| `src/verse-counts.ts`       | Verses per chapter, for checking passages                             |
| `src/testing.ts`            | Test-only stand-ins for the records server and import service         |
| `src/website.ts`            | The setup page served to browsers                                     |
| `src/worker.ts`             | Cloudflare Workers entrypoint                                         |
| `src/node.ts`               | Node.js entrypoint                                                    |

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

| Variable                      | Default                         | Description                                                                                                                                    |
| ----------------------------- | ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `BIBLE_API_BASE`              | `https://bible.helloao.org/api` | Upstream Free Use Bible API                                                                                                                    |
| `AUTH_SECRET`                 | (none)                          | Seals sign-in tokens. Required for `/account/mcp`; on Node.js a random one is used when it's missing, so sign-ins end when the server restarts |
| `SEED_BIBLE_RECORDS_ENDPOINT` | `https://auth.seedbible.org`    | Seed Bible's accounts and records server                                                                                                       |
| `SEED_BIBLE_ORIGIN`           | `https://seedbible.org`         | The `Origin` sent to the records server, which only answers origins it allows                                                                  |
| `CONTENT_IMPORT_URL`          | (none)                          | Seed Bible's content import service (the `seed-bible-content-import` worker), for background imports, playlists, and publishing                |
| `YOUTUBE_API_KEY`             | (none)                          | A YouTube Data API key, for reading playlists when there's no import service                                                                   |
| `PORT`                        | `8000`                          | Node.js only: listening port                                                                                                                   |

On Workers, set `BIBLE_API_BASE` under `vars` in `wrangler.jsonc` (or with `--var` for `wrangler dev`). Set `AUTH_SECRET` as a secret, once, with `wrangler secret put AUTH_SECRET` (any long random string, such as the output of `openssl rand -base64 32`). Without it, `/account/mcp` answers `503` and everything else works as before. `CONTENT_IMPORT_URL` goes under `vars`; set `YOUTUBE_API_KEY` with `wrangler secret put YOUTUBE_API_KEY`.

## Setup page

Opening `/`, `/mcp`, or `/account/mcp` in a browser shows a page that explains what the server is and how to connect it to Claude, Claude Code, Codex, ChatGPT, VS Code, Cursor, and other apps (`src/website.ts`). Its setup steps use the URL the page was opened from, so they're right wherever the server is deployed. When `AUTH_SECRET` is set, it also shows the `/account/mcp` address, the Custom Branding tools, and the content library tools.

Only browser page loads get the page: a `GET` that accepts `text/html` and not `text/event-stream`. MCP clients never ask for HTML, so they're unaffected, and other requests to `GET /` (and every request to `GET /health`) still get the JSON status response.
