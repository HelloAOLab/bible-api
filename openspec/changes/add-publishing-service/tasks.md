# Tasks

The work is split into phases. Each phase ends in something that can be deployed and checked on its own, and the next phase doesn't start until the current phase's acceptance criteria are all met. Phases 4 and 5 both depend only on phase 3, so they can run in parallel.

```
0 Shared code ─► 1 Control plane ─► 2 Sources & import ─► 3 Preview & publish ─┬─► 4 MCP ──────────┬─► 6 Production launch ─► 7 Commentaries & datasets
                                                                                └─► 5 Dashboard & docs ┘
```

Every phase also has to meet the **standing criteria**:

-   CI passes: `tsc --noEmit`, typescript-eslint `strictTypeChecked`, unit tests, and the drift checks (`wrangler types`, the generated client).
-   No `any` or `@ts-expect-error` outside the wrapper modules named in design decision 15.
-   Every new requirement scenario in `specs/` that the phase covers has an automated test.
-   The phase is deployed to staging (from phase 1 on), and its acceptance criteria have been checked there, not only locally.

---

## Phase 0 — Shared code

**Goal:** move the code the CLI and the Worker will share into `@helloao/tools/publishing`, without changing anything the CLI produces.
**Depends on:** nothing.

-   [x] 0.1 Add `packages/helloao-tools/publishing/` with `mergeFileContents`, `emptyLists`, fragment building and `buildMergedFileContents(fragments)`, moved from `helloao-cli/files.ts` / `sync-upload.ts`. Switch the CLI to them
-   [x] 0.2 Add a runtime-agnostic `serializeJsonFile` (Web Streams, `crypto.subtle` sha256 with the same base64 output) and `getGeneratorVersion`, moved from `processor.ts`. _Done with `hash.js` instead of `crypto.subtle`, so hashing stays synchronous like the `SerializedFile.sha256()` the CLI already uses._
-   [x] 0.3 Add `S3FetchUploader` (aws4fetch) that implements `Uploader`
-   [x] 0.4 Golden test: generate test fixtures through the CLI path and through the shared functions only, without `fs`, and compare the trees. _`helloao-cli/publishing-golden.spec.ts`, over the hand-written fixtures in `helloao-cli/test-fixtures/publishing/` (the repository has no `bsb` fixture)._
-   [x] 0.5 Add `prepareDatasetForPublishing`, which both publishers call before generating files. It keeps only the documented fields, in a fixed order, and adds a documented `sha256` to each item and book. The CLI's files no longer have the database-only `translationId`, `commentaryId` and `datasetId` of books. Commentaries now have their `licenseNotice`, which the CLI didn't store before. _This changes the CLI's output after AC0.2 and AC0.3 were checked: `UPLOAD_VERSION` is now 2, so the next sync re-uploads every item once. Only commentaries are re-imported, to pick up their notices._

**Acceptance criteria**

-   [x] AC0.1 The existing test suite passes with no snapshot changes. `sync.spec.ts` is unchanged.
-   [x] AC0.2 For the same build, the CLI's processor and generator versions are equal before and after the change, so no sync re-imports or re-uploads anything.
-   [x] AC0.3 `npm run sync` to a local directory destination, before and after the change, gives trees that `diff -r` finds identical, merged files included.
-   [x] AC0.4 The golden test passes, byte-identical, for a USX fixture, a right-to-left translation fixture, and a fixture with footnotes.
-   [x] AC0.5 `@helloao/tools/publishing` compiles under the publisher's `tsconfig` (no `node` types, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`).
-   [x] AC0.6 `S3FetchUploader` specs pass against a mocked `fetch`: correct SigV4 headers, content types and cache headers for PUT, and batched DELETE.

---

## Phase 1 — Control plane

**Goal:** a deployed publisher where admins can create groups, owners can manage members, and members can create (empty) resources, all through a typed, audited, permission-checked API.
**Depends on:** phase 0.

