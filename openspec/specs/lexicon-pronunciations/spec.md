# lexicon-pronunciations Specification

## Purpose

Enable Bible API maintainers to independently refresh, verify and publish Hebrew, Biblical Aramaic and Greek dictionary recordings for all clients.

## Requirements

### Requirement: Independent recording refresh
Bible API SHALL provide a documented way to acquire pinned source material, verify its integrity, retain source notices and review decisions, and rebuild the pronunciation set offline from prepared inputs without a paid synthesis service.

#### Scenario: Offline rebuild
- **WHEN** maintainers rebuild twice with the same prepared inputs and pinned tools without network access
- **THEN** the same senses resolve to the same recordings, source credits and traditions

#### Scenario: Corrupt source
- **WHEN** a downloaded recording fails its expected checksum
- **THEN** preparation reports the affected source and refuses to promote the corrupt material

### Requirement: Verified dictionary matches
The refresh SHALL match the extended sense ID, language and NFC spelling, preferring reviewed Greek voices and Hebrew stress corrections, then matching imports and eligible supplemental or generated readings. Unresolved spelling or stress conflicts SHALL remain unrecorded until reviewed.

#### Scenario: Stale import
- **WHEN** an imported candidate has an outdated lemma and a valid supplemental candidate exists for the current lemma
- **THEN** the supplemental reading is selected

#### Scenario: Conflict under a new sense ID
- **WHEN** a new sense repeats a spelling with an unresolved stress conflict in the same language
- **THEN** it receives no automatic reading and the report records the conflict

### Requirement: Coverage and release verification
Each audio release SHALL report covered and total senses and full, partial and unrecorded entries overall and by language, with a reason for each gap. Verification SHALL block release on missing, corrupt, undecodable or silent referenced clips, unexplained gaps, or unreviewed losses or replacements relative to the accepted baseline.

#### Scenario: Initial migration
- **WHEN** the initial build uses the pinned source inputs
- **THEN** it verifies the recorded sense IDs and clip digests for 9,373 Hebrew, 658 Aramaic and 9,543 Greek senses across 16,172 distinct assets
- **AND** the 18,085 entries include 16,933 fully recorded, 77 partially recorded and 1,075 unrecorded entries

#### Scenario: Net growth hides a loss
- **WHEN** a refresh adds recordings but drops a previously covered sense without a reviewed explanation
- **THEN** verification fails and identifies that sense

#### Scenario: Missing asset
- **WHEN** a referenced MP3 is absent
- **THEN** verification identifies its path and affected senses and blocks the audio release

### Requirement: Static audio delivery
The public API SHALL publish verified MP3s before exposing links, support cross-origin GET and byte ranges with `audio/mpeg`, reuse a single URL for shared clips and preserve previously published versioned URLs when audio changes.

#### Scenario: External playback
- **WHEN** a client on another origin requests the first 100 bytes of a linked recording
- **THEN** it receives HTTP 206 with those bytes, the correct content range, audio media type and cross-origin access

#### Scenario: Revised recording
- **WHEN** replacement bytes are published for a reading
- **THEN** the new entry points to a new URL and the previous URL continues to serve its original bytes

### Requirement: Text-only export
Self-hosters SHALL be able to generate the lexicon without recording inputs, audio tools or MP3s.

#### Scenario: Audio disabled
- **WHEN** a self-hoster selects text-only output
- **THEN** all lexicon senses remain available with null pronunciations and no audio assets are required
