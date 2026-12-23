## Why

Today only maintainers can add or update content in the Free Use Bible API. Every translation, commentary and dataset goes through the `helloao-cli` on a maintainer's machine: source directories, a local SQLite database, `npm run sync`, and AWS credentials for the `ao-bible-api` bucket. Partners who produce translations (Bible societies, translation teams, dataset authors) have to hand their files to us and wait.

We want a hosted publishing service. It lets those partners manage their own content in the API, safely and without our help, and it is just as usable by an AI agent as by a person.

## What Changes

- New **publisher** web service (`packages/publisher`) that runs on **Cloudflare Workers**. It has a REST API (`/v1`), an **MCP** endpoint (`/mcp`) and a small dashboard, all over one service layer.
- **Supabase** holds the control plane (Postgres) and signs users in (Supabase Auth). The Worker reaches Postgres through Hyperdrive.
- **Groups** own resources. A resource is one translation, commentary or dataset. A group has members with the role `owner` or `editor`. Members manage their group's resources. Platform **admins** manage every group and resource.
- **Revisions**: every change to a resource is an immutable revision. You upload sources, then validate (parse with the existing `@helloao/tools` parsers), preview, and publish. An older revision can be republished to roll back.
- **Source repository**: every source bundle submitted for a resource is kept permanently as a numbered version, alongside all older versions. The manifests (versions and their file lists) are rows in Postgres, so each version is created or purged in one ACID transaction. The file contents are in a second R2 bucket (`fubapi-sources`), stored once by content hash, so a version that changes one book stores only that book. Members can list and download any version, or start a new revision from one. Only an audit-logged admin purge can remove a version.
- **Publishing** writes the same API files that `helloao-cli sync` produces to **AWS S3** (`s3://ao-bible-api/api/...`). It uses the same `generateApiForDataset` / `generateFilesForApi` code with the production generation options. Heavy work runs in **Cloudflare Workflows** with staging in **R2**.
- **Merged files** (`available_translations.json`, `available_commentaries.json`, `available_datasets.json`, the OpenAPI document) get one owner: the publisher. It builds them from per-resource fragments in Postgres. The CLI `sync` reports its fragments to the publisher instead of uploading merged files itself, so both can publish to the same bucket safely.
- **Credentials**: Supabase session JWTs for the dashboard, personal access tokens for scripts and headless agents, and OAuth 2.1 (the MCP authorization spec) for interactive MCP clients. Every route checks access with the same policy function.
- An append-only **audit log** records every change and who made it, and how: web, API or MCP.
- Runtime-agnostic code moves out of `helloao-cli` into `@helloao/tools` so that the CLI and the Worker share it: merged-file fragments and merging, JSON serialization and hashing, and the generator version.

Not in this change: billing, public self sign-up of new groups (an admin creates groups), audio upload, Typesense indexing of service-managed translations, and including service-managed resources in `bible.db` / `api.zip`. The last two are listed as a follow-up phase in `design.md`.

## Capabilities

### New Capabilities
- `publishing-access`: users, groups, memberships, admins, access tokens, the authorization policy and the audit log.
- `publishing-pipeline`: resources, revisions, uploads, the source repository, validation, preview, publish, unpublish, rollback, and coexistence with the CLI sync in the same bucket.
- `publishing-mcp`: the MCP endpoint, its authentication, and the tools it offers agents.

### Modified Capabilities
- `sync-pipeline`: for a destination that a publisher manages, the sync sends its items' merged-file fragments to the publisher and does not upload merged files. It also skips resource IDs that the publisher owns.

## Impact

- New package `packages/publisher`: a Worker built on libraries that enforce types at every boundary: Hono with `@hono/zod-openapi`, Drizzle ORM with `drizzle-kit` and `drizzle-zod` (postgres.js over Hyperdrive), the MCP SDK with zod input and output schemas, `wrangler types`, `jose`, `aws4fetch`, `linkedom` and `@cloudflare/workers-oauth-provider`. It uses stricter `tsconfig` settings and typescript-eslint `strictTypeChecked`, and has SQL migrations generated from the Drizzle schema.
- New package `packages/publisher-client`: a typed client (`openapi-typescript` + `openapi-fetch`) for the dashboard and the CLI.
- New package `packages/publisher-dashboard`: a React SPA on TanStack Router, Query (through `openapi-react-query`), Form and Table, served from the Worker's static assets. and a `wrangler.jsonc` with R2, Hyperdrive, KV, Workflows and rate limiting bindings.
- `packages/helloao-tools`: a new `publishing/` module (merged-file fragments, serialization, generator version, content hashing) with no Node APIs.
- `packages/helloao-cli`: `sync-upload.ts` and `files.ts` use the shared module. A new `publisher` destination option is added to the sync config.
- Infrastructure: a Supabase project, a Cloudflare account (Workers Paid, for Workflows and longer CPU limits), R2 buckets `fubapi-publisher-staging` (regenerable working files) and `fubapi-sources` (the permanent source repository), and an IAM user that can only write and delete under `ao-bible-api/api/*` and `ao-bible-api/preview/*`.
- Docs: a new "Publishing your translation" guide and an MCP setup page under `docs/ha/guide/`.
