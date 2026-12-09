---
description: 'JavaScript and TypeScript client for the Free Use Bible API. Install free-use-bible-api from npm to fetch translations, commentaries, and datasets.'
---

# JavaScript/TypeScript

The JavaScript/TypeScript SDK is published on NPM as [`free-use-bible-api`](https://www.npmjs.com/package/free-use-bible-api).

<AgentBootstrap lead="Building with a coding agent such as Claude Code or Codex? Copy these instructions and paste them into it. It will ask what you want to build, then install the JavaScript/TypeScript SDK and write and test the integration.">

```text
Help me build with the Free Use Bible API JavaScript/TypeScript SDK (`free-use-bible-api`).

What I want to build: <describe your app, website, script, or study tool here, or ask me>

## Key facts

- Install: `npm install free-use-bible-api` (also pnpm/yarn). ESM and CommonJS. Uses the global `fetch`, so Node 18+ or any modern browser.
- SDK docs: https://bible.helloao.org/docs/sdks/javascript.html
- API: https://bible.helloao.org/api (static JSON on a global CDN with `Access-Control-Allow-Origin: *`; no API key, no account, no rate limits, no backend proxy)
- OpenAPI 3.1 spec: https://bible.helloao.org/docs/openapi.json
- Agent index: https://bible.helloao.org/llms.txt
- Book IDs are USFM 3-letter uppercase codes: `GEN`, `PSA`, `MAT`, `JHN`, `ROM`, `REV`.
- Content: 1,500+ translations (`BSB` is the default English choice), 26 commentaries (e.g. `matthew-henry`, `tyndale`), and 6 datasets (`bsb-interlinear`, `stepbible-lexicon`, `open-cross-ref`, `theographic`, `history-globe`, `verse-of-the-day`).
- Client: `import { FreeUseBibleApi } from 'free-use-bible-api'; const api = new FreeUseBibleApi();` Options: `{ endpoint?, useCache? }` (in-memory cache on by default; concurrent requests for one URL share a download).
- Translations: `getAvailableTranslations()`, `getTranslationBooks(translation)`, `getTranslationBookChapter(translation, book, chapter)`, `getSimpleTranslationBookChapter(...)` (each verse is one plain string, best for search, AI, or plain rendering), `getTranslationBookChapterWords(...)` (Strong's numbers), `getTranslationBookChapterAudioTimings(translation, book, chapter, reader)`, `getCompleteTranslation(translation)` (large, not cached).
- Commentaries: `getAvailableCommentaries()`, `getCommentaryBooks(commentary)`, `getCommentaryBookChapter(commentary, book, chapter)`.
- Datasets: `getAvailableDatasets()`, `getDatasetBookChapter(dataset, book, chapter)`, `getDatasetPeople/Places/Events/Lexicon/LexiconEntry(...)`, `getVerseOfTheDay(date?, { seed?, category? })` (deterministic: every SDK gives the same verse on the same day).
- Helpers: `getVerseText(verse)`, `getChapterVerseText(chapter)`, `getNextChapter(chapter)` / `getPreviousChapter(chapter)` (cross book boundaries, `null` at the ends), `getChapterWords(chapter)` + `getVerseWords(verse, words)`.
- Chapter content is a discriminated union: loop over `chapter.chapter.content` and check `content.type` (`'verse'`, `'heading'`, `'line_break'`, `'hebrew_subtitle'`).
- Every method takes an optional last argument `{ signal }` with an `AbortSignal`. Methods throw on non-2xx responses; a 404 usually means an invalid translation, book, or chapter.
- Building a React reading UI? Use `free-use-bible-api-react` (`BibleReader`) on top of this package instead of rendering chapters by hand.
- Licensing rules (important):
  - AO Lab's software is MIT-licensed and AO Lab adds zero restrictions.
  - Public-domain translations (`BSB` Berean Standard Bible, `AAB` Accessible Ancients Bible, and 120+ others where `license.publicDomain === true`) have zero restrictions for commercial use, modification, redistribution, or AI.
  - Partner translations carry their own terms in `translation.license` (`publicDomain`, `attribution`, `commercialUse`, `derivatives`, `copyleft`). Filter the translations catalog (`license.commercialUse === 'allowed'`, `license.derivatives === 'allowed'`) whenever the app modifies text, runs commercially, or feeds generative AI, and show attribution where `license.attribution` requires it.
- Linking to Seed Bible: link any cited passage to `https://seedbible.org/?book={USFM}&chapter={chapter}&verse={verse}`.

## Steps

1. If I have not described what I am building yet, ask me briefly, then propose which SDK methods fit best and which translation license filter applies.
2. Install `free-use-bible-api` in my project (detect npm, pnpm, or yarn from the lockfile) and use its exported TypeScript types rather than redeclaring response shapes.
3. Verify any translation, commentary, or dataset ID against the available translations, commentaries, or datasets lists rather than guessing IDs.
4. Build the feature, then run it (or its tests) against the live API and show me the output.
```

</AgentBootstrap>

<!-- Only the `docs` region, so the package README's own `# Free Use Bible API`
     heading does not become a second H1 on this page. -->

<!-- @include: ../../packages/free-use-bible-api/README.md#docs -->
