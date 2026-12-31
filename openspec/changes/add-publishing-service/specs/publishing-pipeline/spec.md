## Purpose

Lets group members take a translation, commentary or dataset from uploaded source files to published API files in S3, and update, roll back or remove it later. The published files are the same as the ones the CLI produces.

## ADDED Requirements

### Requirement: Resources

A resource SHALL be identified by its kind (`translation`, `commentary` or `dataset`) and its public API ID. Translation IDs SHALL match `^[a-z]{3}_[a-z0-9]{2,12}$` with a known ISO 639-3 prefix. Commentary and dataset IDs SHALL match `^[a-z0-9][a-z0-9-]{1,63}$`. IDs SHALL be unique within a kind, across both publisher and CLI resources. Once a resource has been published, its ID SHALL NOT change.

#### Scenario: ID already used by the CLI

-   **WHEN** a group member creates the translation `eng_kjv`, which the CLI sync registered
-   **THEN** the request is rejected with `409` and the code `id_taken`

### Requirement: Immutable revisions

Every content or metadata change SHALL create a new revision with the next number for its resource. A revision's files and metadata SHALL NOT change once it has been submitted. A revision that only changes the metadata of an earlier version SHALL reuse the parsed content of that version without parsing again.

#### Scenario: Change a license notice

-   **WHEN** a member creates a revision from the live version and replaces only `metadata.json`, with another `licenseNotice`
-   **THEN** the revision becomes `ready` without any source file being parsed again, and publishing it changes only the files that contain the notice

### Requirement: Uploads

A revision SHALL accept files through presigned R2 `PUT` URLs, as inline content of up to 5 MB per file, or by a fetch from an `https` URL. Fetched archives SHALL be limited to 200 MB, 2,000 entries and 1 GB uncompressed. A file SHALL have at most 10 MB, and a revision at most 500 MB. URLs whose host is an IP literal SHALL be rejected.

#### Scenario: Zip bomb

-   **WHEN** an imported zip would expand to more than 1 GB
-   **THEN** the import stops, nothing is added to the revision, and the response names the limit

#### Scenario: Missing upload

-   **WHEN** a member submits a revision, but never uploaded a file that they requested an upload URL for
-   **THEN** the request is rejected with `409` and the code `upload_missing`, which lists the paths, and the revision stays open

### Requirement: Source repository

