# Free Use Bible API publisher

The self-service publishing service for the Free Use Bible API. It runs on Cloudflare Workers, with Supabase for sign-in and the database.
The design is in [`openspec/changes/add-publishing-service`](../../openspec/changes/add-publishing-service/design.md).

It's being built in phases. Phase 1 is the control plane: users, groups, invites, tokens, resources and the audit log. Phase 2 is the source repository: members upload the files of a translation, which are stored for good and checked. Phase 3 is publishing: previews, approvals, rollback, and sharing a bucket with the CLI. Phase 4 is the MCP server, which lets an agent do all of this. Phase 5 is the dashboard, for doing it in a browser. Translations, commentaries, datasets and the texts of authors can be uploaded.

## Layout

| Path                     | What it does                                                                            |
| ------------------------ | --------------------------------------------------------------------------------------- |
| `src/db/schema.ts`       | The tables. The migrations are generated from it                                        |
| `src/policy.ts`          | Who can do what. Every permission check is in this file                                 |
| `src/auth`               | Checks Supabase access tokens and personal access tokens (`fubp_…`)                     |
| `src/services`           | The operations. Every change goes through `mutate()`, which also writes the audit entry |
| `src/routes`             | The REST API: a thin layer over the services, with zod schemas                          |
| `src/mcp`                | The MCP server: a tool for each operation, also a thin layer over the services          |
| `src/oauth`              | Lets people connect MCP clients: the sign-in and consent pages                          |
| `src/storage`            | The R2 buckets: uploads, and the repository of all source versions                      |
| `src/imports`            | Reads archives and URLs, checks and parses the files, and writes the report             |
| `src/publishing`         | Makes the API files of a revision, uploads them, and builds the merged files            |
| `src/workflows`          | The Cloudflare Workflows that import and publish a revision                             |
| `src/maintenance`        | The scheduled jobs, and the export and restore of the source repository                 |
| `src/limits.ts`          | How much can be uploaded                                                                |
| `../publisher-dashboard` | The [dashboard](../publisher-dashboard/README.md), which this Worker serves             |
| `../publisher-client`    | A typed client, generated from the API's OpenAPI document (`/v1/openapi.json`)          |

## Uploading a translation

1. `POST /v1/resources/translation/{id}/revisions` starts a revision. With `{"fromVersion": 3}` it starts with the files of version 3, so only the changed ones have to be uploaded.
2. Add `metadata.json` and the USFM, USX or Codex files, in any of these ways:
    - `PUT /v1/revisions/{revision}/files/{path}` with the contents, up to 5 MB. Write a `/` in the path as `%2F`.
    - `POST /v1/revisions/{revision}/upload-urls` returns URLs to `PUT` the files to, up to 10 MB each. They work for 15 minutes.
    - `POST /v1/revisions/{revision}/import-url` downloads a zip or a single file.
3. `POST /v1/revisions/{revision}/submit` stores the files as a version that is never changed again, and starts the import. It returns a job.
4. `GET /v1/jobs/{job}` shows the progress. When it's done, `GET /v1/revisions/{revision}` has the report.

`GET /v1/resources/translation/{id}/sources` lists all versions, and `…/sources/{number}/zip` downloads one.

### Audio

A translation can have recordings of its chapters by any number of readers, and the times at which the verses start. They are files of a revision like the others, so new versions keep them, and they are part of the preview, the changes and the approval. In the dashboard, "Audio" finds out from the names of the files which chapter each one is for. In the API, their paths say it:

| Path                                                | What it is                                                                   |
| --------------------------------------------------- | ---------------------------------------------------------------------------- |
| `audio/{reader}/{book}/{chapter}.mp3`               | A recording, such as `audio/hays/GEN/1.mp3`                                  |
| `audio/{reader}/{book}/{chapter}.audioTimings.json` | Its timings: a file like the ones of the API, or only its `verses`           |
| `audio/{any name}.json`                             | The timings of many chapters: the format of the CLI's `import-audio-timings` |

- The ID of a reader has small letters, digits, `-` and `_`. Apps remember it, so it shouldn't change.
- A recording can have up to 100 MB, and all of them together 20 GB. They count apart from the other files. Upload them with URLs from `upload-urls`, a few at a time.
- Timings with another number of verses than the chapter, or without a recording, are warnings.
- Recordings are published to the bucket of each API, at `/api/{id}/{book}/{chapter}.{reader}.mp3`. Links to them are absolute, like the ones to audio on other websites.
- To remove a reader, delete the folder `audio/{reader}/` in a new revision.
- The zip of a version leaves the recordings out. Each one can be downloaded.

