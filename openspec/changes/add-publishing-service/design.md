## Context

The published API is a static tree of JSON files in `s3://ao-bible-api/api/...`. `helloao-cli` produces it in these steps:

1. **Parse.** `generateDataset()` in `@helloao/tools/generation/dataset.ts` parses USFM, USX, Codex, commentary CSV, Tyndale XML and SWORD sources into `DatasetOutput`. It has no Node dependencies, and its `DOMParser` is passed in.
2. **Store.** The parsed output goes into a SQLite database through Prisma and `better-sqlite3` (`helloao-cli/db.ts`).
3. **Generate.** `generateApiForDataset()` and `generateFilesForApi()` (`@helloao/tools/generation/api.ts`) turn a `DatasetOutput` into `OutputFile`s. Most files belong to one item (a translation, commentary or dataset). A few are *mergable* (`available_translations.json` and friends), and those combine fragments from every item.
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
- Audio uploads and audio timings.
- Typesense search indexing, `bible.db` and `api.zip` for service-managed resources (phase 4).
- Public self sign-up of groups, billing and quotas beyond rate limits.
- Editing verse text in the browser. The unit of change is an uploaded source bundle.

## Architecture

```
            ┌──────────────┐   ┌─────────────────┐   ┌──────────────────┐
            │  Dashboard   │   │  MCP clients    │   │ Scripts / CLI    │
            │ (static SPA) │   │ (Claude, etc.)  │   │ (PAT / admin)    │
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

The REST and MCP adapters stay thin: they parse input, call the same service function, and format the result. Every authorization decision is made in `policy.ts`, so neither adapter can be looser than the other.

## Decisions

### 1. Supabase Postgres stores the control plane; R2 stores the blobs

Postgres holds metadata, permissions, state and merged-file fragments. Verse text never goes into Postgres. Every translation stored as rows would mean tens of millions of rows. The CLI's SQLite database exists only to feed generation, and the publisher can generate from parsed bundles instead. Blobs go to R2, which is free to read from a Worker and is S3-compatible for presigned uploads:

| R2 key | Contents |
|---|---|
| `uploads/{revisionId}/source/{path}` | Raw uploaded files, unchanged |
| `parsed/{revisionId}/meta.json` | The resource metadata as parsed, with its validation report |
| `parsed/{revisionId}/books/{bookId}.json.gz` | One `DatasetTranslationBook` (or commentary/dataset book) with its chapters |
| `builds/{revisionId}/{generatorVersion}/manifest.json.gz` | The list of output paths with their sha256, and the item's merged-file fragment |
| `builds/{revisionId}/{generatorVersion}/files/{path}` | The generated files, kept for preview and for byte-exact publishing |

Revisions are immutable. A publish copies `builds/…/files` to S3, so what a member previewed is exactly what goes live.

*Considered:* Supabase Storage for the blobs. It works, but every Worker read leaves Cloudflare's network, and its upload size limits are lower. R2 stays inside Cloudflare.

### 2. Postgres schema

Drizzle ORM with `postgres.js` over Hyperdrive. Migrations are plain SQL under `packages/publisher/migrations` and run with the Supabase CLI.

```sql
-- people
profiles        (user_id uuid pk → auth.users, display_name, is_admin bool default false, created_at)

-- groups
groups          (id uuid pk, slug text unique, name, description,
                 requires_approval bool default true,   -- see decision 9
                 created_by uuid, created_at, archived_at)
group_members   (group_id, user_id, role group_role /* 'owner' | 'editor' */, added_by, created_at,
                 pk (group_id, user_id))
group_invites   (id uuid pk, group_id, email citext, role group_role, token_hash, invited_by,
                 expires_at, accepted_by, accepted_at)

-- content
resources       (kind resource_kind /* translation | commentary | dataset */, id text,
                 group_id uuid → groups, origin text /* 'publisher' | 'cli' */,
                 status text /* draft | published | unpublished | deleted */,
                 live_revision_id uuid null, approved_by uuid null, approved_at,
                 created_by, created_at, updated_at,
                 pk (kind, id))
revisions       (id uuid pk, kind, resource_id, number int,          -- 1, 2, 3 … per resource
                 base_revision_id uuid null,                          -- for metadata-only revisions
                 source_format text /* usfm | usx | codex | commentary-csv | tyndale-xml | dataset-json */,
                 metadata jsonb,                                      -- InputTranslationMetadata etc.
                 files jsonb,                                         -- [{path, size, sha256}]
                 state text /* open | queued | processing | ready | failed | published | superseded */,
                 content_sha256 text, stats jsonb, report jsonb,      -- errors + warnings
                 created_by, created_at, unique (kind, resource_id, number))

