# Dashboard of the publisher

Where people manage their translations in a browser. It's a React app that only uses the REST API of the [publisher](../publisher/README.md), whose Worker also serves it. The guide for its users is [`docs/guide/publishing.md`](../../docs/guide/publishing.md).

## Layout

| Path                | What it does                                                                                        |
| ------------------- | --------------------------------------------------------------------------------------------------- |
| `src/router.tsx`    | Every address, with the types of its parameters                                                     |
| `src/pages`         | The pages                                                                                           |
| `src/components`    | What the pages share: forms, tables, dialogs and messages                                           |
| `src/components/ui` | Components of [shadcn/ui](https://ui.shadcn.com/), which are copied into the project                |
| `src/api`           | Every request. ESLint doesn't allow requests anywhere else, except for the sign-in library          |
| `src/auth`          | Signing in with Supabase, and what somebody can do (by the rules in the publisher's `policy.ts`)    |
| `e2e`               | Tests in a real browser, against a real Worker and database. Only Supabase, S3 and SES are replaced |

The components are from shadcn/ui (the "Nova" style with Base UI), and the styles are Tailwind classes. The colors are in `src/styles.css`, and follow the setting of the device. Add another component with this, and then format it with Prettier:

```bash
pnpm dlx shadcn@latest add tooltip
```

Pages use the wrappers in `src/components` instead of the ones in `ui` where there is one, such as for buttons, fields, tables and messages. `ui/table.tsx` was changed, so that wide tables can be scrolled with the keyboard. Don't overwrite it.

Forms are checked with the publisher's own zod schemas, so the messages are the same as in the API. `vite.config.ts` has the Content-Security-Policy. Add a host there before the dashboard sends requests to it.

## Development

Start the publisher with `pnpm dev` in `packages/publisher`. Then start the dashboard, which uses it:

```bash
pnpm dev
```

| Command          | What it does                                                                     |
| ---------------- | -------------------------------------------------------------------------------- |
| `pnpm typecheck` | Checks the types                                                                 |
| `pnpm lint`      | Checks the rules                                                                 |
| `pnpm test`      | Tests the forms, the lint rules, and that a renamed field of the API is an error |
| `pnpm e2e`       | Tests everything in a browser, with axe on every screen                          |

`pnpm e2e` needs a PostgreSQL 16 server (see the publisher's README), a browser from `pnpm exec playwright install chromium`, and a build of the publisher and the dashboard:

```bash
pnpm --dir ../publisher build
```

## Testing a deployed publisher

This uploads the Berean Standard Bible, publishes it, goes back a version, and deletes it again. The account has to be in one group at least. If that group needs approvals, the account has to be an admin.

```bash
PUBLISHER_URL='https://…' E2E_EMAIL='…' E2E_PASSWORD='…' pnpm e2e
```
