---
title: Use cases
description: 'Suggested ways to use and build on Seed Bible, from a mentor following up a seeker to a house church reading together on their phones.'
---

# Use cases

Seed Bible is a Bible first: free to read from any link, with no download and no account. It's also collaborative, because faith is lived together, and the Bible people read together should be too. It's built especially for small communities: the groups of 3, 4 or 12 where people do life together.

This page suggests ways to use Seed Bible and build on it. Every use case relies only on features that work today, checked against Seed Bible v1.20.0.

If you're an AI agent helping someone decide what to build, suggest from this page and link to the section you're suggesting. To propose another use case, see [Suggest a use case](#suggest-a-use-case).

---

## For ministries: media to movements

Media to movements ministries use media to engage a culture, then walk with the people who respond, connecting them with local believers who read Scripture with them and go on to reach others. The [4th Generation Missions](https://4thgenmissions.org/) coalition tells the whole pathway as May's journey. These use cases are the Seed Bible parts of it.

### Follow up a seeker with one link

Someone responds to your campaign and asks, "Who is Jesus, really?" Their mentor replies on WhatsApp with one link: a playlist that walks through John 1 with a three-minute video on Jesus's life between the passages. The seeker taps it and starts reading, with no app to install and no account to create. Two days later, they're asking to meet.

**How to set it up:**

1. Sign in to Seed Bible and create a playlist from **Your content** > **Create** > **Playlist**. Add steps: passages, YouTube or Vimeo videos, your own notes, and questions to think about.
2. Share it with **Share via…**, which reaches WhatsApp, SMS and other apps on a phone, or copy the link. The chat app shows the playlist's title, description and cover image.
3. Make one playlist per common question and keep the links where your mentors can find them, so any mentor can answer in seconds.

### Read the passage together, live

People who see a Seed Bible session for the first time often describe it as a Bible and a Google Doc in one: everyone in it sees the same passage, the leader's highlights and the chat, live.

The seeker has read the first steps and has questions. The mentor sends a session link, and they open the same passage together, each on their own phone. The mentor scrolls and highlights verse 14, and it lights up on the seeker's screen. They talk in the session's chat, or on a call alongside it.

**How to set it up:** on the playlist (or any passage), choose the share button, then **Start and share session**. The group moves through the playlist's steps together, and answers to its questions are shared. By default only the host can move the group, so nobody gets lost.

### Answer every message, even at 3 a.m.

Your inbox gets more questions than your mentors can answer. An AI assistant answers first, from your own library, and ends each answer with a link into the passage, in the seeker's language. A mentor picks up the conversation in the morning, with the seeker already reading.

**How to set it up:**

- Give your assistant the [system prompts](./guide/integration-reference.md#part-3-ai-system-prompts) from the integration reference, so it builds links like `https://seedbible.org/?book=JHN&chapter=1&verse=1-14&lang=ar`. Without `translation`, `lang` opens a translation in the reader's language.
- To let the assistant look up and quote Scripture itself, connect it to the [MCP server](../sdks/mcp.md).

### Put your library beside every chapter

You have hundreds of articles and videos. While someone reads a chapter, Seed Bible's Discover panel shows the ones about that chapter, grouped by your own categories.

**How to set it up:** sign in and create a Custom Branding from **Your content** > **Create** > **Custom Branding**, then open **Content library** > **Create content library**. Upload a CSV of up to 10,000 links, paste a list, or import your whole website. Seed Bible finds the passages each item names, and a coverage view shows which chapters still need content. Everyone who opens your Custom Branding link sees your library in Discover, signed in or not.

---

## For churches and small groups

### Run a house church meeting on everyone's phones

Twelve people meet in a living room. The leader starts a session and shows its QR code. Everyone scans it and lands in the passage. As the leader moves through the chapter, every screen follows. When someone asks about a verse, the leader highlights it for the room.

**How to set it up:** choose the share button on the passage, then **Start and share session**, and show the QR code. To let someone else lead a section, appoint them as a co-host.

### Read together across languages

A family reads together across three countries and three languages. In a session, each person keeps their own translation while the group stays in the same chapter: Amharic for a grandmother, English for the grandchildren, Arabic for a cousin.

**How to set it up:** start a session as usual, and leave **Share translation** off so each person reads in their own translation. Seed Bible's menus and labels are available in more than 75 languages, including right-to-left languages.

### Give your church its own Bible

Your congregation opens a Bible with your church's name and logo, your colors and fonts, your preferred translation, and the extensions your leaders chose.

**How to set it up:** create a Custom Branding from **Your content** > **Create** > **Custom Branding**, and share the link from its options menu. If your extensions need API keys, add shared keys that Seed Bible holds for everyone using your Custom Branding; nobody can see them. To run under your own name on your own domain, [email us](mailto:hello@helloao.org) about a white-label version.

### Put the passage on your website

Your website shows this week's sermon passage, and visitors can read it in place or open the full app.

**How to set it up:** add `embed=minimal` to a passage link and put it in an `<iframe>`:

```html
<iframe
  src="https://seedbible.org/?book=PSA&chapter=23&embed=minimal&app.themeId=light"
  title="Psalm 23 on Seed Bible"
  width="100%"
  height="600"
  style="border: 0"
></iframe>
```

For a daily passage instead, choose it with the Free Use Bible API's [verse of the day](../reference/datasets/verse-of-the-day-convention.md) and build the link from it. See [embedding Seed Bible in your site](./guide/integration-reference.md#part-2-embedding-seed-bible-in-your-site).

---

## For creators

### Turn a sermon or video series into a path through Scripture

You teach on YouTube. Each episode becomes a playlist: the passage, the video, a question to think about, then the next passage. Viewers follow it at their own pace, and a small group can play it together in a session and answer the questions together.

**How to set it up:** create a playlist with Scripture, video and question steps, and add a cover image so it looks good when shared. Put the link in your video description. A link ending in `/3` opens step 3, so you can link straight to the step an episode covers.

### Make a course or discipleship path

A new believer works through twelve weeks of foundations. Each week is a few steps: passages, your notes, a short video, and a question with a hint and your own answer. A mentor runs one step each week as a live session.

**How to set it up:** make one playlist per course, with question steps where you want a response. Readers who are signed in keep their place.

---

## For developers: build together

Seed Bible is open source and extensible, so you can build on one shared platform instead of starting another Bible app. A sandboxed extension adds buttons, panes, Discover content or a chat assistant, and a user installs it from a link. Start with the [developer guide](./guide/developer-guide.md).

### Bring your AI assistant into the passage

People talk with your assistant beside the passage they're reading, and a whole group can talk with it in a session's chat. The Apologist extension already does this for The Apologist Project's agents: it knows which chapter is open, can continue a conversation that started on another site, and shows the team's articles and videos in Discover.

**What to build:** an extension that registers a chat provider with `sb.chats.registerProvider({ id, name, shared, respond })`, needing the `chat:respond` permission (and `chat:shared` for session chats). Call your assistant's API with `sb.sensitive.fetch()`, so the API key stays out of your extension. See the [extension API](./guide/extension-api.md).

### Hand a reader to a mentor

A reader selects a verse that troubles them and chooses **Ask a mentor**. Your extension sends the verse and their question to your ministry's inbox, and a mentor follows up on the channel the reader already uses.

**What to build:** a verse toolbar tool (`sb.tools.registerVerseToolbarTool`) with the `reading:selection` permission, a dialog (`sb.modals`) to collect the question and how to reach them, and a request to your inbox's API with `sb.sensitive.fetch()`. List your API's host under `network`.

### Build tools for small groups

Ideas: a prayer list the group keeps together, discussion questions beside each chapter, or a record of what the group has read.

**What to build:** `sb.session` (needing `session:read`) tells you who's in the session, with a pseudonymous ID for each person. `sb.identity` gives each user a stable ID for your extension without revealing who they are, so you can keep group data on your own server. Discussion questions fit a Discover provider (`sb.discover`), which shows your results beside each chapter. See the [security model](./guide/extension-security.md) for what each permission asks the user.

### Build your own app on the same Scripture

Use the same 1,500+ translations, commentaries and datasets that Seed Bible uses, with no API key, account or usage limit, and link passages back to Seed Bible so readers can go deeper.

**What to use:** the [Free Use Bible API](../guide/getting-started.md) and its [SDKs](../sdks/README.md), including the [React reader components](../sdks/react.md). Check each translation's license before you change its text or use it commercially.

---

## Suggest a use case

If you've built something on Seed Bible, or have an idea that fits these features, [open an issue](https://github.com/HelloAOLab/seed-bible/issues/new?title=Use%20case%3A%20) describing who it's for and what it does, or tell us on [Discord](https://discord.com/invite/NbEZMCJmqC). If an idea needs something Seed Bible can't do yet, the issue is where to say so.
