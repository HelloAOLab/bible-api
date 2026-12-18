# Lexicon pronunciation sources

The [manual publisher](../scripts/pronunciation/README.md) fetches the pinned
sources, renders additional readings and uploads the verified release to S3.
Git stores the recipe and release digest. The initial release covers 19,431
senses with 16,112 MP3s.

## Credits and original notices

Keep source credits with the individual readings. The lexicon text and recordings
have separate terms. The recording counts below refer to the initial snapshot.

- **Israeli Hebrew**. [Hinneh / Love Jesus Software](https://hinneh.us/) supplies
  2,728 unchanged synthetic draft recordings under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
  Bible API maps the recordings to dictionary senses and renames the files.
  The [source notice at f71e10c1](https://github.com/loveJesus/visual-biblical-language-reader-chirho/blob/f71e10c1ae69f493b61a518e783de2d00ebb0a38/data-chirho/media-library-chirho/README-chirho.md)
  distinguishes recording rights from voice, identity and upstream data rights.
  Preserve the credit, site and license links, and describe any further changes.
- **Imperial Koine Greek**. [Greek Source Bible](https://openlxx.org/listen/)
  supplies 6,880 unchanged recordings. Its [notice at 64aaf8bb](https://github.com/openlxx/openlxx.org/blob/64aaf8bba299d3c7c45cbbd4cc62e7d325cae5b1/data/audio/README.md#license)
  dedicates the audio and pronunciation data to the public domain under
  [CC0](https://creativecommons.org/publicdomain/zero/1.0/).
- **Synthetic additions**. The publisher renders 24 supplemental and 6,480
  generated clips with [eSpeak NG](https://github.com/espeak-ng/espeak-ng/tree/1.52.0).
  Its [GPL-3.0-or-later notice](https://github.com/espeak-ng/espeak-ng/blob/1.52.0/README.md#license-information)
  applies to the synthesis tool. The corpus contains audio output only. Keep the eSpeak NG credit.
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
