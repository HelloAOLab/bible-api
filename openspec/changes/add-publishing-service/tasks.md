## 0. Shared code (helloao-tools / helloao-cli)

- [ ] 0.1 Add `packages/helloao-tools/publishing/` with `mergeFileContents`, `emptyLists`, fragment building and `buildMergedFileContents(fragments)`, moved from `helloao-cli/files.ts` / `sync-upload.ts`. Switch the CLI to them. Verify: `sync.spec.ts` passes unchanged
- [ ] 0.2 Add a runtime-agnostic `serializeJsonFile` (Web Streams, `crypto.subtle` sha256 with the same base64 output) and `getGeneratorVersion`, moved from `processor.ts`. Verify: CLI generator versions are unchanged for the same build
- [ ] 0.3 Add `S3FetchUploader` (aws4fetch) that implements `Uploader`. Verify with a spec against a mocked fetch: PUT with the right headers and content type, DELETE batches
- [ ] 0.4 Golden test: generate the `bsb` test fixture through the CLI path and through the new shared functions only, without `fs`. Assert byte-identical trees

## 1. Control plane (packages/publisher)

- [ ] 1.1 Scaffold the Worker: Hono + `@hono/zod-openapi`, `wrangler.jsonc` (Hyperdrive, R2 `fubapi-publisher-staging` and `fubapi-sources`, KV `OAUTH_KV`, Workflows, rate limiter, cron), `wrangler types`, and an esbuild that injects `__HELLOAO_CODE_HASHES__`. `GET /healthz`
- [ ] 1.1a Type-safety baseline (design decision 15): strict `tsconfig` (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, worker types only), typescript-eslint `strictTypeChecked`, Vitest with `@cloudflare/vitest-pool-workers`, branded ID schemas, the `PublisherError` union, and CI jobs for `tsc --noEmit`, lint and `wrangler types` drift
- [ ] 1.2 Drizzle schema for every table in design decision 2: enums, the partial unique index on active jobs, RLS on with no policies, the `publisher_app` role. Generate the SQL migrations with `drizzle-kit` and derive the row schemas with `drizzle-zod`
- [ ] 1.3 Auth: Supabase JWT verification through cached JWKS, PAT lookup, and `Principal` loading with live memberships. Specs for expired, foreign-key and revoked tokens
- [ ] 1.4 `policy.ts` `can(principal, action, target)`, plus a table-driven spec that covers every cell of the matrix in design decision 4, scopes and token group limits included
- [ ] 1.5 Service and REST: `/v1/me`, groups, members, invites (with an email through Supabase's SMTP or Resend), tokens, resources (CRUD, move, ID rules, `id_taken`). Every mutation writes `audit_log` in the same transaction
- [ ] 1.6 OpenAPI document generated from the `@hono/zod-openapi` routes, served at `/v1/openapi.json`. Generate `packages/publisher-client` with `openapi-typescript` + `openapi-fetch`, and add a CI check that fails when the committed client is out of date

## 2. Pipeline

- [ ] 2.1 Revisions: create (numbering, `base_revision_id`), inline file PUT, presigned R2 upload URLs, the file manifest, and delete file. Specs for size limits and for files frozen after submit
- [ ] 2.2 `import_from_url` with the https-only, IP-literal and size/entry/expansion limits. Zip extraction into `uploads/`
- [ ] 2.2a `SourceRepository` module: the `source_versions`, `source_version_files` and `source_blobs` tables, and the two-step commit protocol from design decision 14 (blobs first with server-side `crypto.DigestStream`, then one transaction for version, files, revision state and audit). Specs: identical files stored once, a crash between steps leaves no version, concurrent submits get distinct numbers, failed imports are kept
- [ ] 2.2b `create_revision` with `from_version` (start from an earlier version's files), plus a 7-day R2 lifecycle rule on `uploads/` for revisions never submitted
- [ ] 2.2c Source access: list versions, file list, single file, streamed zip (`@zip.js/zip.js`), presigned GET, and `sources_visibility`. Admin purge in one transaction (reason, audit). Daily blob garbage collector with the lock protocol from decision 14, plus a spec that interleaves it with a commit. Nightly JSONL export of manifests to `fubapi-sources/exports/`
- [ ] 2.3 `ImportRevision` workflow: commit-sources, validate-manifest, parse-book per file (linkedom DOMParser), summarize (canon checks, report, `content_sha256`, `unchanged` flag). Fixtures: a valid USFM bundle, an unknown book, a missing license, malformed USX
- [ ] 2.4 Build step: per-item generation into `builds/{rev}/{generatorVersion}/`, with `complete.json` streamed. Preview build with `pathPrefix`, and the `/preview/{rev}/api/**` route
- [ ] 2.5 `PublishRevision` workflow: ensure-build, diffed batched upload, the `record` transaction, rebuild-merged under the destination lease, delete-stale, optional CDN invalidation. A spec for the order (new files, then merged, then deletes) against a fake uploader
- [ ] 2.6 Unpublish, delete (30-day restore), rollback, and the one-active-job rule (`job_in_progress`)
- [ ] 2.7 Approvals for groups with `requires_approval`: the request, then admin approve or reject, then continue the publish
- [ ] 2.8 `RebuildMergedFiles` cron (hourly) and a 30 s debounce
- [ ] 2.9 Commentaries (CSV / Tyndale XML) and datasets (`api` source JSON shape) through the same pipeline, with fixtures for each
- [ ] 2.9a Admin `reprocess` job: import each resource's live source version again after a processor change, and republish it if the output changed
- [ ] 2.10 Fuzz test: the parsers on a corpus of truncated and malformed USFM/USX, run inside the step time budget

## 3. CLI integration

- [ ] 3.1 Sync config `publisher` option on a destination. `/v1/system/publications` PUT/DELETE, `/v1/system/destinations/{d}/rebuild` and `/v1/system/owned-ids` on the publisher
- [ ] 3.2 `sync-upload.ts`: with a publisher, send fragments, ask for the rebuild, delete only after it succeeds, and register `origin='cli'` resources. `sync.ts`: exclude owned IDs. Calls go through `@helloao/publisher-client`. Specs with a fake publisher
- [ ] 3.3 `helloao-cli publisher export-fragments` for the rollback plan
- [ ] 3.4 Admin adopt flow end to end on staging

## 4. MCP

- [ ] 4.1 `/mcp` with the `agents` SDK `createMcpHandler`, wrapped by `OAuthProvider` (authorize, then Supabase sign-in, then consent with scopes and groups), plus PAT bearer support. Protected resource metadata
- [ ] 4.2 The tools in `specs/publishing-mcp/spec.md`, registered with zod `inputSchema` and `outputSchema` (reusing the route schemas), as thin adapters over the service layer, with annotations, the `confirm` gate and `diff_revision`
- [ ] 4.3 MCP resources: metadata JSON Schema (from zod), source-format guide, book IDs, license guide
- [ ] 4.4 Agent e2e test: a scripted MCP client runs the "publish a new translation end to end" scenario against the staging Worker and staging bucket

## 5. Dashboard and docs

- [ ] 5.1 `packages/publisher-dashboard`: a React SPA with TanStack Router (zod-validated search params), TanStack Query via `openapi-react-query`, TanStack Form (validated with the API's zod schemas) and TanStack Table, served from the Worker's static assets. Screens: Supabase sign-in, groups and members, resources, revision upload (presigned), the validation report, preview browser, source versions, publish/rollback, tokens, the audit log
- [ ] 5.2 Docs: `docs/ha/guide/publishing.md` (groups, formats, licensing, the flow) and `docs/ha/guide/publishing-mcp.md` (connecting Claude or another MCP client, and PAT setup)
- [ ] 5.3 Runbook: secrets, IAM policy, Hyperdrive setup, staging-to-production cut-over checklist (design: Migration Plan, phase 3)