Submitting a revision SHALL store its files permanently as a source version of the resource, with the same number as the revision. The version and its manifest (every file's path, size and server-computed SHA-256) SHALL be rows in Postgres, created in one transaction together with the revision's state change and the audit entry. File contents SHALL be stored in the R2 bucket `fubapi-sources`, once per SHA-256, and shared between versions. No version row SHALL refer to a blob that isn't in R2. Every submitted version SHALL be kept, whether its import succeeded or failed, and whether or not the resource is published, unpublished, deleted or moved to another group.

#### Scenario: Older versions stay available

-   **WHEN** a group submits the BSB as versions 1, 2 and 3, and publishes version 3
-   **THEN** versions 1, 2 and 3 are all listed under the resource's sources, and each can be downloaded as a zip with exactly the files that were submitted for it

#### Scenario: One book changed

-   **WHEN** version 4 is created from version 3 and only `GEN.usfm` is replaced
-   **THEN** version 4's manifest lists all 66 books plus `metadata.json`, and the only new blob stored is the new `GEN.usfm`

#### Scenario: Crash while committing

-   **WHEN** the commit step fails after uploading some blobs but before its database transaction commits
-   **THEN** no version row exists for the revision, and retrying the step creates the version exactly once

#### Scenario: Two submits at once

-   **WHEN** two revisions of the same resource are submitted at the same moment
-   **THEN** one is accepted and the other gets `409 job_in_progress`. After it's submitted again, they have different version numbers, and each version's file list is complete

#### Scenario: Failed import kept

-   **WHEN** a submitted revision fails validation
-   **THEN** its source version is still stored, with an import state of `failed`

#### Scenario: Resource deleted

-   **WHEN** a member deletes a resource
-   **THEN** its files are removed from the API, and all of its source versions remain in the repository

### Requirement: Source versions as a starting point

A member SHALL be able to create a revision from any earlier source version of the resource. The revision SHALL start with that version's files, so that only changed files need to be uploaded.

#### Scenario: Edit one file of an old version

-   **WHEN** a member creates a revision from version 2, replaces `PSA.usfm` and submits it
-   **THEN** the new version holds version 2's files with the new `PSA.usfm`, and nothing else was uploaded again

### Requirement: Source access

Group members and admins SHALL be able to list a resource's source versions and download a version's file list, a single file or a whole version as a zip. When a resource's `sources_visibility` is `public`, anyone SHALL be able to do the same, without signing in.

#### Scenario: Non-member, group-only sources

-   **WHEN** a signed-in user outside the group requests `/v1/resources/translation/BSB/sources/2/zip` and the resource's sources are group-only
-   **THEN** the publisher responds `403`

### Requirement: Source purge

Source versions SHALL be removable only by an admin's purge, which requires a reason and is written to the audit log. A purge SHALL, in one transaction, remove the version's file rows, mark the version as purged and write the audit entry. The version row SHALL remain, so its number is never reused. Blobs SHALL be deleted from R2 only by garbage collection, and only when no version or open revision refers to them. Open revisions that were started from the purged version SHALL be closed.

#### Scenario: Purge shared blob

-   **WHEN** an admin purges version 2, and version 3 shares 60 of its files
-   **THEN** after the next garbage collection only the blobs used by version 2 alone are gone, and version 3 can still be downloaded in full

#### Scenario: Garbage collection races a commit

-   **WHEN** garbage collection picks a blob that no version uses, while a new submit contains a file with the same contents
-   **THEN** either the blob is kept because the new version now refers to it, or the commit stores the blob again before creating its version. The new version is never left referring to a deleted blob

### Requirement: Validation

Submitting a revision SHALL start an import job. The job SHALL validate the metadata against the existing metadata schemas, require a `licenseUrl`, parse every source file with the `@helloao/tools` parsers, and check the books against the canon. The revision SHALL become `ready` with a report of warnings, or `failed` with a report of errors that name each file and location.

#### Scenario: Unknown book

-   **WHEN** a USFM file has `\id XYZ`
-   **THEN** the revision fails, with an error that names the file and the book ID `XYZ`

#### Scenario: The same text as USFM and as USX

-   **WHEN** one revision has a book as USFM, and another one has the same book as the USX that BibleMultiConverter makes of that USFM
-   **THEN** both have the same content, apart from text that BibleMultiConverter loses or that isn't part of a verse (such as the names of speakers)

#### Scenario: Missing license

-   **WHEN** `metadata.json` has no `licenseUrl`
-   **THEN** the revision fails with the code `license_required`

#### Scenario: Damaged or hostile file

-   **WHEN** a file is cut off, malformed, or made to take the parsers very long
-   **THEN** the job still ends within the time limit of its steps, with the revision `ready` or `failed` and a report

#### Scenario: Identical content

-   **WHEN** a revision's parsed content and metadata hash the same as the live revision's
-   **THEN** the revision is `ready` and marked `unchanged`, and publishing it is rejected with `409`

### Requirement: Audio

A revision of a translation or a commentary SHALL be able to have a recording of any chapter for any number of readers, as MP3 files at `audio/{reader}/{book}/{chapter}.mp3`, and the timings of its verses in the format of the API. They SHALL be kept, compared, previewed, published and rolled back with the rest of the version. The links in the API SHALL be absolute, and lead to the API that they are in.

#### Scenario: Add a reader

- **WHEN** a member adds recordings and timings of a new reader to a version, and publishes it
- **THEN** the chapters have the audio link and the timings of that reader, next to those of the other readers
- **AND** each recording is in the bucket before the chapter that links to it

#### Scenario: Timings that don't match

- **WHEN** the timings of a chapter have another number of verses than the chapter
- **THEN** the report has a warning with the reader, the book and the chapter, and the version can be published

#### Scenario: Update of the text

- **WHEN** an automatic update changes the text of a translation that has audio
- **THEN** the audio stays, and doesn't count as a change that was made here

### Requirement: Commentaries

A member SHALL be able to publish a commentary from CSV files, the XML files of Tyndale's open resources, and SWORD modules. The published files SHALL be the same as the CLI's. Notes, introductions and profiles SHALL be part of the report, the preview and the comparison. Commentaries SHALL be able to have audio like translations, and one without audio SHALL have no fields for it.

#### Scenario: Book in several files

- **WHEN** the notes and the introduction of a book are in different files
- **THEN** the published book has both

#### Scenario: Part of a file can't be used

- **WHEN** a file has a chapter that doesn't exist, or a second introduction to the same book
- **THEN** the report says so with the name of the file

#### Scenario: Changed introduction

- **WHEN** only the introduction to a chapter is different from the version before
- **THEN** the comparison shows this chapter with the words that were added and removed

### Requirement: Datasets

A member SHALL be able to publish a dataset from JSON files in the shape of the API, with chapters, people, places, events, groups, lexicon entries and categories. The published files SHALL be the same as the CLI's. The files of a published dataset SHALL give the same dataset again. The report, the preview and the comparison SHALL include the entities.

#### Scenario: Field that the API doesn't have

- **WHEN** a person has a field that isn't in the documented format
- **THEN** it's left out, and the report has a warning with its name

#### Scenario: Entities without books

- **WHEN** a dataset has people, places or events, but no books
- **THEN** the API has chapters that list who and what is in them

#### Scenario: Changed entity

- **WHEN** one person is different from the version before
- **THEN** the comparison names this person, and shows the fields that are different

### Requirement: Texts of authors

A member SHALL be able to publish an author with texts, from the files that the CLI's `import-texts` reads and recordings of the parts. The published files SHALL be the same as the CLI's. When an author changes in an API, the files of the other authors in that API that mention the author SHALL be updated without a new version of them. Nothing in the free API or in a preview SHALL mention an author who is only in the private API, except to the group of that author.

#### Scenario: Translation of a text

- **WHEN** an author is published whose text is a translation of a text of another author in the same API
- **THEN** both texts link to each other, although nobody published the other author again

#### Scenario: Credit to an unknown author

- **WHEN** a member publishes a text that credits an author who isn't in one of its APIs
- **THEN** publishing is rejected with `409`, and the response has the ID of that author

#### Scenario: Take out a credited author

- **WHEN** a member who isn't an admin takes out an author who is credited in a text of another author
- **THEN** it is rejected with `409`, and nothing changes

### Requirement: Proposals

Anyone who is signed in SHALL be able to propose audio for a translation, a commentary or an author that they can see, without getting access to its sources, revisions or group. Only members of its group and admins SHALL be able to accept or decline it. Accepting SHALL make a new revision that isn't published by itself. Until a proposal is accepted, its files SHALL NOT be in the source repository.

#### Scenario: Accept a proposal

- **WHEN** someone outside of the group sends recordings of a chapter, and a member accepts them
- **THEN** there is a new revision with the files of the newest good version and the recordings, and what is live doesn't change until it's published

#### Scenario: Not for everybody

- **WHEN** someone who is neither its maker nor in the group asks for a proposal
- **THEN** the response is the same as for one that doesn't exist

#### Scenario: Nobody decides

- **WHEN** a proposal has waited for 60 days
- **THEN** it expires, and its files are deleted

### Requirement: Preview

A member SHALL be able to view the generated API files of any ready revision before publishing it, served by the publisher under `/preview/{revision}/api/`. The links inside preview files SHALL point to other preview files.

#### Scenario: Preview a chapter

-   **WHEN** a member requests `/preview/{rev}/api/{id}/GEN/1.json` for a ready translation revision
-   **THEN** they receive Genesis 1 as the API would serve it, with `nextChapterApiLink` starting `/preview/{rev}/api/`

A member SHALL be able to make a link to a preview that works without a credential, also from other websites, for 7 days. It SHALL stop working when its maker can no longer read the revision. The dashboard SHALL show previews in Seed Bible with such a link.

#### Scenario: Open a preview in Seed Bible

-   **WHEN** a member makes a preview link, and Seed Bible opens it
-   **THEN** Seed Bible can read `books.json` and every chapter it links to, and the links inside the files have the link's token instead of the revision's ID

### Requirement: Publish output matches the CLI

Publishing SHALL write to the configured S3 destination exactly the files that `import-translations` followed by `upload-api-files` produce for the same sources and generation options.

#### Scenario: Golden comparison

-   **WHEN** the test fixture translation is published to a local destination by the publisher and generated by the CLI
-   **THEN** both file trees have the same paths and byte-identical contents, `available_translations.json` included

### Requirement: Content hashes

Every published translation, commentary, dataset and book SHALL have a `sha256` that covers all of its published content. The publisher and the CLI SHALL compute it with the same shared function, and SHALL ignore any `sha256` in the source metadata.

#### Scenario: One book changes

-   **WHEN** a new revision changes the text of one book
-   **THEN** the `sha256` of that book and of the translation change, and the `sha256` of every other book stays the same
-   **AND** the files of the other books' chapters stay the same, because the files of chapters don't include the `sha256` of their book or translation

### Requirement: Safe publish order

A publish SHALL upload the resource's new files first, then the merged files, and only then delete files that the resource no longer produces. Files whose contents haven't changed since the resource's last publish SHALL NOT be uploaded again.

#### Scenario: Book removed in a new revision

-   **WHEN** a new revision drops the book `TOB` and is published
-   **THEN** the `TOB` chapter files are deleted only after the new `books.json` and `available_translations.json` are in the bucket

### Requirement: Publish targets

A resource SHALL have one or more targets, `free` (the Free Use Bible API) or `private` (the private API), which are chosen when it is created. A resource with the target `free` SHALL also have `private`, unless an admin makes an exception. Publishing SHALL send the same version to every target, and SHALL finish the others if one fails. A resource that was published without `free` SHALL need an admin's approval before it is published there. A resource that isn't meant and approved for `free` SHALL only be visible to its group and to admins, and SHALL NOT have preview links or public sources.

#### Scenario: A private translation is made free

-   **GIVEN** a translation that is only published in the private API, in a group that needs no approval
-   **WHEN** an owner adds the target `free`
-   **THEN** an approval request is created, and the free API doesn't change until an admin approves it

#### Scenario: One target fails

-   **WHEN** a version is published to both targets, and the bucket of the free API refuses it
-   **THEN** the private API has the version, the job says which target failed, and publishing the version again only uploads to the free API

### Requirement: One writer of merged files

For a destination with a publisher configured, the publisher SHALL be the only writer of the merged files. It SHALL build them from the merged fragments of every publication in that destination, from both the publisher and the CLI. Rebuilds SHALL take a lease on the destination, so that parallel rebuilds can't lose entries. The publisher SHALL refuse to publish to a bucket that already has merged files until the CLI has registered what it published there.

#### Scenario: Two groups publish at once

-   **WHEN** two new translations from different groups finish publishing within the same second
-   **THEN** `available_translations.json` lists both of them

#### Scenario: CLI item updated

-   **WHEN** the CLI sync reports a changed fragment for a translation that it manages
-   **THEN** the publisher rebuilds `available_translations.json` with the new entry and keeps every entry that the publisher manages

### Requirement: One active job per resource

At most one import or publish job SHALL be queued or running for each resource at any time.

#### Scenario: Double publish

-   **WHEN** a member starts a publish while a publish of the same resource is running
-   **THEN** the second request is rejected with `409` and the code `job_in_progress`, and the response includes the ID of the running job

### Requirement: Version notes

A revision SHALL have an optional note that says what changed. Members SHALL be able to change it until the revision is submitted. The dashboard SHALL show it with the version, its changes, its approval request, and before it's published.

#### Scenario: Note of a submitted revision

-   **WHEN** an editor changes the note of a revision that was submitted
-   **THEN** they get `409 revision_not_open`, and the note stays the same

### Requirement: Comparing versions

A member SHALL be able to compare a revision with the version before it, and with the live one. The comparison SHALL show the metadata, books, chapters and verses that are added, changed or removed, and differences in headings, footnotes and formatting. The dashboard SHALL highlight the words that are different.

#### Scenario: Compare with the version before

-   **WHEN** version 2 has another word in Ruth 1:2 and another footnote in Ruth 1:3
-   **THEN** only Ruth changes, with chapter 1. The comparison has verse 2 with its text before and after, and the footnote of verse 3. Verse 3 itself isn't listed

### Requirement: Approval of new resource IDs

When a group has `requires_approval` set, its first publish of a resource SHALL wait for an admin to approve it. Later revisions of an approved resource SHALL NOT need approval.

#### Scenario: First publish

-   **WHEN** an editor of a group that requires approval publishes their new translation for the first time
-   **THEN** an approval request is created, nothing goes to S3, and the publish starts as soon as an admin approves it

An admin SHALL be able to revoke an approval with a reason. That SHALL take the resource out of the API, and its next publish SHALL need a new approval.

#### Scenario: Revoke an approval

-   **WHEN** an admin revokes the approval of a published translation
-   **THEN** its files are removed from the API, its ID stays the same, and publishing it again creates an approval request

### Requirement: Rollback, unpublish and delete

Members SHALL be able to publish any earlier ready revision of a resource again (rollback). They SHALL be able to unpublish a resource, which deletes its files and removes it from the merged files. Deleting a resource SHALL unpublish it and hide it, and keep its parsed files and builds for 30 days so that an admin can restore it quickly. Its source versions SHALL be kept (see Source repository).

#### Scenario: Rollback

-   **WHEN** a member publishes revision 3 of a resource whose live revision is 5
-   **THEN** the API serves revision 3's content, and revision 5 is marked `superseded`

### Requirement: Moving resources from the CLI

An admin SHALL be able to adopt a CLI-managed resource into a group. After that, `GET /v1/system/owned-ids` SHALL include the resource, and the CLI sync SHALL leave its files in that destination alone.

#### Scenario: Adopted translation

-   **WHEN** an admin adopts `eng_web` into group A, and the CLI sync runs afterwards
-   **THEN** the sync logs that it skipped `eng_web`, and it uploads or deletes none of `eng_web`'s files

### Requirement: Automatic updates

Members SHALL be able to connect a translation with a source that offers it, and choose whether its updates are published automatically, wait for a review, or are ignored. The publisher SHALL check the sources every night, and turn each change into a revision. It SHALL keep files that were only changed here. It SHALL NOT publish an update automatically if books, chapters or many verses are missing, many verses have changed, the license is different, a file was changed here, the import has more warnings, or an approval is needed. It SHALL NOT unpublish anything by itself.

#### Scenario: Small correction

-   **WHEN** a source corrects a verse of a translation with the mode `publish`
-   **THEN** the correction is published, and the audit log says that it was made automatically

#### Scenario: Missing chapters

-   **WHEN** a source's new version lacks a chapter
-   **THEN** the update waits for a review with that reason, and the API stays the same

#### Scenario: Changed on both sides

-   **WHEN** a member has changed one book, and the source changes another one
-   **THEN** the update has both changes, and waits for a review

#### Scenario: Broken list

-   **WHEN** a source's list has less than half of the translations that it had before
-   **THEN** the list isn't used, and the error is shown to admins