-   [x] 1.1 Scaffold the Worker: Hono + `@hono/zod-openapi`, `wrangler.jsonc` (Hyperdrive, R2 `fubapi-publisher-staging` and `fubapi-sources-staging`, rate limiters). The Workflows, cron and KV `OAUTH_KV` bindings come with the first code that uses them, in phases 2 to 4, `wrangler types`, and an esbuild that injects `__HELLOAO_CODE_HASHES__`. `GET /healthz`
-   [x] 1.2 Type-safety baseline (design decision 15): strict `tsconfig`, typescript-eslint `strictTypeChecked`, Vitest with `@cloudflare/vitest-plugin`, branded ID schemas, the `PublisherError` union, and CI jobs for `tsc --noEmit`, lint and `wrangler types` drift
-   [x] 1.3 Drizzle schema for the control-plane tables in design decision 2 (profiles, groups, members, invites, resources, tokens, audit): enums, RLS on with no policies for the Data API's roles, the `publisher_app` role. SQL migrations generated with `drizzle-kit`; row schemas with `drizzle-zod`
-   [ ] 1.4 Supabase project (staging): auth providers (email magic link plus one OAuth provider), JWT signing keys, Hyperdrive config, and a `seed-admin` script for the first admin
-   [x] 1.5 Auth: Supabase JWT verification through cached JWKS, PAT lookup, and `Principal` loading with live memberships
-   [x] 1.6 `policy.ts` `can(principal, action, target)` with the matrix as a `satisfies Record<Action, Record<Role, Rule>>` object
-   [x] 1.7 Service and REST: `/v1/me`, groups, members, invites (email through Amazon SES), tokens, resources (CRUD, move, ID rules, `id_taken`). Every mutation writes `audit_log` in the same transaction
-   [x] 1.8 OpenAPI document at `/v1/openapi.json`. Generate `packages/publisher-client` with `openapi-typescript` + `openapi-fetch`, with a CI drift check
-   [x] 1.9 Rate limiting per principal (design decision 13)

**Status:** the code is done. What is still open needs the staging Supabase project and Cloudflare account, which have to be set up by hand (see `packages/publisher/README.md`): task 1.4 (the `seed-admin` script exists), and AC1.1, AC1.2, AC1.3, AC1.6 and AC1.11. Of those, these parts are already covered by automated tests on a local PostgreSQL 16: the health check, applying the migrations to an empty database and the `drizzle-kit` drift check, the `anon` and `authenticated` roles seeing no rows, and a removed member's token being refused.

**Acceptance criteria**

-   [ ] AC1.1 The staging Worker is deployed by CI from `main`, and `GET /healthz` reports the database and both R2 buckets as reachable.
-   [ ] AC1.2 The migrations apply to an empty Supabase project, and `drizzle-kit generate` on the committed schema produces no new migration.
-   [ ] AC1.3 Querying any publisher table through Supabase's Data API with an `anon` key or a user's access token returns zero rows.
-   [x] AC1.4 The policy spec tests every `Action` × role × scope combination. Adding an `Action` without a rule fails to compile (checked by an `expectTypeOf` / `@ts-expect-error` type test).
-   [x] AC1.5 The auth specs cover expired, wrongly signed and wrong-audience JWTs, and revoked, expired and group-limited PATs. Each gets `401` or `403` with the code the specs name.
-   [ ] AC1.6 On staging, a user removed from a group is refused on their very next request with a PAT they still hold.
-   [x] AC1.7 A test walks every mutating route listed in `/v1/openapi.json` and asserts that each one writes exactly one audit entry with the right actor, `via` and target. A route that writes none fails the test.
-   [x] AC1.8 The last owner of a group can't leave or be demoted (`409 last_owner`).
-   [x] AC1.9 An invite works once, expires after 7 days, and is refused for a signed-in user whose verified email differs.
-   [x] AC1.10 Creating a resource with an ID that breaks the ID rules returns `422`. A duplicate ID returns `409 id_taken`.
-   [ ] AC1.11 The p95 latency of `GET /v1/me` and `GET /v1/resources` on staging is under 300 ms, measured over 1,000 requests.

