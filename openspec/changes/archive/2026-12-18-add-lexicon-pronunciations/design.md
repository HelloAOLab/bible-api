## Context

Bible API already groups STEPBible senses under base Strong's numbers and exports static JSON. The local API sources matched 9,373 Hebrew, 658 Aramaic and 9,543 Greek senses out of 21,232 total. All 16,172 referenced files were present. This inventory establishes a migration baseline. Release checks still need to verify the bytes and playback.

## Goals / Non-Goals

**Goals** include reproducible refreshes from prepared inputs, a single entry request for playback metadata, and independent deployment of static audio. A client must be able to use its configured API origin for both requests.

**Non-goals** include synthesizing at request time, adding verse-level spoken forms, changing chapter narration or changing concordance endpoints.

## Decisions

1. **Join on the extended sense at export.** Match ID, language and NFC lemma against the imported, supplemental and generated indexes in that order. Skip stale candidates. A base-number lookup would conflate H2530A and H2530B. A separate lookup endpoint would add a request for each entry. Keep the list lightweight and map missing metadata in old exports to null in updated clients.
2. **Publish recordings separately from entry JSON.** A manual command downloads pinned sources, renders supplemental readings, verifies coverage and uploads immutable clips, inputs and the playback manifest to S3 in order. Git holds the recipe and manifest digest. Ordinary exports read only the pinned manifest.
3. **Separate acquisition from offline generation.** Port the Hinneh and Greek Source Bible importers and preserve original bytes. Carry over pinned eSpeak NG voices, pronunciation rules, phonemes and encoder settings for generated audio. Preserve the supplemental inputs and their provenance. Keep these tools outside ordinary client and text-only builds. Regenerating every clip on each export could change reviewed readings.
4. **Publish static MP3s under the API origin.** Use paths such as `/api/audio/lexicon/v1/H1961.mp3`. Reuse an asset for shared readings. Preserve existing version and clip IDs during migration and allocate a fresh path whenever bytes change. Stream files through the static export path and serve them with immutable caching and cross-origin access. Embedding audio in JSON would charge every reader for playback.
5. **Make the public release audio-enabled.** Require a verified manifest and complete assets for that release. A text-only export explicitly emits null on every sense. Keep source credit and license links per recording because the lexicon text credit alone cannot describe all three audio sources.

## Risks / Trade-offs

- Source changes can silently misassign a clip. Compare every sense and digest against the prior release, report unresolved conflicts and require documented review for losses or replacements.
- Synthetic stress can be wrong. Preserve the reviewed examples and audition a sample from each language when rules change.
- A storage sync could delete audio still referenced by cached JSON. Exclude published versions from destructive sync and verify old links during rollback tests.

## Migration Plan

1. Run the publisher in dry-run mode and review coverage, recording hashes and source notices.
2. Stage MP3s first. Check hashes, decoding, content type, cross-origin access and byte ranges before promoting JSON, schemas and clients.
3. Compare every published sense with the snapshot and smoke-test playback from a separate origin.
4. To roll back, restore the prior entry JSON and manifest while retaining all published audio paths.
