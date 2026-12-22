## ADDED Requirements

### Requirement: Author index

The API SHALL serve `/api/available_authors.json` as `{ "authors": Author[] }`, listing every author that owns a text or is credited in one, sorted by `id`. Each author SHALL have `id`, `name`, `numberOfTexts` (texts the author owns), `listOfTextsApiLink` (`/api/t/{author}/texts.json`) and optionally `website`, `description` and `imageUrl`.

#### Scenario: Author who only contributes

- **WHEN** author `jdoe` owns no texts but is credited as `interpreter` on a part of `gracechurch/easter-2024`
- **THEN** `available_authors.json` lists `jdoe` with `numberOfTexts` 0

### Requirement: Texts are grouped by owning author

Each text SHALL belong to exactly one owning author, whose ID is the first segment after `/api/t/`. Author IDs and text IDs SHALL match `^[a-z0-9][a-z0-9_-]*$`, and text IDs SHALL be unique within an author. `/api/t/{author}/texts.json` SHALL return `{ author, texts, contributions }`. `texts` holds every text the author owns, newest `date` first, then texts without a date sorted by `id`. `contributions` holds summaries (`authorId`, `id`, `title`, `date`, `link` to part 1) of texts owned by others that credit this author. A text's files SHALL exist only under its owning author.

#### Scenario: Listing an author's texts

- **WHEN** a client requests `/api/t/gracechurch/texts.json`
- **THEN** the response lists each text owned by `gracechurch` with `id`, `title`, `language`, `additionalLanguages`, `textDirection`, `translationOf`, `translations`, `date`, `location`, `authors`, licence fields, `numberOfParts`, `parts` (`number`, optional `title`, `hasText`, `link`), `firstPartApiLink` and `lastPartApiLink`

#### Scenario: Co-authored text is not duplicated

- **WHEN** `gracechurch/easter-2024` credits `jdoe`
- **THEN** `/api/t/jdoe/texts.json` lists it under `contributions` with a `link` of `/api/t/gracechurch/easter-2024/1.json`, and no file exists under `/api/t/jdoe/easter-2024/`

#### Scenario: Invalid ID

- **WHEN** a source folder is named `Grace Church`
- **THEN** the import fails, naming the folder and the ID pattern

### Requirement: Text parts