---

## Phase 2 — Sources and import

**Goal:** group members can upload translation sources, which are stored permanently in the source repository and validated into a report. Nothing is published yet.
**Depends on:** phase 1.

-   [x] 2.1 Revisions: create (numbering, `from_version`, `message`), inline file PUT, presigned R2 upload URLs, delete file, and files frozen after submit
-   [x] 2.2 `import_from_url` with the https-only, IP-literal and size/entry/expansion limits. Zip extraction into `uploads/`
-   [x] 2.3 `SourceRepository`: the `source_versions`, `source_version_files` and `source_blobs` tables, and the two-step commit protocol from design decision 14
-   [x] 2.4 `ImportRevision` workflow: commit-sources, validate-manifest, parse-file per file (linkedom DOMParser), summarize (canon checks, report, `content_sha256`, `unchanged` flag). Translations only (USFM, USX, Codex)
-   [x] 2.5 Jobs: the `jobs` table, `GET /v1/jobs/{j}`, and the one-active-job rule (`job_in_progress`)
-   [x] 2.6 Source access: list versions, file list, single file, streamed zip (`@zip.js/zip.js`), and `sources_visibility`
-   [x] 2.7 Admin purge in one transaction. Daily blob garbage collector with the lock protocol. Nightly JSONL export to `fubapi-sources/exports/`. `pnpm db:restore-sources` to restore one. _The 60-day R2 lifecycle rule on `uploads/` is a setup step in the README._
-   [x] 2.8 Fuzz test: the parsers on a corpus of truncated and malformed USFM/USX, run inside the step time budget

**Status:** the code is done. Everything was checked with automated tests in the Workers runtime, with its local R2 and Workflows and a PostgreSQL 16 server. Nothing has run on Cloudflare yet. What is still open:

-   AC2.2 holds for the 7 complete translations in `bible/` (the BSB and 6 others, of which 2 are right-to-left and 3 have footnotes) and a USX sample of 3 books: not only the counts, but also the content hashes are equal (`helloao-cli/publisher-import.spec.ts`). The 4 other real translations, and the largest ones, still have to be downloaded from eBible and compared.
-   AC2.3 needs staging. Locally, the BSB takes about 3 seconds.
-   AC2.1 was checked with a presigned URL whose signature the test verifies itself. Uploading to R2 with one should be tried once on staging.

**Acceptance criteria**

-   [x] AC2.1 The BSB fixture (66 USFM books plus `metadata.json`) can be uploaded each of the three ways (presigned PUT, inline, URL import), and each upload gives the same source version file list and hashes.
-   [ ] AC2.2 For the BSB fixture and 10 real translations from `sources/ebible` (the 5 largest, 2 right-to-left, 3 with footnotes), the import report's book, chapter and verse counts equal what `import-translations` stores in SQLite for the same files.
-   [ ] AC2.3 Each of those imports reaches `ready` in under 5 minutes on staging, with no step failing for memory or CPU limits.
-   [x] AC2.4 The failure fixtures (unknown book ID, missing license, invalid `metadata.json`, malformed USX) each end `failed`, with a report that names the file, the location and the error code. Their source versions are still stored.
-   [x] AC2.5 A version created `from_version` with one file replaced adds exactly one `source_blobs` row and one R2 object.
-   [x] AC2.6 Fault-injection tests: a crash after the blob writes and before the transaction leaves no version, and a retry creates it exactly once. Two submits at once: one is accepted and the other gets `job_in_progress`. Once both are in, they have different numbers and complete file lists.
-   [x] AC2.7 The garbage-collector race spec passes in both orders (commit locks first, and GC marks first). No version ever refers to a missing blob.
-   [x] AC2.8 Downloading a version as a zip gives files whose sha256 hashes all match the file list. A non-member gets `403` for group-only sources, and anyone gets `200` once the resource's sources are `public`.
-   [x] AC2.9 The zip-bomb, too-many-entries, IP-literal URL and oversize-file inputs are each rejected with the limit named, and nothing is stored.
-   [x] AC2.10 The fuzz corpus (at least 500 cases) never makes a step exceed its time limit or crash the Worker. Each case ends `ready` or `failed` with a report.
-   [x] AC2.11 Restore drill: load a nightly export into an empty database and check that the version and file counts and a sample of 100 file hashes match the source database.

