# Bible Search Worker

A proof of concept of full text search over the Free Use Bible API on a Cloudflare Worker, with no search server. It isn't deployed or published.

It searches the verses of a translation, or all the commentaries in a language at once. The indexes are built ahead of time and stored in R2. The Worker keeps the vocabulary in memory, and reads only the parts of the index that a query needs.

## Try it

From this directory:

```bash
# Downloads the content and writes ../../build/search-index
pnpm build:index BSB arb_vdv cmn_cu1 --commentaries matthew-henry john-gill tyndale
pnpm upload:local   # Copies the indexes to the local R2 bucket
pnpm dev
curl "http://localhost:8787/search/BSB?q=love+your+enemies"
curl "http://localhost:8787/search/commentaries/eng?q=justification+by+faith"
```

The commentaries are combined into one index per language. Building it replaces the previous one, so list every commentary that it should have.

To deploy the Worker, create the bucket with `pnpm exec wrangler r2 bucket create bible-search-index`, then run `pnpm upload:remote` and `pnpm run deploy`. Use the Workers Paid plan: many searches take longer than the 10 ms of CPU time that the free plan allows.

## API

- `GET /search/{translation}?q={query}`
- `GET /search/commentaries/{language}?q={query}`

| Parameter    | Description                                          |
| ------------ | ---------------------------------------------------- |
| `q`          | The search query. Up to 200 characters.              |
| `book`       | Only search this book (like `JHN`).                  |
| `chapter`    | Only search this chapter of the book.                |
| `commentary` | Only search these commentaries, separated by commas. |
| `limit`      | The number of results, from 1 to 50. Default 20.     |
| `offset`     | The number of results to skip.                       |

- Every word has to match, in any order. Text that has the words together and in order ranks first.
- `"love your"` matches a phrase, and `lov*` matches the start of words.
- Case, accents, Hebrew points, and Arabic vowels are ignored.
- Chinese, Japanese, Korean, Thai, Lao, Khmer, and Burmese are indexed as pairs of characters, so searches of any length work without a dictionary.
- Words that are in more than half of a large index (like "the" in the commentaries) are left out, unless they are in a phrase. They are listed in `ignored`.

Each result has `text` and `highlights`, the `[start, end]` ranges of the text that match, in UTF-16 code units.

Commentary results have a `type`: `verse`, `chapter_introduction`, `book_introduction`, or `profile` (an article, like Tyndale's "Aaron"). Entries can be very long, so they are split into passages of up to 1,200 characters. All the words have to be in the same passage. Each entry is returned once, with a snippet of its best passage and an `apiLink` to the file that has the whole entry.

## How it works

`IndexBuilder` in `src/build.ts` indexes any kind of text. It takes entries, which are what a search returns, and each one has one or more documents, which are what is searched and ranked. `src/translations.ts` and `src/commentaries.ts` turn API files into entries, so other content only needs a file like those and a route in `src/worker.ts`.

`src/format.ts` documents the files:

| File            | BSB     | `cmn_cu1` | 3 commentaries | All 23 English commentaries | Read                                                |
| --------------- | ------- | --------- | -------------- | --------------------------- | --------------------------------------------------- |
| `core.bin`      | 0.25 MB | 1.21 MB   | 0.93 MB        | 3.13 MB                     | Once per isolate, then kept in memory (up to 40 MB) |
| `postings.bin`  | 2.04 MB | 3.18 MB   | 37.06 MB       | 124.73 MB                   | One range per distinct search term                  |
| `documents.bin` | 1.46 MB | 1.41 MB   | 32.54 MB       | 110.65 MB                   | One range per chunk of documents in the results     |

With all 23 English commentaries (405,000 passages), most searches took 10 to 130 ms of processing in Node on a development machine. The slowest were phrases of only very common words (`"of the"`, 500 ms). A query that would read more than 12 MB is rejected.

Builds are named by a hash of their content, and `manifest.json` points to the current one. A new build is used within a minute of its manifest being uploaded.

`src/tokenize.ts` is used by both the generator and the Worker. If it or the format changes, increment `FORMAT_VERSION` and rebuild every index.

## Not done yet

- Stemming (`justified` doesn't find `justification`; use `justif*`), typo tolerance, and synonyms.
- Searching several translations at once, or translations and commentaries together.
- People, places, the lexicon, and the interlinear words.
- Building the indexes in `helloao sync`. Uploading starts Wrangler once per file, which is too slow for every translation. A change to one commentary rebuilds the index of its whole language.
- Deleting old builds from R2.
- Rate limiting.
- Testing on Cloudflare itself. Everything so far ran locally. The Cache API does nothing on `workers.dev`, so results are only cached on a custom domain.
