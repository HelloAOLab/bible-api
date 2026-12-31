# Lexicon pronunciation sources

The [manual publisher](../scripts/pronunciation/README.md) fetches the pinned
sources, renders additional readings and uploads the verified release to S3.
Git stores the recipe and release digest. The initial release covers 19,574
senses with 16,172 MP3s.

## Credits and original notices

Keep source credits with the individual readings. The lexicon text and recordings
have separate terms. The recording counts below refer to the initial snapshot.

- **Israeli Hebrew**. [Hinneh / Love Jesus Software](https://hinneh.us/) supplies
  2,726 unchanged synthetic draft recordings under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  Bible API maps the recordings to dictionary senses and renames the files.
  The [source notice at f71e10c1](https://github.com/loveJesus/visual-biblical-language-reader-chirho/blob/f71e10c1ae69f493b61a518e783de2d00ebb0a38/data-chirho/media-library-chirho/README-chirho.md)
  distinguishes recording rights from voice, identity and upstream data rights.
  Preserve the credit, site and license links, and describe any further changes.
- **Greek**. [Thorsten](https://huggingface.co/rhasspy/piper-voices/blob/main/de/de_DE/thorsten/medium/MODEL_CARD)
  reads 5,547 senses and Daniel reads 3,996. The adapted transcriptions and
  recordings use [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/).
  Keep the Wiktionary contributor credit and entry link for adapted or transcribed
  readings. Other readings use [Greek Source Bible](https://openlxx.org/listen/)
  rules, with inferred stress marked separately.
- **Daniel**. [BlueV3](https://huggingface.co/notmax123/BlueV3-onnx/blob/main/LICENSES.md)
  uses [LibriTTS-R speaker 6209](https://www.openslr.org/141/) (Koizumi et al.,
  2023, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)). Daniel also
  reads 4,220 Hebrew senses, including the corrected initial stress on H6354
  and H8629. These voices are synthetic.
- **Biblical Aramaic**. Daniel reads 658 of 669 senses using 599 MP3s.
  Each match checks the sense ID, pointed spelling and stressed reading.
  The review notes explain the 59 additional readings and 11 unresolved
  forms, including H4481, which lacks independent stress. The original
  [eSpeak NG](https://github.com/espeak-ng/espeak-ng/tree/1.52.0) readings
  remain local fallbacks. Release verification rejects an unexpected fallback.
- **Dictionary data**. [STEPBible.org / Tyndale House, Cambridge](https://github.com/STEPBible/STEPBible-Data/tree/aca7d691414e00b0d669157d98bfd68195e64e1e)
  provides TBESH and TBESG under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  The indexes extract sense IDs and spellings. The reading rules also use
  transliterations. The baseline SHA-256 values for TBESH and TBESG respectively
  are `464dccadd95fd8620dd05fa0d7a4caba58ec3c4d5db3ebf38e43d046ca25b591`
  and `312f723d7b8ef263bbdfb0451c9b8057125804dfff390b6f8544cff2a84b57f4`.

## Matching and review history

The Hebrew and Greek indexes store the lemma and imported v1 file stem.
`conflicts.json` preserves rejected sense matches and disputed spellings.
For H1961 the review selected /haˈja/ after comparing both candidates
with [Pealim's final stress](https://www.pealim.com/dict/454-lihyot/).
Recheck that choice if the spelling, transcription or recording changes.

The supplemental index stores language, lemma and explicit phonemes. The publisher
uses the Hebrew voice at 125 words per minute for 23 Biblical Aramaic words
and the Hebrew singular H2530B (_chamudah_). Keep this separate from H2530A
(_chamad_).

The generated index adds the v2 file stem before the phonemes. The initial
recipe used eSpeak NG 1.52.0 with voice `he` at speed 125 and pitch 50 for
Hebrew and Aramaic, and `grc` at speed 115 and pitch 45 for Greek. The encoder
produced 64 kbps mono MP3s. These are synthetic readings. Most received
automated checks only, so a successful match does not imply human review.
