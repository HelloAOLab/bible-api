# Changelog

This is the log of changes for the Free Use Bible API.

## Unreleased

### :globe_with_meridians: API Changes

-   The `sha256` of translations, commentaries, datasets, and their books is now documented, and included in the OpenAPI document and the SDKs. It changes whenever any content of the item changes, so it can be used to check whether a downloaded copy is up to date. It's now also included for the books in complete downloads.
    -   The hashes form a tree: the hash of a translation covers the hashes of its books, which cover their chapters. So the hashes are only in the files about the whole item (`available_translations.json`, `books.json`, `complete.json`, etc.). Files about a part of it, such as a chapter or a commentary's profile, no longer have the `sha256` of the translation (or commentary or dataset) and the book. They only change when something that they contain changes, instead of with every change anywhere in the translation.
-   Removed undocumented fields that came from the generator's database: `translationId`, `commentaryId`, and `datasetId` from books (use the `id` of the `translation`, `commentary`, or `dataset` next to them).
-   Fixed the license notices of commentaries (such as the copyright notices of SWORD modules) not being published. They are now in `licenseNotice`, which is left out if a commentary doesn't have a notice. It was always `null` before.
-   Fixed translations that are generated from USFM files without converting them to USX3 first. They now get the same result as USX:
    -   Paragraphs, and the line breaks between lines of poetry with the same indentation, are included.
    -   Verses no longer contain text that isn't part of them: the targets of links (`PSA 1:1`), titles of parts (`BOOK 1`), names of speakers, file names of pictures, and other numbers of a verse.
    -   The first verse of a chapter is no longer listed twice when there is other text before it, and no longer lost if the file only lacks its `\v 1` marker.
    -   Words of Jesus and other formatting are kept around a nested marker without `+` (`\wj … \add His\add* …\wj*`), and across verses.

-   Commentaries can now have audio, with the same fields as translations: `thisChapterAudioLinks`, `thisChapterAudioTimings`, and the ones for the next and previous chapters. They are left out if a chapter has no audio, which none has yet.
    -   `GET /api/c/{commentary}/{book}/{chapter}.{reader}.audioTimings.json` has the timings of a chapter.

### :package: SDK Changes

-   Added `usfmToUsx()` to `@helloao/tools`, which converts USFM to USX that `USXParser` can parse.
-   `generateDataset()` now needs `Element` and `Node` as globals for USFM files, like it already did for USX files.
-   Added the `publisher import-sources` command to the CLI, which moves one or more APIs that the CLI has uploaded to the publisher, with the sources of their translations, commentaries and datasets. It also connects them with the websites that they come from (`--updates`), so that the publisher keeps them up to date. The audio timings that the API has are kept.
-   Added `@helloao/tools/sourcing/*.js`, with the lists, the metadata and the licenses of eBible, fetch.bible, the BSB, IBT and Wordproject that the CLI and the publisher use, and the converters for the EPUBs of IBT and the pages of Wordproject. Converting an EPUB needs much less memory now.
-   Fixed the short name of eBible and fetch.bible translations whose ID has nothing after the language code (`nld_`). It was empty, and is now the whole ID (`NLD`).
-   Deprecated `UsfmParser` in `@helloao/tools`. Use `usfmToUsx()` with `USXParser` instead. It will be removed in the next major version.

## V1.16.0

### :globe_with_meridians: API Changes

