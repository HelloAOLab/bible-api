## ADDED Requirements

### Requirement: Pronunciation on each lexicon sense

Each sense returned by `GET /api/d/stepbible-lexicon/lexicon/{strongs}.json` SHALL include `pronunciation`, either null or an object containing an API-origin-relative `audioLink`, a nonempty `source`, a `tradition` of `israeliHebrew`, `biblicalAramaic` or `imperialKoine` matching its language, and `attributionUrl` and `licenseUrl` when applicable. The response SHALL preserve existing fields, sense order and text attribution. The entry list SHALL remain unchanged.

#### Scenario: Two readings under one Strong's number
- **WHEN** a client fetches H2530 from the audio-enabled release
- **THEN** H2530A and H2530B have distinct playable links for חָמַד and חֲמוּדָה respectively

#### Scenario: Reviewed Hebrew reading
- **WHEN** a client fetches H1961 from the audio-enabled release
- **THEN** its pronunciation links to the reviewed final-stress reading and identifies Israeli Hebrew, Hinneh / Love Jesus Software, https://hinneh.us/ and https://creativecommons.org/licenses/by/4.0/

#### Scenario: Greek source credit
- **WHEN** a client fetches G3056 from the audio-enabled release
- **THEN** the λόγος recording identifies Daniel, Wiktionary contributors, CC BY-SA 4.0 and `imperialKoine`

#### Scenario: Reviewed Aramaic reading
- **WHEN** a client fetches H0002 or H0230 from the audio-enabled release
- **THEN** the recording identifies Daniel, LibriTTS-R speaker 6209, CC BY 4.0 and `biblicalAramaic`

#### Scenario: Unresolved Aramaic stress
- **WHEN** a client fetches H4481 from the audio-enabled release
- **THEN** the bound form retains its text and has a null pronunciation

#### Scenario: Generated Aramaic reading
- **WHEN** an Aramaic sense has a locally synthesized recording
- **THEN** its pronunciation identifies eSpeak NG and `biblicalAramaic`

#### Scenario: Partial coverage
- **WHEN** only one of two senses has a verified pronunciation
- **THEN** the other sense retains its text with `pronunciation` set to null
