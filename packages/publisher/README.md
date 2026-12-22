# Free Use Bible API publisher

The self-service publishing service for the Free Use Bible API. It runs on Cloudflare Workers, with Supabase for sign-in and the database.
The design is in [`openspec/changes/add-publishing-service`](../../openspec/changes/add-publishing-service/design.md).

It's being built in phases. This is phase 1, the control plane: users, groups, invites, tokens, resources and the audit log. Nothing can be uploaded or published yet.

## Layout

| Path                  | What it does                                                                            |
| --------------------- | --------------------------------------------------------------------------------------- |
| `src/db/schema.ts`    | The tables. The migrations are generated from it                                        |
| `src/policy.ts`       | Who can do what. Every permission check is in this file                                 |
| `src/auth`            | Checks Supabase access tokens and personal access tokens (`fubp_…`)                     |
| `src/services`        | The operations. Every change goes through `mutate()`, which also writes the audit entry |
| `src/routes`          | The REST API: a thin layer over the services, with zod schemas                          |
| `../publisher-client` | A typed client, generated from the API's OpenAPI document (`/v1/openapi.json`)          |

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

Always run wrangler through the package scripts. They inject the hashes of the processing code, which the CLI also uses to decide what is up to date.

## Setting up an environment

You need a Supabase project and a Cloudflare account on a paid Workers plan. Staging is described here.

1. **Supabase project.** In its Auth settings:
    - turn on email sign-in (magic links) and one OAuth provider,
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

6. **Settings.** In `wrangler.jsonc`, fill in the Hyperdrive ID, `SUPABASE_URL` and `DASHBOARD_URL`, then run `pnpm types`.
7. **Deploy.** Merge to `main`. `.github/workflows/deploy-publisher.yml` applies new migrations and deploys. It needs these GitHub secrets, and skips the deploy while `wrangler.jsonc` still has placeholders:
    - `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, the same as for the docs. The token also needs access to Hyperdrive and R2.
    - `PUBLISHER_STAGING_DATABASE_URL`, the connection string from step 2.
8. **Invite emails.** Optional. Without a [Resend](https://resend.com) key, the API still returns the link of each invite, to send it yourself.

    ```bash
    pnpm exec wrangler secret put RESEND_API_KEY
    ```

9. **The first admin.** They have to sign up first.

    ```bash
    DATABASE_URL='postgres://…' pnpm db:seed-admin someone@example.org
    ```

10. **Check it.** This checks `/healthz`, the latency, and that Supabase's Data API returns nothing. The settings are described at the top of the script.

    ```bash
    pnpm check:staging
    ```
