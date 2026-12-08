---
description: 'Kotlin client for the Free Use Bible API. Works on the JVM and Android, with suspend functions and kotlinx.serialization models for translations, commentaries, and datasets.'
---

# Kotlin

The Kotlin SDK is published on Maven Central as [`org.helloao:free-use-bible-api`](https://central.sonatype.com/artifact/org.helloao/free-use-bible-api) (source in [`packages/free-use-bible-api-kotlin`](https://github.com/HelloAOLab/bible-api/tree/main/packages/free-use-bible-api-kotlin)).

<AgentBootstrap lead="Building with a coding agent such as Claude Code or Codex? Copy these instructions and paste them into it. It will ask what you want to build, then add the Kotlin SDK to your Gradle build and write and test the integration.">

```text
Help me build with the Free Use Bible API Kotlin SDK (`org.helloao:free-use-bible-api`) for the JVM or Android.

What I want to build: <describe your app, server, or tool here, or ask me>

## Key facts

- Install (Gradle Kotlin DSL): `implementation("org.helloao:free-use-bible-api:1.16.0")` from `mavenCentral()`. Java 8+ / Android. Depends only on kotlinx.serialization and kotlinx.coroutines.
- SDK docs: https://bible.helloao.org/docs/sdks/kotlin.html
- API: https://bible.helloao.org/api (static JSON on a global CDN with `Access-Control-Allow-Origin: *`; no API key, no account, no rate limits, no backend proxy)
- OpenAPI 3.1 spec: https://bible.helloao.org/docs/openapi.json
- Agent index: https://bible.helloao.org/llms.txt
- Book IDs are USFM 3-letter uppercase codes: `GEN`, `PSA`, `MAT`, `JHN`, `ROM`, `REV`.
- Content: 1,500+ translations (`BSB` is the default English choice), 26 commentaries (e.g. `matthew-henry`, `tyndale`), and 6 datasets (`bsb-interlinear`, `stepbible-lexicon`, `open-cross-ref`, `theographic`, `history-globe`, `verse-of-the-day`).
- Client: `import org.helloao.freeusebibleapi.FreeUseBibleApi; val api = FreeUseBibleApi()`. Options: `endpoint`, `useCache` (in-memory, on by default), `httpClient` (default `UrlConnectionHttpClient`; implement `FreeUseBibleApiHttpClient` to use OkHttp or Ktor).
- Every request is a `suspend` function: call them from a coroutine (`lifecycleScope`, `viewModelScope`, or `runBlocking` in a CLI), never from the Android main thread with blocking calls. Android apps need the `INTERNET` permission.
- Translations: `getAvailableTranslations()`, `getTranslationBooks(translation)`, `getTranslationBookChapter(translation, book, chapter)`, `getSimpleTranslationBookChapter(...)` (each verse is one plain string), `getTranslationBookChapterWords(...)` (Strong's numbers), `getTranslationBookChapterAudioTimings(translation, book, chapter, reader)`, `getCompleteTranslation(translation)` (large, not cached).
- Commentaries: `getAvailableCommentaries()`, `getCommentaryBooks(commentary)`, `getCommentaryBookChapter(commentary, book, chapter)`.
- Datasets: `getAvailableDatasets()`, `getDatasetBookChapter(dataset, book, chapter)` (returns `ApiDatasetBookChapter` or `ApiDatasetEntityBookChapter`, so use `when`), `getDatasetPeople/Places/Events/Lexicon/LexiconEntry(...)`, `getVerseOfTheDay(date?, seed?, category?)`.
- Helpers: `getVerseText(verse)`, `getChapterVerseText(chapter)`, `formatReference(book, reference)`, `getNextChapter(chapter)` / `getPreviousChapter(chapter)` (`null` at the ends), `getChapterWords(chapter)` + `getVerseWords(verse, words)`.
- Chapter content is sealed interfaces: `when (content) { is ChapterHeading -> ...; is ChapterVerse -> ...; is ChapterLineBreak -> ...; is ChapterHebrewSubtitle -> ...; is UnknownChapterContent -> Unit }`. Verse items are `PlainText`, `FormattedText`, `InlineHeading`, `InlineLineBreak`, `VerseFootnoteReference`, or `UnknownVerseContent`.
- Errors: non-2xx responses throw `FreeUseBibleApiException` (`url`, `statusCode`, `statusMessage`); a 404 usually means an invalid translation, book, or chapter.
- Licensing rules (important):
  - AO Lab's software is MIT-licensed and AO Lab adds zero restrictions.
  - Public-domain translations (`BSB` Berean Standard Bible, `AAB` Accessible Ancients Bible, and 120+ others where `license.publicDomain === true`) have zero restrictions for commercial use, modification, redistribution, or AI.
  - Partner translations carry their own terms in `translation.license` (`publicDomain`, `attribution`, `commercialUse`, `derivatives`, `copyleft`). Filter the translations catalog (`license.commercialUse === 'allowed'`, `license.derivatives === 'allowed'`) whenever the app modifies text, runs commercially, or feeds generative AI, and show attribution where `license.attribution` requires it.
- Linking to Seed Bible: link any cited passage to `https://seedbible.org/?book={USFM}&chapter={chapter}&verse={verse}`.

## Steps

1. If I have not described what I am building yet, ask me briefly, then propose which SDK methods fit best and which translation license filter applies.
2. Add `org.helloao:free-use-bible-api` to the right Gradle module (Kotlin DSL or Groovy, matching my build) and make sure `mavenCentral()` is in the repositories.
3. Verify any translation, commentary, or dataset ID against the available translations, commentaries, or datasets lists rather than guessing IDs.
4. Build the feature, then run it (or its tests) against the live API and show me the output.
```

</AgentBootstrap>

<!-- Only the `docs` region, so the package README's own `# Free Use Bible API for Kotlin`
     heading does not become a second H1 on this page. -->

<!-- @include: ../../packages/free-use-bible-api-kotlin/README.md#docs -->
