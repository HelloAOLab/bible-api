## Context

The published API is a static tree of JSON files in `s3://ao-bible-api/api/...`. `helloao-cli` produces it in these steps:

1. **Parse.** `generateDataset()` in `@helloao/tools/generation/dataset.ts` parses USFM, USX, Codex, commentary CSV, Tyndale XML and SWORD sources into `DatasetOutput`. It has no Node dependencies, and its `DOMParser` is passed in. USFM is first converted to USX (`parser/usfm-to-usx.ts`), so both formats go through the same parser. The converter follows BibleMultiConverter, which the CLI uses to convert the USFM that it downloads, but which needs Java. Both fix the same common mistakes in the USFM first (`parser/usfm-preprocessing.ts`).
2. **Store.** The parsed output goes into a SQLite database through Prisma and `better-sqlite3` (`helloao-cli/db.ts`).
3. **Generate.** `generateApiForDataset()` and `generateFilesForApi()` (`@helloao/tools/generation/api.ts`) turn a `DatasetOutput` into `OutputFile`s. Most files belong to one item (a translation, commentary or dataset). A few are _mergable_ (`available_translations.json` and friends), and those combine fragments from every item.
4. **Sync.** `sync-upload.ts` keeps one row per (destination, item) in `SyncUpload` with the item's hash, generator version, uploaded paths and merged-file fragment. It uploads only the items that changed, rebuilds the merged files from every fragment, and deletes stale files only after no merged file links to them.

The publisher must reproduce steps 1, 3 and 4 inside Cloudflare Workers. It must let groups of users manage their own items, and it must not break the existing CLI pipeline, which keeps publishing the roughly 1,000 sourced translations into the same bucket.

## Goals / Non-Goals

**Goals**

- Self-service create, update, preview, publish, unpublish, delete and roll back of translations, commentaries and datasets.
- Output identical to the CLI's output for the same input, so clients cannot tell who published a file.
- Group-scoped permissions, platform admins, and a full audit trail.
- An MCP interface that is a first-class client: an agent can do anything a person can do from the dashboard, within the same permissions.
- Safe coexistence with `helloao-cli sync` in the same bucket.
- A clean upgrade path toward one pipeline, by moving resources from the CLI into the publisher one at a time.

**Non-Goals (this change)**

- Converting, cutting or aligning audio. Recordings have to be MP3 files with one chapter each, and timings are made elsewhere.
- Typesense search indexing, `bible.db` and `api.zip` for service-managed resources (later changes, after phase 7).
- Public self sign-up of groups, billing and quotas beyond rate limits.
- Editing verse text in the browser. The unit of change is an uploaded source bundle.

## Architecture

```
            ┌──────────────┐   ┌─────────────────┐   ┌──────────────────┐
            │  Dashboard   │   │  MCP clients    │   │ Scripts / CLI    │
            │ (TanStack    │   │ (Claude, etc.)  │   │ (PAT / admin)    │
            │  SPA)        │   │                 │   │                  │
            └──────┬───────┘   └────────┬────────┘   └────────┬─────────┘
   Supabase JWT    │      OAuth 2.1 / PAT│               PAT    │
                   ▼                    ▼                      ▼
   ┌────────────────────────────────────────────────────────────────────────┐
   │ publisher Worker (Hono)                                                │
   │  auth ─► Principal{userId, isAdmin, memberships, scopes, via}          │
   │  /v1 REST adapter ─┐                                                   │
   │  /mcp MCP adapter ─┼─► service layer ─► policy.can(principal, action)  │
   │  /oauth/* (MCP)    ┘        │                                          │
   │  /preview/{rev}/api/** (serves build output from R2)                   │
   └───────┬─────────────────────┼──────────────────────────┬───────────────┘
           │ Hyperdrive          │ Workflows                │ R2
           ▼                     ▼                          ▼
   ┌───────────────┐   ┌───────────────────────────┐   ┌──────────────────────┐
   │ Supabase      │   │ ImportRevision            │   │ fubapi-publisher-    │
   │ Postgres      │◄──│ PublishRevision           │──►│ staging              │
   │ (control      │   │ UnpublishResource         │   │ uploads/ parsed/     │
   │  plane)       │   │ RebuildMergedFiles        │   │ builds/              │
   │ Supabase Auth │   └─────────────┬─────────────┘   └──────────────────────┘
   └───────────────┘                 │ aws4fetch (SigV4)
                                     ▼
                       ┌─────────────────────────────┐
                       │ S3 ao-bible-api /api/**     │◄── helloao-cli sync
                       │ (+ CDN in front)            │    (item files only;
                       └─────────────────────────────┘     sends fragments)
```

The **source repository** keeps every source bundle ever submitted for every resource, each as a numbered version (decision 14). Its manifests are rows in Postgres, and the file contents are in a second R2 bucket, `fubapi-sources`.

The REST and MCP adapters stay thin: they parse input, call the same service function, and format the result. Every authorization decision is made in `policy.ts`, so neither adapter can be looser than the other.

## Decisions

### 1. Supabase Postgres stores the control plane; R2 stores the blobs

Postgres holds metadata, permissions, state and merged-file fragments. Verse text never goes into Postgres. Every translation stored as rows would mean tens of millions of rows. The CLI's SQLite database exists only to feed generation, and the publisher can generate from parsed bundles instead. Blobs go to R2, which is free to read from a Worker and is S3-compatible for presigned uploads:

| R2 key                                                          | Contents                                                                                                                                                                                      |
| --------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `uploads/{revisionId}/source/{path}`                            | Files of an open revision, waiting to be submitted. They move into the source repository on submit, and a lifecycle rule removes files from revisions that were never submitted after 60 days |
| `parsed/{revisionId}/meta.json`                                 | The resource metadata as parsed, with its validation report                                                                                                                                   |
| `parsed/{revisionId}/books/{bookId}.json.gz`                    | One `DatasetTranslationBook` (or commentary/dataset book) with its chapters                                                                                                                   |
| `builds/{revisionId}/outline.json.gz`                           | What the files of one book need to know about the others: their info, hashes, and the number of verses of each chapter                                                                        |
| `builds/{revisionId}/{generatorVersion}/books/{bookId}.json.gz` | All generated files of one book, with their hashes                                                                                                                                            |
| `builds/{revisionId}/{generatorVersion}/files/{path}`           | The complete files, which are too large to keep with the others                                                                                                                               |
| `builds/{revisionId}/{generatorVersion}/manifest.json.gz`       | The list of output paths with their sha256, and the item's merged-file fragment                                                                                                               |

Everything in `fubapi-publisher-staging` can be regenerated from the source repository, so it may be cleaned up at any time. A lifecycle rule deletes `builds/` after 30 days, and a build that is needed later is made again. The sources themselves are kept permanently in `fubapi-sources` (decision 14).

Revisions are immutable. A preview is made from the same parsed books by the same code as the published files, and differs only in the prefix of its links.

_Considered:_ Supabase Storage for the blobs. It works, but every Worker read leaves Cloudflare's network, and its upload size limits are lower. R2 stays inside Cloudflare.

### 2. Postgres schema

Drizzle ORM with `postgres.js` over Hyperdrive (decision 15). The schema is written once in TypeScript (`packages/publisher/src/db/schema.ts`). `drizzle-kit generate` turns it into reviewed SQL migrations under `packages/publisher/migrations`, so the query types and the database can't drift apart. The tables below are written as SQL for readability.