Each text SHALL have one or more parts numbered `1` to `numberOfParts` with no gaps. `/api/t/{author}/{id}/{partNumber}.json` SHALL return the part. It has `authorId`, `textId`, `number`, an optional `title`, `text` (the text's metadata, without `parts`), `authors`, `date`, `location`, `hasText`, `content`, the audio fields, `thisPartLink`, `nextPartApiLink` and `previousPartApiLink`. `nextPartApiLink` is null on the last part, and `previousPartApiLink` is null on the first.

#### Scenario: Single-part sermon

- **WHEN** a text has only `1.txt`
- **THEN** `/api/t/{author}/{id}/1.json` exists with `nextPartApiLink` and `previousPartApiLink` both null, and `numberOfParts` is 1

#### Scenario: Gap in part numbers

- **WHEN** a source text has `1.txt` and `3.txt`, and part 2 has neither a `.txt` nor an audio source
- **THEN** the import fails, naming the missing part 2

### Requirement: Audio-only parts

A part SHALL have text, at least one audio, or both. A part with audio and no text (no `.txt` source, or one that is empty after conversion) SHALL be published with `hasText: false`, `content: []`, `thisPartAudioTimings: {}` and no timings files, because word timings point into the text. No audio on that part can have `isTranscriptSource: true`. Every other part SHALL have `hasText: true`. Adding a transcript later SHALL NOT change the part's URL or number.

#### Scenario: Recording without a transcript

- **WHEN** `gracechurch/easter-2024` part 2 has an `original` audio source and no `2.txt`
- **THEN** `/api/t/gracechurch/easter-2024/2.json` has `hasText: false`, `content: []`, `thisPartAudioLinks.original` set and `thisPartAudioTimings` `{}`, and `texts.json` lists part 2 with `hasText: false`

#### Scenario: Transcript added later

- **WHEN** `2.txt` is added to that text and the API is regenerated
- **THEN** `/api/t/gracechurch/easter-2024/2.json` has `hasText: true` and the converted `content`, at the same URL

#### Scenario: Part with neither

- **WHEN** a part's `.txt` is empty and the part has no audio
- **THEN** the import fails, naming the part

#### Scenario: Timings for an audio-only part

- **WHEN** timings are imported for a part with `hasText: false`
- **THEN** the import fails, because there are no words to time

### Requirement: Primary and additional languages

Each text SHALL have `language`, its primary language, and `additionalLanguages`, the other languages used in it, ordered by how much each is used (`[]` when there are none). All codes SHALL be valid ISO 639-3, `additionalLanguages` SHALL have no duplicates, and it SHALL NOT contain `language`. `textDirection` SHALL describe the primary language. Part files SHALL carry the text's languages through `text`.

#### Scenario: Bilingual service

- **WHEN** a sermon is preached mostly in English with Spanish interpretation in the transcript, and `text.json` has `"language": "eng", "additionalLanguages": ["spa"]`
- **THEN** `texts.json` reports `language` `eng`, `additionalLanguages` `["spa"]` and `textDirection` `ltr`

#### Scenario: Primary language repeated

- **WHEN** `text.json` has `"language": "eng", "additionalLanguages": ["eng", "heb"]`
- **THEN** the import fails, naming the repeated code

#### Scenario: Unknown language code

- **WHEN** `additionalLanguages` contains `xx`
- **THEN** the import fails, naming the code

### Requirement: Translations link to their original

A translation of a text SHALL be a separate text, which can be owned by any author, with `translationOf: { authorId, id, link }` pointing to the original (`link` is the original's part 1). Texts that aren't translations SHALL have `translationOf: null`. Each original SHALL list its translations in `translations: { authorId, id, title, language, link }[]`, sorted by `language`, then `authorId`, then `id`. This list is derived from the translations' links. `translationOf` SHALL name an existing text that is not itself a translation. The translation's `language` SHALL differ from the original's. The translation SHALL have the same number of parts as the original. Each translated part file SHALL have `translationOfPartLink` to the original part with the same number. Each original part file SHALL have `translationPartLinks`, which maps `{authorId}/{id}` to the matching translated part (`{}` when there are none).

#### Scenario: Spanish translation by another ministry

- **WHEN** `traducciones/pascua-2024` has `"language": "spa"` and `"translationOf": { "authorId": "gracechurch", "id": "easter-2024" }`
- **THEN** its `translationOf.link` is `/api/t/gracechurch/easter-2024/1.json`, `gracechurch`'s `texts.json` lists it in `easter-2024`'s `translations`, `/api/t/traducciones/pascua-2024/2.json` has `translationOfPartLink` `/api/t/gracechurch/easter-2024/2.json`, and `/api/t/gracechurch/easter-2024/2.json` has `translationPartLinks` `{ "traducciones/pascua-2024": "/api/t/traducciones/pascua-2024/2.json" }`

#### Scenario: Translation of a translation

- **WHEN** a text's `translationOf` names `traducciones/pascua-2024`, which is itself a translation
- **THEN** the import fails and asks for the link to point at `gracechurch/easter-2024`

#### Scenario: Part count mismatch

- **WHEN** the original has 3 parts and the translation has 2
- **THEN** the import fails, naming both texts and both counts

#### Scenario: Same language as the original

- **WHEN** a translation's `language` equals the original's
- **THEN** the import fails

### Requirement: Many authors per part

Each part SHALL have `authors`: one or more `{ id, name, role? }` entries, in credit order. Each `id` SHALL be an author in `available_authors.json`. `role` is free text (suggested: `speaker`, `author`, `translator`, `interpreter`, `editor`). A part with no credits in its source SHALL be credited to the owning author, with no role. The text's `authors` SHALL be the credits of every part merged, with each author once, in order of first appearance.

#### Scenario: Speaker and interpreter

- **WHEN** part 1 is credited to `jsmith` (`speaker`) and `jdoe` (`interpreter`)
- **THEN** the part's `authors` is `[{ "id": "jsmith", "name": "John Smith", "role": "speaker" }, { "id": "jdoe", "name": "Jane Doe", "role": "interpreter" }]`

#### Scenario: Different speakers per part

- **WHEN** part 1 is credited to `jsmith` and part 2 to `akim`
- **THEN** the text's `authors` is `jsmith` then `akim`, and each part's `authors` lists only its own speaker

#### Scenario: Unknown credited author

- **WHEN** a part credits `nobody` and there is no `texts/nobody/author.json`
- **THEN** the import fails, naming the part and the author ID

### Requirement: Date and location

A text MAY have a `date` and a `location`. A part MAY override either one. `date` SHALL be an ISO 8601 string of the form `YYYY`, `YYYY-MM`, `YYYY-MM-DD`, or a date-time with an explicit UTC offset, or `null` when unknown. `location` SHALL be `{ name, locality?, region?, country?, latitude?, longitude? }` or `null`. `country` is an ISO 3166-1 alpha-2 code, and `latitude`/`longitude` are WGS 84 decimal degrees. In a part file, `date` and `location` SHALL be the values that apply to that part.

#### Scenario: Sermon date and place

- **WHEN** `text.json` has `"date": "2024-03-31T10:30:00-05:00"` and `"location": { "name": "Grace Community Church", "locality": "Dallas", "region": "TX", "country": "US" }`
- **THEN** `texts.json` and every part file report that date and location

#### Scenario: Multi-day conference

- **WHEN** a text has date `2024-06-10` and part 3 overrides it with `2024-06-11`
- **THEN** part 3's file has `date` `2024-06-11`, the other parts have `2024-06-10`, and the text keeps `2024-06-10`

#### Scenario: Year only

- **WHEN** only the year is known
- **THEN** `date` is `"1998"`

#### Scenario: Date-time without offset

- **WHEN** `text.json` has `"date": "2024-03-31T10:30:00"`
- **THEN** the import fails and asks for a UTC offset

### Requirement: Part content is extensible blocks

A part's `content` SHALL be an array of blocks, each with a string `type`. This change defines only `{ "type": "paragraph", "content": (string | { "lineBreak": true })[] }`. Plain-text sources SHALL be converted by normalising line endings, splitting paragraphs on one or more blank lines, turning a single newline into `{ "lineBreak": true }`, removing trailing whitespace on each line, removing a leading byte order mark, and normalising to Unicode NFC. Apart from that, the words SHALL be exactly as in the source. The API docs and schema descriptions SHALL tell clients to skip unknown block types, to render unknown inline objects that have a string `text` as that text, and to ignore unknown fields. Generated clients SHALL decode unknown blocks and inline items without failing.

#### Scenario: Plain text to paragraphs

- **WHEN** a part's source is `"Grace to you.\nAnd peace.\n\n\nLet us pray.\n"`
- **THEN** `content` is `[{ "type": "paragraph", "content": ["Grace to you.", { "lineBreak": true }, "And peace."] }, { "type": "paragraph", "content": ["Let us pray."] }]`

#### Scenario: Future block type

- **WHEN** a generated Kotlin or Swift client decodes a part whose `content` includes `{ "type": "heading", "content": ["Intro"] }`
- **THEN** decoding succeeds and the block becomes the client's unknown variant

### Requirement: Part audio is linked like chapter audio

Each part file SHALL have `thisPartAudioLinks` (audio ID → audio file URL) and `thisPartAudioTimings` (audio ID → API link to a timings file). Both are empty objects when there is none. It SHALL also have `nextPartAudioLinks`, `previousPartAudioLinks`, `nextPartAudioTimings` and `previousPartAudioTimings`, which are null when there is no next or previous part. It MAY have `thisPartAudio` (audio ID → `{ language?, durationSeconds?, isTranscriptSource? }`). At most one audio per part SHALL have `isTranscriptSource: true`. Audio hosted by the API SHALL be at `https://audio.bible.helloao.org/api/t/{author}/{id}/{partNumber}/audio/{audio}.mp3`. Audio sources SHALL be declared in the text's `text.json`, and changing them SHALL re-upload only the authors whose files change.

#### Scenario: Sermon with its recording

- **WHEN** `gracechurch/easter-2024` part 1 has an API-hosted `original` recording that the text was transcribed from
- **THEN** `thisPartAudioLinks` is `{ "original": "https://audio.bible.helloao.org/api/t/gracechurch/easter-2024/1/audio/original.mp3" }` and `thisPartAudio.original.isTranscriptSource` is true

#### Scenario: Text without audio

- **WHEN** a text has no audio sources
- **THEN** `thisPartAudioLinks` and `thisPartAudioTimings` are `{}`

### Requirement: Part audio timings

Audio timings for texts SHALL be word-level. For each audio that has timings, the API SHALL serve `/api/t/{author}/{id}/{partNumber}.{audio}.audioTimings.json` with `authorId`, `textId`, `partNumber`, `audio`, `audioLink`, `thisPartLink`, `nextPartLink`, `previousPartLink`, `thisPartAudioTimingsLink`, `words` and `blocks`.

Each entry in `words` SHALL be `{ block, item, start, end, startTime, endTime }`:

- `block` indexes the part's `content`, and `item` indexes that block's `content`.
- `item` SHALL be a string item, or an object with a string `text`.
- `item`'s text, sliced from `start` to `end` in UTF-16 code units, SHALL be the word, with no surrounding whitespace or punctuation.
- `startTime` and `endTime` are seconds from the start of the audio file, with `endTime >= startTime`.

`words` SHALL be ordered by position, ranges SHALL NOT overlap, and `startTime` SHALL be non-decreasing. Words MAY be left untimed. `blocks` SHALL have one entry per item in `content`: the `startTime` of the block's first timed word, or `null` if none are timed. A timings file SHALL exist only for audio IDs that are keys of the part's `thisPartAudioTimings`.

The import SHALL read timings from `{n}.{audio}.timings.json` next to the part's text, as `{ words: { text, start, end }[] }` from an aligner, and match each word to the next occurrence in the text. Matching is case-insensitive and NFC-normalized, and it ignores punctuation at either end of the word. A source MAY instead give each word as `{ block, item, start, end, startTime, endTime }`, the same shape as the output, and then no matching is done. (In the aligner format `start`/`end` are seconds; in the positioned format they are character offsets and the times are `startTime`/`endTime`.) The import SHALL report how many words in the text are untimed.

#### Scenario: Highlighting the current word

- **WHEN** part 1's text starts `"Grace to you."` and `1.original.timings.json` has `[{ "text": "grace", "start": 0.12, "end": 0.48 }, { "text": "to", "start": 0.48, "end": 0.6 }, { "text": "you", "start": 0.6, "end": 0.95 }]`
- **THEN** the timings file's `words` starts `{ "block": 0, "item": 0, "start": 0, "end": 5, "startTime": 0.12, "endTime": 0.48 }`, `{ "block": 0, "item": 0, "start": 6, "end": 8, … }`, `{ "block": 0, "item": 0, "start": 9, "end": 12, … }`, and a client playing at 0.7 s highlights `you` without its full stop

#### Scenario: Paragraph start times

- **WHEN** a part has three paragraphs whose first timed words start at 0.12, 41.2 and 95.8 seconds
- **THEN** `blocks` is `[0.12, 41.2, 95.8]`

#### Scenario: Word the aligner skipped

- **WHEN** the text has `"Grace and peace."` and the timings source has `grace` and `peace` but not `and`
- **THEN** `words` has the ranges of `Grace` and `peace`, and the import reports 1 untimed word

#### Scenario: Text without spaces

- **WHEN** a Chinese transcript `"恩惠平安"` is timed per character
- **THEN** `words` has four entries with ranges `0–1`, `1–2`, `2–3` and `3–4`

#### Scenario: Timings that don't match the text

- **WHEN** the timings source has the word `mercy` after the last place where it could match in the part's text
- **THEN** the import fails, naming the part, the audio ID, the word and its start time

#### Scenario: Transcript edited after timing

- **WHEN** a part's `.txt` is changed so that a timed word no longer appears, and the import is run again
- **THEN** the import fails, naming the part and the word, and the previously imported text and timings are kept unchanged until the source is fixed

### Requirement: Documented and typed like the other sections

The OpenAPI document SHALL describe every new endpoint and schema (`Author`, `AuthorCredit`, `AuthorText`, `AuthorTextLocation`, `AuthorTextTranslationOf`, `AuthorTextTranslation`, `AuthorTextPart`, `AuthorTextContent`, `AuthorTextParagraph`, `AuthorTextPartAudioLinks`, `AuthorTextPartAudio`, `AuthorTextPartAudioTimings`, `AuthorTextWordTiming`). The TypeScript, Kotlin and Swift clients SHALL be regenerated, with helpers to fetch authors, an author's texts, a part and a part's timings. English reference docs SHALL be added at `docs/reference/texts/README.md` with request examples and a full example part.

#### Scenario: Client fetch

- **WHEN** a TypeScript user calls the client's part fetch with `gracechurch`, `easter-2024` and `1`
- **THEN** it requests `/api/t/gracechurch/easter-2024/1.json` and returns a typed `AuthorTextPart`
