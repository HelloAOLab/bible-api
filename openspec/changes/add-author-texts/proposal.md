## Why

The API only serves content that lines up with Bible books and chapters: translations, commentaries and datasets. We also want to publish sermons, talks, devotionals and similar works. They are grouped by who wrote or delivered them, they don't follow book/chapter boundaries, and they often come with a recording. The text may be the transcript of that recording.

Chapter audio already has a pattern that clients know: a map of audio links on each chapter, plus timing files for following along. This content should work the same way, so a reader app can play and follow a sermon with the code it already uses for chapters.

## What Changes

- A new top-level section, **author texts**, under the `/api/t/` prefix (next to `/api/c/` for commentaries and `/api/d/` for datasets):
    - `GET /api/available_authors.json`: every author that has texts, or is credited in one.
    - `GET /api/t/{author}/texts.json`: the author's texts (metadata, date, location and a list of parts), plus texts by other authors that credit them.
    - `GET /api/t/{author}/{id}/{partNumber}.json`: one part of a text, with its content, its authors, audio links and next/previous navigation.
    - `GET /api/t/{author}/{id}/{partNumber}.{audio}.audioTimings.json`: **word-level** timings for one recording of the part. Each word is located by block, item and character range, with its start and end time, plus derived paragraph start times.
    - Audio files hosted by the API are served at `https://audio.bible.helloao.org/api/t/{author}/{id}/{partNumber}/audio/{audio}.mp3`, the same layout as chapter audio.
- A text is one work (a sermon, a talk, an essay, a series) and has one or more parts, numbered `1..N`. A part has text, audio, or both. An **audio-only** part (`hasText: false`) is published so people can listen before a transcript exists, and it keeps its URL when the transcript is added.
- Each text has a **primary language** (`language`, ISO 639-3) and a list of **additional languages** used in it (`additionalLanguages`), for bilingual services and similar works.
- A **translation** is a separate text, which another author may own, with `translationOf` linking back to the original. The original lists its `translations`. Parts link to their counterparts by number, so a reader can switch language and keep their place. A text has an optional **date** and **location** for when and where it was produced. A part can override them, for example a conference that runs over several days.
- Each text belongs to one **owning author**, who sets its URL. Each part lists its **authors** (one or more, in order, each with an optional role such as `speaker` or `translator`). A text that credits other authors also appears in their `texts.json`, but its files exist only under the owning author.
- Part content is an array of **blocks**. For now the only block is `paragraph`, which holds plain strings and inline line breaks, made from plain-text sources. The format is built so that headings, formatted spans (bold, italic), footnotes and Bible references can be added later without breaking clients. Clients SHALL ignore block types they don't know and render inline items they don't know as their `text`.
- Audio is linked like chapter audio: `thisPartAudioLinks` is a map from an audio ID to a URL, and `thisPartAudioTimings` is a map from the same IDs to timing files. Audio sources are declared in data, like `audio-translations.ts`, so either API-hosted or external files can be used.
- Database tables, a plain-text source format and a CLI import command; generation of the new files; OpenAPI document; regenerated TypeScript, Kotlin and Swift clients; English docs (`docs/reference/texts/README.md`); `CHANGELOG.md`.

Not in this change: formatted text sources (Markdown, HTML, USFM), a simplified (`.simple.json`) format, search indexing (Typesense), linking parts to Bible references, and per-part language overrides. See design.md, "Open Questions" and "Future formatting".

## Capabilities

### New Capabilities

- `author-texts`: the author and text endpoints, the part content format and how it can be extended, crediting several authors, date and location, primary and additional languages, audio-only parts, linked translations, and audio links and timings for parts.

### Modified Capabilities

<!-- None. Translation, commentary and dataset endpoints are unchanged. -->

## Impact

- `packages/helloao-tools/generation`: new schemas in `common-types.ts`, a new `texts.ts` (output building), `text-audio.ts` (or an extension of `audio.ts` / `audio-translations.ts`), file output in `api.ts`.
- `packages/helloao-cli`: new Prisma models plus a migration, an `import-texts` command in `actions.ts` / `cli.ts`, loading in `db.ts`, hashing in `files.ts` / `sync.ts`, `openapi.ts`, and the Kotlin and Swift generators (no changes expected beyond the new schemas).
- `packages/free-use-bible-api`, `-kotlin`, `-swift`: regenerated models, plus client helpers to fetch authors, texts and parts.
- Docs: a new `docs/reference/texts/README.md`, linked from `docs/reference/README.md`.
- No existing file changes shape. Existing clients are unaffected.
