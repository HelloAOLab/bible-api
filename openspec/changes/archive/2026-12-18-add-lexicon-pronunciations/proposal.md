## Why

Clients need dictionary pronunciations they can discover and play from Bible API without hosting recordings themselves.

## What Changes

- Give Bible API ownership of source acquisition, matching, offline synthesis, review decisions, coverage checks and MP3 publication for Hebrew, Biblical Aramaic and Greek.
- Include a pronunciation link, reading tradition and source information on each recorded STEPBible sense. Keep unrecorded senses readable.
- Publish versioned audio once per clip and allow self-hosters to build a text-only lexicon.
- Verify coverage and playback before switching clients.

## Capabilities

### New Capabilities

- `lexicon-pronunciations` covers preparing, verifying and publishing dictionary recordings.

### Modified Capabilities

- `lexicon-dataset` exposes nullable pronunciation metadata on individual senses in the existing entry response.

## Impact

The change affects the dataset generator, CLI, static storage, OpenAPI schema, client types and documentation. The initial inventory contains 16,172 MP3s. Voice and encoding tools are needed only for maintainers rebuilding recordings. Client UI changes, usage statistics, concordances and morphology search remain separate work.