-- publishing (mirrors SyncUpload / SyncPendingDelete / SyncDestination)
publications    (destination text, kind, resource_id, revision_id uuid null, origin text,
                 sha256 text, generator_version text, paths_key text /* R2 key */,
                 merged_fragment jsonb, published_at, pk (destination, kind, resource_id))
pending_deletes (destination, path, kind, resource_id, pk (destination, path))
destinations    (url text pk, merged_sha256 text, lease_holder text, lease_expires_at timestamptz, updated_at)

-- operations
jobs            (id uuid pk, type text, kind, resource_id, revision_id, workflow_instance_id text,
                 state text /* queued | running | succeeded | failed | cancelled */,
                 progress jsonb, error text, created_by, created_at, finished_at)
                 -- partial unique index: one active job per (kind, resource_id)
api_tokens      (id uuid pk, user_id, name, prefix text, token_hash text unique,
                 scopes text[], group_ids uuid[] null, expires_at, last_used_at, revoked_at, created_at)
audit_log       (id bigserial pk, at timestamptz, actor_user_id uuid, via text /* web | api | mcp | system */,
                 token_id uuid null, action text, group_id uuid null, target text, details jsonb)
```

Resource IDs are the public API IDs (`eng_kjv`, `tyndale`, `open-cross-ref`), so `(kind, id)` is the primary key. Translation IDs must match `^[a-z]{3}_[a-z0-9]{2,12}$`, and the language prefix must be a known ISO 639-3 code. Commentary and dataset IDs must match `^[a-z0-9][a-z0-9-]{1,63}$`. Once a resource has been published, its ID can't be changed.

Row-level security is enabled on every table with **no** policies, so Supabase's auto-generated Data API (PostgREST) exposes nothing. The Worker connects through Hyperdrive as a dedicated `publisher_app` role with table grants. *Considered:* putting authorization in RLS, by setting `request.jwt.claims` per transaction. It would split the policy between SQL and TypeScript. PATs and MCP tokens aren't Supabase JWTs anyway, so the Worker would still have to translate them. One policy module in TypeScript is easier to test and to audit.

### 3. Authentication: three credential types, one Principal

| Credential | Used by | How the Worker verifies it |
|---|---|---|
| Supabase access token (JWT) | Dashboard | `jose.jwtVerify` against the project's JWKS (`/auth/v1/.well-known/jwks.json`, cached), with `iss`, `aud=authenticated` and `exp` checked |
| Personal access token `fubp_<32 random bytes, base64url>` | Scripts, CI, headless agents, the CLI | SHA-256 lookup in `api_tokens`; not revoked, not expired |
| MCP OAuth access token | Interactive MCP clients | `@cloudflare/workers-oauth-provider` (grants in KV); the grant props hold `userId` and `scopes` |

Each credential resolves to the same `Principal`: `{ userId, isAdmin, memberships: Map<groupId, role>, scopes, tokenGroupIds?, via }`. Memberships and `is_admin` are read from Postgres **on every request**, not taken from token claims. Removing someone from a group takes effect at once, even for tokens they already hold.

Scopes narrow what a token can do. They never grant more than the user's role allows. The scopes are `read`, `write` (create resources and revisions), `publish` (publish, unpublish, roll back), `members` (manage group members) and `admin` (only works for admins). A PAT can also be limited to a list of groups.

**MCP OAuth.** The MCP authorization spec expects OAuth 2.1 with PKCE and dynamic client registration. The Worker acts as that authorization server through `workers-oauth-provider`. `/oauth/authorize` sends the user to the dashboard's Supabase sign-in, then shows a consent screen with the scopes and groups to grant, and then issues the grant. Supabase now also offers an OAuth 2.1 server. If it becomes generally available and supports dynamic client registration, the Worker can accept its tokens instead, and the policy layer doesn't change. That decision only touches `auth/mcp.ts`.

### 4. Authorization policy

Group membership has two roles. Product-wide there is one flag: `profiles.is_admin`.

| Action | Admin | Group owner | Group editor | Any signed-in user |
|---|---|---|---|---|
| Read published resource metadata | ✓ | ✓ | ✓ | ✓ (it's public anyway) |
| Read drafts, revisions, reports, previews | ✓ | own group | own group | – |
| Create resource, create/upload/submit revision | ✓ | own group | own group | – |
| Publish, unpublish, roll back | ✓ | own group\* | own group\* | – |
| Delete resource (unpublish, then hide) | ✓ | own group | own group | – |
| Invite/remove members, change roles, group settings | ✓ | own group | – | – |
| Create/archive groups, move a resource to another group | ✓ | – | – | – |
| Approve a group's first publish of a new resource | ✓ | – | – | – |
| Grant/revoke admin, read the full audit log | ✓ | own group's log | own group's log | – |
| Modify `origin = 'cli'` resources | ✓ (by adopting it, decision 8) | – | – | – |

\* subject to `requires_approval` (decision 9).

A group can't be left without an owner: the last owner can't leave or be demoted. All of this lives in one `can(principal, action, target)` function, tested with a table-driven spec that walks the matrix above.

### 5. The revision pipeline

```
 create_revision ─► upload files ─► submit ─► [ImportRevision] ─► ready ─► preview ─► publish ─► [PublishRevision] ─► published
      (open)        (presigned PUT,         queued/processing     │  (build cached     │
                     inline, or URL)                              ▼   in R2)           ▼
                                                               failed             superseded (older live revision)
