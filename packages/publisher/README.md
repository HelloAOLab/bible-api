# Free Use Bible API publisher

The self-service publishing service for the Free Use Bible API. It runs on Cloudflare Workers, with Supabase for sign-in and the database.
The design is in [`openspec/changes/add-publishing-service`](../../openspec/changes/add-publishing-service/design.md).

It's being built in phases. Phase 1 is the control plane: users, groups, invites, tokens, resources and the audit log. Phase 2 is the source repository: members upload the files of a translation, which are stored for good and checked. Nothing can be published yet, and commentaries and datasets can't be uploaded yet.

## Layout

| Path                  | What it does                                                                            |
| --------------------- | --------------------------------------------------------------------------------------- |
| `src/db/schema.ts`    | The tables. The migrations are generated from it                                        |
| `src/policy.ts`       | Who can do what. Every permission check is in this file                                 |
| `src/auth`            | Checks Supabase access tokens and personal access tokens (`fubp_…`)                     |
| `src/services`        | The operations. Every change goes through `mutate()`, which also writes the audit entry |
| `src/routes`          | The REST API: a thin layer over the services, with zod schemas                          |
| `src/storage`         | The R2 buckets: uploads, and the repository of all source versions                      |
| `src/imports`         | Reads archives and URLs, checks and parses the files, and writes the report             |
| `src/workflows`       | The Cloudflare Workflow that imports a revision                                         |
| `src/maintenance`     | The scheduled jobs, and the export and restore of the source repository                 |
| `src/limits.ts`       | How much can be uploaded                                                                |
| `../publisher-client` | A typed client, generated from the API's OpenAPI document (`/v1/openapi.json`)          |

## Uploading a translation

1. `POST /v1/resources/translation/{id}/revisions` starts a revision. With `{"fromVersion": 3}` it starts with the files of version 3, so only the changed ones have to be uploaded.
2. Add `metadata.json` and the USFM, USX or Codex files, in any of these ways:
    - `PUT /v1/revisions/{revision}/files/{path}` with the contents, up to 5 MB. Write a `/` in the path as `%2F`.
    - `POST /v1/revisions/{revision}/upload-urls` returns URLs to `PUT` the files to, up to 10 MB each. They work for 15 minutes.
    - `POST /v1/revisions/{revision}/import-url` downloads a zip or a single file.
3. `POST /v1/revisions/{revision}/submit` stores the files as a version that is never changed again, and starts the import. It returns a job.
4. `GET /v1/jobs/{job}` shows the progress. When it's done, `GET /v1/revisions/{revision}` has the report.

`GET /v1/resources/translation/{id}/sources` lists all versions, and `…/sources/{number}/zip` downloads one.

## Development

The tests need a PostgreSQL 16 server that the `postgres` user can sign in to. They make their own database and delete it afterwards.

```bash
docker run --rm -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:16
```

```bash
pnpm test
```

Set `TEST_DATABASE_URL` to use another server. CI also runs these:

| Command              | Checks                                               | To fix it          |
| -------------------- | ---------------------------------------------------- | ------------------ |
| `pnpm typecheck`     | Types                                                |                    |
| `pnpm lint`          | typescript-eslint's `strictTypeChecked` rules        |                    |
| `pnpm types:check`   | `worker-configuration.d.ts` matches `wrangler.jsonc` | `pnpm types`       |
| `pnpm db:check`      | Every change of the schema has a migration           | `pnpm db:generate` |
| `pnpm openapi:check` | The client matches the API                           | `pnpm openapi`     |

`packages/helloao-cli/publisher-import.spec.ts` checks that the publisher and the CLI import the same translations in the same way. It's part of the repository's Jest tests. Raise `IMPORT_VERSION` in `src/processor-version.ts` when a change in `src/imports` gives other results for the same files.

`patches/postgres@3.4.11.patch` stops postgres.js from raising an error that nothing can catch whenever a connection is closed in Workers. Check whether it's still needed when you update postgres.js.

Always run wrangler through the package scripts. They inject the hashes of the processing code, which the CLI also uses to decide what is up to date.

## Setting up an environment

You need a Supabase project and a Cloudflare account on a paid Workers plan. Staging is described here.

1. **Supabase project.** In its Auth settings:
    - turn on email sign-in (magic links) and one OAuth provider,
    - set up custom SMTP, because Supabase's own sender is only for testing: few emails per hour, and only to members of your Supabase team. With Amazon SES, create SMTP credentials in the SES console. They are not the same as the access key in step 8,
    - keep "Confirm email" on, because invites rely on verified addresses,
    - turn anonymous sign-ins off,
    - switch JWT signing to an asymmetric key (ES256). The publisher refuses tokens that are signed with the legacy shared secret.
