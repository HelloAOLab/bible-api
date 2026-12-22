## Purpose

Lets the CLI sync and the hosted publisher publish to the same destination without overwriting each other's entries in the merged files.

## MODIFIED Requirements

### Requirement: Incremental uploads

For each destination, the sync SHALL record the content hash and generator version of every uploaded item, and SHALL only generate and upload the items whose content or generator version changed. Merged files such as `available_translations.json` SHALL be rebuilt from every synced item whenever they change. Files for removed items SHALL only be deleted after the merged files no longer link to them. Zip destinations SHALL be rewritten from scratch whenever anything changes.

When a destination's config has a `publisher`, the sync SHALL NOT upload merged files to that destination. It SHALL send each changed or removed item's merged fragment, content hash and generator version to the publisher. It SHALL then ask the publisher to rebuild the merged files, and SHALL delete its stale files only after that rebuild has succeeded.

#### Scenario: Output matches a full generation

-   **WHEN** the sync uploads a set of translations to a local directory
-   **THEN** the files are identical to the ones that `import-translations` followed by `upload-api-files` produce for the same sources

#### Scenario: Destination with a publisher

-   **WHEN** the sync uploads a changed translation to a destination that has a `publisher`
-   **THEN** it uploads the translation's own files, sends its fragment to the publisher, and uploads no `available_*.json` file itself

#### Scenario: Publisher unreachable

-   **WHEN** the publisher can't be reached during a sync
-   **THEN** the sync fails for that destination and deletes no files, and the state it recorded lets the next run send the fragments again

## ADDED Requirements

### Requirement: Skip publisher-owned resources

When a destination has a `publisher`, the sync SHALL get the list of resource IDs that the publisher owns before it uploads anything to that destination. It SHALL neither upload, change nor delete the files of those resources there, and SHALL log each one it skips. Other destinations in the config SHALL still get them.

#### Scenario: Adopted translation

-   **WHEN** the publisher owns `eng_web` and the sync runs with a source directory that contains `eng_web`
-   **THEN** `eng_web` is not uploaded, and none of its files in the destination are changed or deleted
