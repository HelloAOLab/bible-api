---
title: Extension ideas
description: 'Ideas for Seed Bible extensions, such as AI assistants, mentor buttons, discussion questions, maps, word studies, and Scripture memory coaches, with the parts of the extension API each one uses.'
---

# Extension ideas

Seed Bible is open source and extensible, so you can build on one shared Bible instead of starting another app. An extension adds buttons, panes, Discover content or a chat assistant, runs in a sandbox, and installs from a link. Start with [Build extensions](./README.md).

These ideas use only features that work today, with the parts of the [extension API](../guide/extension-api.md) each one uses:

- **An AI assistant beside the passage,** in personal and shared session chats: `sb.chats.registerProvider`, with your API key held by `sb.sensitive.fetch()` or a Custom Branding's shared keys. The Apologist extension does this for The Apologist Project's agents.
- **An "Ask a mentor" button** that sends a selected verse and a question to a ministry's inbox: `sb.tools.registerVerseToolbarTool`, `sb.modals` and `sb.sensitive.fetch()`.
- **Discussion questions beside each chapter,** such as for Discovery Bible Study: `sb.discover`.
- **A map of the places in the chapter,** from the API's `history-globe` and `theographic` datasets: `sb.reading.position` and `sb.panes`, or a map portal with `sb.portals`.
- **A word study of the selected verse,** with the original-language words, lexicon entries and cross-references from the API's `bsb-interlinear`, `stepbible-lexicon` and `open-cross-ref` datasets: `sb.reading.selection`.
- **A Scripture memory coach** that checks a recording of someone reciting a passage against the text: `sb.devices.recordAudio`, `sb.bible.chapter`, and a speech-to-text service through `sb.sensitive.fetch()`.
- **A listening queue** that plays someone's saved passages with recorded narration or text-to-speech: `sb.saves` and `sb.audio`.

Extensions work well with the rest of Seed Bible: a ministry can turn an extension on for everyone in its [own Bible](../use-cases.md#give-your-ministry-or-church-its-own-bible), and hold shared API keys for it so its people get the feature with no setup.

To build your own app on the same Scripture instead, use the [Free Use Bible API](../../guide/getting-started.md) and its [SDKs](../../sdks/README.md), including the [React reader components](../../sdks/react.md). Translation teams can turn USFM, USX, OSIS or SWORD files into the same API format with the [CLI and build tools](../../sdks/cli-and-tools.md).

## Suggest an idea

If you've built something on Seed Bible, or have an idea for an extension, [open an issue](https://github.com/HelloAOLab/seed-bible/issues/new?title=Use%20case%3A%20) describing who it's for and what it does, or tell us on [Discord](https://discord.com/invite/NbEZMCJmqC). If an idea needs something the extension API can't do yet, the issue is where to say so.
