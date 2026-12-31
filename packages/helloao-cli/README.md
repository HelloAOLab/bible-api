## Hello AO CLI

A Command Line Interface (CLI) that makes it easy to generate and manage your own [Free Use Bible API](https://bible.helloao.org/).

Additionally, it includes many functions and utilities that can make working with commonly formatted Bible data much easier.

### Features

-   Supports [USFM](https://ubsicap.github.io/usfm/), [USX](https://ubsicap.github.io/usx/), and Codex (A JSON format).
-   Download over 1000 Bible translations from [fetch.bible](https://fetch.bible/).
-   Import Bible translations into a SQLite database.
-   Upload to S3, a zip file, or a local directory.

### Usage

```
Usage: helloao [options] [command]

A CLI for managing a Free Use Bible API.

Options:
  -V, --version                                          output the version number
  -h, --help                                             display help for command

Commands:
  init [options] [path]                                  Initialize a new Bible API DB.
  generate-translation-metadata                          Generates a metadata file for a translation.
  convert-osis-to-usfm [options] <file> <dir>            Converts an OSIS XML file into per-book USFM files.
  import-translation [options] <dir> [dirs...]           Imports a translation from the given directory into the database.
  import-translations [options] <dir>                    Imports all translations from the given directory into the database.
  import-commentary [options] <dir> [dirs...]            Imports a commentary from the given directory into the database.
  import-commentaries [options] <dir>                    Imports all commentaries from the given directory into the database.
  import-bible-metadata <dir>                            Imports the Theographic bible metadata (people, places, events, and people groups) from the given directory into the database.
                                                         The directory should contain the JSON files downloaded by the fetch-bible-metadata command.
  import-interlinear <dir>                               Imports the Berean interlinear words and the STEPBible lexicons from the given directory into the database.
                                                         The directory should contain the files downloaded by the fetch-interlinear command.
  import-history-globe <dir>                             Imports the History Globe places from the given directory into the database.
                                                         The directory should contain the files downloaded by the fetch-history-globe command.
  import-verse-of-the-day                                Imports the verse of the day dataset into the database.
                                                         The dataset is built into @helloao/tools, so it does not need to be fetched first.
  review-verse-of-the-day [options] [dir]                Prints the verses of the verse of the day dataset with their categories and their text, so that the list can be reviewed.
                                                         The text comes from the USFM files in the given directory, which defaults to ./bible/bsb (the Berean Standard Bible).
  upload-test-translation [options] <input>              Uploads a translation to the HelloAO Free Bible API test S3 bucket.
                                                         Requires access to the HelloAO Free Bible API test S3 bucket.
                                                         For inquiries, please contact hello@helloao.org.
  upload-test-translations [options] <input>             Uploads all the translations in the given input directory to the HelloAO Free Bible API test S3 bucket.
                                                         Requires access to the HelloAO Free Bible API test S3 bucket.
                                                         For inquiries, please contact hello@helloao.org.
  generate-translation-files [options] <input> <dir>     Generates API files from the given input translation.
  generate-translations-files [options] <input> <dir>    Generates API files from the given input translations.
  upload-api-files [options] <dest>                      Uploads API files to the specified destination. For S3, use the format s3://bucket-name/path/to/folder.
  sync [options] [config]                                Imports the new, changed, and deleted sources from the given sync config into the database, and uploads the changed translations, commentaries, and datasets to the destinations in the config.
  source-translations [options] <dir> [translations...]  Finds translation sources from ebible.org and downloads it.
  source-fetch-bible-translations [options] <dir> [translations...]
                                                         Finds translation sources from fetch.bible and downloads them.
                                                         Translations that are already provided by eBible are skipped.
  source-all-translations [options] [dir] [translations...]
                                                         Finds translation sources from eBible and fetch.bible, and downloads them (along with the pinned OSIS translations and the Berean Standard Bible from bereanbible.com) into the given directory so that they can be imported with import-translations.
                                                         Translations available from eBible are downloaded from eBible, and the rest are downloaded from fetch.bible. Only new and changed translations are downloaded.
                                                         With --config (or when <dir> is omitted, ./source.config.json), the database, the sources, and the directories they are downloaded to are read from the config, and every argument is a translation ID. See the README for its format.
  scan-open-bible [options] <dir>                        Scans https://open.bible/bibles for translations that are not in the API, or that have more books than the API has.
                                                         The scan is kept in <dir>: every scan compares the listing with the last one, appends what was added, changed, and removed to open-bible-history.jsonl, and writes open-bible-report.md.
  list-fetch-bible-translations [search]                 List available fetch.bible translations. Optionally filter by search term.
  list-ebible-translations [search]                      List available eBible translations. Optionally filter by search term.
  refresh-ebible-licenses [options] [translations...]    Detects the licenses of the eBible translations that are already in the database and stores them.
                                                         Optionally limited to the given translation IDs.
  fetch-audio [options] <dir> [translations...]          Fetches the specified audio translations and places them in the given directory.
                                                         Translations should be in the format "translationId/audioId". e.g. "BSB/gilbert"
  fetch-bible-metadata <dir>                             Fetches the Theographic bible metadata and places it in the given directory.
  fetch-interlinear <dir>                                Fetches the Berean interlinear table and the STEPBible lexicons (with their license) and places them in the given directory.
  fetch-osis-translations <dir>                          Fetches the pinned OSIS translations (the Japanese Kougo-yaku and Bungo-yaku), checks their hashes, converts them to USX and places them in the given directory.
  fetch-bsb [options] <dir>                              Fetches the Berean Standard Bible USFM files from bereanbible.com, converts them to USX3 (like source-translations --convert-to-usx3) and places them in <dir>/BSB.
                                                         The translation is only replaced when the download or metadata has changed.
  fetch-wordproject-translations [options] <dir> [translations...]
                                                         Downloads Bible texts from wordproject.org, converts them to USX and places them in the given directory, ready for import-translations.
  list-wordproject-translations                          Lists the Bible texts on wordproject.org that fetch-wordproject-translations can download.
  fetch-ibt-translations [options] <dir> [translations...]
                                                         Downloads Bible texts from the Institute for Bible Translation (ibtrussia.org) as EPUBs, converts them to USX and places them in the given directory, ready for import-translations.
  list-ibt-translations [search]                         Lists the Bible texts on ibtrussia.org that fetch-ibt-translations can download. Optionally filter by search term.
  convert-osis-epub [options] <file> <dir>               Converts an EPUB Bible that was made with osis-converters (like the ones from ibtrussia.org) to USX and places it in <dir>/<id>, ready for import-translations.
  fetch-history-globe <dir>                              Fetches the History Globe places and their verse references and places them in the given directory.
  fetch-sword-commentaries [options] <dir> [modules...]  Fetches the commentaries from the CrossWire SWORD module repository, with a metadata.json for each.
  fetch-tyndale-open-resources <dir>                     Fetches the Tyndale Open Bible Resources and places it in the given directory.
  help [command]                                         display help for command
```

> **Berean Standard Bible.** eBible's copy of the BSB is often out of date, so `fetch-bsb <dir>` (`npm run fetch:bible:bsb`) downloads it straight from [bereanbible.com](https://bereanbible.com/bsb_usfm.zip) instead. The USFM files are converted to USX3 with [BibleMultiConverter](https://github.com/schierlm/BibleMultiConverter), the same way `source-translations --convert-to-usx3` converts eBible translations (use `--no-convert-to-usx3` to keep the USFM files), and written to `<dir>/BSB` with a `metadata.json` (from `meta/BSB.json`). A `bsb.txt` file records the SHA-256 hash of the download, so later runs only replace the translation when the zip or metadata changes (or with `--overwrite`). To avoid importing the BSB twice, exclude `BSB` from the eBible source (e.g. `"exclude": ["BSB"]` in a sync config).

> **Wordproject translations.** `fetch-wordproject-translations <dir> [translations...]` downloads the Bible texts published on [wordproject.org](https://www.wordproject.org/bibles/index.htm) and writes each one to `<dir>/<id>/` as one USX 3.0 file per book plus a `metadata.json`, so the directory can be imported with `import-translations <dir>` (or `npm run fetch:bible:wordproject` followed by `npm run import:bible:wordproject`). Run `list-wordproject-translations` to see the catalog: 87 texts in 80 languages, with the IDs they get in the API (e.g. `hau_wp`, `eng_wpdrc`, `amh_amh`). Translations can be given by ID or by their wordproject.org folder (e.g. `am` or `new/hau`). With no translations, the 14 texts that the API doesn't already have and that may be published are downloaded: 13 public domain texts, and the complete Amharic Bible, which may only be used non-commercially and gets a license and notice that say so. The Amharic Bible uses the ID `amh_amh` and replaces the New Testament only copy from eBible: `source-translations` and `source-all-translations` no longer download eBible's copy, and `import-translations` skips any `amh_amh` directory that doesn't have the `wordproject.txt` file that `fetch-wordproject-translations` writes, so the two copies are never mixed. In a `sync` config, exclude it from the eBible source instead (`"exclude": ["amh_amh"]`), as `sync.config.example.json` does; otherwise `sync` keeps whichever copy it imported first and reports an error for the other. `--all` downloads every text in the catalog instead. Wordproject doesn't state the license of its texts, and most of them turned out to be copyrighted; [wordproject-licenses.md](./wordproject-licenses.md) has the research behind each one, and `list-wordproject-translations` shows the default texts, the license status of each text, and the API translation that already has the same text (`duplicate`). The duplicates were found by comparing seven sample chapters of every Wordproject text with every API translation in the same language, and the books each one has. Each Bible is downloaded as one zip file from [Wordproject's download page](https://www.wordproject.org/download/bibles/index.htm) (`https://www.wordpocket.org/bibles/download_zip/<folder>_new.zip`), which holds the same chapter pages as the website. Some zips are older than the website and are missing the text of some verses, so any chapter in the zip with empty verses is also downloaded from the website, and the more complete copy is used. Bibles without a zip (the ones under `new/`, Khmer, Armenian, Igbo, Pashto, Turkmen, Estonian, and the Khomenko Ukrainian Bible) are downloaded page by page from the website (`--concurrency <n>` pages at a time, 4 by default); use `--no-zip` to download every Bible that way. Verses that still have no text are listed in the output. Chapter titles (like Psalm titles) become `d` (Hebrew subtitle) paragraphs, the words of Jesus are marked with `<char style="wj">`, and Catholic Bibles include their deuterocanonical books. Books are saved to `<dir>.partial/<id>/` as they finish, so a failed or interrupted download continues where it stopped when the command is run again, and the translation only moves into `<dir>` once every book is done. Translations that are already in `<dir>` are skipped (use `--overwrite` to download them again). **Licenses:** Only the public domain texts get a public domain `license` in their `metadata.json`, and the Amharic Bible gets its non-commercial license. Check the license of any other text before publishing it.

> **IBT translations.** `fetch-ibt-translations <dir> [translations...]` downloads the Bibles and New Testaments that the [Institute for Bible Translation](https://ibtrussia.org/languages) publishes as ebooks, and writes each one to `<dir>/<id>/` as one USX 3.0 file per book plus a `metadata.json`, so the directory can be imported with `import-translations <dir>` (or `npm run fetch:bible:ibt` followed by `npm run import:bible:ibt`). Run `list-ibt-translations` to see the catalog: 21 texts in 15 languages, with the IDs they get in the API (e.g. `uzn_ibtc` for the Uzbek Bible in Cyrillic and `uzn_ibtl` for the same text in Latin script). Translations can be given by ID or by their ebook page on ibtrussia.org (e.g. `uzbek/the-entire-bible/ebook/cyrillic`). With no translations, the 11 texts whose EPUB states the CC BY-NC-ND 4.0 license are downloaded; `--all` downloads every text in the catalog. Each text is downloaded as the EPUB linked from its ebook page (the EPUB's own URL changes when IBT publishes a new build) and converted by `convertOsisEpub()` in [`osis-epub.ts`](./osis-epub.ts). The EPUB is the best of IBT's formats to import: IBT makes its ebooks from OSIS with [osis-converters](https://github.com/JohnAustinDev/osis-converters), and the EPUBs keep the OSIS reference of every verse (`<span id="Gen.1.1">`) and link each footnote and cross reference to its text, while the FB2 only marks verses with superscript numbers and the PDF and AZW3 would have to be taken apart first. Only the Bible text is kept (no introductions, glossary, maps, or tables of contents); tables that hold verses, like the census lists in Numbers, become one `mi` paragraph per row with the cells separated by " — ". Section headings become `s1`/`s2` paragraphs, poetry lines `q1`, Psalm titles (which these texts number as verse 1) `d`, footnotes `f` notes and cross references `x` notes, and verses that a translation combines (like Genesis 1:17-18) become verse ranges, so the API has the text under the first verse of the range. The texts keep their own versification, which for most of them numbers the Psalms like the Russian Synodal Bible. **Updates:** each translation's directory has an `ibt.txt` file that records the EPUB's URL, its SHA-256 hash, its `ETag` and `Last-Modified` headers, and a hash of the files made from it, plus a copy of the EPUB (`source.epub`, which `import-translations` ignores). Every run reads each ebook page to find the current EPUB, then asks ibtrussia.org whether the EPUB changed (`If-None-Match` and `If-Modified-Since`); the EPUB is only downloaded when it did (or when IBT links a different one), and otherwise the kept copy is converted again. A translation is only written again when its EPUB, its metadata, or the converted files changed (for example, after a fix to the converter); `--overwrite` downloads every EPUB and writes every translation again. `source-all-translations` downloads these translations too (see **Sourcing translations** below), so they don't need to be fetched separately. `convert-osis-epub <file> <dir> --id <id> --language <code>` converts an EPUB that is already downloaded, including osis-converters EPUBs from other publishers. **Licenses:** IBT's [terms of use](https://ibtrussia.org/rules) license its electronic texts under [CC BY-NC-ND 4.0](https://creativecommons.org/licenses/by-nc-nd/4.0/) unless otherwise noted, and require the attribution "© Institute for Bible Translation, Russia/CIS. License CC BY-NC-ND 4.0", which every `metadata.json` uses as its license notice. The Kazakh Bible (`kaz_ibtc`) is copyrighted by its publisher, Zhana Omir, so it gets no license and must not be published without permission.

> **eBible licenses.** `source-translations` detects the license of each eBible translation (from the Creative Commons link on its ebible.org details page, falling back to a "public domain" copyright notice) and stores it in `metadata.json`. To add licenses to a database that was imported before license detection existed, run `helloao refresh-ebible-licenses --db <path> --dir <sourced translations dir>`. It updates the `license` column of each eBible translation in place, and `--dir` also writes the licenses into the matching `metadata.json` files so that a later re-import doesn't clear them. Translations whose license can't be detected are left unchanged.

> **Sourcing translations.** `source-all-translations <dir>` is the one command for keeping a directory of translations up to date. It reconciles the translation lists from [eBible](https://ebible.org) and [fetch.bible](https://fetch.bible) so that each translation is downloaded from only one source: translations that eBible has are downloaded from eBible (like `source-translations`), and translations that only fetch.bible has (or that eBible lists but has no USFM download for) are downloaded from the [fetch.bible collection](https://github.com/gracious-tech/fetch_collection). When both have a translation (fetch.bible records its eBible ID, or they have the same translation ID), the copy with the most books is used, and eBible's when they have the same number. A fetch.bible copy that is used instead of eBible's keeps eBible's translation ID, so the translation keeps its ID in the API, and the copy that isn't used is removed from the source directories (and its download record cleared), so only one copy is imported; when the choice changes on a later run, the other copy replaces it. The choice is made from eBible's catalog, which only says how many Old Testament, New Testament, and deuterocanonical books each translation has, and fetch.bible's manifest, which lists its books. Downloads are tracked in the database (`--db`), so later runs only download new and changed translations. Changes are detected from the git history of the fetch.bible collection: each run looks up the collection's latest commit with the GitHub API (3 requests) and compares the git tree SHA of each translation's directory with the one that was downloaded, and files are downloaded from that exact commit. Set `GITHUB_TOKEN` to raise the GitHub API rate limit; if the API is unavailable, changes are detected from each translation's `meta.json` instead. Use `--collection-repo` and `--collection-ref` to download from a fork or another branch. USFM files are converted to USX3 with [BibleMultiConverter](https://github.com/schierlm/BibleMultiConverter) (use `--no-convert-to-usx3` to keep the USFM files). Up to 10 conversions run at once; each one is a separate Java process, so lower this with `--conversion-concurrency <n>` to reduce memory usage. To limit the memory of each Java process, use `--java-max-memory <size>` (passed to Java as `-Xmx`, e.g. `512m` or `2g`). Both options also work with `source-translations` and `source-fetch-bible-translations`, and `--java-max-memory` works with `fetch-bsb`. Every translation gets a `metadata.json` (including its license), so the directory can be imported straight away with `import-translations <dir>`. To keep the fetch.bible translations in their own directory, add `--fetch-bible-dir <fetch dir>`; `<dir>` then only holds the eBible translations, and both are imported with `import-translations <dir> <fetch dir>`. When a translation that was downloaded from fetch.bible later becomes available from eBible, its copy in the fetch.bible directory is removed so that it isn't imported twice. Translations listed in `<dir>/ignorelist.txt` (or the fetch.bible directory's `ignorelist.txt`) (by eBible ID, fetch.bible ID, or translation ID) are never downloaded. To only download from fetch.bible, use `source-fetch-bible-translations <dir>`, which skips translations that the database (or `--ebible-dir`) shows were already downloaded from eBible. Translations that came from fetch.bible have a `fetch-bible.txt` file in their directory. The pinned OSIS translations (the ones `fetch-osis-translations` downloads, such as `jpn_kou`) are fetched as well, after their SHA-256 hashes are checked, and are never downloaded from eBible or fetch.bible. They have an `osis.txt` file in their directory that records their source, so they are only downloaded again when their source or metadata changes (or with `--overwrite`). Put them in their own directory with `--osis-dir <osis dir>`, or skip them with `--no-osis`. The Berean Standard Bible is downloaded from bereanbible.com (like `fetch-bsb`) instead of eBible, and is only replaced when the download changes. Put it in its own directory with `--bsb-dir <bsb dir>`, or use `--no-bsb` to source it from eBible like the other translations. The translations of the Institute for Bible Translation are downloaded from ibtrussia.org (like `fetch-ibt-translations`, see above): the 11 that state the CC BY-NC-ND 4.0 license, or every one with `--all-ibt`, and when translations are given, the requested ones whether or not they are included by default. They are never downloaded from eBible or fetch.bible under the same ID, and are only written again when they change. Put them in their own directory with `--ibt-dir <ibt dir>`, or skip them with `--no-ibt`. **Source report:** every run writes `source-report.md` (in the current directory, or next to the source config; change it with `--report <path>` or `report` in the config). It lists the translations that are downloaded from fetch.bible because it has more books, and flags each translation whose copy that is used is missing books that the other copy has (e.g. fetch.bible's copy has 20 books and eBible's has 10, but only eBible's has Revelation). When the books of both copies are known (eBible's copy is known once it has been downloaded), the missing books are listed; otherwise the number of books in each part of the Bible is compared, which shows that at least some books are missing, or that books may be missing (marked as possibly missing). It also lists translation IDs that are in more than one source directory, which `sync` can only import once, and (with the open.bible scan) the translations that open.bible has a fuller copy of. The summary at the end of the output lists the translations that are missing books. The report doesn't change what is downloaded: to publish a combined copy, use an `api` source in the sync config. With `--open-bible-dir <dir>`, the command also scans open.bible (see below) when it downloads every translation; the scan only reports, so a failed scan doesn't stop the run. The database and the sources can also be read from a config file instead; see [Sourcing translations from a config](#sourcing-translations-from-a-config).

> **Scanning open.bible.** `scan-open-bible <dir>` finds the translations on [open.bible](https://open.bible/bibles) that aren't in the API, or that have more books than the API has. It reads every page of the listing (`/bibles`, `/bibles?page=1`, and so on), takes each translation's language, name, scope label (e.g. `NEW TESTAMENT`), license, and download links from the data Next.js embeds in the page, and compares them with the API's `available_translations.json` (`--api-url`). A translation matches an API translation when the languages match (by English name, so `Greek, Ancient` matches `Ancient Greek`) and its name or description matches the API translation's name, English name, or short name, ignoring generic words like `NT`, `Bible`, and `Portion`. Each translation gets a status: `new` (no API translation in the language), `new-in-language` (the API has the language but no translation with a matching name, so check by hand), `expanded` (open.bible has books the API translation doesn't), `possibly-expanded` (open.bible's scope label suggests more books than the API has, but the files weren't checked), `covered`, or `not-text` (audio or video only). The scope labels aren't reliable (some `BIBLE` translations only have a few books), so the USFM (or USX) file of every translation that may be new or expanded is downloaded into `<dir>/downloads/` and its books are counted from its `\id` lines (or `<book code>` elements). The books of an `expanded` translation are compared with the API translation's `books.json`. Files are only downloaded again when open.bible links a different file; use `--no-download` to only use the scope labels. **Tracking changes:** `<dir>/open-bible-scan.json` keeps every translation with the dates it was first seen, last changed, and removed, so each scan finds what was added, changed, and removed since the last one, and which translations newly became new or expanded. Each scan appends these changes as one line of `<dir>/open-bible-history.jsonl` and writes `<dir>/open-bible-report.md`, which lists the new and expanded translations. Keep `<dir>` (or commit it) to keep the history. Nothing is imported: assign an ID and check the license before adding a translation to the API. **Cloudflare:** open.bible is behind Cloudflare, which may block the command. If it does, save the listing pages from a browser into a directory and pass it with `--pages <dir>` (`--open-bible-pages` for `source-all-translations`, or `pages` in a source config).

> **SWORD commentaries.** `import-commentary`, `import-commentaries`, and `sync` can import commentaries from [SWORD](https://crosswire.org/sword/) modules, like the ones from the [CrossWire module repository](https://crosswire.org/sword/modules/ModDisp.jsp?modType=Commentaries). Put the module's `.zip` file in the commentary's directory, or extract it there (so that the directory contains `mods.d/` and `modules/`). The commentary's metadata comes from the module's `.conf` file: its ID is the module name in lowercase (e.g. `clarke`), and its name is the module's `Description`. To change any of these, add a `metadata.json` with just the values to override (e.g. `{ "id": "adam-clarke" }`). The `zCom`, `zCom4`, `RawCom`, and `RawCom4` drivers are supported, with the KJV versification and OSIS, ThML, GBF, or plain text markup. Entries are converted to plain text, with one line per paragraph; notes are left out. Book and chapter headings become the book and chapter introductions, and a comment that covers several verses (a linked entry) is only listed under its first verse. Some commentaries (like Adam Clarke's) start each comment with a "Verse N" heading: the heading is removed, and any text before the "Verse 1" heading becomes the chapter introduction.

> **Fetching the CrossWire commentaries.** `fetch-sword-commentaries <dir> [modules...]` (or `npm run fetch:sword:commentaries`) downloads the commentaries listed on the [CrossWire commentaries page](https://www.crosswire.org/sword/modules/ModDisp.jsp?modType=Commentaries) into `<dir>`, so that it can be imported with `import-commentaries <dir>`. Each commentary gets its own directory, named after its ID (the lowercase module name): `<dir>/clarke/Clarke.zip`, `<dir>/clarke/metadata.json`, and `<dir>/clarke/crosswire.json`. The module list comes from the page, and the module configs come from CrossWire's `mods.d.tar.gz`, so the command picks up new modules by itself.
>
> -   **Metadata.** `metadata.json` holds the full metadata of the commentary: its name (the module's `Description`), English name, ISO 639-3 language, text direction, website, license URL, license notice, and structured `license` terms. The license comes from the module's `DistributionLicense`: public domain and CC0 modules have no notice, Creative Commons modules link to their license and get an attribution notice, and copyrighted modules get their copyright and distribution terms as the notice. `CROSSWIRE_COMMENTARY_OVERRIDES` in `crosswire.ts` adds English names for the commentaries that aren't in English and licenses for the modules whose config leaves it out (Family and Geneva are public domain).
> -   **Which commentaries are fetched.** By default only commentaries that are public domain or openly licensed (allowing commercial use and derivatives, like CC BY or CC BY-SA), and that can be imported, are fetched. Add `--all-licenses` to also fetch copyrighted, non-commercial, and unlicensed commentaries, and `--include-unsupported` to also fetch the ones that can't be imported yet (modules that use a versification other than KJV, and non-commentary modules like `Personal`). Don't import a directory that contains unsupported modules, since the import fails on them. Name modules (e.g. `Clarke TSK`) to only fetch those, and use `--dry-run` to see what would be downloaded and why each commentary is skipped.
> -   **Updates.** `crosswire.json` records the module version, URL, and SHA-256 of the downloaded ZIP, so later runs only download modules whose version changed (or every module with `--overwrite`). `metadata.json` is only rewritten when its content changes, so `sync` doesn't reprocess unchanged commentaries.

> **Audio timings.** The `import-audio-timings <file>` command loads per-verse start times for a chapter's audio into the database, from a JSON array of `{ translationId, bookId, chapterNumber, reader, verses }` records. To generate that file from the audio itself, see [`tools/audio-timings`](../../tools/audio-timings/README.md), which transcribes a chapter with whisperX and aligns the result against the chapter's known verse text.

> **Importing a folder of audio timings.** `import-audio-timings-folder <dir> --translation <id> --reader <reader>` loads one narrator's timings from a folder with one `<book>.biblejson` file per book (named by lowercase USFM ID, e.g. `1ch.biblejson`), the format used by the [SDA church app](https://github.com/New-York-Chinese-Seventh-day-Adventist/sda-church-app/tree/main/assets/bible/audio-timings). Each file is `{ "chapters": [null, chapter 1, chapter 2, ...] }`, and each chapter is a list of verse start times in seconds indexed by verse number (index 0 is verse 1), with `null` for a verse that has no time, or `null` for a chapter with no times. The times are converted to one time per verse in the order of the translation's verses in the database. A chapter is skipped (and listed in the output) when its times don't line up with the translation: a verse in the translation has no time, there is a time for a verse the translation doesn't have, or the times go backwards. Use `--books GEN EXO` to import only some books, and `--dry-run` to check the timings without changing the database. For example:
>
> ```bash
> helloao --db ./bible-api.db import-audio-timings-folder ./sda-church-app/assets/bible/audio-timings/rv1909 --translation spa_r09 --reader rv1909
> ```

### Importing author texts

Author texts are sermons, talks, essays, and other texts that aren't aligned to the Bible's books and chapters (see the [Texts reference](https://bible.helloao.org/docs/reference/texts/)). `import-texts <dir>` imports them from a directory with one folder per author and one folder per text:

```
texts/
    gracechurch/
        author.json
        easter-2024/
            text.json
            1.txt                     the text of part 1
            1.original.timings.json   word timings for the "original" audio of part 1
            2.txt
    traducciones/
        author.json
        pascua-2024/
            text.json
            1.txt
            2.txt
```

Author and text IDs are the folder names, and must match `^[a-z0-9][a-z0-9_-]*$`. `author.json` is `{ "name", "website"?, "description"?, "imageUrl"? }`. `text.json` describes the text:

```json
{
    "title": "Easter Sunday",
    "description": "An Easter sermon.",
    "language": "eng",
    "additionalLanguages": ["spa"],
    "licenseUrl": "https://example.com/license",
    "date": "2024-03-31T10:30:00-05:00",
    "location": { "name": "Grace Community Church", "locality": "Dallas", "region": "TX", "country": "US" },
    "authors": [
        { "id": "jsmith", "role": "speaker" },
        { "id": "jdoe", "role": "interpreter" }
    ],
    "parts": {
        "2": { "title": "Questions", "authors": [{ "id": "jsmith" }] }
    },
    "audio": {
        "original": { "type": "free-use-bible-api", "isTranscriptSource": true, "durations": { "1": 1834.2 } }
    }
}
```

-   **Required:** `title`, `language` (ISO 639-3), and `licenseUrl`. Also optional: `textDirection` (defaults from the language), `licenseNotes`, `licenseNotice`, and `license`.
-   **`date`** is ISO 8601: `"2024"`, `"2024-03"`, `"2024-03-31"`, or a date and time with a UTC offset. **`location`** needs a `name`; `country` is an ISO 3166-1 alpha-2 code, and `latitude` and `longitude` are optional.
-   **`authors`** credits authors by ID. Every credited author needs a folder with an `author.json`, even if it owns no texts. Defaults to the owning author.
-   **`parts`** overrides the `title`, `date`, `location`, or `authors` of single parts.
-   **`translationOf`** (`{ "authorId", "id" }`) makes the text a translation of another text in the same directory. It must have a different primary language, the same number of parts, and the original can't itself be a translation.
-   **`audio`** maps an audio ID to where its files are. `{ "type": "free-use-bible-api" }` is audio that the API hosts at `https://audio.bible.helloao.org/api/t/{author}/{text}/{n}/audio/{audio}.mp3`, for every part that has text unless `parts` lists them (e.g. `[1, 2]`). `{ "type": "url", "urls": { "1": "https://..." } }` is audio hosted elsewhere. Both can have `language`, `isTranscriptSource` (at most one per part), and `durations` (seconds, by part number).

A part exists if it has a `.txt` file or audio, and parts must be numbered from 1 with no gaps. In `.txt` files, blank lines separate paragraphs and single newlines are line breaks; the text is normalized to Unicode NFC.

Word timings (`{n}.{audio}.timings.json`) can be the output of an aligner such as WhisperX, `{ "words": [{ "text": "Grace", "start": 0.12, "end": 0.48 }, ...] }`, with times in seconds. Each word is matched to its next occurrence in the part's text, ignoring case and punctuation at either end. Words the aligner skipped are left untimed, and the command reports how many there are. A word that can't be found fails the import. Timings can also give each word's position directly, in the same shape as the API (`{ block, item, start, end, startTime, endTime }`).

The command checks every file first and reports every problem at once, without changing the database. Each author in the directory replaces the stored author with the same ID; use `--dry-run` to only check. In a `sync` config, use a `{ "type": "texts", "path": "./sources/texts" }` source instead, which also removes authors whose folders are deleted.

```
helloao --db ./bible-api.db import-texts ./sources/texts [--dry-run]
```

### Keeping an API up to date with `sync`

The `sync` command runs the whole pipeline (import into the database, generate, and upload) incrementally, from a JSON config that lists exactly which sources make up the API:

```json
{
    "db": "./free-use-bible-api.db",
    "exclude": ["eng_kjv*"],
    "sources": [
        { "type": "translations", "path": "./sources/ebible" },
        { "type": "translation", "path": "./bible/bsb" },
        { "type": "commentaries", "path": "./sources/comment" },
        { "type": "theographic", "path": "./sources/metadata" },
        { "type": "interlinear", "path": "./sources/interlinear" },
        { "type": "history-globe", "path": "./sources/history-globe" },
        { "type": "texts", "path": "./sources/texts" },
        { "type": "verse-of-the-day" },
        { "type": "api", "path": "./sources/other-api" }
    ],
    "destinations": [
        { "url": "s3://my-bucket", "profile": "my-aws-profile" },
        { "url": "./api.zip" },
        {
            "type": "typesense",
            "url": "https://search.example.com",
            "translations": ["BSB", "eng_*"]
        }
    ]
}
```

```
helloao sync ./sync.config.json [--dry-run] [--skip-import] [--skip-upload] [--destination <urls...>]
                                [--reprocess-all] [--reupload-all] [--ignore-processor-changes] [--verbose]
```

Paths in the config are relative to the config file, and `--db` overrides `db`. See `sync.config.example.json` in the repository for a starting point.

-   **Sources.** `translations` and `commentaries` are directories where every subdirectory is a translation or commentary. `translation` and `commentary` are a single one. `theographic`, `interlinear`, and `history-globe` are the directories written by `fetch-bible-metadata`, `fetch-interlinear`, and `fetch-history-globe`. `verse-of-the-day` is the verse of the day dataset, which is built into `@helloao/tools`, so it has no `path`; it is reimported whenever the list of verses changes. `texts` is a directory of author texts (see [Importing author texts](#importing-author-texts)); every author in it is an item, and an author is reuploaded when anything in its files changes, including the texts of other authors that credit it or translate its texts. Credited authors and translated texts must be in the same `texts` source. `api` is a directory of already generated API files (the directory that contains the `api` folder, like the output of `generate-translation-files`, `upload-api-files`, or another sync's local destination); every translation, commentary, and dataset in it is imported (author texts aren't), the same way `import-api` does, and it is reimported as a whole when any of its files change. Items from `api` sources take precedence over the same items from the other types of sources, so `api` sources can hold fixed copies of translations: the fixed copy replaces the original as a whole, and the original is not even processed (so a source that fails to import can be fixed this way). When the fix is removed from the `api` source (or excluded from it), the original is reimported. If the `api` source fails to import, the original is kept. Two `api` sources can't provide the same item. A configured directory that is missing is an error, so an unmounted drive can't be mistaken for every source being deleted.
-   **Include and exclude.** `include` and `exclude` lists can be set for the whole config and for each source. They match translation, commentary, and dataset IDs (and the names of translation and commentary directories), case-insensitively, with `*` and `?` wildcards. Excluded sources are never parsed or imported.
-   **Change detection.** Each source is fingerprinted by the names, sizes, and modification times of its files, so untouched sources are skipped without being read. When the fingerprint changes, the file contents are hashed, and the source is only reprocessed if they changed. This includes `metadata.json`, so metadata and license changes are picked up.
-   **Deletions.** When a source is deleted or becomes excluded, its translations, commentaries, or datasets are removed from the database and their files are deleted from every destination. When a source changes, it is replaced as a whole, so books and chapters that were removed from it are deleted too. Audio timings that were loaded with `import-audio-timings` are kept.
-   **Processor changes.** Sources are reprocessed when the code that processes them changes. The build hashes the minified code of the parsers and dataset generators (so comments and formatting don't count), and each source records the version it was imported with. Translations and commentaries, the Theographic dataset, the interlinear datasets, the History Globe dataset, and the verse of the day are versioned separately. Loading API files isn't part of `@helloao/tools`, so `api` sources are versioned by `API_LOADER_VERSION` in `processor.ts`, which should be incremented by hand when that code changes. If you know that a change doesn't affect the output, `--ignore-processor-changes` skips the reprocessing. Changes to the import code in this package are tracked by `IMPORT_VERSION` in `processor.ts`, which should be incremented by hand.
-   **Uploads.** For each destination, the sync records what was uploaded for every item. Only items whose content (`sha256`) changed, or that were never uploaded, are generated and uploaded. When the API generator code or the destination's options change, every item is re-uploaded (S3 still skips files whose checksum matches). `available_translations.json` and the other merged files are rebuilt from the recorded parts of every item, so they always list exactly the synced items. Files for removed items, and files that an item no longer has, are deleted from S3 and local directories only after the merged files stop linking to them. Zip files are rewritten from scratch whenever anything changes.
-   **Typesense.** A destination with `"type": "typesense"` uploads the verses of the synced translations to the Typesense node at `url` (add more nodes of the same cluster with `nodes`), the same way `upload-typesense-verses` does: each language gets a `bibleVerses.{language}` collection. `translations` lists the translation IDs to upload (with the same `*` and `?` wildcards as `include`); without it, every translation in the sync is uploaded. Commentaries and datasets are never uploaded to Typesense. The API key is read from the `TYPESENSE_API_KEY` environment variable, or from `apiKey` (prefer the environment variable, so the key stays out of the config). Like other destinations, only translations that changed are uploaded: a changed translation has its old verses deleted and is uploaded again, and the verses of translations that are removed from the sync or from `translations` are deleted. Translations whose language has no ISO 639-1 code are skipped, because Typesense needs one to stem the verse text. `--destination` matches the destination's `url`. When the upload code changes, increment `TYPESENSE_UPLOAD_VERSION` in `sync-typesense.ts` so every translation is re-uploaded.

Only the items imported by the sync are uploaded, so translations that were imported into the same database by other commands (like `import-api`) are never published. This includes the merged files: `available_datasets.json` (and the other `available_*.json` files) only list the items from the sources in the config, so a dataset that was imported with `import-bible-metadata` but has no `theographic` source in the config disappears from the list on the first sync. The sync warns about every item in the database that no source in the config provides. To publish API files with the sync, add them as an `api` source instead of importing them with `import-api`. To keep private translations out of a public API, give the private pipeline its own config and database:

```json
{
    "db": "./private.db",
    "sources": [
        { "type": "translations", "path": "./sources/ebible" },
        { "type": "translations", "path": "./private/translations" }
    ],
    "destinations": [{ "url": "s3://my-private-bucket" }]
}
```

The sync state is stored in the `SyncSource`, `SyncUpload`, `SyncPendingDelete`, and `SyncDestination` tables of the database. The first sync of an existing database imports every source and uploads every item once.

### Sourcing translations from a config

Like `sync`, `source-all-translations` can read its settings from a JSON config instead of the command line. The config sets the database that tracks downloads and lists the sources to download translations from, with the directory each one is downloaded to:

```json
{
    "db": "./free-use-bible-api.db",
    "ignorelist": ["amh_amh"],
    "convertToUsx3": true,
    "bibleMultiConverterPath": "./tools/BibleMultiConverter.jar",
    "conversionConcurrency": 4,
    "javaMaxMemory": "1g",
    "sources": [
        { "type": "ebible", "path": "./sources/ebible" },
        {
            "type": "fetch-bible",
            "path": "./sources/fetch-bible",
            "repo": "gracious-tech/fetch_collection",
            "ref": "main"
        },
        { "type": "osis", "path": "./sources/osis" },
        { "type": "bsb", "path": "./sources/bsb" },
        { "type": "ibt", "path": "./sources/ibt" },
        { "type": "open-bible", "path": "./sources/open-bible" }
    ]
}
```

```
helloao source-all-translations --config ./source.config.json [translations...]
helloao source-all-translations    # reads ./source.config.json
```

Paths in the config are relative to the config file, and `--db` overrides `db`. See `source.config.example.json` in the repository for a starting point.

-   **Sources.** `ebible` is required. `fetch-bible` downloads the translations that eBible doesn't have from the fetch.bible collection (`manifestUrl`, `repo`, and `ref` are optional and only allowed here). `osis` downloads the pinned OSIS translations, `bsb` downloads the Berean Standard Bible from bereanbible.com, and `ibt` downloads the translations of the Institute for Bible Translation from ibtrussia.org (`all: true` downloads every translation in its catalog instead of only the ones that state the CC BY-NC-ND 4.0 license; only allowed here). `open-bible` scans open.bible (see `scan-open-bible` above) and keeps the scan in its directory, which can't be the directory of another source; `pages` (a directory of saved listing pages), `url`, and `apiUrl` are optional and only allowed here. Each type can be listed once, and a source that is left out isn't downloaded from (without `bsb`, the BSB is downloaded from eBible). The other sources can share a directory.
-   **Report.** `report` is the path of the source report (see above), relative to the config file. It defaults to `source-report.md` next to the config file. `--report` overrides it.
-   **Ignorelist.** `ignorelist` lists translations that are never downloaded (by eBible ID, fetch.bible ID, or translation ID), in addition to the `ignorelist.txt` file of each source directory.
-   **Conversion.** `convertToUsx3`, `conversionConcurrency` and `javaMaxMemory` (the `-Xmx` of each BibleMultiConverter Java process, e.g. `"1g"`) set the USFM to USX3 conversion. `bibleMultiConverterPath` is the path to `BibleMultiConverter.jar`, relative to the config file; without it, the jar is searched for in the usual places (like `./tools/BibleMultiConverter.jar`), and you're asked for its location if it isn't found. If the jar isn't at the given path, the command stops with an error instead of searching. `--no-convert-to-usx3`, `--bible-multi-converter-path`, `--conversion-concurrency`, and `--java-max-memory` override them.
-   **Command line.** With a config, every argument is a translation ID to download, and `--overwrite` and `--no-database` still work. The options that choose sources and directories (`--fetch-bible-dir`, `--osis-dir`, `--no-osis`, `--bsb-dir`, `--no-bsb`, `--open-bible-dir`, `--open-bible-pages`, `--manifest-url`, `--collection-repo`, and `--collection-ref`) can't be combined with a config.
-   **Importing.** To import the downloaded translations with `sync`, add each source's directory to the sync config as a `translations` source.

The `@helloao/cli` package can also be used as a library.

The library exports a variety of actions, utilities, and supporting classes designed to assist with generating and managing a Free Use Bible API.

There are 10 main exports:

-   `actions` - This export contains function versions of the CLI commands. They make it easy to call a CLI command from a script.
-   `db` - This export contains functions that make working with a database easier. It supports operations like importing translations into a database, inserting chapters, verses, etc. and getting an updated database instance from a path.
-   `downloads` - This export contains functions that make downloading files easier.
-   `files` - This export contains functions that make working with files easier. It has functions to load files from a translation, discover translation metadata from the filesystem, and classes that support uploading API files to the local file system or to a zip archive.
-   `uploads` - This export contains functions that make it easy to upload an API to a destination like S3, the local filesystem, or a zip archive.
-   `s3` - This export contains a class that can upload files to S3.
-   `sync` - This export contains the function version of the `sync` command (`sync()` and `syncWithConfig()`) and the functions that find, import, and upload the sources in a sync config.
-   `sourceConfig` - This export contains `sourceAllTranslationsFromConfig()`, which runs `source-all-translations` from a source config, and `loadSourceConfig()`.
-   `sourceChoices` - This export contains `chooseSources()`, which chooses between the eBible and fetch.bible copies of a translation, `findBookGaps()`, and `createSourceReport()`.
-   `openBible` - This export contains `scanOpenBible()`, which runs `scan-open-bible`, and the functions that parse the open.bible listing and compare it with the API.

Here are some common operations that you might want to perform:

#### Get a SQL Database

```typescript
import { db } from '@helloao/cli';

const pathToDb = './bible-database.db';
const database = await db.getDb(pathToDb);

// do work on the database

// Close it when you are done.
database.close();
```

#### Import a translation into a database from a directory

```typescript
import { db } from '@helloao/cli';

const pathToDb = './bible-database.db';
const database = await db.getDb(pathToDb);

// Get a DOMParser for parsing USX.
// On Node.js, you may have to import jsdom or linkedom.
const parser = new DOMParser();

const pathToTranslation = './path/to/translation';

// Whether to overwrite files that already exist in the database.
// The system will automatically determine the hashes of the input files and overwrite changed files if needed, so this is only needed
// when you know that they need to be overwritten.
const overwrite = false;
await db.importTranslations(database, pathToTranslation, parser, overwrite);
```

#### Generate an API from a translation

```typescript
import { files, uploads } from '@helloao/cli';
import { generation } from '@helloao/tools';
import { toAsyncIterable } from '@helloao/tools/parser/iterators';

const translationPath = './path/to/translation';
const translationFiles = await files.loadTranslationFiles(translationPath);

// Used to parse XML
const domParser = new DOMParser();

// Generate a dataset from the files
// Datasets organize all the files and their content
// by translation, book, chapter, and verse
const dataset = generation.dataset.generateDataset(files, parser);

// You can optionally specifiy a prefix that should be added to all API
// links
const pathPrefix = '';

// Generate an API representation from the files
// This adds links between chapters and additional metadata.
const api = generation.api.generateApiForDataset(dataset, {
    pathPrefix,
});

// Generate output files from the API representation.
// This will give us a list of files and file paths that represent
// the entire API.
const outputFiles = generation.api.generateFilesForApi(api);

// Optionally upload files by using:
// const dest = 's3://my-bucket';
// await uploads.serializeAndUploadDatasets(dest, toAsyncIterable(outputFiles));
```

### Export dictionary recordings

[Publish the recordings](../../scripts/pronunciation/README.md) once to the destination before exporting the lexicon. For example, stage both locally with the following commands.

```sh
pnpm pronunciations:publish --destination ./site
helloao --db ./free-use-bible-api.db upload-api-files ./site --translations stepbible-lexicon --pronunciations published --overwrite
```

Use `--pronunciations published` or set `"pronunciations": "published"` in the sync destination to read the pinned manifest without uploading audio again. A prepared directory path is also supported for self-hosted exports. Omit the option for text-only output. Audio requires the complete lexicon. Include `stepbible-lexicon` when filtering by dataset and omit `--file-pattern`.

Serve MP3s as `audio/mpeg` with immutable caching, byte ranges and cross-origin GET enabled. Verify that a range request with an Origin header returns HTTP 206 with Content-Range and Access-Control-Allow-Origin. Retain earlier audio paths when rolling back entry JSON.