Anyone who can see a translation can also propose audio for it, without being in its group (`/v1/resources/{kind}/{id}/proposals`, `/v1/proposals`). The files stay in the staging bucket, away from the sources, until the group accepts or rejects the proposal. Accepting adds them to the newest version that was checked without errors, which makes an ordinary revision that has to be published like any other. A person can have 3 proposals waiting, with 5 GB each. Undecided ones expire after 60 days, because the lifecycle rule of the staging bucket deletes their files then. If you change the days of that rule, change `UPLOAD_LIFETIME_DAYS` too.

### Texts of authors

A resource of the kind `author` has all texts of one author (`/api/t/{id}/`). Its files are the ones that the CLI's `import-texts` reads, and recordings:

| Path                                 | What it is                                                             |
| ------------------------------------ | ---------------------------------------------------------------------- |
| `author.json`                        | The name of the author, and a description, a website and a picture     |
| `{text}/text.json`                   | The title, the language, the license and so on. The CLI has its schema |
| `{text}/{part}.txt`                  | The plain text of a part, such as `on-prayer/1.txt`                    |
| `{text}/{part}.{audio}.mp3`          | A recording of it, such as `on-prayer/1.original.mp3`                  |
| `{text}/{part}.{audio}.timings.json` | When its words are spoken                                              |

Everything else works as it does for a translation. In the API of the publisher, a text is a `book`, a part is a `chapter` and a paragraph is a `verse`.

The files of an author also have what others say about them: the names of credited authors, the translations of a text, and the texts that credit the author. So when an author is published or taken out, a job of the type `refresh` publishes the others that this changes again, without making a new version. It can't be published before the authors that it credits and the originals of its translations are in the same API (`author_links`), and only an admin can take out an author who is credited by others (`author_credited`).

### Commentaries

The files of a commentary (`/api/c/{id}/`) are the ones that the CLI imports: `.csv`, the `.xml` of Tyndale's open resources, and SWORD modules as their unpacked files (`mods.d/{name}.conf` and `modules/…`, up to 30 MB each). `metadata.json` is like the one of a translation, without `shortName`. Audio works in the same way too.

A book can be in several files, so files are parsed on their own first, and then put together. A module is parsed one book at a time, because a whole one needs too much memory. Profiles are kept apart from the books.

### Datasets

The files of a dataset (`/api/d/{id}/`) are JSON in the shape of the API. `{book}.json` or `{book}/{any name}.json` have chapters, and `people`, `places`, `events`, `groups`, `lexicon` and `categories` (`.json`, or a folder of files) have entities. Files that were downloaded from the API work as they are. `metadata.json` is like the one of a commentary, without `licenseNotice` and `license`. There is no audio.

Everything is checked with the schemas of `@helloao/tools`. Fields that they don't have are left out, with a warning. The fields that are there keep their order, because the hash and the files of the CLI depend on it. Entities are kept in parts of 400, each with its own parsed file. An index has what the lists and the chapters need, so the rest is only read when its own files are made.

## Publishing a translation

1. `GET /preview/{revision}/api/{id}/books.json` and so on show the files as they will be. Send the same `Authorization` header as for the API. `POST /v1/revisions/{revision}/preview-link` makes a link for Seed Bible, which works for a week without one. `GET /v1/revisions/{revision}/diff?against=previous` shows what is different from the version before it, and `…/diff/{book}` every difference in one book.
2. `POST /v1/revisions/{revision}/publish` publishes a revision whose import succeeded. It returns a job. An earlier revision can be published again to roll back.
3. The first publish of a translation needs an admin's approval, unless its group has `requiresApproval` turned off. Then the response has a request instead of a job. Admins see the open ones at `GET /v1/approvals`, and publish with `POST /v1/approvals/{request}/approve`. `POST /v1/approvals/{request}/revoke` takes an approval back, and the translation out of the API.

`POST /v1/resources/translation/{id}/unpublish` takes it out of the API. `DELETE /v1/resources/translation/{id}` does that too, and hides it. An admin can bring it back with `…/restore`.