```

**Upload.** There are three ways to get files into a revision. A file's `path` is its path inside the bundle, such as `metadata.json` or `GEN.usfm`.
- `PUT` to a presigned R2 URL, valid for 15 minutes. This is the best way for big files, and the dashboard uses it.
- Inline content in the request, up to 5 MB per file. This suits MCP agents that write USFM themselves.
- `import_from_url` with an `https` URL to a `.zip` or a single file, fetched by the Worker. Limits: 200 MB, 20 s, no IP-literal hosts, at most 2,000 entries, and 1 GB uncompressed.

**ImportRevision workflow.** A Cloudflare Workflow retries each step on its own and saves step results, so a failed step doesn't redo the steps before it.
1. `validate-manifest`: check that `metadata.json` matches `InputTranslationMetadata` (or the commentary or dataset metadata), that the ID matches the resource, that a license is present (`licenseUrl` plus a `License` object), and that the formats are allowed and the file count is within limits.
2. `parse-book:{n}` (one step per input file): run `generateDataset([file], new linkedom.DOMParser())` and write the book to `parsed/…/books/{bookId}.json.gz`. Parsing one book at a time keeps memory far below 128 MB.
3. `summarize`: check books against the canon (duplicates, unknown IDs, empty chapters, versification gaps), collect parser warnings, count books, chapters and verses, and compute `content_sha256` over the canonical JSON of every parsed book. The revision becomes `ready`, or `failed` with its `report`.

If a revision's `content_sha256` equals the live revision's, it is flagged `unchanged` and can't be published. This is the CLI's "touched but identical" rule.

**Metadata-only revisions.** Changing a name or a license notice creates a revision with `base_revision_id` and the new metadata. It reuses the base revision's parsed books, so no re-upload or re-parse is needed.

**Build and preview.** The `build` step generates output with `generateApiForDataset()` and `generateFilesForApi()` from a `DatasetOutput` holding just this item, with the production `GenerateApiOptions`. It writes the files and `manifest.json.gz` to `builds/{rev}/{generatorVersion}/`. Previews are a second build with `pathPrefix: '/preview/{rev}'`, so links inside the files work. The Worker serves them read-only at `https://publisher.<domain>/preview/{rev}/api/**`, behind the same auth. MCP's `get_preview` returns single files from that build. A big file such as `complete.json` is built as a `ReadableStream` (which `OutputFileContent` already allows): book by book from R2, never held whole in memory.

**PublishRevision workflow.**
1. `ensure-build` for the production options (or reuse the cached build).
2. `upload:{batch}`: `PUT` files to S3 with `aws4fetch`, 50 at a time per step. Before uploading, compare against the previous publication's paths and hashes, and skip unchanged files.
3. `record`: in one transaction, upsert `publications` (sha256, generator version, `paths_key`, `merged_fragment`), add the old revision's paths that are no longer produced to `pending_deletes`, set `resources.live_revision_id` and `status=published`, and mark the old revision `superseded`.
4. `rebuild-merged` (decision 7).
5. `delete-stale`: delete the `pending_deletes` paths, now that no merged file links to them.
6. `invalidate` (optional): CDN invalidation for the merged files and changed paths, if the destination has a CDN configured.

The order is the same as `sync-upload.ts`: new item files first, then merged files, then deletions. A reader never follows a link to a missing file.

**Rollback** publishes an older `ready` or `superseded` revision through the same workflow. **Unpublish** deletes the item's paths, removes its `publications` row and rebuilds the merged files. **Delete** unpublishes, sets `status=deleted` and keeps the revisions for 30 days, so an admin can restore it.

**Concurrency.** A partial unique index on `jobs` allows one active job per resource. Merged files are protected by a lease on the `destinations` row: `UPDATE … SET lease_holder = $job, lease_expires_at = now()+'2 min' WHERE lease_expires_at < now()`. The workflow step that holds the lease reads **all** fragments, so two publishes in parallel can't overwrite each other's entries.

