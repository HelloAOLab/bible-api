# Publish dictionary recordings

Run once per audio release from the repository root with workspace dependencies installed, Node.js, pnpm, uv, tar and AWS credentials for the destination.

```sh
pnpm pronunciations:publish --profile aolabs
```

The default destination is `s3://ao-bible-api`. Use `--dry-run` to prepare and verify without uploading, or `--destination ./site` to stage locally. A fresh checkout needs no local audio or indexes. The command downloads the four [reviewed voice sets](https://github.com/VictorUvarov/bible-api/releases/tag/lexicon-voices-v1), checks each ZIP and assembles `temp/pronunciation/voices.tar` in deterministic order. It checks the archive digest before extraction. Subsequent runs reuse a verified archive. Optionally pass `--voices <path-or-https-url>` to supply an existing copy.

The Daniel and Thorsten recordings preserve reviewed takes and transcription corrections. Running the models again can produce different bytes. The command synthesizes eSpeak readings locally.

The tar contains `indexes/thorsten.json`, `indexes/daniel.json`, `indexes/daniel-greek.json` and the referenced MP3s in `clips/v3`, `clips/v4` and `clips/v5` respectively. The Aramaic set adds `indexes/daniel-aramaic.json` and `indexes/aramaic-review.json` with v4 recordings. Each Aramaic row maps a sense to its pointed lemma, stressed reading and file stem. The review notes preserve decisions for all 70 previous gaps. Greek rows map sense IDs to spelling, file stem, transcription source, IPA and an optional source headword. Hebrew rows map stressed phonemes to file stems. Each stem is the first 20 hexadecimal digits of the recording's SHA-256. For a new voice release, review the archive and update the release URL, ZIP digests and archive digest in [voices.js](voices.js) before running the dry run.

The command downloads the pinned STEPBible lexicons, Hinneh catalogue and recordings, and OpenLXX archive. It verifies their checksums, matches dictionary senses, synthesizes supplemental and missing eligible readings and decodes each MP3. See [credits and matching decisions](../../pronunciation/README.md). The ignored `temp/pronunciation/` directory holds the download cache, prepared corpus and `report.json`. Subsequent runs reuse verified downloads and existing renders.

Publication stops if the release differs from the SHA-256 pin in [pronunciation-release.ts](../../packages/helloao-cli/pronunciation-release.ts). The publisher uploads immutable MP3s first, then the inputs and coverage snapshot, then the playback manifest. Retrying an interrupted release is safe. Keep previous objects for cached links.

Run the usual `pnpm s3:sync:api` after publication. Exports with `--pronunciations published` read the pinned playback manifest from the same destination and check the lexicon fingerprint before exporting entries. They need no audio cache or Python environment.

## Review a new release

Run a dry run and inspect the report before changing the pin. Compare the assignments and checksums to the previous release's `inputs/<inputsSha256>.json` under `/api/audio/lexicon/`. Investigate every loss or replacement. Review H1961 and both H2530 senses. Give changed recordings fresh paths and bump `generatedVersion` for changes to the synthesis recipe. Use a fresh corpus directory when changing voices or encoding. Only promote the printed digest after reviewing the changes.

For offline verification after preparation, run `pnpm pronunciations:verify`. To compare with an earlier release, place its baseline in `temp/pronunciation/corpus/baseline.json` first. Use `--approvals reviews.json` to record deliberate replacements or losses by ID with the previous path, replacement digest (null for a loss) and reason. Keep review decisions with the change.
