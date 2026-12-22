## ADDED Requirements

### Requirement: Strong's number concordance
For every Strong's number that at least one word of an interlinear dataset has, `GET /api/d/{dataset}/strongs/{strongs}.json` SHALL return `{ dataset, strongs, count, occurrences, thisStrongsApiLink }`:
- `strongs`: the zero-padded Strong's number, in the same format as the words' `strongs` values
- `occurrences`: one item per word that has the number, as `{ book, chapter, verse, pos, gloss }`, where `pos` and `gloss` are the word's own values, sorted by canonical book order, chapter, verse and `pos`
- `count`: the number of occurrences
- `thisStrongsApiLink`: the file's own endpoint

Words without a Strong's number SHALL NOT be listed. Strong's numbers that no word has SHALL NOT have a file, and datasets without interlinear words SHALL NOT have a `strongs` directory.

#### Scenario: Greek word
- **WHEN** a client fetches `/api/d/bsb-interlinear/strongs/G3056.json`
- **THEN** `count` equals the length of `occurrences`, and `occurrences` contains `{ "book": "JHN", "chapter": 1, "verse": 1, "pos": 5, "gloss": "Word" }`

#### Scenario: A verse that uses a word twice
- **WHEN** a verse has two words with the same Strong's number
- **THEN** both are listed, with their own `pos`, and both count toward `count`

#### Scenario: Untranslated word
- **WHEN** a word with a Strong's number has a null `gloss`, such as the direct object marker `H0853` in Genesis 1:1
- **THEN** its occurrence is listed with `gloss` null

#### Scenario: Every word is indexed once
- **WHEN** the counts of every file in `/api/d/bsb-interlinear/strongs/` are added up
- **THEN** the total equals the number of words in the dataset that have a non-null `strongs`

#### Scenario: Unused number
- **WHEN** a client fetches the file for a Strong's number that no word in the dataset has
- **THEN** the response is a 404