## Which APIs a translation is in

There are two targets, each with its own bucket, address and CloudFront distribution:

- `free` is the Free Use Bible API, which everyone can use.
- `private` also has the translations that can't be redistributed. It's only there once [it's set up](#setting-up-an-environment).

Whoever creates a translation has to choose its `targets`. Everything in `free` has to be in `private` too, and only an admin can make an exception. `PUT /v1/resources/{kind}/{id}/targets` changes them, and `GET` on the same path shows which version each API has. If the translation is published, a job adds it to the new target, or takes it out of the old one, without touching the other.

- A publish makes the files once, and sends them to every target. If one of them fails, the others still get the version. Publishing it again does the rest.
- Something that was published without `free` needs an admin's approval before it goes there, in every group.
- What isn't meant for `free`, or isn't approved for it, is only visible to its group and to admins. It has no preview links, because anyone could open those, and its source files can't be public.
- Everyone who is signed in can see that there is a private API, but only gets its address for the translations of their own groups.

The rules are in `src/targets.ts`.

## Connecting an agent

The MCP server is at `/mcp`. In claude.ai, add its address as a custom connector. In Claude Code:

```bash
claude mcp add --transport http publisher https://free-use-bible-api.seedbible.io/mcp
```

The client opens a page where you sign in with your email address and password, and choose what it can do and in which groups. People who only use magic links or a provider such as Google need a password first, or a token. `GET /v1/connections` lists the apps that you connected, and `DELETE /v1/connections/{id}` disconnects one.

Agents without a browser can send a personal access token instead, as `Authorization: Bearer fubp_…`.

An agent can do what its user can, limited to the scopes and groups that were chosen. Tools that change what the public sees, or that can't be undone, only do so with `confirm: true`. The audit log shows what was done through MCP, and by which client.

Every operation of the REST API needs a tool, or a reason in `REST_ONLY` (`src/mcp/tools/index.ts`) why it has none. A test checks that.

## Sharing a bucket with the CLI

`available_translations.json` and the other lists have the translations of both, so only the publisher writes them. The CLI's `sync` tells it what else is there. In the sync config, add the publisher to the destination:

```json
{
    "url": "s3://ao-bible-api",
    "publisher": { "url": "https://…", "tokenEnv": "PUBLISHER_TOKEN" }
}
```

`PUBLISHER_TOKEN` is an environment variable with a personal access token of an admin that has the `admin` scope.

- Do this before the first publish. The publisher refuses to publish to a bucket that already has an API until the CLI has synced with it once.
- Run that first sync before groups create translations. The CLI leaves every ID alone that a group has, even one that isn't published yet.
- To give a translation of the CLI to a group, an admin uses `POST /v1/resources/{kind}/{id}/adopt`. The CLI skips it from then on.
- If someone syncs without the publisher in the config, the lists lose the publisher's translations. An hourly job repairs that.
- To stop using the publisher, first run `helloao publisher export-fragments <config>`, then remove it from the config. The CLI then keeps listing the publisher's translations.

## Moving an existing API to the publisher

This is for a bucket that the CLI has filled, such as `ao-bible-api`. It tells the publisher what is there, puts all of it into one group, and gives the publisher the sources of the translations, commentaries and datasets. No file of the API is changed.

1. Compare the sources with the API first. This changes nothing, and needs neither the publisher nor AWS credentials. Each path is a folder with translations, or a sync config. Commentaries and datasets are only found with a sync config, because a folder on its own doesn't say what is in it.

    ```bash
    npm run cli -- publisher import-sources ./sources/ebible ./sources/fetch-bible --dry-run --api https://bible.helloao.org
    ```

2. Create a personal access token of an admin with the scopes `read`, `write` and `admin`, and set it as the environment variable `PUBLISHER_TOKEN`.
3. Import them. The AWS profile only has to read and list the buckets. If the publisher has [more than one target](#which-apis-a-translation-is-in), give `--destination` the buckets of all of them. All of them are registered before anything is adopted, and that isn't possible afterwards.

    ```bash
    npm run cli -- publisher import-sources ./sources/ebible ./sources/fetch-bible --publisher https://… --group my-group --destination s3://ao-bible-api s3://my-private-bucket --profile aolabs
    ```

The command:

- stops before it changes anything if the publisher would not make the same `available_*.json` files as the ones that are there,
- registers every translation, commentary, dataset and author with its files, and checks that the lists are still the same,
- moves them to the group. The translations, commentaries and datasets that it has sources for are managed by the publisher from then on. The CLI's sync still manages the others, with the publisher in its config (see above),
- uploads each source as a version, and compares the result with the API,
- connects the translations with the websites that they come from, so that they are [kept up to date](#keeping-translations-up-to-date). `--updates publish` publishes small updates automatically, the default `review` has someone look at each, and `none` connects nothing. The lists of the websites are loaded first if the publisher doesn't have them yet, which can take some minutes. `updates.notConnected` in the report has the translations that have to be connected or updated by hand. Translations that are connected already keep their mode.

`import-sources.json` has the result of each translation, commentary and dataset:

- `same`: every API that lists the translation has exactly this content, so the version counts as published. The publisher checks that itself, with the hash of the content.
- `different`: at least one of them doesn't have it. The version is imported, but doesn't count as published there. For each API, the report says which books, chapters and fields are different, or which files of a dataset. Usually the source has changed since it was uploaded. Publish it to update the API.
- `failed`: the report says why. The translation stays the way that it is.

The report also lists what isn't the same in every API (`differentBetweenApis`), and what one of them doesn't have (`missing`). It can have the name of a private bucket, so don't commit it.

It can be stopped and run again, and then only does what is missing. Don't sync or publish while it's running. If there is more than one source for a translation, it uses the one that the API was made from. Sources that the API doesn't have are left out.

## Keeping translations up to date

Translations can be connected with the website that they come from: eBible.org, fetch.bible, bereanbible.com (the BSB), ibtrussia.org, wordproject.org, or the [repository](https://github.com/HelloAOLab/bible-translations) with AO Lab's own translations. Every night at 4:37 UTC, the `UpdateUpstreams` workflow loads the list of each website, and downloads the translations that have changed since the last time. An update is a normal revision, so it is checked, compared and published like any other. "Updates" in the dashboard, and the tools with `upstream` in their name, do the same things.

What happens to an update depends on the mode of the translation:

- `review` (the default): it waits until someone publishes or dismisses it.
- `publish`: it is published automatically, unless there is a reason to look at it.
- `off`: the website isn't checked.

An admin can change the mode of a whole group at once, on "Updates", "Sources". From then on, its updates are made on behalf of that admin. What is waiting only because of the mode is published soon after a change to `publish`.

An update always waits if it is the first one and differs from what is in the API, if a file was changed here, if books, chapters or more than 10 verses are gone, if more than 5% of the verses (and more than 100) have changed, if the license is different, if there are more warnings than before, or if an admin has to approve it.

Changes that were made here are kept. If the same file has changed on both sides, the update has the one of the website, and waits. Metadata that was changed here also stays, except for the license.

To start:

1. As an admin, open "Updates", then "Sources", and check everything once, so that the lists are there.
2. Connect a whole group. That finds the published translations that have the ID and the website of a translation at one of the websites. The others can be connected one by one, on their own pages. They can have another ID at the website, so there is a search.

    `publisher import-sources` does these two steps at the end of an import.

3. Optionally, choose a group that gets drafts of translations that are new at a website.

A few more things to know:

- Updates are made on behalf of the person who has connected the translation, with only the scopes `read`, `write` and `publish`. If they leave the group, someone else has to connect it again.
- Nothing is ever unpublished automatically. If a website doesn't have a translation any more, the dashboard says so.
- At most 500 translations are updated in a night, and at most 50 drafts are created. The rest is next.
- If a list suddenly has less than half of its translations, it's not used.
- For ibtrussia.org and wordproject.org, the lists only have the translations that the CLI downloads by default, because their licenses are known. They are in `sourcing/ibt.ts` and `sourcing/wordproject.ts` of `@helloao/tools`, so new ones have to be added there.
- Two translations of wordproject.org have no zip (`ibo_wp` and `yor_wp`). Nothing says when their pages have changed, so all of them are downloaded and compared once a month.
- Translations from other places still have to be updated by hand. Commentaries, datasets and author texts are not looked for at other websites at all: upload a new version, or keep managing them with the CLI.

## Development

The tests need a PostgreSQL 16 server that the `postgres` user can sign in to. They make their own database and delete it afterwards.

```bash
docker run --rm -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:16
```

```bash
pnpm test
```

`pnpm dev` and `pnpm build` build the dashboard first, because the Worker serves it.

Set `TEST_DATABASE_URL` to use another server. CI also runs these:

| Command              | Checks                                               | To fix it          |
| -------------------- | ---------------------------------------------------- | ------------------ |
| `pnpm typecheck`     | Types                                                |                    |
| `pnpm lint`          | typescript-eslint's `strictTypeChecked` rules        |                    |
| `pnpm types:check`   | `worker-configuration.d.ts` matches `wrangler.jsonc` | `pnpm types`       |
| `pnpm db:check`      | Every change of the schema has a migration           | `pnpm db:generate` |
| `pnpm openapi:check` | The client matches the API                           | `pnpm openapi`     |

`packages/helloao-cli/publisher-import.spec.ts` checks that the publisher and the CLI import the same translations in the same way, and make the same files from them. It's part of the repository's Jest tests. Raise `IMPORT_VERSION` in `src/processor-version.ts` when a change in `src/imports` gives other results for the same files.

`patches/postgres@3.4.11.patch` stops postgres.js from raising an error that nothing can catch whenever a connection is closed in Workers. Check whether it's still needed when you update postgres.js.

Always run wrangler through the package scripts. They inject the hashes of the processing code, which the CLI also uses to decide what is up to date.

## Setting up an environment

You need a Supabase project and a Cloudflare account on a paid Workers plan. Staging is described here.

1. **Supabase project.** In its Auth settings:
    - turn on email sign-in (magic links) and one OAuth provider,
    - set up custom SMTP, because Supabase's own sender is only for testing: few emails per hour, and only to members of your Supabase team. With Amazon SES, create SMTP credentials in the SES console. They are not the same as the access key in step 8,
    - keep passwords turned on for email sign-in, because the page that connects MCP clients asks for one,
    - keep "Confirm email" on, because invites rely on verified addresses,
    - turn anonymous sign-ins off,
    - under "URL Configuration", set the site URL to `DASHBOARD_URL`, and add `<DASHBOARD_URL>/**` to the redirect URLs. Otherwise the links in emails don't lead back to the right page of the dashboard,
    - switch JWT signing to an asymmetric key (ES256). The publisher refuses tokens that are signed with the legacy shared secret.
2. **Migrations.** `DATABASE_URL` is the connection string of the `postgres` user. Use the one of the **session pooler** (port 5432), because the direct connection only works with IPv6.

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

    Delete the files that were made for previews and publishing after 30 days. They are made again when they're needed.

    ```bash
    pnpm exec wrangler r2 bucket lifecycle add fubapi-publisher-staging builds builds/ --expire-days 30
    ```

    For upload URLs, create an R2 API token in the Cloudflare dashboard with "Object Read & Write" for `fubapi-publisher-staging` only. Set its keys as secrets after the first deploy, and `R2_ACCOUNT_ID` in the next step. Without them, everything else works, and asking for upload URLs returns `uploads_unavailable`.

    ```bash
    pnpm exec wrangler secret put R2_ACCESS_KEY_ID
    ```

    ```bash
    pnpm exec wrangler secret put R2_SECRET_ACCESS_KEY
    ```

    Browsers can only use the upload URLs if the bucket allows it for the dashboard's address. The addresses are in `r2-cors.json`.

    ```bash
    pnpm exec wrangler r2 bucket cors set fubapi-publisher-staging --file r2-cors.json
    ```

6. **Settings.** In `wrangler.jsonc`, fill in the Hyperdrive ID, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` (`sb_publishable_…`, which is public), `PUBLISHER_URL` (the address of this Worker), `DASHBOARD_URL` and `R2_ACCOUNT_ID`, then run `pnpm types`. The KV namespace doesn't need an ID, because the first deploy creates it. `DASHBOARD_URL` has to lead to this Worker too: add it to the Worker as a custom domain, or use the same address as `PUBLISHER_URL`. Without the publishable key, nobody can sign in to the dashboard, and MCP clients can only connect with personal access tokens.
7. **Deploy.** Merge to `main`. `.github/workflows/deploy-publisher.yml` applies new migrations and deploys. It needs these GitHub secrets, and skips the deploy while `wrangler.jsonc` still has placeholders:
    - `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`, the same as for the docs. The token also needs access to Hyperdrive and R2, and to edit Workers KV.
    - `PUBLISHER_STAGING_DATABASE_URL`, the connection string from step 2. It has to be the session pooler's, because GitHub Actions doesn't have IPv6.
8. **Invite emails.** They're sent with Amazon SES. Optional: without it, the API still returns the link of each invite, to send it yourself.
    - In `wrangler.jsonc`, set `SES_REGION` to the region where your domain is verified, and `INVITE_FROM` to an address of that domain. SES must be out of its sandbox there, or it only sends to verified addresses.
    - Create an IAM user for this only, with the `ses:SendEmail` permission and nothing else. Set its access key as secrets:

    ```bash
    pnpm exec wrangler secret put SES_ACCESS_KEY_ID
    ```

    ```bash
    pnpm exec wrangler secret put SES_SECRET_ACCESS_KEY
    ```

9. **The S3 bucket.** The API's files go to `S3_BUCKET` in `S3_REGION` (see `wrangler.jsonc`). Without this step, everything else works, and publishing returns `publishing_unavailable`. `API_URL` is where people get the files, which is what the dashboard shows. If that's the bucket itself, its policy has to let everyone read it.
    - Create the bucket. There is only one environment for now, and it publishes to the production bucket, `ao-bible-api`, although its Worker is still called staging.
    - Create an IAM user for this only, called `fubapi-publisher`, with this policy and nothing else:

    ```json
    {
        "Version": "2012-10-17",
        "Statement": [
            {
                "Effect": "Allow",
                "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
                "Resource": "arn:aws:s3:::ao-bible-api/api/*"
            }
        ]
    }
    ```

    - If CloudFront is in front of the bucket (it is for production), put the distribution's ID in `CLOUDFRONT_DISTRIBUTION_ID`, and add this to the policy. The publisher then clears the cache after publishing. Each publish clears 2 or 3 paths, and AWS includes 1,000 a month.

    ```json
    {
        "Effect": "Allow",
        "Action": "cloudfront:CreateInvalidation",
        "Resource": "arn:aws:cloudfront::<account ID>:distribution/<distribution ID>"
    }
    ```

    - The lists and `books.json` get a `Cache-Control` header of 5 minutes. If the distribution has a response headers policy that sets `Cache-Control`, turn off "Origin override" for it. Otherwise browsers get its value instead.
    - Set its access key as secrets:

    ```bash
    pnpm exec wrangler secret put S3_ACCESS_KEY_ID
    ```

    ```bash
    pnpm exec wrangler secret put S3_SECRET_ACCESS_KEY
    ```

10. **The private API** (optional). Without this step, `free` is the only target. The names are secrets, because this repository is public:

    ```bash
    pnpm exec wrangler secret put PRIVATE_S3_BUCKET
    ```

    ```bash
    pnpm exec wrangler secret put PRIVATE_API_URL
    ```

    ```bash
    pnpm exec wrangler secret put PRIVATE_CLOUDFRONT_DISTRIBUTION_ID
    ```

    - The bucket has to be in the same region and AWS account as the other one. Add it and its distribution to the policy of `fubapi-publisher`.
    - If the CLI has filled the bucket, register it with `import-sources` together with the other one (see above).
    - Never commit any of the three. For local development, they are in `.dev.vars`.

11. **The first admin.** They have to sign up first.

    ```bash
    DATABASE_URL='postgres://…' pnpm db:seed-admin someone@example.org
    ```

12. **Check it.** This checks `/healthz`, the latency, and that Supabase's Data API returns nothing. The settings are described at the top of the script.

    ```bash
    pnpm check:staging
    ```

    This publishes a small translation through the MCP server, and deletes it again. Like the next one, it refuses to run if the publisher has a real API. Use a local one:

    ```bash
    pnpm check:mcp
    ```

    This lets Claude Code publish a few short books from raw USFM, 5 times. It uses your Claude plan or API credits:

    ```bash
    pnpm evaluate:agent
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

All translations are now drafts in the group `restored-sources`. An admin can move them to new groups. Members, revisions and what was published aren't in the export. The files in S3 stay as they are. Before anyone publishes again, sync with the CLI, which registers its translations. The lists then have only those until the others are published again.