-   Added the verse of the day dataset (`verse-of-the-day`): more than 650 curated verses and short passages, each tagged with one to three categories (`comfort`, `hope`, `wisdom`, etc.).
    -   Includes verses for 14 Christian holidays (Christmas, Good Friday, Pentecost, etc.), which are used only on their holiday. Holidays with moving dates list their dates for 2026 to 2125.
    -   `GET /api/d/verse-of-the-day/verses.json` lists every verse and the holidays.
    -   `GET /api/d/verse-of-the-day/categories.json` lists the categories.
    -   `GET /api/d/verse-of-the-day/categories/{category}.json` lists the verses in a category.
    -   `GET /api/d/verse-of-the-day/{book}/{chapter}.json` lists the verses in a chapter with their categories.
    -   The [Verse of the Day Convention](https://bible.helloao.org/docs/reference/datasets/verse-of-the-day-convention.html) specifies how to pick the verse for a date, so it can be implemented in any language.
-   Added the Berean interlinear dataset (`bsb-interlinear`): the Hebrew, Aramaic, and Greek words of every verse, with transliteration, parsing, Strong's number, and BSB English phrase.
    -   `GET /api/d/bsb-interlinear/books.json`
    -   `GET /api/d/bsb-interlinear/{book}/{chapter}.json`
-   Added the STEPBible lexicon dataset (`stepbible-lexicon`): one entry per Hebrew, Aramaic, and Greek Strong's number, with its senses (CC BY 4.0).
    -   `GET /api/d/stepbible-lexicon/lexicon.json`
    -   `GET /api/d/stepbible-lexicon/lexicon/{strongs}.json`
-   Added the [History Globe](https://historyglobe.app) places dataset (`history-globe`): more than 1,200 places named in the Bible, with coordinates and the verses that name them (CC BY 4.0).
    -   `GET /api/d/history-globe/places.json`
    -   `GET /api/d/history-globe/places/{id}.json`
    -   `GET /api/d/history-globe/{book}/{chapter}.json`
-   `/api/available_datasets.json` entries have new fields for the new datasets (word, verse, category, and lexicon counts and links).
-   Added roughly 100 translations from [fetch.bible](https://fetch.bible).
-   Added two public domain Japanese Bibles: `jpn_kou` (口語訳, Kougo-yaku) and `jpn_bun` (文語訳, Bungo-yaku).
-   Line breaks that start a paragraph now include the paragraph marker (e.g. `"paragraph": "p"`), and `.simple.json` verses list mid-verse paragraphs in `paragraphs`. More translations now have paragraph breaks.
-   Added complete commentary downloads, which contain every book, chapter, and profile of a commentary in one file, like the complete translation downloads.
    -   `GET /api/c/{commentary}/complete.json`
    -   `GET /api/c/{commentary}/complete.simple.json` (simplified chapter format)
    -   Commentaries have new `completeCommentaryApiLink` and `simpleCompleteCommentaryApiLink` fields that link to them.
-   Added author texts: sermons, talks, essays, and other texts that aren't aligned to the Bible's books and chapters, grouped by the author that owns them. See the [Texts reference](https://bible.helloao.org/docs/reference/texts/).
    -   `GET /api/available_authors.json` lists the authors, including authors who are only credited in another author's text.
    -   `GET /api/t/{author}/texts.json` lists an author's texts and the texts of other authors that credit them.
    -   `GET /api/t/{author}/{text}/{partNumber}.json` gets a part of a text. A text has one or more parts, and each part can have text, audio, or both.
    -   `GET /api/t/{author}/{text}/{partNumber}.{audio}.audioTimings.json` gets word-level audio timings for a part, so apps can highlight each word as it is spoken.
    -   Texts have a date and a location (which each part can override), a primary language and additional languages, and credit many authors with roles (e.g. a speaker and an interpreter). A translation of a text is its own text with a link back to the original.
    -   Part content is a list of paragraph blocks today. More block types and formatting will be added later: clients should skip blocks they don't know.
-   Translations can't use the ID `t`, because `/api/t/` is where author texts are served.
-   Fixed section headings (`\s`, `\s1`–`\s4`) in the middle of a verse being included in the verse text for translations imported from USX (including the BSB). They are now inline headings (`{ "heading": "..." }`), like they are for USFM. For example, the speaker headings in Song of Songs 1:4.
-   Fixed words of Jesus (`wordsOfJesus`) and other character formatting ending early when the USFM source nests a character marker inside another one without the `+` prefix (e.g. `\add` inside `\wj` in BSB John 3:16–17). USFM imports now add the prefix to nested character markers before converting them to USX, following the [USFM nesting rules](https://ubsicap.github.io/usfm/characters/nesting.html).
-   Fixed words of Jesus and other character formatting being lost after a verse marker when the USFM source closes it in a later verse (e.g. `\wj … \v 17 … \wj*` in some BSB editions, John 7:17–19), or opens it just before the verse marker (`\wj \v 16 …`). USFM imports now split character markers at verse markers before converting them to USX.
-   Fixed words being joined together in the simplified format (`.simple.json`) where formatting starts or ends in the middle of a verse (e.g. `He gaveHis one and only Son` in BSB John 3:16), and unneeded spaces being added next to footnotes, before closing punctuation (e.g. `your offspring. ”` in BSB Genesis 12:7) and inside Chinese, Japanese, Thai, and other text that doesn't use spaces between words. The offsets in `.simple.json` and `.words.simple.json` files change to match. The files of affected translations must be regenerated.

#### :warning: Changes

-   Dataset chapter verses (`DatasetChapterVerseContent`) are now either `{ verse, references }` or `{ verse, words }`. TypeScript code that reads `verse.references` must narrow the type first.
-   `DatasetEntityType` now includes `lexicon`.
-   Translations are re-parsed with the new paragraph handling: verses are split at paragraph markers, and prose after a paragraph is no longer marked as `poem`. Verse text is unchanged.

### :package: SDK Changes

-   Added a Kotlin SDK (`packages/free-use-bible-api-kotlin`) for the JVM and Android, with the same methods as the JavaScript/TypeScript client. Its models are generated with the new `generate-kotlin-models` CLI command.
    -   Unknown content types are decoded as `Unknown*` variants instead of failing.
-   Added a Swift SDK (`FreeUseBibleAPI`), available with Swift Package Manager from [`HelloAOLab/bible-api-swift`](https://github.com/HelloAOLab/bible-api-swift), with the same methods as the JavaScript/TypeScript client. It is generated with the new `generate-swift-client` CLI command.
-   Added the `free-use-bible-api-react` package, which brings Seed Bible's Bible reader to React apps.
    -   `BibleReader` displays chapters with headings, poetry, footnotes, words of Jesus in red, and chapter navigation.
    -   `useBibleReadingState()` and `useBibleDataManager()` handle navigation, verse selection, and loading and caching data.
    -   Verse highlights with 12 preset colors or custom colors.
    -   Light and dark mode, with customizable colors and fonts.
-   The `free-use-bible-api` client has new methods for the new datasets: `getDatasetVerses()`, `getDatasetCategories()`, `getDatasetCategory()`, `getDatasetLexicon()`, and `getDatasetLexiconEntry()`.
-   The `free-use-bible-api` client has new `getVerseOfTheDay(date)` and `pickVerseOfTheDay(verses, date)` functions. The same date always gives the same verse, and verses don't repeat within a year. See [Picking a Verse of the Day](https://bible.helloao.org/docs/reference/datasets/#picking-a-verse-of-the-day).
-   The `free-use-bible-api` client and the Kotlin and Swift SDKs have new `getCompleteCommentary()` and `getSimpleCompleteCommentary()` methods. Like the complete translation methods, they don't cache the response.
-   The `free-use-bible-api` client and the Kotlin and Swift SDKs have new methods for author texts: `getAvailableAuthors()`, `getAuthorTexts()`, `getAuthorTextPart()`, and `getAuthorTextPartAudioTimings()`. The `free-use-bible-api` client and the Kotlin SDK also have `getAuthorTextWordText()`, which gets the text of a timed word, and the Kotlin SDK has `getNextPart()` and `getPreviousPart()`.
    -   Kotlin and Swift decode text blocks and paragraph items that they don't know as unknown values instead of failing.
-   `free-use-bible-api` client requests can be cancelled with an `AbortSignal` (`{ signal }`).
-   The MCP server (`packages/seed-bible-mcp`) has a new `getVerseOfTheDay` tool.
-   The MCP server (`packages/seed-bible-mcp`) now has a setup page. Opening its URL (`/` or `/mcp`) in a browser explains what it is and how to connect it to Claude, Claude Code, Codex, ChatGPT, VS Code, Cursor, and other apps. Apps that can add a server from their settings screens (Claude, ChatGPT, VS Code) are marked "No code" and lead with those steps. MCP clients and the JSON status response are unchanged.
-   The MCP server moved to the Seed Bible repository ([`workers/seed-bible-mcp`](https://github.com/HelloAOLab/seed-bible/tree/develop/workers/seed-bible-mcp)), where it runs on the app's own code for Custom Brandings and content libraries. Its hosted URL is unchanged.

### :hammer_and_wrench: Tool Changes

-   Added the `import-texts <dir>` command, which imports author texts from a directory of `author.json`, `text.json`, `.txt`, and word timings files, and checks all of them first. Word timings can come straight from an aligner such as WhisperX: the words are matched to the text, and the command reports how many words are untimed. See the [CLI README](./packages/helloao-cli/README.md#importing-author-texts).
-   Added the `sync` command, which keeps a database and API up to date from a JSON config, importing and uploading only what changed. See the [CLI README](./packages/helloao-cli/README.md#keeping-an-api-up-to-date-with-sync).
    -   Supports `api`, `history-globe`, `texts`, and `verse-of-the-day` sources.
    -   Supports `typesense` destinations, which upload the verses of every translation (or only the listed ones) to a Typesense instance, uploading only translations that changed and deleting the verses of removed translations.
    -   Warns about items in the database that no source provides.
-   Added `import-verse-of-the-day` and `review-verse-of-the-day` commands. The verse list and `getVerseOfTheDay()` are also exported from `@helloao/tools`.
-   Added `fetch-interlinear` and `import-interlinear` commands.
-   Added `fetch-history-globe` and `import-history-globe` commands.
-   Added the `source-all-translations` command, which downloads translations from eBible, [fetch.bible](https://fetch.bible), and pinned OSIS sources into one directory, downloading only new and changed translations.
    -   Each translation is downloaded from only one source, preferring eBible.
    -   `--conversion-concurrency <n>` limits concurrent USFM-to-USX3 conversions to reduce memory usage.
    -   Can read the database, the sources, and their directories from a JSON config (`--config <path>`, or `./source.config.json` when no directory is given), like `sync`. See `source.config.example.json` and the [CLI README](./packages/helloao-cli/README.md#sourcing-translations-from-a-config).
    -   The config can set the path to `BibleMultiConverter.jar` (`bibleMultiConverterPath`).
-   A `--bible-multi-converter-path` (or `bibleMultiConverterPath`) that doesn't exist is now an error, instead of silently falling back to another copy of the jar or asking for one.
-   Added the `scan-open-bible` command, which finds the translations on [open.bible](https://open.bible/bibles) that aren't in the API or that have more books than the API, and tracks what open.bible adds and changes between scans (`open-bible-history.jsonl`, `open-bible-report.md`).
    -   `source-all-translations` runs the scan with `--open-bible-dir <dir>`, or an `open-bible` source in its config.
-   `source-all-translations` now downloads a translation that both eBible and fetch.bible have from the one whose copy has the most books (eBible when they tie), keeping eBible's translation ID, and removes the other copy so that only one is imported.
    -   Writes `source-report.md` (`--report <path>`, or `report` in the source config), which flags translations whose copy that is used is missing books that the other copy has (e.g. the fuller copy lacks Revelation), translation IDs that are in more than one source directory, and fuller copies on open.bible.
-   Added `source-fetch-bible-translations` and `list-fetch-bible-translations` commands.
-   `import-translations` now accepts multiple directories.
-   Added `fetch-osis-translations` and `convert-osis-to-usfm` commands for OSIS sources.
-   Added the `fetch-bsb` command (`npm run fetch:bible:bsb`), which downloads the Berean Standard Bible USFM from [bereanbible.com](https://bereanbible.com/bsb_usfm.zip) and converts it to USX3, since eBible's copy is often out of date. `source-all-translations` now sources the BSB this way too (`--bsb-dir <dir>`, or `--no-bsb` to keep using eBible).
    -   The bracketed closing quotes that the BSB puts at the end of a chapter whose speech goes on in the next chapter (e.g. Exodus 26:37 "…cast five bronze bases for them.[’’]") are removed when converting USFM to USX3. Translations converted before this change are converted again.
-   Added `fetch-wordproject-translations` and `list-wordproject-translations` commands, which download the Bible texts on [wordproject.org](https://www.wordproject.org/bibles/index.htm) (from each Bible's zip download when there is one) and convert them to USX for `import-translations`. Use the `fetch:bible:wordproject` and `import:bible:wordproject` scripts.
    -   By default only the 14 texts that the API doesn't already have and that may be published are downloaded (13 public domain texts and the non-commercial Amharic Bible). See [wordproject-licenses.md](./packages/helloao-cli/wordproject-licenses.md) for the license research behind each text, and use `--all` to download every text.
    -   The complete Amharic Bible from Wordproject replaces `amh_amh`, which only had the New Testament. eBible's copy is no longer downloaded, and `import-translations` skips it. Sync configs should exclude `amh_amh` from the eBible source (see `sync.config.example.json`).
-   `upload-api-files` and the other API generation commands generate complete commentary files. Use `--no-generate-complete-commentary-files` to skip them, or set `generateCompleteCommentaryFiles` to `false` on a `sync` destination.
-   `import-commentary`, `import-commentaries`, and `sync` can import commentaries from [SWORD](https://crosswire.org/sword/) modules (`zCom`, `zCom4`, `RawCom`, and `RawCom4` with the KJV versification), either extracted or as `.zip` files. See the [CLI README](./packages/helloao-cli/README.md).
-   Added the `fetch-sword-commentaries` command (`npm run fetch:sword:commentaries`), which downloads the commentaries from the [CrossWire module repository](https://www.crosswire.org/sword/modules/ModDisp.jsp?modType=Commentaries) with a `metadata.json` for each (license, English name, language). By default it only downloads the public domain and openly licensed commentaries that can be imported.

#### :bug: Bug Fixes

-   `source-translations` replaces a re-downloaded translation's directory instead of leaving old files behind.
-   `source-translations` no longer marks failed eBible USFM downloads as downloaded.
-   `source-translations` re-downloads translations missing from the output directory.
-   `ignorelist.txt` now accepts translation IDs.
-   SWORD commentaries that store their text in chapter or verse blocks (`BlockType=CHAPTER` or `VERSE`, like Barnes, Robertson's Word Pictures, and the NET notes) can now be imported. Only book blocks were read before.

#### :warning: Changes

-   Stored `sha256` hashes now cover everything the API is generated from, including license fields, audio, and numbers.
-   The `Uploader` interface has a new optional `delete()` method.

## V1.15.0

### :rocket: Features

-   We have an updated documentation website!
-   We now also support multiple languages for the documentation via Google Translate.
-   Added verse timings for audio for the AAB and BSB translations.
    -   The chapter endpoints (e.g. `/api/AAB/GEN/1.json`, `/api/AAB/GEN/1.simple.json`) now contain a `thisChapterAudioTimings` object that references the timings file for each supported reader.

## V1.14.0

### :rocket: Features

-   Added the [Theographic Bible Metadata](https://github.com/robertrouse/theographic-bible-metadata) dataset (`theographic`), which contains biblical people, places, events, and people groups, along with the relationships between them and the Bible verses that mention them.
    -   Datasets can now contain entities. Datasets that do include `listOfPeopleApiLink`, `listOfPlacesApiLink`, `listOfEventsApiLink`, and `listOfPeopleGroupsApiLink` (and the corresponding `totalNumberOf*` counts) in their entry in `/api/available_datasets.json`.
    -   New endpoints:
        -   `GET /api/d/{dataset}/people.json`
        -   `GET /api/d/{dataset}/people/{person}.json`
        -   `GET /api/d/{dataset}/places.json`
        -   `GET /api/d/{dataset}/places/{place}.json`
        -   `GET /api/d/{dataset}/events.json`
        -   `GET /api/d/{dataset}/events/{event}.json`
        -   `GET /api/d/{dataset}/groups.json`
        -   `GET /api/d/{dataset}/groups/{group}.json`
    -   Entities reference Bible passages using the same book IDs, chapter numbers, and verse numbers as the rest of the API, so they can be combined with any translation. Consecutive verses are collapsed into a single reference using `endVerse`.
    -   Entities reference each other (e.g. a person's `father`, `birthPlace`, and `events`; a place's `events`; an event's `participants` and `locations`; a group's `members`) using `{ id, type, name, apiLink }` references that link to the related entity's endpoint. `type` matches the collection segment of the entity API paths (`people`, `places`, `events`, or `groups`), so the link can also be constructed as `/api/d/{dataset}/{type}/{id}.json`.
    -   Entity datasets also provide chapter-aligned data:
        -   `GET /api/d/{dataset}/books.json` lists the books whose chapters contain entity data, following the same structure as the other dataset books endpoints.
        -   `GET /api/d/{dataset}/{book}/{chapter}.json` (e.g. `/api/d/theographic/GEN/1.json`) returns the people, places, and events that appear in that chapter, each with its basic info, an `apiLink` to its detail endpoint, and the list of verse numbers in the chapter where it's mentioned.
    -   People include the `isProperName` field, which indicates whether the person's name is a proper name.

### :bug: Bug Fixes

-   `/api/{translation}/complete.json` and `/api/{translation}/complete.simple.json` no longer inline word-level annotations as `thisChapterWords` on each chapter.
    -   Each chapter now has an optional `thisChapterWordsLink` property instead, pointing at the same per-chapter words file (`{chapter}.words.json`/`{chapter}.words.simple.json`) that the regular chapter endpoints link to. It's omitted for chapters that have no annotations, same as `thisChapterWordsLink` on those endpoints.
    -   This keeps the complete translation files focused on chapter/verse content, footnotes, and audio, matching how word annotations are already handled everywhere else in the API.
    -   `/api/{translation}/{book}/{chapter}.words.simple.json` is now generated whenever `complete.simple.json` is, even if simplified per-chapter files aren't otherwise being generated, so the link is always valid.

This is the end of the changelog. For older entries, see the [API Changelog](https://github.com/HelloAOLab/bible-api/blob/2ea0612f33db11b01fbd903cb69cdadd8a4bd127/API-CHANGELOG.md) or [Generator Changelog](https://github.com/HelloAOLab/bible-api/blob/2ea0612f33db11b01fbd903cb69cdadd8a4bd127/GENERATOR-CHANGELOG.md).