### 6. Shared code between the CLI and the Worker

Move into a new `@helloao/tools/publishing` module, with no `fs`, `path`, `stream` or `node:crypto`:
- `mergeFileContents`, `emptyLists` and the fragment-building half of `buildMergedFiles` from `sync-upload.ts` / `files.ts`.
- JSON serialization, with Web Streams instead of `Readable.fromWeb`, and sha256 through `crypto.subtle`, with the same base64 output as today.
- `getGeneratorVersion(options, codeHashes)`. The Worker's esbuild build injects the same `__HELLOAO_CODE_HASHES__` as `tools/build.ts`, so the CLI and the publisher compute the **same** generator version for the same code. A publish after a generator change regenerates the files, as the CLI's sync does.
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

*Considered:* separate merged files, such as `available_translations.publisher.json`. That breaks clients, which expect one list. *Considered:* the publisher reading the bucket's current merged file and patching it. That is racy, and it can't tell stale entries from live ones.

### 8. Moving resources from the CLI to the publisher

An admin can **adopt** a `cli` resource into a group: `origin` changes to `publisher` and the resource moves to that group. From then on the CLI sync gets `GET /v1/system/owned-ids` and skips those IDs as if they matched `exclude`, with a log line. The first publisher revision of an adopted resource replaces the CLI's files through the normal publish diff. In the long run, sourced translations (eBible, open.bible) could also be imported into the publisher by a scheduled workflow, leaving the CLI for bulk sourcing and `bible.db` only.

### 9. Approval guardrail for new resource IDs

Group members are trusted to update their own resources, but a new public ID shows up to every API consumer. Groups have `requires_approval` (default `true`). Under it, the **first** publish of a new resource creates an approval request. An admin approves it after a look at the preview and the license, and from then on the group's publishes go straight through. Admins can turn the flag off for trusted groups. Later revisions of an approved resource never need approval.

### 10. The MCP server

