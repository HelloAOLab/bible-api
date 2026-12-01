---
title: Seed Bible
description: 'Link to passages, embed a compact Bible reader, configure AI assistants, or build and publish sandboxed extensions for Seed Bible.'
---

# Seed Bible developer docs

<AgentBootstrap>

```text
Help me build a Seed Bible extension.

What I want it to do: <describe your idea here, or leave this line and ask me>

## Background

Seed Bible (https://seedbible.org) is a free, open-source Bible. Because faith is lived together, it's also collaborative and extensible, and it's built especially for small communities such as house churches and small groups. An extension adds something to it: a toolbar button, a pane, a source of study content, or a chat assistant. It runs in its own sandboxed iframe, and reaches the app only through the `sb` object, using only the permissions declared in its extension.json and approved by the user.

(If I only want to deep-link to Bible passages, embed a compact reader with `<iframe>`, or add Seed Bible links to an AI system prompt, no extension is needed: read https://raw.githubusercontent.com/HelloAOLab/seed-bible/v1.19.0/docs/integration-reference.md instead.)

## Steps

1. If I haven't said what the extension should do, ask me before writing any code, and suggest ideas from https://bible.helloao.org/docs/seed-bible/use-cases.html. Then propose a short plan: what it adds to the reader, which `sb` APIs and permissions it needs, and anything that isn't possible with the API.
2. Create the project, with a short kebab-case name (it becomes the extension's id):
   npm create seed-bible-extension@latest <name>
   cd <name>
   npm install
   This needs Node.js 22 or newer and npm 11 or newer (npm 10 crashes while installing the project's tools). pnpm works too.
3. Read these before writing code:
   - README.md in the new project: its commands, permissions, and hosting.
   - extension.json, src/init.tsx (the starter extension), and src/init.test.tsx (how tests run it).
   - The API's type declarations, which are the source of truth for what exists: node_modules/seed-bible/dist/extensions/index.d.ts (`SandboxContext` is `sb`), node_modules/seed-bible/dist/extensions/testing.d.ts, and node_modules/seed-bible/dist/components/index.d.ts.
   - The API reference, with every `sb` call, permission, error, and limit: https://raw.githubusercontent.com/HelloAOLab/seed-bible/v1.19.0/docs/extension-api.md
   - When you need more context, the developer guide: https://raw.githubusercontent.com/HelloAOLab/seed-bible/v1.19.0/docs/developer-guide.md
   - Browsable reference pages: https://bible.helloao.org/docs/seed-bible/
4. Build it, following these rules:
   - The module's default export must be what `defineExtension` (from "seed-bible/extensions") returns. Register tools and providers in `main`. Views are Preact components, shown in panes, dialogs, or the settings tab.
   - Nearly every `sb` call returns a promise that rejects with a `SandboxError` when the app refuses it. Await it or catch it, and handle the error codes that matter (for example `unavailable` when the user is signed out).
   - Values that change, such as the reading position, are Preact signals: read `.value`.
   - Some calls only work from `main`, and some only right after the user interacts with the extension (in a tool's `onSelect`, or a click in one of its views). The reference marks which.
   - Declare every permission the code uses in extension.json: `permissions` for what it can't work without, `optionalPermissions` for what only some features need (request those with `sb.permissions.request(...)` when the feature is used). List every host it contacts under `network`.
   - Put user-facing text in the `translations` section of extension.json and show it with `sb.i18n.t`.
   - Build the interface from "seed-bible/components" where one fits, and style the rest with the app's `--sb-*` CSS variables, so it matches Seed Bible and its dark mode.
5. Test it with `createTestHost` from "seed-bible/extensions/testing": cover each thing it does, and what happens when a permission is refused or a call fails.
6. Check your work, and fix everything these report:
   npm run check
   npm run lint
   npm test
7. Tell me how to try it: `npm run dev` runs it in a real copy of Seed Bible at http://localhost:3002. It needs Node.js 24.15 or newer, git, pnpm 11 or newer, and Bun 1.3.14 or newer, takes a few minutes the first time, and keeps running, so start it in the background or ask me to run it.
8. When it's done, summarize what you built and the permissions it asks for. To share it, `npm run publish` prints a link anyone can install it from, and `npm run package` writes the files to host it yourself (see the project's README.md).
```

</AgentBootstrap>

