## Context

- Translations live at `/api/{translation}/…`, commentaries at `/api/c/{commentary}/…` and datasets at `/api/d/{dataset}/…`. Each has an `available_*.json` index at `/api/`.
- A chapter carries `thisChapterAudioLinks: Record<reader, url>` and `thisChapterAudioTimings: Record<reader, link>`, plus the next and previous chapters' maps. A timings file (`{chapter}.{reader}.audioTimings.json`) lists the second at which each verse starts.
- Audio sources are plain data in `generation/audio-translations.ts` (`AudioSource`: `free-use-bible-api` or `open-bible-filename`). `audio.ts` turns them into URLs. API-hosted audio is at `https://audio.bible.helloao.org/api/{translation}/{book}/{chapter}/audio/{reader}.mp3`.
- The DB has `ChapterAudioUrl` and `ChapterAudioTiming` keyed by `(translationId, bookId, number, reader)`. Translation hashes include audio sources and timings, so changing them re-uploads only the affected translation.
- The `chapter-paragraphs` change showed that adding a content member breaks strict clients (the Kotlin `sealed interface` without a default). The Kotlin generator now emits `Unknown<Name>` fallbacks. This design relies on those fallbacks from the start.

## Goals / Non-Goals

**Goals:**

- Store and serve texts that aren't tied to the Bible's structure, grouped by author, with a URL shape of `/api/t/{author}/{id}/{partNumber}.json`.
- Let clients play and follow audio with the same code they use for chapter audio.
- Allow many authors per part.
- Give each text an optional date and location.
- Give each text a primary language, plus any other languages used in it.
- Allow parts that have only audio until a transcript exists.
- Publish translations of a text as texts of their own that link back to the original.
- Ship plain text now, in a content format that can gain formatting later without a breaking change.

**Non-Goals:**

- Formatted sources (Markdown, HTML, USFM) and the block types they would need. They're sketched in "Future formatting" only so the shape doesn't rule them out.
- A `.simple.json` variant, Typesense search, or Bible-reference links.
- Editing texts through the API: like everything else here, the API is a set of static, generated files.

## Decisions

### 1. Routes and the `t` prefix

| File                                                                                 | Contents                                                              |
| ------------------------------------------------------------------------------------ | --------------------------------------------------------------------- |
| `/api/available_authors.json`                                                        | `{ authors: Author[] }`                                               |
| `/api/t/{author}/texts.json`                                                         | `{ author, texts: AuthorText[], contributions: AuthorTextSummary[] }` |
| `/api/t/{author}/{id}/{partNumber}.json`                                             | `AuthorTextPart`                                                      |
| `/api/t/{author}/{id}/{partNumber}.{audio}.audioTimings.json`                        | `AuthorTextPartAudioTimings`                                          |
| `https://audio.bible.helloao.org/api/t/{author}/{id}/{partNumber}/audio/{audio}.mp3` | API-hosted audio                                                      |

`t` sits beside `c` and `d`. One-letter prefixes avoid clashes with translation IDs, which are case sensitive and appear at `/api/{translation}`. No translation is named `t`, and the sync SHALL refuse a translation with that ID.
The index is called `available_authors.json`, not `available_texts.json`, because authors are what clients browse first. A text's list of parts sits in `texts.json` so that showing an author's page takes one request.
_Alternative:_ a `/api/t/{author}/{id}.json` per text. That's one more request per text, and most authors have tens of texts, not thousands. If `texts.json` gets too big, a per-text file can be added later without changing the part files.

### 2. IDs

Author IDs and text IDs SHALL match `^[a-z0-9][a-z0-9_-]*$`. Text IDs are unique within an author. Part numbers are whole numbers from `1` to `numberOfParts`, with no gaps, so a client can compute the next and previous part. Each part also links to them, like chapters do.
Lowercase slugs keep URLs stable and avoid case-only clashes on case-insensitive file systems and buckets.

### 3. One owning author, many credited authors

The `{author}` in a URL is the text's **owner**: the collection it is published under (usually a preacher or ministry). Each part has `authors: AuthorCredit[]`, which lists one or more authors in order. The owner doesn't have to be credited. For example, a ministry may own a guest speaker's sermon.

