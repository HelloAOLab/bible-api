import {
    getIbtPageUrl,
    IBT_TRANSLATIONS,
} from '@helloao/tools/sourcing/ibt.js';
import {
    getWordprojectTranslationUrl,
    getWordprojectZipUrl,
    WORDPROJECT_TRANSLATIONS,
} from '@helloao/tools/sourcing/wordproject.js';
import { beforeEach, expect, it } from 'vitest';
import { PROVIDERS } from '../src/upstreams/providers.js';
import type { UpstreamProvider } from '../src/upstreams/types.js';
import { fakes, useFakeServices } from './helpers/publisher.js';
import { encode, zip } from './helpers/sources.js';

useFakeServices();
beforeEach(() => {
    fakes.websites.clear();
});

const put = (url: string, body: BodyInit, headers: HeadersInit = {}) => {
    fakes.websites.set(url, () => new Response(body, { headers }));
};
const putNothing = (url: string) => {
    fakes.websites.set(url, () => new Response(null, { status: 404 }));
};
const list = (provider: UpstreamProvider) => PROVIDERS[provider].loadCatalog();
const read = (files: Map<string, Uint8Array>) =>
    Object.fromEntries(
        [...files].map(([k, v]) => [k, new TextDecoder().decode(v)])
    );
const find = <T extends { id: string }>(all: readonly T[], id: string): T => {
    const found = all.find((t) => t.id === id);
    if (!found) {
        throw new Error(`There is no ${id}`);
    }
    return found;
};

it('reads the translations of AO Lab from their repository', async () => {
    const url =
        'https://codeload.github.com/HelloAOLab/bible-translations/zip/refs/heads/main';
    const metadata = {
        id: 'AAB',
        name: 'Accessible Ancients Bible',
        language: 'eng',
        website: 'https://helloao.org/',
        license: { publicDomain: true },
    };
    const putRepository = async (genesis: string, other = 'x') => {
        put(
            url,
            await zip({
                'repo-main/README.md': encode('# Translations'),
                'repo-main/translations/AAB/metadata.json': encode(
                    JSON.stringify(metadata)
                ),
                'repo-main/translations/AAB/GEN.usx': encode(genesis),
                'repo-main/translations/AAB/README.md': encode(other),
                'repo-main/translations/AAB/reference/GEN.usx': encode(other),
                'repo-main/translations/Unfinished/GEN.usx': encode(other),
                'repo-main/translations/Broken/metadata.json': encode('{'),
            })
        );
    };
    await putRepository('<usx/>');
    const [entry, ...rest] = await list('helloao');
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({
        sourceId: 'AAB',
        translationId: 'AAB',
        website: 'https://helloao.org/',
        details: { redistributable: true, metadata },
    });
    if (!entry) {
        return;
    }
    const download = await PROVIDERS.helloao.download(entry);
    expect(read(download.files)).toEqual({ 'GEN.usx': '<usx/>' });
    expect(download.metadata).toEqual(metadata);

    // Only the files of the translation matter.
    const fingerprint = async () => (await list('helloao'))[0]?.fingerprint;
    await putRepository('<usx/>', 'other');
    expect(await fingerprint()).toBe(entry.fingerprint);
    await putRepository('<usx></usx>');
    expect(await fingerprint()).not.toBe(entry.fingerprint);
});

