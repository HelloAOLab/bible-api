---
description: 'Publish your Bible translation in the Free Use Bible API from your browser: join a group, upload USFM, USX, or Codex files, check the result, and publish, update, or roll back.'
---

# Publish a translation

You can add your own Bible translation to the Free Use Bible API, and keep it up to date, with the publisher. You don't need to write code. If you'd rather have Claude or another agent do it, see [Publish with an agent](./publishing-mcp.md).

::: warning The publisher is being tested
It's at [free-use-bible-api.seedbible.io](https://free-use-bible-api.seedbible.io) for now. What you publish there is really published at `bible.helloao.org`.
:::

## Before you start

You need:

- **The right to publish the text.** Everyone can read and download what is in the API. You have to own the translation, have the owner's permission, or use one whose license allows it.
- **A page that states the license.** This is a public address, such as the page of a Creative Commons license or a statement on the website of the translation.
- **The files of the translation** in one of these formats:

| Format | File names | Where it comes from                             |
| ------ | ---------- | ----------------------------------------------- |
| USFM   | `.usfm`    | Paratext, Bibledit, translationCore, and eBible |
| USX    | `.usx`     | Paratext and the Digital Bible Library          |
| Codex  | `.codex`   | Codex Editor                                    |

Usually there is one file for each book. `.sfm` files are USFM too, and the publisher renames them for you. You can also upload a zip of all the files. Each file can have at most 10 MB, and has to be saved as UTF-8.

It doesn't have to be a whole Bible. You can publish the books that are ready, and add the others later.

## 1. Join a group

Translations belong to groups, such as a Bible society or a translation team. Everyone in a group can upload and publish its translations.

- **If your team has a group**, ask one of its owners to invite you.
- **If it doesn't**, write to [hello@helloao.org](mailto:hello@helloao.org) to ask AO Lab for one. Say what you want to publish, and what its license is.

You get an email with a link. Open it, and create an account with **the same email address that the invite was sent to**. Then confirm your address with the link in the second email, and choose **Join the group**.

An **editor** can do everything with the translations of the group. An **owner** can also invite and remove people, and change the settings of the group.

## 2. Create the translation

Open your group and choose **New translation**. Then choose its ID, which becomes part of its address in the API:

