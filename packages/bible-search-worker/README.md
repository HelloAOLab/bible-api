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
- A word finds its other forms: `justified` also finds `justification` and `justifieth`. Text with the form that was typed ranks higher. Words in quotes are exact, so use `"justified"` for only that word.
- That works in Arabic, Czech, Danish, Dutch, English, Finnish, French, German, Hungarian, Italian, Norwegian (Bokmål), Portuguese, Russian, Spanish, Swedish, and Turkish. Other languages match exact words.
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
| `core.bin`      | 0.29 MB | 1.21 MB   | 1.12 MB        | 3.58 MB                     | Once per isolate, then kept in memory (up to 40 MB) |
| `postings.bin`  | 2.95 MB | 3.18 MB   | 57.69 MB       | 204.99 MB                   | One or two ranges per distinct search term          |
| `documents.bin` | 1.46 MB | 1.41 MB   | 32.54 MB       | 110.65 MB                   | One range per chunk of documents in the results     |

With all 23 English commentaries (405,000 passages), most searches took 20 to 160 ms of processing in Node on a development machine. The slowest were phrases of only very common words (`"of the"`, 600 ms). A query that would read more than 12 MB is rejected.

Builds are named by a hash of their content, and `manifest.json` points to the current one. A new build is used within a minute of its manifest being uploaded.

`src/stem.ts` uses the [Snowball](https://snowballstem.org) stemmers, with additions for English `-ification` words and King James verbs (`believeth`), and exceptions for words that they confuse (like "holy" and "whole" in Danish, Norwegian, and Swedish). Words are stemmed after their accents are removed, so typing without accents finds the same results. The index has the exact words, and also combined postings for each stem, so finding a word is one read. Ranking the typed form higher takes one more, unless it is nearly the only form.

`src/tokenize.ts` and `src/stem.ts` are used by both the generator and the Worker. If they or the format change, increment `FORMAT_VERSION` and rebuild every index.

## Not done yet

- Stemming for other languages, typo tolerance, and synonyms. Stemming also has mistakes: `prophet` doesn't find `prophecy`, and `propitiation` also finds `propitious`. The other languages should be reviewed by people who read them.
- Searching several translations at once, or translations and commentaries together.
- People, places, the lexicon, and the interlinear words.
- Building the indexes in `helloao sync`. Uploading starts Wrangler once per file, which is too slow for every translation. A change to one commentary rebuilds the index of its whole language.
- Deleting old builds from R2.
- Rate limiting.
- Testing on Cloudflare itself. Everything so far ran locally. The Cache API does nothing on `workers.dev`, so results are only cached on a custom domain.
