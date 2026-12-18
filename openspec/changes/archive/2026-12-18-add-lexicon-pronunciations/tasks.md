## 1. Preserve the migration baseline

- [x] 1.1 Snapshot the generated indexes, conflict exclusions, supplemental inputs and decisions. Check that all 19,431 recorded senses resolve to 16,112 files and record SHA-256 for each.
- [x] 1.2 Document source revisions, redistribution terms, credit links and synthesis provenance. Check each source against its original notices before publication.
- [x] 1.3 Prepare API-controlled storage for versioned inputs and manifests. Verify a clean checkout can retrieve and checksum the baseline from pinned sources.

## 2. Own recording preparation

- [x] 2.1 Port the Hinneh and Greek Source Bible importers. Test pinned downloads, unchanged bytes and rejection of a bad checksum.
- [x] 2.2 Port matching and review rules. Test stale candidates, NFC equivalence, language mismatches, conflicting stress, H1961 and both H2530 senses.
- [x] 2.3 Port Hebrew, Aramaic and Greek generation with pinned voice and encoder settings. Compare two offline runs and audition samples from all three languages.
- [x] 2.4 Implement coverage reporting and release checks. Test partial entries, unexplained gaps, hidden losses, changed digests, missing files, decoding failures and silence.

## 3. Export entries and recordings

- [x] 3.1 Extend the sense schema and join verified metadata during dataset export. Check source credits, distinct and shared links, nulls, stable ordering and unchanged list responses.
- [x] 3.2 Add audio-enabled and text-only CLI export paths. Test a full export, rejection of incomplete inputs and a text-only build without voice tools.
- [x] 3.3 Export versioned MP3s once per shared clip. Verify that changed bytes get fresh URLs and that an existing URL cannot be overwritten.
- [x] 3.4 Update OpenAPI and regenerate affected clients. Run client tests against recorded, null and legacy entries and verify links resolve against a custom API origin.

## 4. Verify release and document adoption

- [x] 4.1 Publish assets ahead of entry JSON in the release workflow. Test that a failed upload blocks promotion and rollback preserves old URLs.
- [x] 4.2 Compare staged entries and MP3 hashes with the full baseline. Verify the language totals and 16,793 full, 80 partial and 1,212 unrecorded entries.
- [x] 4.3 Verify cross-origin playback, HTTP 206 ranges, media type and cache headers on staging. Play H1961, both H2530 senses, G3056 and a generated Aramaic clip.
- [x] 4.4 Document refresh, review, self-hosting and rollback procedures. Follow the instructions from a clean checkout and confirm an offline rebuild succeeds.
- [x] 4.5 Publish a client migration example covering the entry response, credits, on-demand playback and missing audio. Verify it uses only Bible API for entries and MP3s.
