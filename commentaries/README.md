# Commentaries

Public domain commentaries kept in this repository, in the format that `import-commentary` reads: a `metadata.json` and a CSV file with `Book`, `Chapter`, `VERSE / INTRODUCTION`, and `COMMENTARIES` columns (see `packages/helloao-tools/parser/commentary-csv-parser.ts`). `fubapi.config.json` lists this directory as a `commentaries` source, so `sync` imports them. They can also be imported on their own:

```bash
npm run cli import-commentaries -- --db ./free-use-bible-api.db ./commentaries
```

| ID                               | Work                                                                                                                                             | Books                                   | Text from                                                                                     |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------- | --------------------------------------------------------------------------------------------- |
| `matthew-poole`                  | Matthew Poole, _Annotations upon the Holy Bible_ (1683–85)                                                                                       | All 66                                  | [biblehub.com](https://biblehub.com/commentaries/poole/)                                      |
| `spurgeon-treasury-of-david`     | C. H. Spurgeon, _The Treasury of David_ (1869–85), Spurgeon's own exposition                                                                     | Psalms                                  | AGES Digital Library ([godrules.net](https://godrules.net/library/spurgeon/spurgeon.htm))     |
| `spurgeon-gospel-of-the-kingdom` | C. H. Spurgeon, _The Gospel of the Kingdom: A Popular Exposition of the Gospel according to Matthew_ (1893)                                      | Matthew                                 | AGES Digital Library ([godrules.net](https://godrules.net/library/spurgeon/spurgeon.htm))     |
| `charles-hodge`                  | Charles Hodge on 1 Corinthians (1857), 2 Corinthians (1859), and Ephesians (1856)                                                                | 1 Corinthians, 2 Corinthians, Ephesians | AGES Digital Library ([godrules.net](https://godrules.net/library/hodge/hodge.htm))           |
| `robert-haldane`                 | Robert Haldane, _Exposition of the Epistle to the Romans_ (1835–39)                                                                              | Romans                                  | AGES Digital Library ([godrules.net](https://godrules.net/library/haldane/haldane.htm))       |
| `john-owen`                      | John Owen, _An Exposition of the Epistle to the Hebrews_ (W. H. Goold's edition, 1854–55)                                                        | Hebrews                                 | AGES Digital Library ([godrules.net](https://godrules.net/library/owen/owen.htm))             |
| `thomas-manton`                  | Thomas Manton on James and Jude, _The Complete Works of Thomas Manton_ IV–V (1871)                                                               | James, Jude                             | [Christian Classics Ethereal Library](https://ccel.org/ccel/manton) (ThML)                    |
| `robert-leighton`                | Robert Leighton, _A Practical Commentary upon the First Epistle General of St. Peter_ (1693–94)                                                  | 1 Peter                                 | [EEBO-TCP](https://textcreationpartnership.org/) A47642, A47643 (CC0)                         |
| `david-dickson`                  | David Dickson, _A Brief Explication of the Psalms_ (1653–55) and _A Brief Exposition of the Evangel of Jesus Christ according to Matthew_ (1651) | Psalms, Matthew                         | [EEBO-TCP](https://textcreationpartnership.org/) A35941, A35945, A35943, A35949 (CC0)         |
| `andrew-bonar-leviticus`         | Andrew Bonar, _A Commentary on the Book of Leviticus_ (1846)                                                                                     | Leviticus                               | [Monergism](https://www.monergism.com/commentary-book-leviticus-ebook)'s free digital edition |

All ten works are in the public domain. Leighton and Dickson keep the original spelling of the first editions that the Text Creation Partnership transcribed.

## How they were made

Each author's section headings ("VERSES 1, 2.", "Ver. 17.", …) mark the comments, and only the author's own words are kept. For example, the Treasury of David's "Explanatory Notes and Quaint Sayings" (quotations from other writers) and "Hints to the Village Preacher" are left out. The comments are then written as plain text, like the other commentaries in the API:

- Paragraphs are separated by a newline (`\n`). Italics are dropped. Greek and Hebrew are Unicode text.
- Manton's footnotes follow the comment as `[n] …`, with `[n]` markers in the text.
- The API has no verse ranges, so a comment on several verses is on the first of them, as in `matthew-henry`. Where an author first comments on a passage and then on its verses one by one, both are on the passage's first verse, the overview first.
- Chapter summaries (Poole's chapter "arguments", Spurgeon's psalm introductions, Dickson's psalm arguments, and so on) are the chapter introductions.

### Matthew Poole

Poole wrote the notes as far as Isaiah 58. The rest was completed from his papers by his colleagues after his death in 1679, and has always been printed as part of Poole's _Annotations_.

- biblehub's "No text from Poole on this verse." lines are left out, together with the verse label ("Ver. 7.") that a few of them carry, so verses that Poole has no note on have no row.
- The chapter argument is the chapter introduction in 1,113 chapters. In most of the rest it is a one-line summary that doesn't cite the chapter's verses, and it still opens the note on verse 1.
- The arguments of Nahum, Haggai, Zechariah, and Malachi, which the source only has inside a chapter's notes, are the book introductions. The repeated copies of the page that the source has in Micah 5, Nahum 1, Haggai 1, and Zechariah 1, 2, 4, and 6, and the Malachi 1 notes that it repeats in Zechariah 14:20, are left out.

### Other notes

- `spurgeon-treasury-of-david`: the AGES text lacks the exposition of Psalm 119:1.
- `spurgeon-gospel-of-the-kingdom`: Spurgeon's section headings ("The King Promulgates the Laws of his Kingdom") start the comment on the section's first verse. The AGES text skips a few verses (e.g. Matthew 5:33–37).
- `andrew-bonar-leviticus`: paragraphs were rebuilt from the PDF's line lengths, so an occasional paragraph is split early.
