---
description: 'Start using the Free Use Bible API in minutes. Fetch static JSON endpoints directly with open CORS, install an SDK for TypeScript, React, Kotlin, or Swift, or connect an AI tool over MCP.'
---

# Getting started

<AgentBootstrap>

```text
Help me build with the Free Use Bible API (https://bible.helloao.org).

What I want to build: <describe your app, website, study tool, or workflow here, or ask me>

## Key facts about the Free Use Bible API

- Base URL: https://bible.helloao.org/api
- OpenAPI 3.1 spec: https://bible.helloao.org/docs/openapi.json
- Agent index: https://bible.helloao.org/llms.txt
- Architecture: pre-generated static JSON files on a global CDN with `Access-Control-Allow-Origin: *`. Call directly from browsers, mobile apps, or servers with no API key, no account, no rate limits, and no backend proxy.
- Client packages:
  - TypeScript / JS: `npm install free-use-bible-api`
  - React reader UI & state: `npm install free-use-bible-api-react` (`BibleReader`, `useBibleDataManager`, `useBibleReadingState`, `'free-use-bible-api-react/styles.css'`)
  - Kotlin (JVM & Android): `org.helloao:free-use-bible-api:1.16.0` on Maven Central
  - Swift (iOS, macOS, Linux): `https://github.com/HelloAOLab/bible-api-swift` (`FreeUseBibleAPI`)
  - MCP server for AI tools: `https://mcp.seedbible.io/mcp`
- Core endpoints:
  - Translations catalog (1,500+ in 1,100+ languages): `GET /api/available_translations.json`
  - Books in a translation: `GET /api/{translation}/books.json` (USFM 3-letter uppercase book IDs: `GEN`, `PSA`, `MAT`, `JHN`, `ROM`, `REV`)
  - Structured chapter (headings, poetry, footnotes, red-letter): `GET /api/{translation}/{book}/{chapter}.json`
  - Simplified chapter (plain verse strings + offset annotations, best for search/AI/plain rendering): `GET /api/{translation}/{book}/{chapter}.simple.json`
  - Word Strong's annotations: `GET /api/{translation}/{book}/{chapter}.words.json` (or `.words.simple.json`)
  - Verse audio timestamps: `GET /api/{translation}/{book}/{chapter}.{reader}.audioTimings.json` (check `thisChapterAudioLinks` and `thisChapterAudioTimings` on the chapter response)
  - Commentaries (26, e.g. `matthew-henry`, `tyndale`, `john-gill`, `tsk`): `GET /api/available_commentaries.json`, `GET /api/c/{commentary}/{book}/{chapter}.json` (or `.simple.json`)
  - Datasets (6: `bsb-interlinear`, `stepbible-lexicon`, `open-cross-ref`, `theographic`, `history-globe`, `verse-of-the-day`): `GET /api/available_datasets.json`, `GET /api/d/{dataset}/{book}/{chapter}.json`, plus `/people.json`, `/places.json`, `/events.json`, `/groups.json`, `/lexicon.json`, `/verses.json`, `/categories.json`
- Licensing rules (important):
  - AO Lab's software is MIT-licensed and AO Lab adds zero restrictions.
  - Public-domain translations (`BSB` Berean Standard Bible, `AAB` Accessible Ancients Bible, and 120+ others where `license.publicDomain === true`) have zero restrictions for commercial use, modification, redistribution, or AI.
  - Partner translations carry their own terms in `translation.license` (`publicDomain`, `attribution`, `commercialUse`, `derivatives`, `copyleft`). Filter `available_translations.json` (`license.commercialUse === 'allowed'`, `license.derivatives === 'allowed'`) whenever the app modifies text, runs commercially, or feeds generative AI.
- Linking to Seed Bible: link any cited passage to `https://seedbible.org/?book={USFM}&chapter={chapter}&verse={verse}` (or embed a compact reader with `&embed=minimal` in an `<iframe>`).

## Steps

1. If I have not described what I am building yet, ask me briefly, then propose which endpoints or SDK fit best and which translation license filter applies.
2. Verify any translation, commentary, or dataset ID against `/api/available_translations.json`, `/api/available_commentaries.json`, or `/api/available_datasets.json` rather than guessing IDs.
3. Build and verify the integration.
```

</AgentBootstrap>

The Free Use Bible API serves 1,500+ Bible translations, 26 commentaries, and 6 study datasets as static JSON files on a global CDN with `Access-Control-Allow-Origin: *`. Call any endpoint directly from a browser, mobile app, server, or AI agent with no account, no API key, no rate limit, and no backend proxy:

```bash
curl https://bible.helloao.org/api/BSB/GEN/1.json
```

Because the entire API is static files, you can cache responses without expiry, [download the full archive or SQLite database](./downloads.md) for offline apps, or mirror it on your own storage with zero vendor lock-in.

## Choose an SDK or integration

Install a typed client or connect your AI environment:

- **[JavaScript / TypeScript](../sdks/javascript.md)** (`free-use-bible-api` on npm): typed methods for all 30 endpoints, caching, Strong's word helpers, and verse of the day.
- **[React](../sdks/react.md)** (`free-use-bible-api-react` on npm): Seed Bible's `<BibleReader />` component, ribbon highlights, and signal-based reading state.
- **[Kotlin](../sdks/kotlin.md)** (`org.helloao:free-use-bible-api` on Maven Central): `suspend` client and `kotlinx.serialization` models for JVM and Android.
- **[Swift](../sdks/swift.md)** (`FreeUseBibleAPI` via Swift Package Manager): `async`/`await` client for iOS, macOS, and Linux.
- **[AI & MCP Server](../sdks/mcp.md)** (`https://mcp.seedbible.io/mcp`): give Claude, ChatGPT, Cursor, VS Code, Claude Code, or Codex word-for-word Scripture lookup and Seed Bible links.
- **[CLI & Build Tools](../sdks/cli-and-tools.md)** (`@helloao/cli` and `@helloao/tools`): parse USFM/USX/OSIS/SWORD sources and generate or sync your own static API mirror.