[Seed Bible](https://seedbible.org) is AO Lab's free, open-source Bible. Because faith is lived together, it's also collaborative and extensible, and it's built especially for small communities: the groups of 3, 4 or 12 where people do life together, such as house churches and small groups. Developers build on it together, ministries run it as their own Bible, and creators use it to make playlists and other content for their communities. You can integrate with it in two ways: link to or embed the reader with plain URLs (zero code or accounts), or build a sandboxed extension that adds new study tools, panes, content providers, or AI assistants inside the app.

## Link, embed, or connect an AI assistant (no code)

Every passage, translation, interface language, and theme in Seed Bible can be opened with URL parameters (`https://seedbible.org/?translation=BSB&book=JHN&chapter=3&verse=16`), or embedded directly into any church, ministry, or study site with `embed=minimal`:

```html
<iframe
  src="https://seedbible.org/?book=JHN&chapter=3&embed=minimal&app.themeId=light"
  title="John 3 on Seed Bible"
  width="100%"
  height="600"
  style="border: 0"
></iframe>
```

Read the [integration reference](./guide/integration-reference.md) for all URL parameters, language defaults, `<iframe>` options, copy-paste AI system prompts, and white-label customization.

## Build and publish an extension

An extension runs in its own sandboxed iframe and reaches the reader through the typed `sb` object (`SandboxContext`) using only the permissions approved by the user. Scaffold a project in one command:

```bash
npm create seed-bible-extension@latest my-extension
```

What the extension platform includes out of the box:

- **Free hosting and link sharing (`npm run publish`):** publish your bundle to Seed Bible's hosting with no app store review or server to maintain, and share a single consent link (`?extensionSet=<url>&autoinstall-<id>=true`) that syncs across a signed-in user's devices.
- **Server-brokered secret proxy (`sb.sensitive.fetch`):** let users supply their own third-party API key. Seed Bible sends requests with it for your extension, and your extension never sees the key.
- **Reader integration:** read and navigate chapters (`sb.reading`), search verses (`sb.bible.search`), query translations, commentaries, and datasets (`sb.bible`), manage notes and highlights (`sb.notes`, `sb.highlights`), store up to 256 KB of synced state (`sb.storage`), see who's in a shared reading session or on the user's friends list (`sb.session`, `sb.friends`), and tell users apart with a pseudonymous ID (`sb.identity`).

For ideas, see the [use cases](./use-cases.md). The [developer guide](./guide/developer-guide.md) walks through project setup, local testing, and publishing. Keep the [extension API reference](./guide/extension-api.md) open while coding for every `sb` call, `extension.json` field, error code, and limit, and see the [security model](./guide/extension-security.md) for how iframe isolation and permissions work.

## Extension packages

An extension imports from three entry points of the `seed-bible` package:

- **[`seed-bible/extensions`](./reference/extensions/README.md)**: [`defineExtension`](./reference/extensions/functions/defineExtension.md) declares the extension, and [`SandboxContext`](./reference/extensions/interfaces/SandboxContext.md) (`sb`) connects it to the reader.
- **[`seed-bible/extensions/testing`](./reference/extensions/testing/README.md)**: [`createTestHost`](./reference/extensions/testing/functions/createTestHost.md) runs your extension in unit tests against an in-memory stand-in for Seed Bible.
- **[`seed-bible/components`](./reference/components/README.md)**: Preact buttons, bottom sheets, menus, panels, and icons styled automatically for the user's light or dark theme.

```ts
import { defineExtension, SandboxError } from 'seed-bible/extensions';
import { Button } from 'seed-bible/components';
import { createTestHost } from 'seed-bible/extensions/testing'; // tests only
```

## Reading the API reference

- **Most of the API lives on `sb`.** Every `sb.*` namespace (`sb.tools`, `sb.reading`, `sb.notes`, `sb.bible`, `sb.sensitive`) is a property of [`SandboxContext`](./reference/extensions/interfaces/SandboxContext.md). Each method entry lists its arguments, return value, and required permission.
- **Calls across the sandbox return promises.** Refused calls reject with a [`SandboxError`](./reference/extensions/classes/SandboxError.md) whose `code` explains why (such as `"permission_denied"` or `"unavailable"`).
- **Reactive state uses Preact signals.** Properties like `sb.reading.position` are [Preact signals](https://preactjs.com/guide/v10/signals/): read `.value` for the current state.
- **Unexported types.** Each package reference includes an "Unexported types" page for structural types referenced by public signatures (such as `SandboxError["code"]`). Derive those types from exported symbols rather than importing them directly.

<!--
The pages under reference/ and guide/ are generated (and git ignored), so
edit nothing there. `pnpm generate:seed-bible` rebuilds them for the
seed-bible version in docs/package.json, and `pnpm dev` / `pnpm build` run it
first. When bumping the seed-bible dependency in docs/package.json, also update
the release tag in the <AgentBootstrap> URLs in this file.
-->