```sql
-- people
profiles        (user_id uuid pk → auth.users, display_name, is_admin bool default false, created_at)

-- groups
groups          (id uuid pk, slug text unique, name, description,
                 requires_approval bool default true,   -- see decision 9
                 created_by uuid, created_at, archived_at)
group_members   (group_id, user_id, role group_role /* 'owner' | 'editor' */, added_by, created_at,
                 pk (group_id, user_id))
group_invites   (id uuid pk, group_id, email text (lowercase), role group_role, token_hash, invited_by,
                 expires_at, accepted_by, accepted_at)

-- content
resources       (kind resource_kind /* translation | commentary | dataset | author */, id text,
                 group_id uuid → groups, origin text /* 'publisher' | 'cli' */,
                 status text /* draft | published | unpublished | deleted */,
                 sources_visibility text /* group | public */,
                 live_revision_id uuid null, approved_by uuid null, approved_at,
                 created_by, created_at, updated_at,
                 pk (kind, id))
revisions       (id uuid pk, kind, resource_id, number int,          -- 1, 2, 3 … per resource, given out when it's created
                 from_version int null,                               -- files copied from this source version
                 message text,                                        -- what changed, like a commit message
                 state text /* open | queued | processing | ready | failed | published | superseded | purged */,
                 content_sha256 text, unchanged bool,
                 report jsonb,                                        -- books, counts, errors and warnings
                 parsed_books jsonb,                                  -- [{bookId, key}] in the staging bucket
                 created_by, created_at, submitted_at, finished_at, unique (kind, resource_id, number))
revision_files  (revision_id, path, size,                            -- only while a revision is open
                 upload_key text null, sha256 text null,              -- an upload, or a blob of an earlier version
                 pk (revision_id, path))

-- publishing (mirrors SyncUpload / SyncPendingDelete / SyncDestination)
publications    (destination text, kind, resource_id, revision_id uuid null,
                 sha256 text, generator_version text,
                 files json,                                          -- {path: sha256}, null if the hash isn't known
                 merged json,                                         -- json keeps the order of the keys, jsonb doesn't
                 changing_job_id uuid null,                           -- the job that is overwriting the files
                 published_at, pk (destination, kind, resource_id))
pending_deletes (destination, path, kind, resource_id,
                 request bigint,                                      -- the rebuild that has to come first
                 pk (destination, path))
destinations    (url text pk, requested bigint, built bigint,         -- counts the changes, and how far the merged files are
                 empty_files json, lease_holder uuid, lease_expires_at timestamptz, built_at)
approvals       (id uuid pk, kind, resource_id, revision_id,
                 state text /* pending | approved | rejected | withdrawn | revoked */,
                 requested_by, requested_at, decided_by, decided_at, reason)
                 -- partial unique index: one pending request per resource

-- operations
jobs            (id uuid pk /* also the ID of the workflow */, type text, kind, resource_id, revision_id,
                 state text /* queued | running | succeeded | failed */,
                 steps_done int, steps_total int, error text, created_by, created_at, finished_at)
                 -- partial unique index: one active job per (kind, resource_id)
-- source repository (decision 14): manifests live here, file contents live in R2
source_versions (kind, resource_id, number int,                       -- same number as the revision
                 revision_id uuid unique, from_version int null,
                 source_format text, message text,
                 import_state text, processor_version text, content_sha256 text,
                 file_count int, total_bytes bigint, created_by uuid, created_at,
                 purged_at, purged_by, purge_reason,
                 pk (kind, resource_id, number),
                 fk (kind, resource_id) → resources)
source_version_files
                (kind, resource_id, number, path text,
                 sha256 text → source_blobs on delete restrict, size bigint,
                 pk (kind, resource_id, number, path),
                 fk (kind, resource_id, number) → source_versions)
                 -- index on (sha256), to find every version that uses a blob
source_blobs    (sha256 text pk, size bigint, first_seen_at, last_claimed_at,
                 stored_at null, deleting_at null)                    -- stored_at: once it's in R2

api_tokens      (id uuid pk, user_id, name, prefix text, token_hash text unique,
                 scopes text[], group_ids uuid[] null, expires_at, last_used_at, revoked_at, created_at)
audit_log       (id bigserial pk, at timestamptz, actor_user_id uuid, via text /* web | api | mcp | system */,
                 token_id uuid null, client_name text null, action text, group_id uuid null, target text, details jsonb)
```

Resource IDs are the public API IDs (`eng_kjv`, `tyndale`, `open-cross-ref`), so `(kind, id)` is the primary key. Translation IDs must match `^[a-z]{3}_[a-z0-9]{2,12}$`, and the language prefix must be a known ISO 639-3 code. Commentary and dataset IDs must match `^[a-z0-9][a-z0-9-]{1,63}$`. Once a resource has been published, its ID can't be changed.

Row-level security is enabled on every table with **no** policies for the `anon` and `authenticated` roles, so Supabase's auto-generated Data API (PostgREST) exposes nothing. The Worker connects through Hyperdrive as a dedicated `publisher_app` role with table grants. That role has the only policy, which allows everything, because row-level security applies to it too. Its grants leave out changing or deleting audit entries, and changing the files of a source version. It reads people's email addresses through one `SECURITY DEFINER` function in a private schema, and can't read `auth.users` itself. Hyperdrive's query cache has to be off, or a removed member could keep their access for up to a minute. _Considered:_ putting authorization in RLS, by setting `request.jwt.claims` per transaction. It would split the policy between SQL and TypeScript. PATs and MCP tokens aren't Supabase JWTs anyway, so the Worker would still have to translate them. One policy module in TypeScript is easier to test and to audit.

### 3. Authentication: three credential types, one Principal

| Credential                                                | Used by                               | How the Worker verifies it                                                                                                                |
| --------------------------------------------------------- | ------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Supabase access token (JWT)                               | Dashboard                             | `jose.jwtVerify` against the project's JWKS (`/auth/v1/.well-known/jwks.json`, cached), with `iss`, `aud=authenticated` and `exp` checked |
| Personal access token `fubp_<32 random bytes, base64url>` | Scripts, CI, headless agents, the CLI | SHA-256 lookup in `api_tokens`; not revoked, not expired                                                                                  |
| MCP OAuth access token                                    | Interactive MCP clients               | `@cloudflare/workers-oauth-provider` (grants in KV); the grant holds the user, the scopes, the groups and the client's name               |

Each credential resolves to the same `Principal`: `{ userId, isAdmin, memberships: Map<groupId, role>, scopes, tokenGroupIds?, via }`. Memberships and `is_admin` are read from Postgres **on every request**, not taken from token claims. Removing someone from a group takes effect at once, even for tokens they already hold.

Scopes narrow what a token can do. They never grant more than the user's role allows. The scopes are `read`, `write` (create resources and revisions), `publish` (publish, unpublish, roll back), `members` (manage group members) and `admin` (only works for admins). A PAT can also be limited to a list of groups.

**MCP OAuth.** The MCP authorization spec expects OAuth 2.1 with PKCE and dynamic client registration. The Worker acts as that authorization server through `workers-oauth-provider`. `/oauth/authorize` is served by the Worker itself, without the dashboard and without JavaScript. The user signs in with their email address and password, which the Worker passes to Supabase, then chooses the scopes and groups to grant on a consent screen. The `admin` scope is only offered to admins, and is never ticked by default. The Supabase session is kept in an HttpOnly cookie that only this page reads. Clients can be known by a client ID metadata document or by dynamic registration. Users can list and disconnect their clients with `/v1/connections`. Supabase now also offers an OAuth 2.1 server. If it becomes generally available and supports dynamic client registration, the Worker can accept its tokens instead, and the policy layer doesn't change. That decision only touches `src/oauth`.

### 4. Authorization policy

Group membership has two roles. Product-wide there is one flag: `profiles.is_admin`.

