---
layout: HomeLayout
sidebar: false
title: Free Use Bible API
headTitle: Free Use Bible API | AO Lab
description: Static JSON Scripture API for 1,500+ Bible translations, commentaries, and study datasets. No API key, no account, and no usage limits.
---

<!--
  This page uses HomeLayout, which does not render the markdown below on the site,
  and HomeLayout pages are excluded from site search in .vuepress/config.ts.
  It is shown when browsing the docs directory on GitHub.
-->

# Documentation Site

This directory contains the source for [bible.helloao.org/docs](https://bible.helloao.org/docs/), built with VuePress. Run `pnpm dev:docs` from the repository root to preview it and `pnpm build:docs` to build it.

## Seed Bible Docs

The Seed Bible section is organized by what the reader wants to do. Its hand-written pages are `seed-bible/README.md` (the landing page, which routes readers to the three tracks) and `seed-bible/use-cases.md`, then one directory per track:

- `seed-bible/integrate/`: linking to and embedding Seed Bible, for ministries, websites, and the AI assistants that write for them.
- `seed-bible/ai/`: using Seed Bible from an AI assistant over MCP, to research (`research.md`) or to build a custom Bible with a Seed Bible account (`custom-bible.md`).
- `seed-bible/extensions/`: building extensions, with the agent bootstrap instructions and extension ideas.

The sidebar in `.vuepress/config.ts` (`seedBibleSidebar`) files the generated guides under the track they belong to. `seed-bible/ai-assistant.md` only forwards the page's old address to `ai/custom-bible.html`.

The section also has three generated parts, all for the [`seed-bible`](https://www.npmjs.com/package/seed-bible) version in `package.json`:

- `seed-bible/reference/`: the API reference, generated from the npm package's type declarations by `.vuepress/seed-bible/generate-reference.mjs`, which says which of the package's entry points are documented.
- `seed-bible/guide/`: the developer guide, extension API guide, security model and integration reference, downloaded from `docs/` in the seed-bible repository at that version's release tag by `.vuepress/seed-bible/generate-guides.mjs`. Downloads are cached in `.vuepress/.cache`. Edit the guides in the seed-bible repository. The generator also links them to the API reference: inline code that names something documented there (`SandboxNote`, `sb.notes.create`, or `create` in the `sb.notes` section) links to it, and headings that name something documented get a **Reference:** line. So the reference is generated first.
- `.vuepress/public/badges/<language>/` and `.vuepress/seed-bible/embed-languages.json`: the "Open in Seed Bible" badges and the widget builder's words in other languages, made by `.vuepress/seed-bible/generate-badges.mjs` from the `widget-*` keys of Seed Bible's translation files at that release tag. A language appears once all of its keys are translated. To try translations that aren't released, set `SEED_BIBLE_I18N` to a folder of translation files. The English badges in `.vuepress/public/badges/` are committed, and are the pattern for the rest. Every badge also gets an `-animated` copy, made by `animateBadge.mjs`.

Types inside the Seed Bible pages' TypeScript code blocks link to the reference too, in both the guides and the reference itself. Markdown can't put links in code, so `.vuepress/seed-bible/referenceCodeLinks.mjs`, a VuePress plugin, adds them to the highlighted HTML when the site is built.

`pnpm dev` and `pnpm build` generate them first; `pnpm generate:seed-bible` (run in this directory) does it on its own. They're git ignored, so don't edit them: to document a newer Seed Bible release, update the `seed-bible` version in `package.json`. Don't move them into the track directories: the guides link to each other and to the reference by relative path.

The Seed Bible section is English only, so `pnpm translate:docs` skips it.

## Translating the Documentation

`pnpm translate:docs` machine-translates the English docs in this directory into any language supported by the
[Google Cloud Translation API](https://cloud.google.com/translate/docs/languages). It authenticates with
Application Default Credentials, so a project with the Cloud Translation API enabled and the gcloud CLI are all you need:

```bash
gcloud auth application-default login
gcloud auth application-default set-quota-project <project-id>

pnpm translate:docs --list-languages   # show supported language codes
pnpm translate:docs es fr zh-CN         # writes docs/es, docs/fr, docs/zh-CN
```

Comments in fenced code blocks are translated too (for languages such as TypeScript, JSON and bash), but the code itself,
inline code, URLs and HTML are left untouched, and links are rewritten to point at the translated pages.
Pass `--skip-code-comments` to keep code comments in English.
Files whose translation is newer than the English source are skipped; pass `--force` to re-translate them.
The navbar and sidebar labels and the text of the home and 404 pages, in `.vuepress/labels.json`, are translated into `<language>/labels.json`. Any label missing from a translation falls back to English.
The Bible verses quoted on the home page are never machine-translated: they are quoted from a translation in the Free Use Bible API.
`pnpm fill:docs-verses` fills in `<language>/verses.json` for each language, choosing a translation the way the Seed Bible app does.
Verses already in a file are kept (pass `--force` to replace them), so they can be edited by hand. See `.vuepress/verses.ts`.
Run `pnpm translate:docs --help` for all options.
