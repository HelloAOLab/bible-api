---
description: 'Swift client for the Free Use Bible API. Add the FreeUseBibleAPI package with Swift Package Manager to fetch translations, commentaries, and datasets on iOS, macOS, and Linux.'
---

# Swift

The Swift SDK is available with Swift Package Manager as the `FreeUseBibleAPI` product of the [`bible-api-swift`](https://github.com/HelloAOLab/bible-api-swift) repository.

<AgentBootstrap lead="Building with a coding agent such as Claude Code or Codex? Copy these instructions and paste them into it. It will ask what you want to build, then add the Swift package to your project and write and test the integration.">

```text
Help me build with the Free Use Bible API Swift SDK (`FreeUseBibleAPI`) for iOS, macOS, or Linux.

What I want to build: <describe your app or tool here, or ask me>

## Key facts

- Install with Swift Package Manager: `.package(url: "https://github.com/HelloAOLab/bible-api-swift.git", from: "v1.16.0")` and the product `.product(name: "FreeUseBibleAPI", package: "bible-api-swift")`. In Xcode: File > Add Package Dependencies. iOS 13+, macOS 10.15+, tvOS 13+, watchOS 6+, visionOS, Linux. No dependencies.
- SDK docs: https://bible.helloao.org/docs/sdks/swift.html
- API: https://bible.helloao.org/api (static JSON on a global CDN with `Access-Control-Allow-Origin: *`; no API key, no account, no rate limits, no backend proxy)
- OpenAPI 3.1 spec: https://bible.helloao.org/docs/openapi.json
- Agent index: https://bible.helloao.org/llms.txt
- Book IDs are USFM 3-letter uppercase codes: `GEN`, `PSA`, `MAT`, `JHN`, `ROM`, `REV`.
- Content: 1,500+ translations (`BSB` is the default English choice), 26 commentaries (e.g. `matthew-henry`, `tyndale`), and 6 datasets (`bsb-interlinear`, `stepbible-lexicon`, `open-cross-ref`, `theographic`, `history-globe`, `verse-of-the-day`).
- Client: `import FreeUseBibleAPI; let api = FreeUseBibleAPI()`. Options: `endpoint: URL`, `useCache` (in-memory, on by default), `transport` (default `URLSessionTransport`; implement `FreeUseBibleAPITransport` for another HTTP client or canned test responses).
- All request methods are `async throws` and use argument labels, e.g. `try await api.getTranslationBookChapter(translation: "BSB", book: .JHN, chapter: 3)`. Book IDs are `BookId` values (`.GEN`, `._1SA`) or string literals.
- Translations: `getAvailableTranslations()`, `getTranslationBooks(translation:)`, `getTranslationBookChapter(translation:book:chapter:)`, `getSimpleTranslationBookChapter(...)` (each verse is one plain string), `getTranslationBookChapterWords(...)` (Strong's numbers), `getTranslationBookChapterAudioTimings(translation:book:chapter:reader:)`, `getCompleteTranslation(translation:)` (large, not cached).
- Commentaries: `getAvailableCommentaries()`, `getCommentaryBooks(commentary:)`, `getCommentaryBookChapter(commentary:book:chapter:)`.
- Datasets: `getAvailableDatasets()`, `getDatasetBookChapter(dataset:book:chapter:)` (enum: `.datasetBookChapter` or `.datasetEntityBookChapter`), `getDatasetPeople/Places/Events/Lexicon/LexiconEntry(...)`, `getVerseOfTheDay(date:seed:category:dataset:)`.
- Helpers: `getVerseText(_:)`, `getChapterVerseText(_:options:)`, `formatReference(_:_:)`, `getNextChapter(_:)` / `getPreviousChapter(_:)` (`nil` at the ends), `getChapterWords(_:)` + `getVerseWords(_:_:)`.
- Chapter content is an enum: `switch content { case .heading(let h): ...; case .verse(let v): ...; default: break }` or `for case .verse(let verse) in chapter.chapter.content`. Types newer than the SDK decode as `.unknown(JSONValue)` instead of failing.
- All response types are `Codable`, `Hashable`, and `Sendable`, so they are safe to pass across actors and into SwiftUI.
- Errors: `FreeUseBibleAPIError.requestFailed(url:statusCode:)` (a 404 usually means an invalid translation, book, or chapter), `.decodingFailed(url:underlyingError:)`, `.invalidURL(_:)`.
- Licensing rules (important):
  - AO Lab's software is MIT-licensed and AO Lab adds zero restrictions.
  - Public-domain translations (`BSB` Berean Standard Bible, `AAB` Accessible Ancients Bible, and 120+ others where `license.publicDomain === true`) have zero restrictions for commercial use, modification, redistribution, or AI.
  - Partner translations carry their own terms in `translation.license` (`publicDomain`, `attribution`, `commercialUse`, `derivatives`, `copyleft`). Filter the translations catalog (`license.commercialUse === 'allowed'`, `license.derivatives === 'allowed'`) whenever the app modifies text, runs commercially, or feeds generative AI, and show attribution where `license.attribution` requires it.
- Linking to Seed Bible: link any cited passage to `https://seedbible.org/?book={USFM}&chapter={chapter}&verse={verse}`.

## Steps

1. If I have not described what I am building yet, ask me briefly, then propose which SDK methods fit best and which translation license filter applies.
2. Add the `bible-api-swift` package to `Package.swift` or the Xcode project (whichever my project uses) and link the `FreeUseBibleAPI` product to the right target.
3. Verify any translation, commentary, or dataset ID against the available translations, commentaries, or datasets lists rather than guessing IDs.
4. Build the feature, then run it (or its tests) against the live API and show me the output.
```

</AgentBootstrap>

<!-- Only the `docs` region, so the package README's own `# FreeUseBibleAPI for Swift`
     heading does not become a second H1 on this page. -->

<!-- @include: ../../packages/free-use-bible-api-swift/README.md#docs -->
