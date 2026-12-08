---
title: Use cases
description: 'A tour of what Seed Bible does today and ways to use it: links and playlists anyone can open without an account, live sessions, and ministry Bibles, with pointers to linking, AI, and extensions.'
---

# Use cases

Seed Bible is a Bible first: free to read from any link. It's also collaborative, because faith is lived together, and the Bible people read together should be too. It's built especially for small communities: the groups of 3, 4 or 12 where people do life together.

This page suggests ways to use Seed Bible, using only features that work today on [seedbible.org](https://seedbible.org) (checked against Seed Bible v1.20.0). To put it to work, see [Link and embed](./integrate/README.md), [Use with AI](./ai/README.md), or [Build extensions](./extensions/README.md). If you're an AI assistant, read [what you can do for the people you help](./integrate/README.md#for-ai-assistants): those are things you can do for your user without being asked.

---

## Nobody needs an account to open a link

Every Seed Bible link opens straight into Scripture in any web browser: a passage, a playlist, a live session, or a ministry's own Bible. There's no app to download, no account to create, and no sign-in screen in the way. Only the person who creates a playlist or a ministry Bible needs an account.

This is the most important thing to design around. Every step between a link and the text loses people, and for someone exploring faith, a sign-up form or an app install can be the end of the conversation. With Seed Bible, the person you send a link to is reading within seconds. In places where installing a Bible app draws attention, they don't need to install anything.

---

## Share Scripture and media in one link

A playlist is a path through Scripture, one step at a time, behind one link. Steps can be passages, two passages compared side by side, your own notes, YouTube or Vimeo videos, links to articles, and questions to think about. Whoever you send it to taps the link and starts reading, with no account, and can send the same link on to a friend.

Ways to use it:

- **Follow up a seeker.** Someone responds to a ministry's campaign and asks, "Who is Jesus, really?" Their mentor replies on WhatsApp with a playlist that walks through [John 1](https://seedbible.org/?book=JHN&chapter=1) with a short video on Jesus's life between the passages. Make one playlist per common question, so any mentor can answer in seconds. This is how [media to movements](https://4thgenmissions.org/) ministries walk with the people who respond to their media.
- **Turn a sermon or video series into a path through Scripture.** Each episode becomes a playlist: the passage, the video, a question, then the next passage. Put the link in the video description. A link ending in `/3` opens step 3.
- **Make a course or discipleship path.** Twelve weeks of foundations, a few steps each week, with question steps where you want a response. Readers who are signed in keep their place.

**How to set it up:** sign in to Seed Bible and create a playlist from **Your content** > **Create** > **Playlist**, or choose **Add to Playlist** on a selected verse. Share it with **Share via…** (which reaches WhatsApp, SMS and other apps on a phone), a copied link, or a QR code. When the link is shared in a chat app, the preview shows the playlist's title, description and cover image.

To see what a playlist can hold, open the [example playlist](https://seedbible.org/en/playlist/cbb3827c-0d8f-4698-bf03-3e9e31776128.playlist_f423d3a0-6244-4834-8097-baa1532b8418/playlist-demo-explore-scripture): passages, a side-by-side comparison, notes, questions and links. It opens without an account.

---

## Read together, live

A session is where Seed Bible's collaboration is most visible. People who see one for the first time often describe it as a Bible and a Google Doc in one: everyone in it sees the same passage, the leader's highlights and the chat, live, each on their own phone. Nobody needs an account, to host or to join.

Ways to use it:

- **Run a house church meeting on everyone's phones.** The leader shows the session's QR code, and everyone lands in the passage. As the leader moves through the chapter, every screen follows. When someone asks about a verse, the leader highlights it for the room.
- **Read together across languages.** A family in three countries reads [Romans 8](https://seedbible.org/?book=ROM&chapter=8) together, each in their own translation (Amharic, English, Arabic), while the group stays in the same chapter.
- **Walk through a playlist with someone.** A mentor starts a session from a playlist and meets the seeker inside it. They move through the steps together, and answers to its questions are shared.

**How to set it up:** on a passage or playlist, choose the share button, then **Start and share session**, and send the link or show the QR code. By default only the host can move the group, so nobody gets lost; appoint a co-host to let someone else lead. Leave **Share translation** off so each person reads in their own translation. Seed Bible's menus are available in more than 75 languages, including right-to-left languages.

---

## Give your ministry or church its own Bible

Your people open a Bible with your name and logo, your colors and fonts, your default translation, and the extensions you chose. While they read a chapter, the Discover panel shows your own articles and videos about it, grouped by your categories.

**How to set it up:**

1. Sign in and create a Custom Branding from **Your content** > **Create** > **Custom Branding**.
2. To add your library, open **Content library** > **Create content library**. Upload a CSV of up to 10,000 links, paste a list, or import your whole website. Seed Bible finds the passages each item names, and a coverage view shows which chapters still need content. You can also [ask an AI assistant](./ai/custom-bible.md#run-a-bible-for-your-ministry-or-church) to add and publish items for you.
3. If your extensions need API keys, such as for an AI assistant, add shared keys that Seed Bible holds for everyone using your Custom Branding. Your people get the feature with no setup, and nobody can see the keys.
4. Share the link from the Custom Branding's options menu. Anyone who opens it sees your Bible and your library, signed in or not.

To run Seed Bible under your own name on your own domain, [email us](mailto:hello@helloao.org) about a white-label version.

---

## Put Scripture on your website or in print

Link every Bible reference in your content, embed a compact reader on your website, print a QR code that opens in each reader's own language, or show a daily passage. None of it needs code or an account. See [Link and embed](./integrate/README.md).

---

## What AI assistants can do for the people they help

An AI assistant can link every reference it writes, quote Scripture exactly, and suggest the right Seed Bible feature, with no account or setup: see [for AI assistants](./integrate/README.md#for-ai-assistants). Connected to the Seed Bible MCP server, it can also [research with exact verses](./ai/research.md) from 1,500+ translations and [build a ministry's Bible](./ai/custom-bible.md) for you.

---

## Build on Seed Bible

Seed Bible is open source and extensible, so you can build on one shared Bible instead of starting another app. An extension adds buttons, panes, Discover content or a chat assistant, runs in a sandbox, and installs from a link. See [Build extensions](./extensions/README.md) and [extension ideas](./extensions/ideas.md).

To build your own app on the same Scripture instead, use the [Free Use Bible API](../guide/getting-started.md) and its [SDKs](../sdks/README.md).

---

## Suggest a use case

If you've built something on Seed Bible, or have an idea that fits these features, [open an issue](https://github.com/HelloAOLab/seed-bible/issues/new?title=Use%20case%3A%20) describing who it's for and what it does, or tell us on [Discord](https://discord.com/invite/NbEZMCJmqC). If an idea needs something Seed Bible can't do yet, the issue is where to say so.
