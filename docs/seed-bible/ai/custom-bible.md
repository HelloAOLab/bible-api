---
title: Build a custom Bible with AI
description: 'Connect Claude, ChatGPT, Cursor, or another AI assistant to your Seed Bible account and have it set up and run a Bible for your ministry or church by asking in plain words: branding, themes, and a library of your content beside the passages.'
---

# Build a custom Bible with AI

Connect an AI assistant to your Seed Bible account, and it can do things in Seed Bible for you. Ask in plain words, and it makes the change, just as if you'd done it yourself in the app. All you need is a free Seed Bible account.

This works with any AI tool that supports the [Model Context Protocol](https://modelcontextprotocol.io) (MCP), an open standard for connecting assistants to other services. It's the same server as the free [Bible MCP server](./research.md), so your assistant can also read exact verses in 1,500+ translations. [What your assistant can do](#what-your-assistant-can-do) lists everything it can do in your account today.

## Connect your AI tool

Use this address, and sign in with your Seed Bible account when your tool asks:

```
https://mcp.seedbible.io/account/mcp
```

Signing in works the same as in the app: enter your email, then the code Seed Bible sends you. You don't need an API key or a password.

### Claude Code

Run this command in your terminal:

```bash
claude mcp add --transport http seed-bible-account https://mcp.seedbible.io/account/mcp
```

Then type `/mcp` in Claude Code, choose `seed-bible-account`, and sign in.

### Claude, ChatGPT, Cursor, VS Code, and other tools

Add a custom MCP server or connector with the address above, following the [step-by-step setup](./README.md#set-it-up) for your app, but let it sign you in instead of choosing no authentication. Your tool opens the Seed Bible sign-in page the first time you use it.

## What your assistant can do

Each section below covers one part of Seed Bible. You don't need to know the tool names: your assistant picks the right one from what you ask. They're listed so you know what's possible.

### Your account

| Tool | What it does |
|---|---|
| `getSeedBibleAccount` | Shows which Seed Bible account you're signed in as |

### Run a Bible for your ministry or church

Your assistant can set up and run your ministry or church's [own Bible on Seed Bible](../use-cases.md#give-your-ministry-or-church-its-own-bible), called a Custom Branding: your name, logo, and colors, and a library of your sermons, videos, and articles beside the passages they're about. If you haven't made one yet, your assistant can create it. For example:

- "Make a Seed Bible for our church, with our logo and our brand green."
- "Add our Easter sermon series to John 20."
- "Import our YouTube playlist on Romans and match each video to its chapter."
- "Which chapters of the Gospels don't have any of our content yet?"
- "Open our Bible in the Reina-Valera 1909 by default."

It can work on the Custom Brandings you created and those shared with you through a studio. New library items start as drafts: unless you ask your assistant to publish them, they wait for review, so you can check them in Seed Bible first.

#### Custom Branding tools

| Tool | What it does |
|---|---|
| `listCustomBrandings` | Lists the Custom Brandings you made and those shared with you, with their share links |
| `getCustomBranding` | Shows one branding's name, logo, icons, default translation, themes, and extension settings |
| `createCustomBranding` | Creates a new Custom Branding |
| `updateCustomBranding` | Changes its name and default translation |
| `setCustomBrandingLogo` | Uploads a logo (PNG, JPEG, WebP, GIF, or SVG, up to 5 MB) from a public web address, or removes it |
| `setCustomBrandingIcon` | Replaces a navigation icon (`books`, `search`, `today`, `share`, `chat`, `discover`) with an SVG, or restores the original |
| `getThemeOptions` | Lists the colors, fonts, presets, and highlight colors a theme can use |
| `addCustomBrandingTheme`, `updateCustomBrandingTheme`, `deleteCustomBrandingTheme` | Adds, changes, or deletes one of the branding's themes |

#### Content library tools

A content library holds links (sermons, videos, articles, podcasts) tied to Bible passages. While people read a chapter, Seed Bible shows your published items about it in the Discover panel.

| Tool | What it does |
|---|---|
| `getContentLibrary` | Shows the library's categories, how many items are drafts, waiting for review, or published, and how many of the Bible's 1,189 chapters it covers |
| `createContentLibrary`, `updateContentLibrary` | Creates a library for a branding, or changes its name, default author, and categories |
| `listContent`, `getContentItem` | Finds items by status, category, passage (`John 3` finds items on any part of it), or text, and shows one in full |
| `addContent` | Adds one link and the passages it covers (`John 3:16-21`, `Psalm 23`). The title, description, and image come from the page itself unless you give them, and it's saved as a draft unless you ask to publish it |
| `updateContent` | Changes an item's link, text, image, author, passages, categories, or status, or changes many items at once (up to 200) |
| `publishContent`, `unpublishContent`, `deleteContent` | Publishes items (one by one, or everything waiting for review), takes them down, or deletes them |
| `addContentFromLinks` | Adds many links at once, up to 10,000, skipping ones already in the library. Large lists import in the background, and Seed Bible reads each page to suggest its passages |
| `importYouTubePlaylist` | Adds a YouTube playlist, matching each video to the passage its title names (`Romans 8`, `Gospel of Mark - Chapter 3`). It can preview the matches before adding anything |
| `getContentImportStatus`, `cancelContentImport` | Follows or stops a background import |

## Good to know

- **Your assistant acts as you.** It can change what you could change yourself in Seed Bible, and nothing more.
- **Changes are live.** What your assistant changes shows up in Seed Bible right away, for you and for anyone you've shared it with.
- **To disconnect it,** remove the server or connector from your AI tool.
