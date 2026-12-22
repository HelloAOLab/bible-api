# Spurgeon Sermons

`GET https://bible.helloao.org/api/spurgeon-sermons.json`

The API returns the URL of the collection catalog.

```json
{
    "id": "spurgeon-sermons",
    "title": "Spurgeon Sermons",
    "catalogUrl": "https://audio.bible.helloao.org/api/c/spurgeon-sermons/index.json"
}
```

1. Fetch `catalogUrl` to get the 63 numbered volumes followed by the supplement.
2. Resolve a volume's `url` against `catalogUrl` to fetch its sermon list.
3. Resolve a sermon's `transcript`, `audio.url`, and `audio.metadata` against that volume's URL. The transcript contains the source text blocks, and audio metadata includes paragraph timing where available.

A sermon with `audio: null` has only a transcript. Audio entries with `draft: true` are AI readings pending editorial review. The catalog includes source and license information. Each sermon retains its original attribution.

The catalog and sermon files are served from the audio host. Use a server-side client to fetch JSON when a browser's cross-origin policy blocks direct access.
