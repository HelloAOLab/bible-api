## Why

Seed Bible's word study ([HelloAOLab/seed-bible#2144](https://github.com/HelloAOLab/seed-bible/issues/2144)) needs to show every verse that uses a Strong's number, such as the 331 uses of `G3056` (λόγος). The `bsb-interlinear` dataset is published one chapter per file, so a client would have to download all 1,189 chapters (443,625 words) to answer that question. The index is cheap to build when the API files are generated, and it is static, so it caches well. The interlinear change left occurrence lists out of scope; this adds them.

## What Changes

- New endpoint `GET /api/d/{dataset}/strongs/{strongs}.json` for datasets that contain interlinear words, returning `{ dataset, strongs, count, occurrences, thisStrongsApiLink }`. Each occurrence is `{ book, chapter, verse, pos, gloss }`, in canonical order. For `bsb-interlinear`, this is about 13,900 files.
- The OpenAPI document, the `free-use-bible-api` client (`getDatasetStrongs()`), the Kotlin and Swift SDKs, the docs and `CHANGELOG.md` are updated.
- `loadDatasetsFromDirectory()` skips the `strongs` directory of a dataset, since it is derived from the chapters, like entity chapters are.

Not in this change: an occurrence count on lexicon entries (the lexicon is a separate dataset), a list of every Strong's number with its count, and the inflected form (`text`) of each occurrence. Each can be added later without breaking clients. Machine-translating the new docs sections (`pnpm translate:docs`) is left to the maintainers.

## Capabilities

### Modified Capabilities
- `interlinear-dataset`: adds the Strong's number concordance endpoint.

## Impact

- `packages/helloao-tools/generation/api.ts`: `ApiDatasetStrongs` and `ApiDatasetStrongsOccurrence` schemas, generation in `generateApiForDataset()`, files in `generateFilesForApi()`, and `datasetStrongsApiLink()`. Because the generator code changes, `sync` re-uploads every item.
- `packages/helloao-cli`: `openapi.ts`, `files.ts`.
- `packages/free-use-bible-api`, `free-use-bible-api-kotlin`, `free-use-bible-api-swift`: new method, regenerated types and test fixtures.
- Output size: 13,876 files totaling about 39 MB for `bsb-interlinear`. The largest is `G3588` (the Greek article, about 1.2 MB, 19,000+ occurrences).
