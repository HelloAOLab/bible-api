# Bible Search Worker

A proof of concept of full text search over the Free Use Bible API on a Cloudflare Worker, with no search server. It isn't deployed or published.

The index of each translation is built ahead of time and stored in R2. The Worker keeps the vocabulary in memory, and reads only the parts of the index that a query needs.

## Try it

From this directory:

```bash
pnpm build:index BSB arb_vdv cmn_cu1   # Downloads the translations and writes ../../build/search-index
pnpm upload:local                      # Copies the index to the local R2 bucket
pnpm dev
curl "http://localhost:8787/search/BSB?q=love+your+enemies"
```

To deploy it, create the bucket with `pnpm exec wrangler r2 bucket create bible-search-index`, then run `pnpm upload:remote` and `pnpm run deploy`. Use the Workers Paid plan: opening a large vocabulary or searching for a very common word can take longer than the 10 ms of CPU time that the free plan allows.

## API

`GET /search/{translation}?q={query}`

| Parameter | Description                                      |
| --------- | ------------------------------------------------ |
| `q`       | The search query. Up to 200 characters.          |
| `book`    | Only search this book (like `JHN`).              |
| `limit`   | The number of results, from 1 to 50. Default 20. |
| `offset`  | The number of results to skip.                   |

- Every word has to match, in any order. Verses that have the words together and in order rank first.
- `"love your"` matches a phrase, and `lov*` matches the start of words.
- Case, accents, Hebrew points, and Arabic vowels are ignored.
- Chinese, Japanese, Korean, Thai, Lao, Khmer, and Burmese are indexed as pairs of characters, so searches of any length work without a dictionary.

Each result has the verse `text` and `highlights`, the `[start, end]` ranges of the text that match, in UTF-16 code units.

## How it works

`src/format.ts` documents the files. For each translation:

| File           | BSB     | `arb_vdv` | `cmn_cu1` | Read                                                |
| -------------- | ------- | --------- | --------- | --------------------------------------------------- |
| `core.bin`     | 0.15 MB | 0.49 MB   | 1.07 MB   | Once per isolate, then kept in memory (up to 40 MB) |
| `postings.bin` | 2.04 MB | 1.45 MB   | 3.18 MB   | One range per distinct search term                  |
| `verses.bin`   | 1.44 MB | 1.72 MB   | 1.39 MB   | One range per chunk of 128 verses in the results    |

Builds are named by a hash of their content, and `manifest.json` points to the current one. A new build is used within a minute of its manifest being uploaded.

`src/tokenize.ts` is used by both the generator and the Worker. If it or the format changes, increment `FORMAT_VERSION` and rebuild every index.

## Not done yet

- Stemming (`love` doesn't find `loved`; use `lov*`), typo tolerance, and synonyms.
- Searching several translations at once.
- Building the indexes in `helloao sync`. Uploading starts Wrangler once per file, which is too slow for every translation.
- Deleting old builds from R2.
- Rate limiting.
- Testing on Cloudflare itself. Everything so far ran locally with `wrangler dev`. The Cache API does nothing on `workers.dev`, so results are only cached on a custom domain.