| Action                                                  | Admin                                                       | Group owner     | Group editor    | Any signed-in user     |
| ------------------------------------------------------- | ----------------------------------------------------------- | --------------- | --------------- | ---------------------- |
| Read published resource metadata                        | ✓                                                           | ✓               | ✓               | ✓ (it's public anyway) |
| Read drafts, revisions, reports, previews               | ✓                                                           | own group       | own group       | –                      |
| Create resource, create/upload/submit revision          | ✓                                                           | own group       | own group       | –                      |
| Publish, unpublish, roll back                           | ✓                                                           | own group\*     | own group\*     | –                      |
| Delete resource (unpublish, then hide)                  | ✓                                                           | own group       | own group       | –                      |
| Invite/remove members, change roles, group settings     | ✓                                                           | own group       | –               | –                      |
| Create/archive groups, move a resource to another group | ✓                                                           | –               | –               | –                      |
| Approve a group's first publish, or revoke an approval  | ✓                                                           | –               | –               | –                      |
| Grant/revoke admin, read the full audit log             | ✓                                                           | own group's log | own group's log | –                      |
| Modify `origin = 'cli'` resources                       | ✓ (by adopting it, decision 8; moving it needs no adoption) | –               | –               | –                      |

\* subject to `requires_approval` (decision 9).

A group can't be left without an owner: the last owner can't leave or be demoted. All of this lives in one `can(principal, action, target)` function, tested with a table-driven spec that walks the matrix above.

### 5. The revision pipeline

```
 create_revision ─► upload files ─► submit ─► [ImportRevision] ─► ready ─► preview ─► publish ─► [PublishRevision] ─► published
      (open)        (presigned PUT,         queued/processing     │  (build cached     │
                     inline, or URL)                              ▼   in R2)           ▼
                                                               failed             superseded (older live revision)
```

**Upload.** A new revision can start empty, or start with every file of an earlier source version (`from_version`). Then only the changed files need uploading. For example, to fix a typo in Genesis you replace just `GEN.usfm`. There are three ways to get files into a revision. A file's `path` is its path inside the bundle, such as `metadata.json` or `GEN.usfm`.

- `PUT` to a presigned R2 URL, valid for 15 minutes. This is the best way for big files, and the dashboard uses it.
- Inline content in the request, up to 5 MB per file. This suits MCP agents that write USFM themselves.
- `import_from_url` with an `https` URL to a `.zip` or a single file, fetched by the Worker during the request. Limits: 200 MB, 20 s, no IP-literal hosts, at most 2,000 entries, and 1 GB uncompressed. Redirects are followed one at a time, and each one is checked. If anything is wrong, the response names the limit and the revision stays as it was.

A file can have at most 10 MB, because parsing takes about 40 times its size in memory. A revision can have 500 MB in 2,000 files, of which 400 can be parsed. The limits are in `packages/publisher/src/limits.ts`. Submitting fails with `upload_missing` if a file with an upload URL was never uploaded, and the revision stays open.

**ImportRevision workflow.** A Cloudflare Workflow retries each step on its own and saves step results, so a failed step doesn't redo the steps before it. 0. `commit-sources`: store the submitted files as a new version in the source repository (decision 14). From here on, all steps read the files from the repository, not from staging. If this fails for good, the revision is open again, so it can be submitted once more.

1. `validate-manifest`: check that `metadata.json` matches `InputTranslationMetadata` (or the commentary or dataset metadata), that the ID matches the resource, that there is a `licenseUrl` (the structured `license` is optional, as for the CLI), and which files can be parsed. If the metadata is wrong, the files are still checked, so that the report has everything.
2. `parse-file:{n}` (one step per input file, two at a time): run `generateDataset([file], new linkedom.DOMParser())` and write the books to `parsed/{file sha256}/…` in the staging bucket. Parsing one file at a time keeps memory far below 128 MB. Each step has its own database connection and closes it. Otherwise they would all stay open until the import ends.
3. `summarize`: check books against the canon (duplicates, unknown IDs, empty chapters, versification gaps), collect parser warnings, count books, chapters and verses, and compute `content_sha256`, which is the hash that the item has in the API. The revision becomes `ready`, or `failed` with its `report`.

Books outside the canon, such as front matter and glossaries, are left out with a warning. A cron job starts imports whose workflow didn't start, and ends the ones whose workflow crashed.

**Files that nobody checked.** The parsers were written for curated sources. Small files can make them run for minutes: repeated markers in one paragraph take quadratic time, and `<verse number="999999999">` reports every verse in between as missing. USX, and what USFM was converted to, is therefore checked first (`check-xml.ts`: well-formed, at most 50 levels, verse numbers up to 999, and a budget for paragraphs with many parts), and a book can have at most 1,000 chapters. The limits are several times what the largest book in the repository needs. The fuzz test covers this.

If a revision's `content_sha256` equals the live revision's, it is flagged `unchanged` and can't be published. This is the CLI's "touched but identical" rule.

**Metadata-only revisions.** Changing a name or a license notice creates a revision with `from_version` and a new `metadata.json`. Parsed files are cached by the hash of the source file, the processor version, the ID and the language, so nothing is uploaded or parsed again. No separate kind of revision is needed for this.

**Build and preview.** A build is made one book at a time, because the largest translations don't fit in a Worker's memory. The files of a book depend on the others in only a few ways: the totals, and the links to the next and previous chapter with its audio and words. The _outline_ has just those. `generateApiForDataset()` runs on the outline with the real chapters of one book, and only that book's files are kept. `complete.json` is then put together from the books as a stream. A test builds all 8 local translations this way and with the CLI, and requires the same bytes.

Previews use the same code with `pathPrefix: '/preview/{rev}'`, so links inside the files work. They're made when someone asks for a file, one book at a time, and kept with the builds. The Worker serves them read-only at `/preview/{rev}/api/**` on its own host, behind the same auth, with headers that keep browsers from running anything in them. They can move to a domain of their own later (open question 3).

People read previews in Seed Bible, which takes the address of a `books.json` instead of a translation's ID. It can't sign in, so `POST /v1/revisions/{r}/preview-link` makes a link with a random token: `/preview/fubv_…/api/**`. It has the same files, with the token in their links, and allows requests from other websites. Only the token's hash is stored, in KV, for 7 days. The link stops working earlier if its maker can no longer read the revision. Making one is in the audit log, because everyone who has the link can read the text.

**Comparing versions.** `GET /v1/revisions/{r}/diff` compares the parsed books with those of the live revision, or with `against=previous`, with the last version before it that has any. It says which metadata, books, chapters and verses change. `…/diff/{book}` has every difference in one book, with the text before and after. It compares what people read: the words of a verse, its headings and its footnotes each on their own, and formatting if only that changes. So a new footnote doesn't count as a change of the verse, or of the verses after it, whose footnotes get other numbers.

**PublishRevision workflow.** One workflow for publishing, unpublishing and deleting.

1. `build-book:{id}` and `finish-build`, unless the build exists.
2. `claim-files`: mark the publication as changing. If the job fails, nothing trusts the recorded hashes any more, and the next publish compares every file with the bucket. It also takes the paths that are about to be uploaded off `pending_deletes`, and waits if they are being deleted right now.
3. `upload-book:{id}`, then `upload-lists`: `PUT` files to S3 with `aws4fetch`, skipping the ones whose hash is the same as in the last publication. `books.json` comes last, so it never lists a chapter that isn't there yet.
4. `record`: in one transaction, upsert `publications`, add the paths that are no longer produced to `pending_deletes`, set `resources.live_revision_id` and `status=published`, mark the old revision `superseded`, and count up `destinations.requested`.
5. `rebuild-merged` (decision 7).
6. `delete-stale`: delete the `pending_deletes` paths, now that no merged file links to them.

The hashes form a tree: a translation's `sha256` covers the ones of its books, which cover their chapters. Only the files about the whole translation (`available_translations.json`, `books.json` and the complete files) have hashes in them. A chapter's file doesn't have the `sha256` of its book or translation, so a change of one book leaves the files of the others as they are. The exceptions are values that a chapter's file does have: the names, license and totals of the translation (such as `totalNumberOfVerses`), and the links to the chapters next to it.

**CDN.** CloudFront is in front of `bible.helloao.org/api`, and caches files for 24 hours. The rebuild clears `/api/available_*` from its cache. The last step clears the resource's folder before it deletes files, and again afterwards, so that nothing deleted stays in the cache. If that fails, it's logged, and the publish still succeeds. The lists and `books.json` are uploaded with a `Cache-Control` of 5 minutes, because clearing the CDN doesn't reach browsers.

The order is the same as `sync-upload.ts`: new item files first, then merged files, then deletions. A reader never follows a link to a missing file.

**Rollback** publishes an older `ready` or `superseded` revision through the same workflow. **Unpublish** deletes the item's paths, removes its `publications` row and rebuilds the merged files. **Delete** unpublishes, sets `status=deleted` and keeps the parsed files and builds for 30 days, so an admin can restore it quickly. Its source versions are never deleted with it (decision 14).

**Concurrency.** A partial unique index on `jobs` allows one active job per resource. Merged files are protected by a lease on the `destinations` row, which ends by itself after 2 minutes. A rebuild stops its requests after 90 seconds, so two never write at the same time. The holder of the lease reads **all** fragments, so two publishes in parallel can't overwrite each other's entries. It remembers the value of `requested` from before it read them. Publishes that waited for the lease then see that this rebuild included them, and don't need their own. So any number of publishes at once share one or two rebuilds, without a fixed delay.

**First use of a bucket.** If a bucket already has an `available_translations.json` and the publisher has never rebuilt it, publishing is refused (`destination_not_synced`). Otherwise the first rebuild would drop everything that the CLI hasn't registered yet.

### 6. Shared code between the CLI and the Worker

Move into a new `@helloao/tools/publishing` module, with no `fs`, `path`, `stream` or `node:crypto`:

- `mergeFileContents`, `emptyLists` and the fragment-building half of `buildMergedFiles` from `sync-upload.ts` / `files.ts`.
- JSON serialization, with Web Streams instead of `Readable.fromWeb`, and synchronous sha256 through `hash.js`, with the same base64 output as today.
- `getGeneratorVersion(options, codeHashes)`. The Worker's esbuild build injects the same `__HELLOAO_CODE_HASHES__` as `tools/build.ts`, so the CLI and the publisher compute the **same** generator version for the same code. A publish after a generator change regenerates the files, as the CLI's sync does.
- `prepareDatasetForPublishing(dataset)`, which both publishers must call before `generateApiForDataset`. It keeps only the documented fields in a fixed order, sorts the content, and computes the `sha256` of each item and book, so the files don't depend on whether a dataset came from the CLI's database or straight from the parsers.
- A `Uploader`-compatible `S3FetchUploader` built on `aws4fetch`. The CLI keeps its AWS SDK uploader.

A golden test generates a fixture translation through both the CLI path (`import-translations` + `upload-api-files` into a directory) and the publisher path (with the workflow steps run in-process), and asserts that the file trees are byte-identical.

### 7. One owner for the merged files

The CLI sync and the publisher both write to `s3://ao-bible-api`. If both rebuilt `available_translations.json`, each would drop the other's entries. So, for a destination that has `publisher` configured:

- The publisher is the only writer of merged files. It builds them from **all** rows in `publications`, those with `origin='publisher'` and those with `origin='cli'`.
- The CLI sync still uploads its items' own files and records `SyncUpload` locally. Instead of uploading merged files, it calls `PUT /v1/system/publications/{kind}/{id}` with each changed item's sha256, generator version and merged fragment, and `DELETE` for removed items. It authenticates with an admin PAT that has the `admin` scope. It then calls `POST /v1/system/destinations/{dest}/rebuild` and waits for that rebuild before deleting its own stale files. That keeps the order from decision 5.
- The first time it runs, the CLI registers each item as a `resources` row with `origin='cli'` in a system group "HelloAO Core". This reserves the IDs, so no group can claim `eng_kjv`.

```jsonc
// fubapi.config.json
"destinations": [
  { "url": "s3://ao-bible-api", "s3Region": "us-east-1",
    "publisher": { "url": "https://publisher.bible.helloao.org", "tokenEnv": "FUBAPI_PUBLISHER_TOKEN" } }
]
```

_Considered:_ separate merged files, such as `available_translations.publisher.json`. That breaks clients, which expect one list. _Considered:_ the publisher reading the bucket's current merged file and patching it. That is racy, and it can't tell stale entries from live ones.

### 8. Moving resources from the CLI to the publisher

An admin can **adopt** a `cli` resource into a group: `origin` changes to `publisher` and the resource moves to that group. From then on the CLI sync gets `GET /v1/system/owned-ids` and leaves those IDs alone at this destination, with a log line. It still imports them into its database, because the config's other destinations (zip files, Typesense, `bible.db`) would lose them otherwise. The first publisher revision of an adopted resource replaces the CLI's files through the normal publish diff. Sourced translations are then kept up to date by the publisher (decision 16).

### 9. Approval guardrail for new resource IDs

Group members are trusted to update their own resources, but a new public ID shows up to every API consumer. Groups have `requires_approval` (default `true`). Under it, the **first** publish of a new resource creates an approval request. An admin approves it after a look at the preview and the license, and it's published right away. An admin who publishes it themselves needs no request. A request for another revision replaces the open one. Admins can turn the flag off for trusted groups. Later revisions of an approved resource don't need approval.

An admin can **revoke** an approval, with a reason. In one transaction, the request becomes `revoked`, the resource loses its `approved_at`, and an unpublish job is queued if it's published. The next publish needs a new approval. It's refused while a job of the resource is running, because a publish that finishes would count as approved again. The ID stays locked, because people may link to it.

### 9b. Publish targets

There are two APIs: the Free Use Bible API, and a private one that also has translations that can't be redistributed. They are two **targets** of one Worker, `free` and `private`, each with a bucket, an address and a CloudFront distribution. The names of the private one are secrets, because the repository is public.

- A resource has `targets` (where it should be), `live_targets` (where it is) and `approved_targets` (where it may go without an admin). Creating one needs an explicit choice. `free` without `private` is refused, unless an admin does it.
- `publications` already has a row for each destination, so the version of each target is known. `live_revision_id` is the version of the resource as a whole.
- A job has `publish_to` and `remove_from`. The workflow builds the files once, and then does each target on its own: claim, upload, record, rebuild the lists, delete. A target that fails doesn't stop the others. It ends up in `failed_targets`, and publishing the same version again only does what is missing.
- Changing the targets of something that is published starts a `retarget` job, with the live revision. Nothing is imported again.
- Adding `free` to something that was published without it always needs an approval, also in trusted groups. The request has the targets, and nothing changes before it's approved. Taking `free` out forgets its approval.
- A resource is **restricted** unless it's meant for `free`, and approved for it once it isn't a draft any more. Restricted ones have no preview links, no public sources, and only their group and admins can see them.

_Considered:_ a Worker and a database for each API. Then each version would have to be uploaded and approved twice, and nothing would make sure that both have the same one. _Considered:_ free-form targets in the database. The rules about what is public would then depend on data instead of types, and there is no third API.

### 10. The MCP server

- Transport: Streamable HTTP at `/mcp`, stateless, through `createMcpHandler` of the MCP SDK (version 2), wrapped by `OAuthProvider`. The `agents` package isn't needed, because nothing is kept between requests. It also accepts `Authorization: Bearer fubp_…` PATs for headless agents.
- Each tool calls the service layer with the caller's `Principal`, so the tools enforce exactly the REST permissions. The tool list is the same for every caller, and a call without permission returns a clear error.
- Tool annotations: read tools are `readOnlyHint`. `publish_revision`, `unpublish_resource`, `delete_resource`, `revoke_approval` and `purge_source_version` are `destructiveHint` and take `confirm: true`. Without it, they change nothing and return what would happen, with the code `confirmation_required`.
- Long jobs return a job right away. Agents call `get_job` until the job finishes. Progress notifications are a later improvement.
- Every call is audit-logged with `via='mcp'` and the client's name, which is the token's name for personal access tokens.
- MCP resources give agents the documents they need to produce valid input: `fubapi://docs/metadata-schema` (the JSON Schema that the import checks against), `fubapi://docs/source-formats`, `fubapi://docs/licenses` and `fubapi://docs/book-ids`. The `get_guide` tool returns the same, because many clients don't show resources to the agent.
- Files are downloaded through links to the Worker that work for 15 minutes. The permissions of whoever made the link are checked again each time it's used.

The tool list is in `specs/publishing-mcp/spec.md`.

### 11. REST surface (v1)

```
GET    /v1/me
GET    /v1/groups                       POST /v1/groups                      (admin)
GET    /v1/groups/{g}                   PATCH /v1/groups/{g}
GET    /v1/groups/{g}/members           POST /v1/groups/{g}/invites
PATCH  /v1/groups/{g}/members/{u}       DELETE /v1/groups/{g}/members/{u}
POST   /v1/invites/{token}/accept
GET    /v1/resources?group=&kind=&status=&q=
POST   /v1/resources                    GET/PATCH/DELETE /v1/resources/{kind}/{id}
POST   /v1/resources/{kind}/{id}/move   (admin)   POST …/adopt (admin)   POST …/restore (admin)
GET/PUT /v1/resources/{kind}/{id}/targets
GET/POST /v1/resources/{kind}/{id}/revisions
GET    /v1/resources/{kind}/{id}/sources         GET  …/sources/{n}
GET    /v1/resources/{kind}/{id}/sources/{n}/zip GET  …/sources/{n}/files/{path}
POST   /v1/resources/{kind}/{id}/sources/{n}/purge (admin)
GET/PATCH /v1/revisions/{r}             PUT  /v1/revisions/{r}/files/{path}  (inline)
POST   /v1/revisions/{r}/upload-urls    POST /v1/revisions/{r}/import-url
DELETE /v1/revisions/{r}/files/{path}   POST /v1/revisions/{r}/submit
POST   /v1/revisions/{r}/publish        POST /v1/resources/{kind}/{id}/unpublish
GET    /v1/jobs/{j}                     GET  /v1/approvals  POST /v1/approvals/{a}/{approve|reject|revoke}
GET    /v1/audit?group=&target=
GET/POST/DELETE /v1/tokens
PUT/DELETE /v1/system/publications/{kind}/{id}   POST /v1/system/destinations/{d}/rebuild
GET    /v1/system/owned-ids                       GET  /v1/system/publications[/{kind}/{id}]
GET    /v1/revisions/{r}/diff[/{book}]?against={live|previous}
POST   /v1/revisions/{r}/preview-link   GET  /preview/{rev or token}/api/**
```

Routes are declared with `@hono/zod-openapi` (decision 15). Each route's params, body and responses are zod schemas, validated at runtime and typed at compile time, and the OpenAPI document is generated from those same declarations.

### 12. Workers runtime limits

| Limit                           | How the design stays within it                                                                                                   |
| ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| 128 MB memory                   | Parse one file per step (at most 10 MB, two at a time), generate per item from gzipped books in R2, stream `complete.json`       |
| Open connections per invocation | Every Workflow step closes its database connection                                                                               |
| CPU time per invocation         | Every heavy unit is its own Workflow step. Steps are small: one book                                                             |
| 10,000 subrequests per workflow | A Bible with word files takes more, so `limits.subrequests` is raised to 100,000                                                 |
| No `fs` / Node streams          | `@helloao/tools` is already runtime-agnostic. The new `publishing/` module follows suit, with `nodejs_compat` only as a fallback |
| No native `DOMParser`           | `linkedom`, already a devDependency, used for USX, Codex and Tyndale XML                                                         |

**Escape hatch.** If a format (such as a large SWORD module) can't fit these limits, the Workflow step can call a Cloudflare Container that runs the existing Node CLI code for that one step. The rest of the design stays the same.

### 13. Security

- IAM user `fubapi-publisher` with `s3:PutObject`, `s3:DeleteObject` and `s3:GetObject` on `ao-bible-api/api/*` and `ao-bible-api/preview/*` only. Its keys are Worker secrets.
- Rate limiting binding per principal: 60 writes/min and 600 reads/min. Uploads are capped per revision (500 MB) and per group in storage (configurable).
- Uploaded content is never served from the API domain until it is published. The preview host is a different origin, uses `Content-Type: application/json`, and sends `X-Content-Type-Options: nosniff`.
- `linkedom` doesn't resolve external entities or fetch DTDs. Zip extraction caps the entry count and uncompressed size.
- PATs are shown once, stored only as SHA-256, and have a visible prefix so they can be revoked by sight. GitHub secret scanning can be registered for `fubp_`.
- Every service mutation writes `audit_log` in the same transaction as the change.

### 14. Source repository: manifests in Postgres, file contents in R2

Every source bundle submitted for a resource is kept permanently as a numbered version, together with every older version. If a group uploads the BSB three times, versions 1, 2 and 3 can each still be listed and downloaded in full, whichever one is live.

The repository has two halves:

- **Postgres holds the manifests.** `source_versions` has one row per version, and `source_version_files` has one row per file: path, sha256, size and content type. These rows are the source of truth for which versions exist and what is in each one.
- **R2 holds the file contents.** The bucket `fubapi-sources` stores each file's contents once, at `blobs/sha256/{first 2 hex}/{sha256}`. It holds no manifests and no per-resource keys. A blob is only bytes; the rows that refer to it give it meaning.

**Why Postgres.** R2 can't change two keys atomically. Postgres can:

- Creating a version, recording its files, updating the revision's state and writing the audit entry all happen in one transaction. Either the whole version exists or none of it does.
- A version has the number of its revision, which is given out when the revision is created and is unique per resource. Two submits can't claim the same number. Revisions that are never submitted leave gaps.
- The foreign key from `source_version_files` to `source_blobs` (`on delete restrict`) makes it impossible to delete the record of a blob that any version still uses.
- A purge is a single transaction.
- Permission checks, listings and storage reports per group are plain SQL joins against `resources` and `groups`.

**Stored by hash.** If BSB v3 changes one book, it adds 67 `source_version_files` rows but only one new blob. The other 65 books and `metadata.json` point to blobs that v2 already stored. Storage grows with what changes, not with the number of versions. At R2's price (about $0.015 per GB-month), 1,000 translations with 10 versions each cost cents to a few dollars a month. The file rows are small: about 70 rows per version, and on the order of a million rows even with full history.

**The commit protocol.** The `commit-sources` step is the first step of ImportRevision. Blob writes can't be inside a database transaction, so the step writes blobs first and refers to them second. A crash can leave a blob that nothing uses, but never a row that refers to a missing blob.

1. **Hash and store blobs.** The step hashes each staged file. A hash sent by a client is never trusted. Then, in a short transaction, it runs `INSERT INTO source_blobs … ON CONFLICT (sha256) DO UPDATE SET last_claimed_at = now() WHERE source_blobs.deleting_at IS NULL`. If `stored_at` isn't set, the step PUTs the blob to R2 and then sets it. A row without it belongs to a commit that crashed or is still running, so the blob is simply stored again. If the row exists but is being deleted (`deleting_at` set), the step fails, and the Workflow retries it after the cleanup has finished.
2. **Record the version.** One transaction does all of this:
    - Lock the version's blobs with `SELECT … FROM source_blobs WHERE sha256 = ANY($1) AND deleting_at IS NULL FOR SHARE`. If any blob is missing, roll back and redo step 1.
    - Insert the `source_versions` row and its `source_version_files` rows.
    - Set the revision's state to `processing`, and delete its `revision_files`.
    - Write the audit entry.
3. **Clean up.** Delete the staging copies. This can be retried, and doing it twice is harmless.

The import job later updates `import_state`, `processor_version` and `content_sha256` on the version row, in the same transaction that sets the revision to `ready` or `failed`.

**Garbage collection.** A daily job removes blobs that no version uses. It works in three phases, so a commit and a cleanup can never both act on the same blob at once:

1. In a transaction, take `SELECT … FOR UPDATE` on the candidate rows, re-check that no `source_version_files` or `revision_files` row refers to them and that `last_claimed_at` is older than 24 hours, then set `deleting_at`.
2. Delete those objects from R2.
3. Delete their `source_blobs` rows.

If a commit locks a blob `FOR SHARE` first, the job's `FOR UPDATE` waits, then sees the new reference and skips the blob. If the job marks the blob first, the commit's `FOR SHARE` query no longer matches the row (because of `deleting_at IS NULL`), so the commit stores the blob again. The 24-hour grace period only reduces how much work gets redone. The row locks are what make it correct.

**Everything submitted is kept, including failed imports.** A version records exactly what was uploaded, and `import_state` says whether it passed. Open revisions that were never submitted are drafts and are not kept.

**Nothing is deleted in normal operation.** The Worker reaches the bucket only through a `SourceRepository` module. Its only delete is the garbage collector's, and that deletes only blobs with no references. Unpublishing or deleting a resource, or moving it to another group, leaves its versions alone, because its rows stay. The only removal is the admin action `purge_source_version`, for legal takedowns or uploads made by mistake. It requires a reason. In one transaction, it deletes the version's `source_version_files` rows, sets `purged_at`, `purged_by` and `purge_reason` on the version (the row stays, so the number is never reused), and writes the audit entry. The garbage collector then removes the blobs that no other version uses.

**Backups.** The manifests now exist only in Postgres, so the Supabase project should have point-in-time recovery enabled. A nightly job also exports every version and its file list as gzipped JSONL to `fubapi-sources/exports/{date}/`. That export is a disaster-recovery snapshot, not a source of truth. With it plus the blobs, the repository can be rebuilt without the database, with `pnpm db:restore-sources`. Groups, members and publishing records aren't in the export, so all resources are restored as drafts into one new group. Times are exact to the millisecond.

**Reading sources.** `GET /v1/resources/{kind}/{id}/sources` lists the versions. `…/sources/{n}` returns a version's file list, `…/sources/{n}/files/{path}` returns one file, and `…/sources/{n}/zip` streams the whole version as a zip, built from the file rows with `@zip.js/zip.js`. Files have at most 10 MB, so the Worker streams them itself, and needs no credentials for this bucket. By default only the group's members and admins can read a resource's sources. A resource setting, `sources_visibility: 'group' | 'public'`, lets a group open them to everyone, also without signing in, which suits openly licensed texts such as the BSB.

**Starting from an earlier version.** `create_revision` with `from_version` copies that version's file rows into the open revision, as references to existing blobs. Only the files that are then replaced or added get uploaded.

**Reprocessing.** Every version is kept, so parser improvements can be applied to existing content. When the processor version changes (the CLI's rule in `sync-pipeline`), an admin `reprocess` job imports each resource's live source version again and republishes it if the output changes.

**CLI sources (a later change, optional).** The CLI sync already hashes each source directory (`SyncSource.sha256`). It could push changed directories as `origin: 'cli'` versions, so the repository would cover every translation in the API, not only the self-service ones.

### 15. Type safety

The publisher handles untrusted input and permissions, so the type checker has to cover every boundary: HTTP, MCP, the database, Workflow parameters, bindings and tokens. The rule is that **every value from outside the Worker is parsed by a zod schema, and every type inside it is inferred from a schema, not written by hand a second time.** The repo already uses zod 4 (`@helloao/tools/generation/common-types.ts`), and the publisher reuses those schemas (`TranslationSchema`, `LicenseSchema`, the metadata schemas) instead of redefining them.

| Boundary                 | Library                                                                                                              | What it enforces                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| HTTP routes              | **Hono** with **`@hono/zod-openapi`**                                                                                | Each route has zod schemas for params, query, body and every response status. Handlers receive validated, typed input, and returning a body that doesn't match the declared response is a compile error. The OpenAPI document comes from the same definitions                                                                                                                                                                                                                                                                              |
| Database                 | **Drizzle ORM** + `drizzle-kit`, **`drizzle-zod`**                                                                   | The table types are inferred from the TypeScript schema, and migrations are generated from it. Queries are typed, including the row locks the commit and GC protocols need (`.for('share')`, `.for('update')`) and `onConflictDoUpdate({ where })`. `drizzle-zod` derives insert and select schemas for API responses. RLS is declared in the schema (`.enableRLS()`)                                                                                                                                                                      |
| MCP tools                | **`@modelcontextprotocol/server`** (version 2 of the SDK) `McpServer.registerTool`, served by its `createMcpHandler` | Each tool has a zod `inputSchema` and `outputSchema`. Arguments arrive validated and typed, and the `structuredContent` a tool returns is checked against its output schema. Tools reuse the REST route schemas wherever they overlap                                                                                                                                                                                                                                                                                                      |
| Clients (dashboard, CLI) | **`openapi-typescript`** + **`openapi-fetch`**                                                                       | A `@helloao/publisher-client` package generated from the OpenAPI document. Paths, params, bodies and responses are typed end to end. CI regenerates it and fails if it differs from the committed copy                                                                                                                                                                                                                                                                                                                                     |
| Dashboard (React)        | **TanStack Router**, **TanStack Query** (through **`openapi-react-query`**), **TanStack Form**, **TanStack Table**   | Routes, path params and search params are typed, and search params are parsed with zod, so a link to a route that doesn't exist, or with a wrong param, fails to compile. Query hooks are generated from the same OpenAPI types as the client, so `useQuery('get', '/v1/revisions/{r}')` knows its params and response. Forms validate with the same zod schemas as the API, such as the resource metadata form with `TranslationSchema`. Table columns are typed against the row type, for resources, versions, members and the audit log |
| Dashboard components     | **shadcn/ui** (Base UI), **Tailwind CSS**                                                                            | The components are copied into `src/components/ui`, so the same compiler checks them, and they can be changed. The pages use thin wrappers around them                                                                                                                                                                                                                                                                                                                                                                                     |
| Cloudflare bindings      | **`wrangler types`**                                                                                                 | `Env` (Hyperdrive, R2, KV, Workflows, rate limiter, secrets) is generated from `wrangler.jsonc`. CI checks that it's up to date                                                                                                                                                                                                                                                                                                                                                                                                            |
| Workflows                | `WorkflowEntrypoint<Env, Params>`                                                                                    | `Params` is inferred from a zod schema and parsed again when the workflow starts. Step results are typed, and a type helper limits them to serializable values                                                                                                                                                                                                                                                                                                                                                                             |
| Tokens                   | **`jose`**                                                                                                           | JWT signature and claims are verified, then the payload is parsed with a zod schema before it becomes a `Principal`                                                                                                                                                                                                                                                                                                                                                                                                                        |
| Tests                    | **Vitest** with **`@cloudflare/vitest-plugin`** (formerly `vitest-pool-workers`)                                     | Tests run inside `workerd` with the real typed `Env`. `expectTypeOf` tests pin the important types, such as the policy matrix and the client's response types                                                                                                                                                                                                                                                                                                                                                                              |

**Patterns enforced by types:**

- **Branded IDs.** `RevisionId`, `UserId`, `GroupId`, `ResourceKey` (`{ kind, id }`) and `Sha256` are zod `.brand()` types, so a group ID can't be passed where a revision ID is expected, and a string hash from a client can't be used where a server-computed `Sha256` is required.
- **A policy matrix the compiler checks.** `Action` is a string-literal union. The matrix in decision 4 is a `satisfies Record<Action, Record<Role, Rule>>` object, so adding an action fails to compile until every role has a rule for it.
- **One error type.** `PublisherError` is a discriminated union of the error codes (`forbidden`, `insufficient_scope`, `id_taken`, `job_in_progress`, …). The REST and MCP adapters map it to a response with an exhaustive `switch` that ends in `satisfies never`, so a new code can't be forgotten in one adapter.
- **States as unions.** Revision, job and resource states are enums in the Drizzle schema and literal unions in TypeScript. State transitions go through one typed `transition(from, to)` table, not free-form `UPDATE`s.
- **Untyped libraries are wrapped once.** `linkedom`'s `DOMParser` and `aws4fetch` responses are adapted in a single module each. No `any` leaves those modules.

**Compiler and lint settings for `packages/publisher`.** These are stricter than the repo's `tsconfig.base.json`, which the package extends:

- `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch` and `verbatimModuleSyntax`.
- `types` set to the generated worker types instead of `node` and `jest`, so Node APIs that don't exist in Workers fail to compile.
- **typescript-eslint** `strictTypeChecked`, notably `no-floating-promises` (an un-awaited promise in a Worker is silently cancelled), `no-misused-promises`, `switch-exhaustiveness-check`, `no-explicit-any` and `no-unsafe-*`.
- `tsc --noEmit` and the lint run in CI.

The new `@helloao/tools/publishing` module (decision 6) follows the same compiler settings, because the Worker imports it.

_Considered:_ **Prisma**, which the CLI already uses. Prisma now runs on Workers, but its typed API has no row-level locks, and `ON CONFLICT … WHERE` needs `$queryRaw`, which is untyped. Those two features are the core of the commit and garbage-collection protocols (decision 14). _Considered:_ **Kysely** with `kysely-codegen`. It is equally type-safe for queries, but its types come from the live database, while Drizzle generates the migrations and the types from one TypeScript source. _Considered:_ Hono's own `hc` RPC client instead of `openapi-fetch`. It needs no code generation, but the CLI would then import the Worker's types, and with them the Workers runtime types. A generated client from the OpenAPI document keeps the CLI independent of the Worker.

_Considered:_ **TanStack Start** for the dashboard, or even for the whole publisher. It runs on Workers and has typed server functions, but those server functions are a second, private API next to `/v1`. The dashboard would then reach the service layer by a path that agents and the CLI don't use, with its own validation and authorization to keep in step. The dashboard is a signed-in tool with nothing to index, so server rendering adds little. The dashboard uses the TanStack client libraries above as a client-rendered SPA, and talks only to the public `/v1` API, like every other client. If server rendering is ever needed, moving the same routes to Start is a small change, because Start is built on TanStack Router.

### 16. Automatic updates from the original websites

Most translations come from eBible, fetch.bible, the Berean Bible website, IBT, Wordproject, and AO Lab's own repository, which change them now and then. The publisher checks these websites itself, instead of a scheduled run of the CLI: it has the sources, the history and the rules for publishing already, and `usfmToUsx()` means that it doesn't need Java.

- `upstream_translations` has what each website offers, with a fingerprint of everything it says about a translation. `resource_upstreams` connects a resource with one of them, and has the mode (`off`, `review`, `publish`), the state, and two sets of file hashes: `base` (what the website had when it was last used here) and `pending` (the update that is on its way).
- The nightly workflow `UpdateUpstreams` loads the lists, then downloads what has another fingerprint. If the files are the same as `base`, that's all. Otherwise it creates a revision and submits it, as a principal with `via: 'system'` that acts for the person who connected it, without the scope `admin`.
- Files are merged three ways, as a whole: `base`, the live version, and the website. A file that only changed here stays. If both have changed it, the website's one is taken, and someone has to look at it. Metadata is merged by field, and changes that were made here win, except for the license.
- What happens after the import is decided by the cron job that runs every 5 minutes, from the state in the database. So nothing waits in a workflow, and a crash only delays an update. If someone publishes something else in the meantime, the update is made again from that.
- `findReasons()` decides what isn't published without a look, from the same comparison that the dashboard shows.
- A list with less than half of the known translations is refused. A translation that is gone is only marked.

_Considered:_ merging the verses instead of the files. A mistake would then publish a mix that nobody has ever read. _Considered:_ the CLI's importers in a scheduled GitHub Action. They need Java and hours for a full run, and would have to learn who changed what.

### 17. Audio

Recordings and timings are files of a version, at `audio/{reader}/{book}/{chapter}.mp3` and `.audioTimings.json`. They could have been a separate thing next to the versions, which could be changed on its own. As files they need nothing new: they are deduplicated, carried over, compared, previewed, approved and rolled back like the text, and a recording can't be live without the chapters that it belongs to.

- **Parsed books** have a reference to each recording (`recording:{sha256}:{size}`) in place of its link, so the hashes of the books cover the audio. The build puts in the links. They have to be absolute, because apps use them as they are, so a version with recordings is built once for each API that it's published to. The recordings are copied to each bucket before the chapters that link to them.
- **Timings** have one time for each verse. If there are more or fewer, it's a warning and not an error, because the API has such chapters already.
- **Limits** for audio are its own: 100 MB for a file, 20 GB and 10,000 files for a version. Uploads go straight to R2, and the workflow copies them in batches without having them in memory.
- **Automatic updates** only merge the other files, so audio stays, and it isn't a reason to ask someone.
- **From the CLI**, `import-sources` takes the timings from the `complete.json` of the API, because the sources don't have them. Audio on other websites is still linked by the code that it comes from.

### 18. Proposals

People who record a Bible are often not the ones who manage it. So anyone who is signed in can propose audio for a translation that they can see, and its group decides.

- **Not a revision.** A revision of someone outside of the group would let them read the sources, take a number, and get in the way of automatic updates. A proposal is separate, only has files under `audio/{reader}/{book}/`, and gives no access to anything. Accepting it makes an ordinary revision from the newest good version, so previews, comparison, approvals and publishing work as always.
- **Files stay in staging** until the group accepts, so what strangers upload never gets into the source repository by itself, and garbage collection doesn't have to know about it. The price is that a proposal can only wait for 60 days.
- **Who sees it.** Only its maker until it's sent. Then the group and admins too, with the name and the email address of the maker, who is told so. For everybody else it doesn't exist. The maker never sees the revision that it became.
- **Abuse** is limited by 3 undecided proposals and 10 new ones a day for each person, 5 GB and 3,000 files each. Emails to the group don't contain anything that the maker wrote.
- **What it's for.** Translations, commentaries and texts of authors. What the CLI still publishes has to be adopted first.

### 19. Texts of authors

A resource of the kind `author` is one author with all of their texts, because the API has one `texts.json` for each author. The sources are the files of the CLI's `import-texts`, plus recordings next to the parts. In the tables, the reports and the comparison, a text takes the place of a book, a part of a chapter, and a paragraph of a verse, so nothing else needs to know the difference.

- **The checks are the CLI's.** `generation/texts.ts` builds one text at a time and returns its problems as data. The CLI prints them, and the report lists them. A test checks that both publish the same bytes.
- **Links between authors.** The files of an author have names, translations and contributions that come from other authors. Each revision keeps a short index of what it credits and translates (`revisions.author_index`). The links are computed from the indexes of what is live in an API, once for each API, so the free one can't mention an author who is only in the private one. The builds and `publications.links_sha256` have the hash of these links.
- **Refresh.** After an author is published or taken out, and every 5 minutes in case that failed, a job of the type `refresh` publishes every other author again whose links have another hash than the one in the API. It doesn't change the resource or make a version. It belongs to the person who made that version, so nobody learns from it what someone else does in the private API. Files that others still link to are deleted after their refresh, or after 2 minutes.
- **No dangling credits.** The API needs a name for every credited author. So an author can't be published before the ones that they credit, and can't be taken out while others credit them, except by an admin. Then the ID takes the place of the name.
- **Previews** show the links to authors in the target API, without the ones in the private API that belong to other groups. Seed Bible can't show texts, so the dashboard has a small reader.

_Considered:_ one resource for each text. Then two groups could write the same `texts.json`, and the author's own details wouldn't belong to anyone.

### 20. Commentaries

A resource of the kind `commentary` goes through the same steps as a translation. The differences are in what its files look like.

- **One book in several files.** Tyndale has the notes, the introductions and the profiles in separate files. So each file is parsed on its own, and the parts of a book are put together in a second step. The result is what the CLI makes from all of them at once. If two files have different introductions, the first one is used, and the report has a warning.
- **SWORD modules** are uploaded as the files that are in them, so the source repository can deduplicate them, and the comparison can name them. A step reads one book, because the text of a whole module is too large for a Worker. The files have whole testaments, so their limit is 30 MB instead of 10 MB.
- **Profiles** aren't part of a book. They have their own parsed file, their own number in the report, and their own list in the comparison.
- **Audio** needed new fields in the public format. They are optional and left out without audio, so every file that exists stays the same byte for byte.
- **Previews** are a small reader in the dashboard, as for authors.
- **No automatic updates.** CrossWire has a list with versions, so this could be added later.

_Considered:_ uploading the zip of a module as it is. Then nobody could see which of its files changed, and each step would have to unpack all of it.

### 21. Datasets

A resource of the kind `dataset` goes through the same steps too. Its files are JSON in the shape of the API, because the sources of the datasets that exist have nothing else in common.

- **One schema.** Everything is checked with the schemas that the API's documentation is made from, so there is no second description of the format. Unknown fields are left out with a warning instead of an error, because people add their own.
- **Same hashes as the CLI.** The hash of an entity covers its JSON, so its fields keep the order of the file. All six datasets of the API have been compared: the publisher gets the same hash from the API's own files.
- **Size.** The lexicon has 18,000 entries. Every entity is a file of the API, and the lists and the chapters need something of all of them. So entities are saved in parts of 400, which are also the units that are built and uploaded. An index with the summaries, the hash of each entity and the counts of each chapter is all that the other files need.
- **Chapters without books.** If there are entities but no books, the API derives chapters from their references. The index has these too.
- **Comparison.** Verses are shown as text. For entities, the hashes in the index say which ones are different, and only those are loaded.
- **Not included.** Audio, and with it proposals, because the format has none.

_Considered:_ accepting the original files of each source, such as Theographic's. Each would need its own parser in the Worker for a single dataset. The CLI converts them when it imports them.

## Risks / Trade-offs

- **Two writers on one bucket during the transition.** Decision 7 handles the merged files. Two writers of one item's files are prevented by the owned-ID check (decision 8). If the CLI runs without the publisher configured, it will overwrite the merged files. The publisher's `RebuildMergedFiles` runs hourly from a cron trigger and repairs that.
- **Merged files grow linearly with resources.** About 1,000 fragments × ~1 KB each is roughly 1 MB of JSON per rebuild, which is fine. Publishes that come at once share rebuilds (decision 5).
- **Parser drift between the CLI and the publisher.** Both build the same `@helloao/tools` version from the monorepo, the golden test (decision 6) runs in CI, and the generator version includes code hashes.
- **Untrusted parsers on untrusted input.** The parsers were written for curated sources, so they will now face hostile input. Each step runs in a Workflow with a time limit. A fuzz test with a corpus of malformed USFM and USX is part of the tasks.
- **OAuth for MCP is new ground.** Client support differs. PATs are the fallback that always works.
- **Supabase outage** blocks publishing but never serving: the API stays static S3 files.
- **Keeping every upload forever** includes uploads that later turn out to be unlicensed. The admin purge path (decision 14) is the remedy, and every purge is in the audit log.
- **Manifests exist only in Postgres.** Losing the database without a backup would leave the blobs without meaning. Supabase point-in-time recovery plus the nightly JSONL export to R2 (decision 14) cover this.

## Migration Plan

The work ships in eight phases. Each one can be deployed and checked on its own, and each has acceptance criteria in `tasks.md` that must all be met before the next phase starts.

| Phase                       | Delivers                                                                              | Key acceptance gate                                                                                                |
| --------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| 0 — Shared code             | `@helloao/tools/publishing`, used by the CLI                                          | Moving the code changes no output; golden test byte-identical, with one re-upload to drop the database-only fields |
| 1 — Control plane           | Staging Worker: auth, groups, members, tokens, resources, audit, typed API and client | Full policy matrix tested; every mutation audited; Data API exposes nothing                                        |
| 2 — Sources & import        | Revisions, source repository, validation reports (translations)                       | Counts match the CLI import for 11 translations; crash and GC race tests pass                                      |
| 3 — Preview & publish       | Preview, publish, rollback, unpublish, approvals, CLI coexistence on staging          | Published tree byte-identical to the CLI's; coexistence rehearsal passes                                           |
| 4 — MCP                     | `/mcp` with OAuth and PATs, all tools and resources                                   | REST/MCP parity tests; an agent publishes from raw USFM in at least 4 of 5 runs                                    |
| 5 — Dashboard & docs        | TanStack dashboard, publishing and MCP guides                                         | Browser e2e of the full flow; an outside tester publishes using only the docs                                      |
| 6 — Production launch       | Cut-over on `s3://ao-bible-api`, pilot group                                          | `available_*.json` byte-identical at cut-over; 7 clean days; pilot publishes unaided                               |
| 7 — Commentaries & datasets | Other resource kinds, `reprocess`                                                     | Golden and failure criteria pass for both kinds                                                                    |

Phases 4 and 5 depend only on phase 3 and can run in parallel. Staging (a staging Supabase project, Worker and `s3://ao-bible-api-staging`) exists from phase 1 on. Production is touched only in phase 6.

Later work, each as its own change: pushing CLI sources into the source repository, Typesense indexing, inclusion in `bible.db` and `api.zip`, and adopting sourced translations.

**Rollback plan.** Remove `publisher` from `fubapi.config.json`. The CLI then goes back to writing merged files from its local `SyncUpload` state. Service-published items would drop out of the lists, so before that, export their fragments into the CLI with `helloao-cli publisher export-fragments`.

## Open Questions

1. Should only admins create groups (as assumed here), or may any signed-in user request a group and wait for approval?
2. Should `requires_approval` default to on for new groups (as assumed here)?
3. Preview hostname: a separate domain such as `publisher-preview.helloao.org`, or a path on the publisher host?
4. Do service-managed translations need to be in `bible.db`, `api.zip` and search from day one, or can they follow as a later change after launch?
5. ~~Is there a CDN in front of `bible.helloao.org/api`?~~ Yes, CloudFront (decision 5).
6. Who can download a resource's source versions? This design defaults to group members and admins, with an opt-in `public` setting per resource.
7. Should the source repository also archive the CLI's sourced translations (a later change), so that every translation in the API has its sources and history in one place?
8. Which formats are needed in v1? This design assumes USFM/USX bundles plus `metadata.json`, commentary CSV, and dataset JSON in the existing `api` source shape.