- It starts with the [three-letter code of the language](https://iso639-3.sil.org/code_tables/639/data), such as `eng` for English or `hau` for Hausa.
- After that come an underscore and a short name of 2 to 12 lowercase letters or digits.

For example, `eng_kjv` is at `/api/eng_kjv/books.json`. You can't change the ID after the translation is published, because apps rely on it.

## 3. Add the files and the details

Choose your files, or drop them on the page. A file replaces an earlier one with the same name.

Then fill in the details and choose **Save details**:

| Field                  | What to enter                                                                                                      |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Name                   | The name in the language of the translation                                                                        |
| Name in English        | The name that people who search in English would look for                                                          |
| Short name             | An abbreviation, such as BSB                                                                                       |
| Language               | Search for it by its name or its code, and choose it from the list                                                 |
| Direction of the text  | Right to left for languages such as Arabic and Hebrew                                                              |
| Website                | Where people can learn more about the translation                                                                  |
| License                | If it's a common one, choose it. Apps use this to find out what they can do. If you aren't sure, leave it as it is |
| Address of the license | The page that states the license                                                                                   |
| Notice                 | Text that apps have to show with the translation, such as who has the copyright                                    |

If you have a `metadata.json` from the [command line tools](../sdks/cli-and-tools.md), upload it with the other files, and the form is filled in for you.

## 4. Check the result

Choose **Check the files**. For a whole Bible, this takes a minute or two. Then you see a report:

- **Errors** have to be fixed first, such as a file that doesn't say which book it is. Each error says in which file it is. Choose **Fix it in a new version**, replace the files that are wrong, and check again.
- **Warnings** don't stop you. They point out what may be a mistake, such as a missing verse. Some translations leave out verses on purpose.

Compare the number of books, chapters and verses with what you expect. Then choose **Preview** to read it in Seed Bible, as it will look once it's published. Read a few chapters. Look at headings, poetry and footnotes too. Introductions, cross references and pictures aren't part of the API, so they are left out.

If it isn't the first version, choose **Changes** to see what is different from the one before. It lists the books that change, and in each of them the chapters, verses, headings and footnotes, with the words that were added and removed.

To have others check it, send them the link below the preview. It works for a week, and they don't need an account. Everyone who has the link can read this version, so only send it to people you trust with it.

## 5. Publish

Choose **Publish…** to see what would change in the API, and then **Publish**.

An admin of AO Lab usually looks at a new translation before it's published for the first time, mostly to check its license. It's published as soon as they approve it. If they refuse, you can read the reason under **Approvals**. Later versions don't need an approval.

An admin can revoke an approval later, for example if the license turns out to be wrong. The translation is then taken out of the API, and needs a new approval. The reason is under **Approvals** too.

The page of your translation shows its address in the API, which is what apps use.

It can take a few minutes until everyone gets the new version.

## Publish a new version

Open the translation, and choose **Start a new version**. It starts with the files of the last version, so you only upload the ones that you changed. Write down what changes, so that others in your group can follow. You can edit this note until you choose **Check the files**. It's shown in the list of versions, and before someone approves or publishes the version. Then check and publish it as before.

Before you publish, you see how many verses change in each book. If you fixed one typo and it says that 300 verses change, look again.

## Add audio

Each chapter can have recordings by any number of readers, and timings that say when its verses start. Start a new version, enter an ID for the reader such as `hays`, and choose the MP3 files or a zip of them. The publisher finds out from their names which chapter each one is for, and shows you before it uploads anything.

## Propose audio for another translation

You don't have to be in the group of a translation, a commentary or an author to record it. Open its page, say who reads and that everybody may use and share the recording, and upload the files. Then choose **Send to the group**. The group can see your name and email address.

The group listens to it and decides, and you get an email. If they accept it, it becomes a new version that they can publish. You can follow it at **Proposals**. If nobody decides within 60 days, the files are deleted, and you would have to propose it again.

If someone proposes audio for your translation, your group gets an email, and there is a link on the page of the translation.

## Publish the texts of an author

Sermons, essays, talks and other texts that don't follow the books of the Bible belong to an **author**, who is a person or an organization. See [Texts](../reference/texts/README.md) for what apps get.

Choose **New author** in your group, and an ID such as `charles-spurgeon`. It becomes part of the address: `/api/t/charles-spurgeon/texts.json`. Then:

1. Fill in the name of the author, and save it.
2. Add each text with an ID of its own, such as `on-prayer`. Fill in its title, its language, and the address of its license.
3. Add its parts as plain text files (`.txt`, saved as UTF-8), with an empty line between paragraphs. A text with several parts needs `1.txt`, `2.txt` and so on.

If you have many texts, make a folder for the author with an `author.json`, and in it a folder for each text with a `text.json` and its parts. Then upload it as a zip, or choose the folder. These are the same files that the [command line tools](../sdks/cli-and-tools.md) use, and they can also have the titles of parts, places, and more than one author.

Checking, previewing, comparing, publishing and going back work as they do for a translation. Audio does too: say which text it belongs to, and give it a name such as `original`. Its timings say when each word is spoken.

If a text credits another author, or is a translation of a text of another author, that author has to be in the API first. If they have no texts of their own, their name is enough. As long as other texts credit an author, only an admin can take that author out of the API.

## Publish a commentary

Choose **New commentary** in your group, and an ID with lowercase letters, digits and dashes, such as `matthew-henry`. It becomes part of the address: `/api/c/matthew-henry/books.json`. See [Commentaries](../reference/commentaries/README.md) for what apps get.

You can upload:

- **A table** (`.csv`, saved as UTF-8), which you can make with a spreadsheet. The first line is skipped. Each other line has a book, a chapter or a verse in its own column, and the text in the last one:

    ```csv
    book,chapter,verse,commentaries
    Genesis,,,The introduction to the book.
    ,1,,The introduction to the chapter.
    ,,Genesis 1:1,"The notes on the verse, in quotes if they contain a comma."
    ,,Genesis 1:3,You can leave out verses.
    ```

- **A SWORD module**, as the zip that [CrossWire](https://www.crosswire.org/sword/modules/ModDisp.jsp?modType=Commentaries) offers for download. Read what it says about its license first.
- **The XML files of Tyndale's open resources**, with study notes, introductions and profiles.

Everything else works as it does for a translation, including audio. There is no short name, and the preview is a simple reader, because Seed Bible only shows translations.

## Publish a dataset

A dataset has data about the Bible, such as cross references, the words of the original languages, or people and places. Choose **New dataset** in your group, and an ID with lowercase letters, digits and dashes, such as `cross-references`. It becomes part of the address: `/api/d/cross-references/books.json`. See [Datasets](../reference/datasets/README.md) for what apps get.

You can upload JSON files, saved as UTF-8:

- **Chapters**, in one file for each book, such as `GEN.json`. A large book can also be in several files in a folder, such as `GEN/1.json`. Each verse has `references`, `words` or `categories`:

    ```json
    {
        "chapters": [
            {
                "number": 1,
                "content": [
                    {
                        "verse": 1,
                        "references": [
                            {
                                "book": "JHN",
                                "chapter": 1,
                                "verse": 1,
                                "score": 368
                            }
                        ]
                    }
                ]
            }
        ]
    }
    ```

- **People, places, events, groups, words of a lexicon, and categories**, as lists in `people.json`, `places.json`, `events.json`, `groups.json`, `lexicon.json` and `categories.json`. Each file can have up to 10 MB, so split long lists: `lexicon/1.json`, `lexicon/2.json` and so on.

    ```json
    [
        {
            "id": "aaron_1",
            "name": "Aaron",
            "father": [{ "id": "amram_1", "type": "people", "name": "Amram" }],
            "references": [{ "book": "EXO", "chapter": 4, "verse": 14 }]
        }
    ]
    ```

The files of the API work too, so you can start with a dataset that is there already. The fields are the ones that the reference describes. Others are left out, and the report tells you which. If you upload people, places or events without chapters, the API makes chapters that list who and what is in them.

Everything else works as it does for a translation, except that datasets have no audio, no short name and no license notice. The preview is a simple list, because Seed Bible only shows translations.

## Go back to an earlier version

Every version is kept. If something is wrong with the one that you published, open the translation and choose **Go back to version …** next to an earlier one.

You can also download the files of every version. Only your group can do that, unless you allow it for everyone in the settings of the translation.

## Take a translation out of the API

In the settings of the translation:

- **Take out of the API** removes it from the API and keeps it in the publisher, so you can publish it again.
- **Delete** also removes it from the publisher. Its ID can't be used again. Only an admin can bring it back.

Apps that use the translation stop working with it, and copies that people have downloaded stay with them.