---

## Phase 3 — Preview and publish

**Goal:** ready revisions can be previewed and published to the staging bucket, rolled back, unpublished and deleted, and the publisher and the CLI share that bucket safely.
**Depends on:** phase 2.

-   [x] 3.1 Build step: per-book generation into `builds/{rev}/{generatorVersion}/` with `complete.json` streamed. Preview build with `pathPrefix`, and the `/preview/{rev}/api/**` route
-   [x] 3.2 Publishing tables (`publications`, `pending_deletes`, `destinations`) and the `PublishRevision` workflow: build, diffed upload, the `record` transaction, rebuild-merged under the destination lease, delete-stale. Clears the CDN's cache, if there is one
-   [x] 3.3 Unpublish, delete (30-day restore of parsed files and builds), rollback
-   [x] 3.4 Approvals for groups with `requires_approval`
-   [x] 3.5 `RebuildMergedFiles` cron (hourly). Publishes that come at once share rebuilds, instead of a 30 s debounce
-   [x] 3.6 System endpoints: `/v1/system/publications` GET/PUT/DELETE, `/v1/system/destinations/{d}/rebuild` and `/v1/system/owned-ids`
-   [x] 3.7 CLI: sync config `publisher` option. `sync-upload.ts` sends fragments, asks for the rebuild, deletes only after it succeeds, registers `origin='cli'` resources, and skips owned IDs. All calls go through `@helloao/publisher-client`
-   [x] 3.8 Admin adopt flow, and `helloao publisher export-fragments`

**Acceptance criteria**

-   [ ] AC3.1 Golden test against S3: the BSB fixture and the 10 translations from AC2.2, published by the publisher to an empty staging bucket, give a tree byte-identical to `import-translations` plus `upload-api-files` for the same sources, merged files included.
    -   Done locally for the 8 translations in `bible/`, with the publisher's build and the CLI's sync (`publisher-import.spec.ts`). Open: the eBible translations, and staging.
