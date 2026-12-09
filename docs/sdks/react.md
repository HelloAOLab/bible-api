---
title: React
description: 'React BibleReader component, ribbon verse highlights, and signal-based reading state for the Free Use Bible API, extracted from Seed Bible.'
---

# React

The React reader package is published on npm as [`free-use-bible-api-react`](https://www.npmjs.com/package/free-use-bible-api-react).

<AgentBootstrap lead="Building with a coding agent such as Claude Code or Codex? Copy these instructions and paste them into it. It will ask what you want to build, then install the React reader and add it to your app.">

```text
Help me add a Bible reader to my React app with `free-use-bible-api-react`, the reading core of Seed Bible.

What I want to build: <describe your app and where the reader goes here, or ask me>

## Key facts

- Install: `npm install free-use-bible-api-react` (React 18 or 19). Import the stylesheet once: `import 'free-use-bible-api-react/styles.css';`
- SDK docs: https://bible.helloao.org/docs/sdks/react.html
- API: https://bible.helloao.org/api (static JSON on a global CDN with `Access-Control-Allow-Origin: *`; no API key, no account, no rate limits, no backend proxy)
- OpenAPI 3.1 spec: https://bible.helloao.org/docs/openapi.json
- Agent index: https://bible.helloao.org/llms.txt
- Book IDs are USFM 3-letter uppercase codes: `GEN`, `PSA`, `MAT`, `JHN`, `ROM`, `REV`.
- Content: 1,500+ translations (`BSB` is the default English choice), 26 commentaries (e.g. `matthew-henry`, `tyndale`), and 6 datasets (`bsb-interlinear`, `stepbible-lexicon`, `open-cross-ref`, `theographic`, `history-globe`, `verse-of-the-day`).
- Quick start:
  - `const dataManager = useBibleDataManager();`
  - `const readingState = useBibleReadingState(dataManager, { initialTranslationId: 'BSB', initialBookId: 'JHN', initialChapterNumber: 3, scrollToVerse: 16 });`
  - `return <BibleReader readingState={readingState} />;`
- `BibleReader` props: `readingState`, `highlights` (`{ bookId, chapterNumber, verse: number | [start, end], colorId, translationId?, customColor?, customFontColor? }[]`), `scriptureElements` (e.g. `{ showVerseNumbers, showRedLettering, showHighlights }`), `labels`, `selectableVerses`, `headerActions`, `theme` (`'system'` default, `'light'`, `'dark'`).
- Navigation (each returns a promise that resolves when the chapter has loaded): `loadNextChapter()`, `loadPreviousChapter()`, `selectBook(bookId)`, `selectChapter(bookId, chapter)`, `selectTranslation(id)`, `selectTranslationAndChapter(id, bookId, chapter, { scrollToVerse })`, `clearSelectedVerses()`.
- Reading state is made of Preact signals. Read them in components with `useSignalValue(readingState.x)`: `title`, `chapterData`, `translationBooks`, `availableTranslations`, `bookId`, `chapterNumber`, `selectedVerses`, `loading`, `error`, `hasNext`, `hasPrevious`.
- Decorations: `readingState.decorateVerses(bookId, chapter, verses, { className?, style?, targetContent? })` returns an ID for `removeDecoration(id)`; `emphasizeVerses(readingState, bookId, chapter, start, end)` flashes verses.
- `ChapterContent` renders a single chapter without the reader chrome.
- Highlight color IDs: `yellow`, `green`, `cyan`, `blue`, `red`, `magenta`, `pink`, `purple`, `orange`, `cream`, `gray`, `tan`. Restyle with `--fuba-*` CSS variables on `.fuba-bible-reader` (colors use `light-dark()`), not by overriding rules.
- Storing highlights and selections is up to the app.
- Self-hosted API: `useBibleDataManager(new FreeUseBibleApi({ endpoint: 'https://bible.example.com/' }))` with `FreeUseBibleApi` from `free-use-bible-api`.
- Without React: `createBibleDataManager`, `createBibleReadingState`, `effect` from `@preact/signals-core`, and `readingState.dispose()`.
- Licensing rules (important):
  - AO Lab's software is MIT-licensed and AO Lab adds zero restrictions.
  - Public-domain translations (`BSB` Berean Standard Bible, `AAB` Accessible Ancients Bible, and 120+ others where `license.publicDomain === true`) have zero restrictions for commercial use, modification, redistribution, or AI.
  - Partner translations carry their own terms in `translation.license` (`publicDomain`, `attribution`, `commercialUse`, `derivatives`, `copyleft`). Filter the translations catalog (`license.commercialUse === 'allowed'`, `license.derivatives === 'allowed'`) whenever the app modifies text, runs commercially, or feeds generative AI, and show attribution where `license.attribution` requires it.
- Linking to Seed Bible: link any cited passage to `https://seedbible.org/?book={USFM}&chapter={chapter}&verse={verse}`.

## Steps

1. If I have not described what I am building yet, ask me briefly, then propose which SDK methods fit best and which translation license filter applies.
2. Install `free-use-bible-api-react` in my project (detect npm, pnpm, or yarn from the lockfile), import the stylesheet once at the app root, and keep one reading state per reader.
3. Verify any translation, commentary, or dataset ID against the available translations, commentaries, or datasets lists rather than guessing IDs.
4. Build the feature, then run it (or its tests) against the live API and show me the output.
```

</AgentBootstrap>

<!-- Only the `docs` region, so the package README's own `# Free Use Bible API for React`
     heading does not become a second H1 on this page. -->

<!-- @include: ../../packages/free-use-bible-api-react/README.md#docs -->
