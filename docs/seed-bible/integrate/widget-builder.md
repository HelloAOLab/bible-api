---
title: Badge and widget builder
description: 'Make an "Open in Seed Bible" badge, link or widget for your website. Choose the look and the passage, then copy plain HTML or a script tag.'
---

# Badge and widget builder

Add an **Open in Seed Bible** badge, card or link to your website. Choose how it looks and what it opens, then copy the code into your page. You don't need an account.

<SeedBibleWidgetBuilder />

## Plain HTML or script?

|                                                | Plain HTML                        | Script                                 |
| ---------------------------------------------- | --------------------------------- | -------------------------------------- |
| **Runs our JavaScript on your page**           | No                                | Yes                                    |
| **Search engines can follow the link**         | Yes                               | Not reliably                           |
| **Can float in a corner of the window**        | No                                | Yes, and visitors can dismiss it       |
| **Shows your extension's own name and icon**   | No, only the words you write      | Yes, in the visitor's language         |
| **What Seed Bible learns about your visitors** | Only what any link or image sends | The same, plus an anonymous view count |

If you're not sure, use plain HTML.

## Add it to your site

1. Build your badge above and choose **Copy code**.
2. In your website's editor, add a block for your own HTML where you want it to show. In WordPress it's the **Custom HTML** block; in Squarespace, the **Code** block; in Wix, **Embed HTML**. If you write your pages by hand, paste it into the page.
3. Publish the page and try the link.

Some website editors remove `<script>` tags, or only allow them on paid plans. If the script doesn't show, use plain HTML.

## Get the most from a plain HTML link

- **Link to the passage your page is about.** A page on Romans 8 that opens Romans 8 is more useful to your readers than one that opens the front page.
- **Choose your page's language.** The link then always leads to the same chapter page, which is what search engines need to count it. If you choose **Use each visitor's own** instead, each reader gets their own language, but search engines are less likely to count the link.
- **Keep the image's `alt` text.** Screen readers read it aloud, and search engines treat it as the link's words.
- **Write a text link in your own words** where it fits in a sentence: "Read Romans 8 in Seed Bible".

## The badge images

You can also use the images on their own. The black ones are for light backgrounds, and the white ones for dark backgrounds.

| Badge              | Light background                                                                                   | Dark background                                                                                    | Size     |
| ------------------ | -------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- | -------- |
| Open in Seed Bible | [open-in-seed-bible-black.svg](https://bible.helloao.org/docs/badges/open-in-seed-bible-black.svg) | [open-in-seed-bible-white.svg](https://bible.helloao.org/docs/badges/open-in-seed-bible-white.svg) | 194 × 64 |
| Add to Seed Bible  | [add-to-seed-bible-black.svg](https://bible.helloao.org/docs/badges/add-to-seed-bible-black.svg)   | [add-to-seed-bible-white.svg](https://bible.helloao.org/docs/badges/add-to-seed-bible-white.svg)   | 194 × 64 |
| Icon               | [seed-bible-icon-black.svg](https://bible.helloao.org/docs/badges/seed-bible-icon-black.svg)       | [seed-bible-icon-white.svg](https://bible.helloao.org/docs/badges/seed-bible-icon-white.svg)       | 48 × 48  |

## Offer your extension

If your site has a [Seed Bible extension](../extensions/README.md), choose **Offer my Seed Bible extension** and fill in the URL of its extension set and its ID. The badge then says **Add to Seed Bible**, and clicking it opens Seed Bible and offers to install your extension.

The script's settings, and how to pass state to your extension, are covered in full in the [website widget guide](https://github.com/HelloAOLab/seed-bible/blob/main/docs/website-widget.md).