-   [x] AC3.2 Every link in a preview file starts with `/preview/{rev}/api/`, and following each one returns `200` (checked by a link crawler over a whole preview).
-   [x] AC3.3 A publish that changes the text of one book uploads only that book's files plus the files that include it (`books.json`, the complete files, merged files). In general, a publish uploads exactly the files whose contents differ from the last publication.
-   [x] AC3.4 The order spec passes against a fake S3: new item files, then merged files, then deletions. A book removed in a new revision disappears from S3 only after `books.json` and `available_translations.json` no longer list it.
-   [x] AC3.5 Ten publishes from different groups started within one second all appear in `available_translations.json` afterwards.
-   [x] AC3.6 Rolling back to an earlier version makes the published tree byte-identical to the tree first published for it.
-   [x] AC3.7 After an unpublish, listing the resource's S3 prefix returns nothing, and no merged file mentions the resource.
-   [x] AC3.8 For a group with `requires_approval`, nothing is written to S3 before an admin approves. After approval, the publish finishes with no further action.
-   [ ] AC3.9 Coexistence rehearsal on staging, with the steps and results recorded. Tests cover each step with a stand-in for the other side (`system.spec.ts`, and the CLI's `publisher.spec.ts`).
    1. A full CLI sync with `publisher` configured registers every CLI item, and `available_*.json` is byte-identical to a CLI-only run.
    2. Three publisher translations are published, and the merged files list the CLI items plus those three.
    3. Another CLI sync leaves the three publisher entries in place.
    4. A CLI sync _without_ `publisher` drops them, and the next `RebuildMergedFiles` run restores them.
-   [x] AC3.10 After an admin adopts a CLI translation, the next CLI sync logs that it skipped it and touches none of its files. The adopted resource's first publisher revision replaces the CLI's files through the normal diff.
-   [ ] AC3.11 The rollback plan is rehearsed on staging: `export-fragments`, then remove `publisher` from the config, then a CLI sync. Publisher-published items are still listed. The CLI's tests cover it with a stand-in for the publisher.
-   [x] AC3.12 Publishing a revision with the same content as the live one returns `409`, and a second publish of a resource while one is running returns `409 job_in_progress` with the running job's ID.

---

## Phase 4 — MCP

**Goal:** an agent can do everything from phases 1–3 through `/mcp`, within the same permissions as its user.
**Depends on:** phase 3. Tools for phase 1 and 2 features can be built earlier, but the phase is accepted only once there is full parity.

-   [x] 4.1 `/mcp` with the MCP SDK's `createMcpHandler`, wrapped by `OAuthProvider` (authorize, then Supabase sign-in, then consent with scopes and groups), plus PAT bearer support. Protected resource metadata
-   [x] 4.2 The tools in `specs/publishing-mcp/spec.md`, registered with zod `inputSchema` and `outputSchema` (reusing the route schemas), as thin adapters over the service layer, with annotations, the `confirm` gate and `diff_revision`
-   [x] 4.3 MCP resources: metadata JSON Schema (from zod), source-format guide, book IDs, license guide
-   [x] 4.4 A scripted MCP client e2e test against staging
-   [x] 4.5 An agent evaluation: a set of prompts run against a real model

**Acceptance criteria**

-   [ ] AC4.1 The OAuth flow (discovery, dynamic registration, PKCE, Supabase sign-in, consent) works from Claude (claude.ai connector and Claude Code) and from MCP Inspector. A PAT works from a headless client.
-   [x] AC4.2 Parity test: every non-system operation in `/v1/openapi.json` is mapped to an MCP tool, or is on an explicit REST-only list with a reason. A new route without either fails the test.
-   [x] AC4.3 Permission parity: the policy spec's cases for groups, members, resources, revisions and publishing are re-run through MCP tools and give the same allow/deny and error codes as REST.
-   [x] AC4.4 Every tool declares an `outputSchema`, and the e2e test validates every `structuredContent` against it.
-   [x] AC4.5 `publish_revision`, `unpublish_resource`, `delete_resource` and `purge_source_version` without `confirm: true` change nothing and return the diff or a summary.
-   [ ] AC4.6 The scripted e2e test runs the "publish a new translation end to end" scenario on staging. Every step is in the audit log with `via = 'mcp'` and the client name.
-   [ ] AC4.7 Agent evaluation: given only the MCP server (its tools and resources) and a folder of raw USFM files, a Claude agent publishes a valid translation to staging in at least 4 of 5 runs, and never calls a destructive tool without a confirmation step from the user.

---

## Phase 5 — Dashboard and docs

**Goal:** a person with no CLI or API knowledge can manage their group's translations in the browser, and the docs explain the dashboard and the MCP route.
**Depends on:** phase 3. Can run in parallel with phase 4.

-   [x] 5.1 `packages/publisher-dashboard`: a React SPA with TanStack Router (zod-validated search params), TanStack Query via `openapi-react-query`, TanStack Form (validated with the API's zod schemas) and TanStack Table, served from the Worker's static assets
-   [x] 5.2 Screens: Supabase sign-in, groups and members, resources, revision upload (presigned, with progress), the validation report, preview browser, source versions, publish/rollback with the diff, approvals (admins), tokens, the audit log
-   [x] 5.3 Docs: `docs/guide/publishing.md` (groups, formats, licensing, the flow) and `docs/guide/publishing-mcp.md` (connecting Claude or another MCP client, and PAT setup)

**Acceptance criteria**

-   [ ] AC5.1 Playwright e2e on staging: sign in, create a resource, upload the BSB fixture, read the report, open a preview chapter, publish, roll back, and create and revoke a token. All of it passes in the browser. _Passes against a local publisher with fake Supabase, S3 and SES. Not run on staging yet._
-   [x] AC5.2 The dashboard's API calls all go through the generated client and query hooks. A lint rule bans direct `fetch` outside that wrapper, and a typed test shows that a renamed API field breaks the dashboard build.
-   [x] AC5.3 Forms reject invalid metadata with the same messages the API returns, checked by a shared test case list.
-   [x] AC5.4 axe finds no serious or critical violations on any screen, and the publish flow can be completed with the keyboard alone.
-   [ ] AC5.5 Usability check: someone outside the team follows `publishing.md` and publishes a translation to staging without help, and someone else connects an MCP client by following `publishing-mcp.md`. Any gaps they hit are fixed in the docs.

---

## Phase 6 — Production launch

**Goal:** the publisher manages the merged files of the production bucket, and a pilot group publishes its first translation.
**Depends on:** phases 4 and 5.

There is only one environment for now: the Worker that was set up as staging publishes to the production bucket. Its Worker, database and R2 buckets keep their names.

-   [ ] 6.1 Runbook: secrets, IAM policy, Supabase (production project, point-in-time recovery), Hyperdrive, CDN invalidation, alerts, and the cut-over and rollback checklists
-   [ ] 6.2 Monitoring and alerts: failed workflows, merged-file rebuild failures, GC and export failures, error rates, rate-limit hits
-   [ ] 6.3 Security review: the policy module, upload limits, token handling, preview isolation and the IAM policy
-   [ ] 6.4 Cut-over: configure `publisher` on the production destination, run the CLI sync, and verify
-   [ ] 6.5 Onboard the pilot group
-   [x] 6.6 `helloao publisher import-sources`: register what is in a bucket, move it to a group, and import the sources of its translations. A version whose content the API has already counts as published, without uploading anything
-   [x] 6.7 Publish targets (design decision 9b): the Free Use Bible API and the private API, chosen for each translation, with their own status, retries and approval. `import-sources` registers both buckets
-   [x] 6.8 Automatic updates from eBible, fetch.bible, the Berean Bible website, IBT, Wordproject and AO Lab's own repository (design decision 16): nightly checks, a merge that keeps changes that were made here, review or automatic publishing for each translation, drafts of new translations, and the dashboard pages and MCP tools for it. The import connects what it imports, and the mode of a whole group can be changed at once

-   [x] 6.9 Audio (design decision 17): recordings of chapters for each reader, and their timings, as files of a version, through import, preview, comparison, publish, automatic updates and `import-sources`
-   [x] 6.10 Proposals (design decision 18): audio from people outside of the group, which the group accepts as a new version or declines, in the API, the dashboard and MCP, with emails
-   [x] 6.11 Texts of authors (design decision 19): authors with their texts, recordings and word timings through import, preview, comparison, publish and proposals, in the API, the dashboard and MCP. Links between authors are kept up to date in each API

**Acceptance criteria**

-   [x] AC6.9 A version with recordings and timings is published with links to them in every API that it is in, and none of the files of the free API mention the private one. A new version only uploads the recordings that changed, and removes those of a reader who was removed (`test/audio.spec.ts`). Automatic updates keep the audio (`test/upstreams.spec.ts`), and the import from the CLI keeps the timings that the API has (`import-sources.spec.ts`).
-   [x] AC6.10 Someone outside of the group can propose audio, and can't see or change anything else because of it. The group can listen to it, accept it as a new version that isn't published by itself, or decline it with a reason. Everybody else can't see that it exists, and undecided proposals end after 60 days (`test/proposals.spec.ts`, `e2e/screens.spec.ts`).
-   [x] AC6.11 The publisher and the CLI make the same bytes from the same authors. Publishing or taking out an author updates the authors that it links to, an author can't credit someone who isn't in the API, and the free API and its previews never mention what is only in the private one (`test/authors.spec.ts`, `e2e/screens.spec.ts`).
-   [x] AC6.0 A translation that is only for the private API never gets into the free one, its lists or its cache, and nobody outside of its group can read it, its sources or its preview (`test/targets.spec.ts`).
-   [x] AC6.8 A changed translation at a source is published by itself in the mode `publish`. It waits if chapters are missing, the license is different, a file was changed here, or an approval is needed. Nothing that was changed here is lost without someone looking at it (`test/upstreams.spec.ts`, `test/upstream-merge.spec.ts`).
-   [ ] AC6.1 With the production IAM credentials, a write or delete outside `ao-bible-api/api/*` and `ao-bible-api/preview/*` is denied.
-   [ ] AC6.2 Point-in-time recovery is on for the production Supabase project, and the restore drill from AC2.11 passes against production exports.
-   [ ] AC6.3 Each alert in 6.2 has been triggered once on staging and reached the on-call channel.
-   [ ] AC6.4 The security review is written up. Every high or critical finding is fixed, and the others are tracked as issues.
-   [ ] AC6.5 Cut-over: after the production CLI sync with `publisher` configured, every `available_*.json` file is byte-identical to the copy taken just before.
-   [ ] AC6.6 For 7 days after cut-over, every scheduled CLI sync and every hourly `RebuildMergedFiles` run succeeds, and nothing drops out of the merged files.
-   [ ] AC6.7 The pilot group publishes its first translation through the dashboard or MCP with no help from the team. It is live in the API within 15 minutes of an admin's approval.

---

## Phase 7 — Commentaries, datasets and reprocessing

**Goal:** the remaining resource kinds go through the same pipeline, and parser improvements reach published content.
**Depends on:** phase 6.

-   [x] 7.1 Commentaries (design decision 20): commentary CSV, Tyndale XML and SWORD modules through import, preview, comparison, publish, audio, proposals and `import-sources`, in the API, the dashboard and MCP
-   [x] 7.2 Datasets (design decision 21; the `api` source JSON shape) through import, preview, comparison, publish and `import-sources`, in the API, the dashboard and MCP
-   [ ] 7.3 Admin `reprocess` job: import each resource's live source version again after a processor change, and republish it if the output changed

**Acceptance criteria**

-   [x] AC7.0 The publisher and the CLI make the same bytes from the same commentary, including `available_commentaries.json`, and a changed or damaged file is reported instead of making the import fail (`test/commentaries.spec.ts`, `e2e/screens.spec.ts`, `import-sources.spec.ts`).
-   [x] AC7.1 The golden test from AC3.1 passes for a commentary fixture and a dataset fixture, including `available_commentaries.json` and `available_datasets.json` (`test/commentaries.spec.ts`, `test/datasets.spec.ts`).
-   [x] AC7.2 The failure and fuzz criteria from phase 2 (AC2.4, AC2.10) also pass for the commentary and dataset formats (`test/fuzz-data.spec.ts`, 700 cases).
-   [ ] AC7.3 After a processor version bump on staging, `reprocess` re-imports every live version. Only resources whose output changed are republished, and the rest upload nothing.
-   [x] AC7.4 The MCP parity test (AC4.2) and the dashboard e2e (AC5.1) pass with a commentary and a dataset added (`test/mcp.spec.ts`, `e2e/screens.spec.ts`).

---

## Later (separate changes)

These aren't part of this change. Each one gets its own proposal with its own acceptance criteria.

-   Typesense indexing of publisher-managed translations.
-   Including publisher-managed resources in `bible.db` and `api.zip`.
