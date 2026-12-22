## 1. Schemas

- [x] 1.1 Add the `author-texts` schemas to `generation/common-types.ts` (`Author`, `AuthorCredit`, `AuthorTextLocation`, `AuthorText`, `AuthorTextSummary`, `AuthorTextContent`/`AuthorTextParagraph` reusing `InlineLineBreakSchema`, `AuthorTextPart`, `AuthorTextPartAudioLinks`, `AuthorTextPartAudio`, `AuthorTextPartAudioTimings`, `AuthorTextWordTiming`), with `.meta` descriptions that state the forward-compatibility rules (design decision 6); verify with `tsc --build`
- [x] 1.2 Add validators for IDs, ISO 8601 dates with their precisions (a date-time needs an offset), ISO 3166-1 alpha-2 country codes and ISO 639-3 language codes (`language` plus `additionalLanguages`: unique, not repeating the primary), with specs covering each scenario under "Date and location", "Primary and additional languages" and "Texts are grouped by owning author"

## 2. Source and import

- [x] 2.1 Write a plain-text → blocks converter (design decision 5) with specs: CRLF, several blank lines, whitespace-only lines, trailing whitespace, an empty file, and the "Plain text to paragraphs" scenario
- [x] 2.2 Add the Prisma models and a migration (design decision 10); verify by running the migration on an empty DB and the existing `db.spec.ts`
- [x] 2.3 Add `import-texts <dir>` (`actions.ts`, `cli.ts`) that reads `texts/{author}/…` (design decision 9) and checks part numbering (a part exists if it has a `.txt` or an audio source), parts with neither text nor audio, credited authors, dates, languages, translation links (target exists and isn't a translation, language differs, same number of parts) and timings length (none for audio-only parts), with one failing fixture for each error scenario in the spec; loads in one transaction
- [x] 2.4 Read `{n}.{audio}.timings.json` in `import-texts`, and match aligner words to character ranges in the part's text (design decision 13): forward search, case-insensitive, NFC, ignoring punctuation at either end, UTF-16 offsets. Also accept positions given directly. Add specs for each scenario under "Part audio timings", including the Chinese per-character case and an emoji before a word (UTF-16 offsets)

## 3. Audio

- [x] 3.1 Add the data-only `generation/text-audio.ts` and leave it out of the code hash in `tools/build.ts`; add the `url` source type; build URLs in `audio.ts` for `/api/t/…/audio/{audio}.mp3`; verify with `audio.spec.ts` cases — _changed:_ audio sources are declared in each text's `text.json` (`audio`), not in a code data file, so there is nothing to leave out of the code hash; URLs are built in `generation/texts.ts` and tested in `texts.spec.ts`
- [x] 3.2 Include text audio sources and timings in the author hash (`files.ts` / `sync.ts`), and translations' metadata in their original's owner hash; verify that changing one author's audio re-hashes only that author and the authors it credits, and that adding a translation re-hashes the original's owner

## 4. Generation

- [x] 4.1 Add `generation/texts.ts` to build `available_authors.json`, `texts.json` (with `contributions` and derived `translations`), part files (with resolved date/location, merged credits, `hasText`, navigation, audio maps and translation part links) and timings files; add `api.spec.ts` / `texts.spec.ts` snapshot cases for a single-part sermon, a multi-day conference with overrides, a co-authored text, a bilingual text, a text with an audio-only part, and an original with a translation owned by another author
- [x] 4.2 Emit the files in `generateFilesForApi` (`api.ts`), API-hosted audio included as `downloadedFile`s; make the sync refuse a translation whose ID is `t` — API-hosted audio is already at its `audio.bible.helloao.org` path, so no audio files are downloaded or uploaded for texts (the `generateAudioFiles` option doesn't apply to them)
- [x] 4.3 Load authors and texts from the DB in `db.ts`, and round-trip a fixture through import → `loadDatasets`-style loader → generation

## 5. OpenAPI and clients

- [x] 5.1 Add the endpoints and schemas to `helloao-cli/openapi.ts`; regenerate `packages/free-use-bible-api/types.gen.ts` and add fetch helpers; verify with the client spec
- [ ] 5.2 Regenerate Kotlin `Models.kt` and Swift models; add decoding tests for a part, an audio-only part, a translated part, and a part with an unknown block (`{ "type": "heading" }`) and an unknown inline item; verify `./gradlew test` and `swift test` — models regenerated and tests written; not run here: Gradle could not download its plugins (Maven Central answered 429) and there is no Swift toolchain in this environment

## 6. Docs and changelog

- [x] 6.1 Write `docs/reference/texts/README.md` (endpoints, structures, code examples and an example part with audio and timings, written like `translations/standard.md`), and link it from `docs/reference/README.md`; verify with `pnpm build:docs` — sidebar entry added; `pnpm build:docs` not run
- [x] 6.2 Add a `CHANGELOG.md` entry, and leave `docs/<lang>/` to the maintainers' `pnpm translate:docs`

## 7. Verification

- [ ] 7.1 Run `pnpm test` and the Kotlin/Swift tests — `pnpm test` run; Kotlin/Swift tests not run (see 5.2)
- [ ] 7.2 Import one real sermon with its recording and word timings from an aligner (e.g. WhisperX), check how many words are untimed, generate, and check the output against every scenario in `specs/author-texts/spec.md` — not done: needs a real recording and an aligner run