## HTTP endpoints at a glance

Every path returns UTF-8 JSON over HTTPS:

### Translations, audio timings, and word annotations

- [`https://bible.helloao.org/api/available_translations.json`](../reference/translations/README.md#available-translations): all 1,500+ translations with language, book counts, audio availability, and structured `license` flags.
- [`https://bible.helloao.org/api/{translation}/books.json`](../reference/translations/README.md#list-books-in-a-translation): books and chapter counts for a translation (3-letter uppercase USFM book codes such as `GEN`, `PSA`, `JHN`, `ROM`).
- [`https://bible.helloao.org/api/{translation}/{book}/{chapter}.json`](../reference/translations/standard.md#get-a-chapter-from-a-translation): full chapter with headings, poetry indentation, footnotes, red-letter markup, and MP3 links (`thisChapterAudioLinks`).
- [`https://bible.helloao.org/api/{translation}/{book}/{chapter}.simple.json`](../reference/translations/simplified.md): simplified chapter with one plain string per verse and character-offset metadata (suited for search indexing, plain text display, and AI pipelines).
- [`https://bible.helloao.org/api/{translation}/{book}/{chapter}.words.json`](../reference/translations/standard.md#get-the-words-for-a-chapter): Strong's numbers and source-word annotations anchored to verse character offsets.
- [`https://bible.helloao.org/api/{translation}/{book}/{chapter}.{reader}.audioTimings.json`](../reference/translations/standard.md#get-the-audio-timings-for-a-chapter): per-verse start timestamps in seconds for synchronized audio playback.

### Commentaries

- [`https://bible.helloao.org/api/available_commentaries.json`](../reference/commentaries/README.md#available-commentaries): 26 commentaries including `tyndale`, `matthew-henry`, `john-gill`, `jamieson-fausset-brown`, `keil-delitzsch`, `adam-clarke`, and `tsk`.
- [`https://bible.helloao.org/api/c/{commentary}/books.json`](../reference/commentaries/README.md#list-books-in-a-commentary)
- [`https://bible.helloao.org/api/c/{commentary}/{book}/{chapter}.json`](../reference/commentaries/README.md#get-a-chapter-from-a-commentary) (and `.simple.json`)

### Study datasets

- [`https://bible.helloao.org/api/available_datasets.json`](../reference/datasets/README.md#available-datasets): 6 datasets (`bsb-interlinear`, `stepbible-lexicon`, `open-cross-ref`, `theographic`, `history-globe`, and `verse-of-the-day`).
- [`https://bible.helloao.org/api/d/{dataset}/books.json`](../reference/datasets/README.md#list-books-in-a-dataset) and [`/api/d/{dataset}/{book}/{chapter}.json`](../reference/datasets/README.md#get-a-chapter-from-a-dataset)
- [`https://bible.helloao.org/api/d/{dataset}/people.json`](../reference/datasets/README.md#list-people-in-a-dataset), [`/places.json`](../reference/datasets/README.md#list-places-in-a-dataset), [`/events.json`](../reference/datasets/README.md#list-events-in-a-dataset), and [`/groups.json`](../reference/datasets/README.md#list-people-groups-in-a-dataset) (plus per-entity `/{id}.json` profiles)
- [`https://bible.helloao.org/api/d/{dataset}/lexicon.json`](../reference/datasets/README.md#list-lexicon-entries-in-a-dataset) and [`/lexicon/{strongs}.json`](../reference/datasets/README.md#get-a-lexicon-entry-from-a-dataset)
- [`https://bible.helloao.org/api/d/{dataset}/strongs/{strongs}.json`](../reference/datasets/README.md#get-every-use-of-a-word-in-a-dataset): every verse that uses a Strong's number
- [`https://bible.helloao.org/api/d/{dataset}/verses.json`](../reference/datasets/README.md#list-verses-in-a-dataset) and [`/categories.json`](../reference/datasets/README.md#list-categories-in-a-dataset)

## Check translation licenses programmatically

AO Lab adds no restrictions of its own, and over 120 translations in the API (including `BSB` and `AAB`) are in the public domain (`license.publicDomain: true`). Partner translations carry their own terms in each entry's `license` object inside `available_translations.json`:

```ts
const response = await fetch(
    'https://bible.helloao.org/api/available_translations.json'
);
const { translations } = await response.json();

// Example: keep translations that allow both commercial use and derivatives
const openTranslations = translations.filter(
    (t) =>
        t.license?.publicDomain ||
        (t.license?.commercialUse === 'allowed' &&
            t.license?.derivatives === 'allowed')
);
```

Next, walk through live `fetch` examples in [Making requests](./making-requests.md) or browse the [OpenAPI reference](../reference/openapi.md).