```ts
interface AuthorCredit {
    id: string; // an Author.id in available_authors.json
    name: string; // copied from the author, so a part can be shown alone
    role?: string; // e.g. 'speaker', 'author', 'translator', 'interpreter'
}
```

Every credited author SHALL be a record in `available_authors.json`, even if they own no texts. Their `texts.json` then has an empty `texts` array and lists the text under `contributions`, with links to the owner's files. Files are never copied under a second author.
`AuthorText` has `authors: AuthorCredit[]`, which merges the credits of every part (each author once, in order of first appearance). Clients can show an author list without loading each part.
`role` is free text with suggested values (`speaker`, `author`, `translator`, `interpreter`, `editor`), not an enum. New roles shouldn't break clients.
_Alternative:_ a many-to-many with no owner, so URLs like `/api/t/{id}/…` aren't grouped. That breaks the URL the request asks for, and leaves no clear place for a text's files or its licence.

### 4. Date and location

```ts
interface AuthorTextLocation {
    name: string; // e.g. 'Grace Community Church'
    locality?: string; // city or town
    region?: string; // state, province
    country?: string; // ISO 3166-1 alpha-2, e.g. 'US'
    latitude?: number; // WGS 84
    longitude?: number;
}
```

`date` is an ISO 8601 string at the precision that is known: `YYYY`, `YYYY-MM`, `YYYY-MM-DD`, or a date-time with an offset (`2024-03-17T10:30:00-05:00`). A date-time SHALL have an offset, so the local time where the text was delivered is kept. Unknown is `null`, not a made-up day.
Both are on the text. A part MAY override either one, for example day 2 of a conference. In a part file, `date` and `location` are the values that apply to that part (the override, or the text's value), so clients don't need to merge them.
_Alternative:_ split `year`/`month`/`day` fields. ISO strings sort and parse with standard tools, and their length shows the precision.

### 5. Part content: blocks of inline items

```ts
type AuthorTextContent = AuthorTextParagraph; // more block types later

interface AuthorTextParagraph {
    type: 'paragraph';
    content: AuthorTextInline[];
}

type AuthorTextInline = string | InlineLineBreak; // InlineLineBreak = { lineBreak: true }
```

This follows chapter content: an array of typed items with a `type` field, and inline content as an array of strings or objects. It reuses `InlineLineBreak` so renderers can share code.
Plain-text sources are converted like this:

- Line endings are normalised to `\n`, and leading and trailing blank lines are removed.
- One or more blank lines (lines with only whitespace) end a paragraph.
- A single `\n` inside a paragraph becomes `{ lineBreak: true }`.
- Runs of spaces and tabs inside a line are kept, but trailing whitespace on each line is removed.
- The text is normalised to Unicode NFC, and a leading byte order mark is removed, so that the same words always have the same characters (and timing offsets don't depend on how an editor saved the file).
- A source that is empty after this is an error, unless the part has audio. Then it is an audio-only part (decision 11).

_Alternative:_ a single `text: string`. That's simpler today, but formatting would then need a second field or a breaking change. Making paragraphs into blocks now is also what timings need (decision 7).

### 6. Forward compatibility

Requirements on clients, written into the docs and the OpenAPI descriptions:

- Skip any block whose `type` isn't known.
- Render any inline object that isn't known but has a string `text` as that text. Ignore any other unknown inline object.
- Ignore unknown fields.
  The generated clients do this through the existing fallbacks (Kotlin `Unknown<Name>` members, Swift `case unknown(JSONValue)`): the block union is a discriminated union on `type`, and the inline union is shape-based. Adding a block or inline type is therefore not a breaking change, and doesn't need SDKs to be released in a particular order.

### 7. Audio links and timings

The part file has the same fields as a chapter, renamed from "chapter" to "part":

```ts
thisPartAudioLinks: Record<string, string>;            // audio ID -> URL
thisPartAudioTimings: Record<string, string>;          // audio ID -> timings file link
nextPartAudioLinks / previousPartAudioLinks: Record<string, string> | null;
nextPartAudioTimings / previousPartAudioTimings: Record<string, string> | null;
```

The key is an **audio ID** (for example `original`, `spa-interpreted`) instead of a reader. Most recordings have one voice, and an interpreted version is a second recording. The OpenAPI document gives it its own schema, `AuthorTextPartAudioLinks`, with the same `Record<string, string>` shape as `TranslationBookChapterAudioLinks`, so a client's audio player can take either one.
Each audio entry also has optional metadata in `thisPartAudio: Record<string, AuthorTextPartAudio>`, `{ language?: string; durationSeconds?: number; isTranscriptSource?: boolean }`. `isTranscriptSource` marks the recording that the text is a transcript of. A text that was written, not transcribed, has none.
Audio sources are declared in each text's `text.json`, as `audio: { [audioId]: AudioSource }` (decision 9). An `AudioSource` is `{ type: 'free-use-bible-api', parts?: number[] }` for audio that the API hosts at the path in decision 1 (by default, for every part that has text), or `{ type: 'url', urls: Record<partNumber, string> }` for external files that don't follow a naming pattern. Both can have `language`, `isTranscriptSource` and `durations: Record<partNumber, seconds>`.

_Changed during implementation:_ the proposal put audio sources in a code data file (`generation/text-audio.ts`, like `audio-translations.ts`). Keeping them in `text.json` puts everything about a text in one place, and lets the people who add texts add their audio without a code change. Because `text.json` is a source file, changing it re-imports the `texts` source, and the sync re-uploads only the authors whose output changed (decision 10).
Timings are **word-level**: see decision 13.

### 13. Word-level audio timings

The timings file gives the start and end time of each word, with the word located by its position in the part's `content`:

```ts
interface AuthorTextPartAudioTimings {
    authorId: string;
    textId: string;
    partNumber: number;
    audio: string;
    audioLink: string;
    thisPartLink: string;
    nextPartLink: string | null;
    previousPartLink: string | null;
    thisPartAudioTimingsLink: string;

    /** The timed words, in the order they appear in the text. */
    words: AuthorTextWordTiming[];

    /** Derived: the startTime of the first timed word in each content block, or null if none of its words are timed. blocks.length === content.length. */
    blocks: (number | null)[];
}

interface AuthorTextWordTiming {
    block: number; // index into the part's content
    item: number; // index into that block's content; the item is a string (or, later, an object with a string `text`)
    start: number; // first character of the word in the item's text
    end: number; // character after the word: text.slice(start, end) is the word
    startTime: number; // seconds from the start of the audio file
    endTime: number; // seconds; >= startTime
}
```

- **Locating words.** The `item`/`start`/`end` addressing is the same as `ChapterWord` (`contentIndex`/`start`/`end`), with `block` added in front. Offsets count UTF-16 code units, like JavaScript's `String.prototype.slice` and Kotlin strings. Swift clients index the `utf16` view. The range covers the word without surrounding whitespace or punctuation, so `you` in `"Grace to you."` is highlighted without the full stop.
- **The API doesn't split text into words.** What counts as a word comes from the timing source. Clients never tokenize, which matters for languages that don't put spaces between words: a Chinese transcript can be timed per character or per phrase.
- **Order and gaps.** Words are sorted by position, their ranges don't overlap, and `startTime` never decreases. Not every word has to be timed, because aligners sometimes skip words they can't hear clearly. A client shows the last word whose `startTime` has passed until the next one starts. The import reports how many words have no timing.
- **Words that span items.** When formatting arrives, one word can cross items (`un` + bold `believ` + `able`). It is then given as one entry per piece, all with the same times.
- **Blocks.** `blocks` is derived from `words` so clients can highlight or seek by paragraph without scanning every word. It replaces the earlier block-only timings.
- **Size.** A one-hour sermon has about 8,000 words, which is about 600 KB of JSON uncompressed and much less once gzipped. That's acceptable for a file fetched once per part when playback starts.
- **Finding the current word.** A client binary-searches `words` on `startTime` with the player's current time.

_Alternative:_ compact tuples (`[block, item, start, end, startTime, endTime]`). That's about half the size, but harder to read and to describe in OpenAPI. It can be added later as a separate file if size becomes a problem.
_Alternative:_ timings that hold the word text, with clients matching it against `content` themselves. That pushes tokenization and fuzzy matching into every client.

**Source and matching.** Timings come from an aligner or a transcription tool. They aren't generated by the API. The source file is the word list those tools already produce (WhisperX, Gentle and aeneas all produce something close to it):

```json
{
    "words": [
        { "text": "Grace", "start": 0.12, "end": 0.48 },
        { "text": "to", "start": 0.48, "end": 0.6 }
    ]
}
```

The import matches each word to the next occurrence in the part's text, searching forward from the previous match. The comparison is case-insensitive and Unicode NFC-normalized, and it ignores punctuation at either end of the word. Text it skips stays untimed. If a word can't be found after the previous match, the import fails, naming the part, the audio, the word and its time. A source MAY instead give each word already positioned, as `{ block, item, start, end, startTime, endTime }` (the output shape), and then no matching is done. In the aligner format `start`/`end` are seconds, because that's what the tools write. In the positioned format they are character offsets, as in the API.
Because the import reads the timings source every time it reads the text, changing a transcript re-matches its timings automatically. A change that removes a timed word makes the import fail, rather than publishing timings that point at the wrong words.

### 8. Licence and language

`Author` has `id`, `name`, `website?`, `description?`, `imageUrl?` and `numberOfTexts`.
`AuthorText` has the licence fields from `Translation` (`licenseUrl`, `licenseNotes?`, `licenseNotice?`, `license?`), plus `language`, `additionalLanguages`, `textDirection`, `translationOf`, `translations`, `title`, `description?`, `date`, `location`, `authors`, `numberOfParts`, `parts: { number, title?, link }[]`, `firstPartApiLink` and `lastPartApiLink`. Each entry in `parts` also has `hasText` (decision 11).
The licence is per text, because one author's works can be licensed in different ways.

**Languages.** `language` is the text's **primary** language: an ISO 639-3 code, like translations use. `additionalLanguages` lists the other languages used in the text, such as a bilingual service or a sermon that quotes Greek and Hebrew at length. It is ordered by how much each language is used and is `[]` when there are none. Its codes SHALL be valid ISO 639-3, unique, and not equal to `language`. `textDirection` describes the primary language. Clients that filter by language SHOULD match texts whose primary language is the one asked for first, then texts that only list it in `additionalLanguages`.
Languages are set per text, not per part. A conference with parts in different languages can still be one text, with each of those languages in `additionalLanguages`. Marking which language each span is in is left for a future inline formatting item (`{ text, language }`).
_Alternative:_ one `languages: string[]` whose first entry is the primary. That's more compact, but it's easier to misread than a separate `language`, which also keeps the same field name as `Translation`.

### 9. Source format and import

```
texts/{author}/author.json          { name, website?, description?, imageUrl? }
texts/{author}/{id}/text.json       { title, language, additionalLanguages?, textDirection?, translationOf?: { authorId, id }, license…, date?, location?, description?, authors?, parts?: { [n]: { title?, date?, location?, authors? } }, audio?: { [audioId]: AudioSource } }
texts/{author}/{id}/{n}.txt         plain text of part n (UTF-8), left out for an audio-only part
texts/{author}/{id}/{n}.{audio}.timings.json   word timings for part n in that audio (decision 13), optional
```

`authors` in `text.json` is the default credit list for every part, and a part entry can replace it. If neither gives one, the part is credited to the owning author with no role. `pnpm cli import-texts <dir>` checks IDs, part numbering (a part exists when it has a `.txt` or an audio source), that each credited author exists, date formats, country and language codes, and translation links (decision 12). It loads everything into the DB in one transaction, and reports every problem at once, with the file path and field. The sync has a matching `texts` source type, where every author is a sync item; credited authors and translated texts must be in the same source.
A future formatted source would sit next to the `.txt` with another extension (`{n}.md`). Only one source per part is allowed.

### 10. Storage

New Prisma models, following the chapter audio models:

- `Author(id, name, website?, description?, imageUrl?)`
- `AuthorText(authorId, id, title, language, additionalLanguagesJson, textDirection, translationOfAuthorId?, translationOfTextId?, description?, date?, locationJson?, license fields, sha256)` with id `(authorId, id)`
- `AuthorTextPart(authorId, textId, number, title?, date?, locationJson?, contentJson?, sha256)` with id `(authorId, textId, number)`. `contentJson` is null for an audio-only part.
- `AuthorTextPartCredit(authorId, textId, number, order, creditedAuthorId, role?)` with id `(authorId, textId, number, order)`
- `AuthorTextPartAudioUrl(authorId, textId, number, audio, url, metadataJson?)`
- `AuthorTextPartAudioTiming(authorId, textId, number, audio, wordsJson)`: the resolved `words` (`blocks` is derived during generation)

Content is stored as JSON, like chapters. Each author's hash covers their texts, parts, credits, audio sources and timings, so the sync re-uploads only the authors that changed. A credited author's `texts.json` also depends on the texts they contribute to, so those are included in their hash too. In the same way, an original's hash includes its translations' metadata, because its `texts.json` and part files link to them.

### 11. Audio-only parts

A part SHALL have text, at least one audio, or both. A part with audio but no text is **audio-only**. It is published like any other part, with `hasText: false` and `content: []`. Every part file has `hasText`, so a client can tell "no transcript yet" from a transcript that happens to be empty. Clients show the player without a reader view.
An audio-only part has no timings files and `thisPartAudioTimings` is `{}`, because word timings point into `content`. No audio can have `isTranscriptSource: true`, because there is no transcript.
When a transcript is added later, the part gets `hasText: true`, its `content` and any timings. Its URL doesn't change, so links and bookmarks still work. A text can consist only of audio-only parts. Its `language` is then the language spoken in the recordings.
_Alternative:_ leave audio-only parts out until they have text. That hides recordings people can already listen to, and it means part numbers would have gaps until the transcripts were done.

### 12. Translations are separate, linked texts

A translation of a text is a text of its own. It has its own ID, primary language, licence and audio, and it may belong to another author, such as a translation ministry. It points back with `translationOf: { authorId, id, link } | null`, where `link` is the original's part 1. The original lists its translations in `translations: { authorId, id, title, language, link }[]`, sorted by `language` then `authorId`, then `id`. The generator derives that list, so the source only declares the link on the translation.
Rules, checked on import:

- `translationOf` SHALL name an existing text, and that text SHALL NOT itself be a translation. Links always go to the original, so there are no chains.
- A translation's `language` SHALL differ from the original's `language`.
- A translation SHALL have the same number of parts as the original, so parts match by number. Each translated part file has `translationOfPartLink` (the original's part with the same number). Each original part file has `translationPartLinks: Record<string, string>`, which maps `{authorId}/{id}` to the matching translated part. Clients use these to switch language while keeping their place.
- Translators are credited with the usual `authors` and the role `translator`. The original's speakers MAY be credited again with their own roles.

_Alternative:_ language variants inside one text (`/api/t/{author}/{id}/{lang}/{n}.json`). That would force a translation to share the original's owner, licence and parts, and it would change the URL shape the section uses.

### Future formatting (not part of this change)

Expected additions, all safe under decision 6:

- Blocks: `{ type: 'heading', level?, content }`, `{ type: 'quote', content }`, `{ type: 'list', ordered, items }`, `{ type: 'footnotes' }`.
- Inline: `{ text, bold?, italic?, underline? }`, `{ text, reference: VerseRef }` (a link to `/api/{translation}/{book}/{chapter}.json`), `{ noteId }`.
- Sources: a small Markdown subset mapped onto these blocks.

## Risks / Trade-offs

- **The URL depends on the owner.** Moving a text to another author changes its URL. → The owner is the publishing collection, not a person, so it rarely changes. Redirects are out of scope.
- **`texts.json` size.** An author with a thousand sermons gives a large file. → Parts are listed with only number, title and link. A per-text file can be added later (decision 1).
- **Credited authors' hashes depend on other authors' texts.** → Covered by decision 10. A test checks that editing a text re-hashes every author it credits.
- **Translations that don't match part for part.** A translation that merges or splits parts fails the same-number rule. → That's rare for sermons. If it comes up, part-level links can be made optional later without breaking clients, because they only read the links that are present.
- **Old SDKs.** Generated SDKs built before this change simply have no texts API. They don't fail on it.

## Open Questions

- Should a part be able to override the text's languages, like it overrides date and location? This design keeps languages per text (decision 8).