- Transport: Streamable HTTP at `/mcp`, stateless, through the `agents` SDK's `createMcpHandler` wrapped by `OAuthProvider`. It also accepts `Authorization: Bearer fubp_…` PATs for headless agents.
- Each tool calls the service layer with the caller's `Principal`, so the tools enforce exactly the REST permissions. The tool list is the same for every caller, and a call without permission returns a clear error.
- Tool annotations: read tools are `readOnlyHint`. `publish_revision`, `unpublish_resource` and `delete_resource` are `destructiveHint` and take `confirm: true`.
- Long jobs return a `job_id` right away. Agents call `get_job` until the job finishes. Progress notifications are a later improvement.
- Every call is audit-logged with `via='mcp'` and the OAuth client name.
- MCP resources give agents the documents they need to produce valid input: `fubapi://docs/metadata-schema` (the JSON Schema from `InputTranslationMetadata`), `fubapi://docs/usfm-guide`, `fubapi://docs/license-guide` and `fubapi://docs/book-ids`.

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
POST   /v1/resources/{kind}/{id}/move   (admin)   POST …/adopt (admin)
POST   /v1/resources/{kind}/{id}/revisions
GET    /v1/revisions/{r}                PUT  /v1/revisions/{r}/files/{path}  (inline)
POST   /v1/revisions/{r}/upload-urls    POST /v1/revisions/{r}/import-url
DELETE /v1/revisions/{r}/files/{path}   POST /v1/revisions/{r}/submit
POST   /v1/revisions/{r}/publish        POST /v1/resources/{kind}/{id}/unpublish
GET    /v1/jobs/{j}                     GET  /v1/approvals  POST /v1/approvals/{a}/{approve|reject}
GET    /v1/audit?group=&target=
GET/POST/DELETE /v1/tokens
PUT/DELETE /v1/system/publications/{kind}/{id}   POST /v1/system/destinations/{d}/rebuild
GET    /v1/system/owned-ids
GET    /preview/{rev}/api/**
```

The OpenAPI document is generated from the same zod schemas with `zod-openapi`, which the repo already uses.

### 12. Workers runtime limits

| Limit | How the design stays within it |
|---|---|
| 128 MB memory | Parse one book per step, generate per item from gzipped books in R2, stream `complete.json` |
| CPU time per invocation | Every heavy unit is its own Workflow step. Steps are small: one book, or 50 uploads |
| Subrequests per invocation | Upload batches of 50, one batch per step |
| No `fs` / Node streams | `@helloao/tools` is already runtime-agnostic. The new `publishing/` module follows suit, with `nodejs_compat` only as a fallback |
| No native `DOMParser` | `linkedom`, already a devDependency, used for USX, Codex and Tyndale XML |

**Escape hatch.** If a format (such as a large SWORD module) can't fit these limits, the Workflow step can call a Cloudflare Container that runs the existing Node CLI code for that one step. The rest of the design stays the same.

### 13. Security

- IAM user `fubapi-publisher` with `s3:PutObject`, `s3:DeleteObject` and `s3:GetObject` on `ao-bible-api/api/*` and `ao-bible-api/preview/*` only. Its keys are Worker secrets.
- Rate limiting binding per principal: 60 writes/min and 600 reads/min. Uploads are capped per revision (500 MB) and per group in storage (configurable).
- Uploaded content is never served from the API domain until it is published. The preview host is a different origin, uses `Content-Type: application/json`, and sends `X-Content-Type-Options: nosniff`.
- `linkedom` doesn't resolve external entities or fetch DTDs. Zip extraction caps the entry count and uncompressed size.
- PATs are shown once, stored only as SHA-256, and have a visible prefix so they can be revoked by sight. GitHub secret scanning can be registered for `fubp_`.
- Every service mutation writes `audit_log` in the same transaction as the change.

## Risks / Trade-offs

- **Two writers on one bucket during the transition.** Decision 7 handles the merged files. Two writers of one item's files are prevented by the owned-ID check (decision 8). If the CLI runs without the publisher configured, it will overwrite the merged files. The publisher's `RebuildMergedFiles` runs hourly from a cron trigger and repairs that.
- **Merged files grow linearly with resources.** About 1,000 fragments × ~1 KB each is roughly 1 MB of JSON per rebuild, which is fine. Rebuilds are debounced: several publishes within 30 s share one rebuild.
- **Parser drift between the CLI and the publisher.** Both build the same `@helloao/tools` version from the monorepo, the golden test (decision 6) runs in CI, and the generator version includes code hashes.
- **Untrusted parsers on untrusted input.** The parsers were written for curated sources, so they will now face hostile input. Each step runs in a Workflow with a time limit. A fuzz test with a corpus of malformed USFM and USX is part of the tasks.
- **OAuth for MCP is new ground.** Client support differs. PATs are the fallback that always works.
- **Supabase outage** blocks publishing but never serving: the API stays static S3 files.

## Migration Plan

1. **Phase 0 — shared code.** Add `@helloao/tools/publishing`, switch the CLI to it, and add the golden test. No change in behavior.
2. **Phase 1 — control plane.** Supabase project, migrations, auth, policy, groups, tokens, audit, REST read and write for groups and resources. Deploy to a staging Worker against a staging bucket (`s3://ao-bible-api-staging`).
3. **Phase 2 — pipeline and MCP.** Revisions, uploads, ImportRevision, preview, PublishRevision, unpublish, rollback and approvals, translations first (USFM/USX), then commentaries (CSV) and datasets (JSON). The MCP endpoint ships with it, since it is a thin adapter. CLI `publisher` destination support. Rehearse the whole cut-over on staging: the CLI full sync plus publisher publishes, then compare against a CLI-only run.
4. **Phase 3 — production.** Configure the publisher on the production destination and run one CLI sync, which registers about 1,000 `cli` resources and fragments. Check that `available_*.json` is byte-identical to before. Onboard a pilot group, then the dashboard (sign-in, groups, resources, upload, report, preview, publish, tokens).
5. **Phase 4 — follow-ups.** Typesense indexing of service-managed translations, inclusion in `bible.db` and `api.zip` (CLI `sync` gains a `publisher` source that downloads parsed bundles), audio uploads, and adoption of sourced translations.

**Rollback plan.** Remove `publisher` from `fubapi.config.json`. The CLI then goes back to writing merged files from its local `SyncUpload` state. Service-published items would drop out of the lists, so before that, export their fragments into the CLI with `helloao-cli publisher export-fragments`.

## Open Questions

1. Should only admins create groups (as assumed here), or may any signed-in user request a group and wait for approval?
2. Should `requires_approval` default to on for new groups (as assumed here)?
3. Preview hostname: a separate domain such as `publisher-preview.helloao.org`, or a path on the publisher host?
4. Do service-managed translations need to be in `bible.db`, `api.zip` and search from day one, or is phase 4 acceptable?
5. Is there a CDN in front of `bible.helloao.org/api` that needs invalidating, and what are its cache TTLs for `available_*.json`?
6. Which formats are needed in v1? This design assumes USFM/USX bundles plus `metadata.json`, commentary CSV, and dataset JSON in the existing `api` source shape.
