## 1. Generation (helloao-tools)

- [x] 1.1 Add `ApiDatasetStrongsSchema` and `ApiDatasetStrongsOccurrenceSchema` to `generation/api.ts`, and `datasetStrongs` to `ApiOutput`
- [x] 1.2 In `generateApiForDataset()`, collect the words that have a Strong's number while counting a dataset's words, sort each number's occurrences in canonical order, and emit `/api/d/{dataset}/strongs/{strongs}.json` from `generateFilesForApi()`; verify with `interlinear.spec.ts` cases for counts, ordering, null glosses, words without a number, repeated words in a verse, the path prefix, and datasets without words

## 2. CLI and clients

- [x] 2.1 Add the endpoint to `openapi.ts` and make `loadDatasetsFromDirectory()` skip the `strongs` directory
- [x] 2.2 Regenerate `free-use-bible-api/types.gen.ts` and add `getDatasetStrongs()` with a spec
- [x] 2.3 Regenerate the Kotlin models and Swift client, and add `getDatasetStrongs()` to the Kotlin client, with fixtures and tests for both

## 3. Docs

- [x] 3.1 Document the endpoint in `docs/reference/datasets/README.md` and `docs/guide/getting-started.md`, and add it to the SDK READMEs and `CHANGELOG.md`

## 4. Verification

- [x] 4.1 Generate `bsb-interlinear` from a full database and check that the counts of all files add up to the number of words with a Strong's number, and that each file matches the chapter files
- [ ] 4.2 Run the Kotlin and Swift tests in CI
- [ ] 4.3 Deploy, and link the endpoint from HelloAOLab/seed-bible#2144
