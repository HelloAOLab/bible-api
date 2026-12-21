## 1. Schemas

- [ ] 1.1 Add the `author-texts` schemas to `generation/common-types.ts` (`Author`, `AuthorCredit`, `AuthorTextLocation`, `AuthorText`, `AuthorTextSummary`, `AuthorTextContent`/`AuthorTextParagraph` reusing `InlineLineBreakSchema`, `AuthorTextPart`, `AuthorTextPartAudioLinks`, `AuthorTextPartAudio`, `AuthorTextPartAudioTimings`), with `.meta` descriptions that state the forward-compatibility rules (design decision 6); verify with `tsc --build`
- [ ] 1.2 Add validators for IDs, ISO 8601 dates with their precisions (a date-time needs an offset) and ISO 3166-1 alpha-2 country codes, with specs covering each scenario under "Date and location" and "Texts are grouped by owning author"

## 2. Source and import

- [ ] 2.1 Write a plain-text → blocks converter (design decision 5) with specs: CRLF, several blank lines, whitespace-only lines, trailing whitespace, an empty file, and the "Plain text to paragraphs" scenario
- [ ] 2.2 Add the Prisma models and a migration (design decision 10); verify by running the migration on an empty DB and the existing `db.spec.ts`
- [ ] 2.3 Add `import-texts <dir>` (`actions.ts`, `cli.ts`) that reads `texts/{author}/…` (design decision 9) and checks part numbering, credited authors, dates and timings length, with one failing fixture for each error scenario in the spec; loads in one transaction
- [ ] 2.4 Add `import-text-audio-timings` (or extend the existing timings import) for the `blocks` format, checking the counts against the part content

## 3. Audio

- [ ] 3.1 Add the data-only `generation/text-audio.ts` and leave it out of the code hash in `tools/build.ts`; add the `url` source type; build URLs in `audio.ts` for `/api/t/…/audio/{audio}.mp3`; verify with `audio.spec.ts` cases
- [ ] 3.2 Include text audio sources and timings in the author hash (`files.ts` / `sync.ts`); verify that changing one author's audio re-hashes only that author and the authors it credits

## 4. Generation

- [ ] 4.1 Add `generation/texts.ts` to build `available_authors.json`, `texts.json` (with `contributions`), part files (with resolved date/location, merged credits, navigation and audio maps) and timings files; add `api.spec.ts` / `texts.spec.ts` snapshot cases for a single-part sermon, a multi-day conference with overrides, and a co-authored text
- [ ] 4.2 Emit the files in `generateFilesForApi` (`api.ts`), API-hosted audio included as `downloadedFile`s; make the sync refuse a translation whose ID is `t`
- [ ] 4.3 Load authors and texts from the DB in `db.ts`, and round-trip a fixture through import → `loadDatasets`-style loader → generation

## 5. OpenAPI and clients

- [ ] 5.1 Add the endpoints and schemas to `helloao-cli/openapi.ts`; regenerate `packages/free-use-bible-api/types.gen.ts` and add fetch helpers; verify with the client spec
- [ ] 5.2 Regenerate Kotlin `Models.kt` and Swift models; add decoding tests for a part, and a part with an unknown block (`{ "type": "heading" }`) and an unknown inline item; verify `./gradlew test` and `swift test`

## 6. Docs and changelog

- [ ] 6.1 Write `docs/reference/texts/README.md` (endpoints, structures, code examples and an example part with audio and timings, written like `translations/standard.md`), and link it from `docs/reference/README.md`; verify with `pnpm build:docs`
- [ ] 6.2 Add a `CHANGELOG.md` entry, and leave `docs/<lang>/` to the maintainers' `pnpm translate:docs`

## 7. Verification

- [ ] 7.1 Run `pnpm test` and the Kotlin/Swift tests
- [ ] 7.2 Import one real sermon with its recording and hand-made timings, generate, and check the output against every scenario in `specs/author-texts/spec.md`