it('converts the EPUBs of the IBT', async () => {
    const translation = find(IBT_TRANSLATIONS, 'uzn_ibtc');
    const page = getIbtPageUrl(translation);
    const epub = 'https://ibtrussia.org/files/uzn.epub';
    const xhtml = (body: string) =>
        encode(`<html><head></head><body>${body}</body></html>`);
    const text = await zip({
        'META-INF/container.xml': encode(
            '<container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>'
        ),
        'OEBPS/content.opf': encode(
            `<package><metadata><dc:title>Китоб</dc:title></metadata><manifest>
            <item id="a" href="GEN.xhtml"/><item id="b" href="notes.xhtml"/></manifest>
            <spine><itemref idref="a"/><itemref idref="b"/></spine></package>`
        ),
        'OEBPS/GEN.xhtml': xhtml(
            `<div title="toclevel-2">Ибтидо</div><div title="toclevel-3">1</div>
            <p><span id="Gen.1.1"></span>Азалда<a epub:type="noteref" href="notes.xhtml#n1">*</a></p>`
        ),
        'OEBPS/notes.xhtml': xhtml(
            '<div epub:type="footnote" id="n1">Изоҳ</div><a href="https://creativecommons.org/licenses/by-nc-nd/4.0/">CC</a>'
        ),
        'OEBPS/cover.jpg': encode('not a text'),
    });
    IBT_TRANSLATIONS.map(getIbtPageUrl).forEach(putNothing);
    put(page, `<a href="/files/uzn.epub">EPUB</a>`);
    put(epub, text, { ETag: '"1"' });

    const [entry, ...rest] = await list('ibt');
    // The others have no page now.
    expect(rest).toEqual([]);
    expect(entry).toMatchObject({
        sourceId: 'uzn_ibtc',
        website: page,
        details: { files: [epub] },
    });
    if (!entry) {
        return;
    }
    const { files, metadata } = await PROVIDERS.ibt.download(entry);
    const { 'GEN.usx': genesis, ...others } = read(files);
    expect(others).toEqual({});
    expect(genesis).toContain('sid="GEN 1:1" />Азалда');
    expect(genesis).toContain('Изоҳ</char></note>');
    expect(metadata).toMatchObject({
        id: 'uzn_ibtc',
        name: 'Китоб',
        license: { commercialUse: 'not-allowed' },
    });

    put(epub, text, { ETag: '"2"' });
    expect((await list('ibt'))[0]?.fingerprint).not.toBe(entry.fingerprint);
});

it('converts the pages of Wordproject, with or without a zip', async () => {
    const withZip = find(WORDPROJECT_TRANSLATIONS, 'ron_wp');
    const without = find(WORDPROJECT_TRANSLATIONS, 'yor_wp');
    const chapter = (text: string) =>
        `<html><body><a href="1.htm">1</a><a href="2.htm">2</a><div id="textBody"><p>${text}</p></div></body></html>`;
    WORDPROJECT_TRANSLATIONS.map(getWordprojectZipUrl).forEach(putNothing);
    const index = '<a href="01/1.htm" title="[01] Genesis">Geneza</a>';
    for (const t of [withZip, without]) {
        const url = getWordprojectTranslationUrl(t);
        put(url, index);
        put(new URL('01/1.htm', url).href, chapter('From the website'));
        put(new URL('01/2.htm', url).href, chapter('The second one'));
    }
    put(
        getWordprojectZipUrl(withZip),
        await zip({
            'ro_new/index.htm': encode(index),
            'ro_new/01/1.htm': encode(chapter('From the zip')),
        }),
        { ETag: '"1"' }
    );

    const entries = await list('wordproject');
    // Only the ones that may be published.
    expect(entries.map((e) => e.translationId)).not.toContain('afr_wp');
    const download = async (id: string) => {
        const entry = entries.find((e) => e.translationId === id);
        if (!entry) {
            throw new Error(`${id} is not in the list`);
        }
        const { files, metadata } = await PROVIDERS.wordproject.download(entry);
        expect(metadata.id).toBe(id);
        return read(files)['GEN.usx'];
    };
    const romanian = await download('ron_wp');
    expect(romanian).toContain('From the zip');
    // The zip doesn't have this page.
    expect(romanian).toContain('The second one');
    expect(await download('yor_wp')).toContain('From the website');

    put(getWordprojectZipUrl(withZip), 'other', { ETag: '"2"' });
    const changed = (await list('wordproject')).filter(
        (e, i) => e.fingerprint !== entries[i]?.fingerprint
    );
    expect(changed.map((e) => e.translationId)).toEqual(['ron_wp']);
});