2. **Migrations.** `DATABASE_URL` is the direct connection string of the `postgres` user.

    ```bash
    DATABASE_URL='postgres://…' pnpm db:migrate
    ```

3. **The Worker's database user.** The migrations create `publisher_app` without a password. Set one in Supabase's SQL editor:

    ```sql
    ALTER ROLE publisher_app LOGIN PASSWORD '<a long random password>';
    ```

4. **Hyperdrive.** Caching has to be off. Otherwise a removed member could keep their access for up to a minute. Use the direct connection to the database, not Supabase's pooler, because Hyperdrive pools connections itself.

    ```bash
    pnpm exec wrangler hyperdrive create fubapi-publisher-staging --caching-disabled --connection-string='postgres://publisher_app:…'
    ```

5. **Buckets.**

    ```bash
    pnpm exec wrangler r2 bucket create fubapi-publisher-staging
    ```

    ```bash
    pnpm exec wrangler r2 bucket create fubapi-sources-staging
    ```

    Delete uploads that were never submitted after 60 days. Only add this to the first bucket. The second one keeps everything.

    ```bash
    pnpm exec wrangler r2 bucket lifecycle add fubapi-publisher-staging uploads uploads/ --expire-days 60
    ```

    For upload URLs, create an R2 API token in the Cloudflare dashboard with "Object Read & Write" for `fubapi-publisher-staging` only. Set its keys as secrets after the first deploy, and `R2_ACCOUNT_ID` in the next step. Without them, everything else works, and asking for upload URLs returns `uploads_unavailable`.

    ```bash
    pnpm exec wrangler secret put R2_ACCESS_KEY_ID
    ```

    ```bash
    pnpm exec wrangler secret put R2_SECRET_ACCESS_KEY
    ```

    Browsers can only use the upload URLs once the bucket has a CORS policy that allows `PUT` from the dashboard's address. That's for phase 5, which adds the dashboard.

6. **Settings.** In `wrangler.jsonc`, fill in the Hyperdrive ID, `SUPABASE_URL`, `DASHBOARD_URL` and `R2_ACCOUNT_ID`, then run `pnpm types`.
7. **Deploy.** Merge to `main`. `.github/workflows/deploy-publisher.yml` applies new migrations and deploys. It needs these GitHub secrets, and skips the deploy while `wrangler.jsonc` still has placeholders:
    - `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, the same as for the docs. The token also needs access to Hyperdrive and R2.
    - `PUBLISHER_STAGING_DATABASE_URL`, the connection string from step 2.
8. **Invite emails.** They're sent with Amazon SES. Optional: without it, the API still returns the link of each invite, to send it yourself.
    - In `wrangler.jsonc`, set `SES_REGION` to the region where your domain is verified, and `INVITE_FROM` to an address of that domain. SES must be out of its sandbox there, or it only sends to verified addresses.
    - Create an IAM user for this only, with the `ses:SendEmail` permission and nothing else. Set its access key as secrets:

    ```bash
    pnpm exec wrangler secret put SES_ACCESS_KEY_ID
    ```

    ```bash
    pnpm exec wrangler secret put SES_SECRET_ACCESS_KEY
    ```

9. **The first admin.** They have to sign up first.

    ```bash
    DATABASE_URL='postgres://…' pnpm db:seed-admin someone@example.org
    ```

10. **Check it.** This checks `/healthz`, the latency, and that Supabase's Data API returns nothing. The settings are described at the top of the script.

    ```bash
    pnpm check:staging
    ```

## Restoring the source repository

Turn on point-in-time recovery in Supabase, and use that first if the database is lost. If that isn't possible, the files are still in R2, and every night a list of all versions is exported to `exports/{date}/` in the sources bucket.

1. Set up a new Supabase project with the migrations, as above. The person who will own the restored translations has to sign in to the publisher once.
2. Download the five files of the newest export that has a `manifest.json`: that one, and `resources`, `source_blobs`, `source_versions` and `source_version_files` (`.jsonl.gz`). An export without a manifest isn't complete.

    ```bash
    pnpm exec wrangler r2 object get fubapi-sources-staging/exports/2030-01-02/manifest.json --remote --file export/manifest.json
    ```

3. Restore it. This either works completely or changes nothing.

    ```bash
    DATABASE_URL='postgres://…' pnpm db:restore-sources export someone@example.org
    ```

All translations are now drafts in the group `restored-sources`. An admin can move them to new groups. Members, revisions and what was published aren't in the export.
