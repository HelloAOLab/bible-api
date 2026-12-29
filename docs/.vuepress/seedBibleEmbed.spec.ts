import { existsSync } from 'node:fs';
import path from 'node:path';
import {
    areVerses,
    BADGES_URL,
    buildHtml,
    buildScript,
    isExtensionComplete,
    type HtmlOptions,
    type ScriptOptions,
} from './seedBibleEmbed';

const ROMANS_8 = { book: 'ROM', chapter: 8, verses: '' };
const EXTENSION = {
    set: 'https://example.org/extensions.json',
    id: 'example-commentary',
    state: '{"passage":"ROM.8"}',
};

const html = (options: Partial<HtmlOptions> = {}) =>
    buildHtml({
        passage: ROMANS_8,
        extension: null,
        heading: '',
        message: '',
        layout: 'badge',
        colour: 'black',
        lang: 'en',
        linkText: '',
        ...options,
    });

const script = (options: Partial<ScriptOptions> = {}) =>
    buildScript({
        passage: ROMANS_8,
        extension: null,
        heading: '',
        message: '',
        layout: 'widget',
        theme: '',
        ...options,
    });

/** The address of the code's link, as a browser would read it. */
const linkOf = (code: string) =>
    new URL(/<a href="([^"]+)"/.exec(code)![1].replace(/&amp;/g, '&'));

describe('buildHtml', () => {
    it('makes an ordinary link that search engines can follow', () => {
        const code = html();

        expect(linkOf(code).href).toBe(
            'https://seedbible.org/?book=ROM&chapter=8&lang=en'
        );
        expect(code).toContain('alt="Open Romans 8 in Seed Bible"');
        // A `rel` such as "nofollow" or "noreferrer" would stop it counting as
        // a link, or hide which site sent the visitor.
        expect(code).not.toContain('rel=');
        expect(code).not.toContain('<script');
    });

    it('only uses badges this site serves', () => {
        for (const layout of ['badge', 'card', 'icon'] as const) {
            for (const colour of ['black', 'white', 'both'] as const) {
                for (const extension of [null, EXTENSION]) {
                    const code = html({ layout, colour, extension });
                    const urls = [
                        ...code.matchAll(/(?:src|srcset)="([^"]+)"/g),
                    ].map(([, url]) => url);
                    expect(urls).toHaveLength(colour === 'both' ? 2 : 1);
                    for (const url of urls) {
                        const file = url.replace(BADGES_URL, '');
                        expect(
                            existsSync(
                                path.join(__dirname, 'public/badges', file)
                            )
                        ).toBe(true);
                    }
                }
            }
        }
    });

    it("opens in the visitor's language when none is chosen", () => {
        expect(linkOf(html({ lang: '' })).href).toBe(
            'https://seedbible.org/?book=ROM&chapter=8'
        );
    });

    it('links to the front page without a passage', () => {
        const code = html({ passage: null });

        expect(linkOf(code).href).toBe('https://seedbible.org/');
        expect(code).toContain('alt="Open in Seed Bible"');
    });

    it('offers an extension, with its state intact', () => {
        const params = linkOf(html({ extension: EXTENSION })).searchParams;

        expect(params.get('extensionSet')).toBe(EXTENSION.set);
        expect(params.get('autoinstall-example-commentary')).toBe('true');
        expect(params.get('launch-example-commentary')).toBe(EXTENSION.state);
    });

    it('names the passage in a text link, unless the site has its own words', () => {
        const passage = { ...ROMANS_8, verses: '1 - 4' };

        expect(html({ layout: 'text', passage })).toContain(
            '>Read Romans 8:1-4 in Seed Bible</a>'
        );
        expect(html({ layout: 'text', linkText: 'Read along' })).toContain(
            '>Read along</a>'
        );
    });

    it("shows the site's words as text, never as HTML", () => {
        const words = '<img src=x onerror="alert(1)"> & more';
        const escaped =
            '&lt;img src=x onerror=&quot;alert(1)&quot;&gt; &amp; more';

        expect(html({ layout: 'text', linkText: words })).toContain(
            `>${escaped}</a>`
        );
        const card = html({ layout: 'card', heading: words, message: words });
        expect(card.split(escaped)).toHaveLength(3);
        expect(card).not.toContain(words);
    });
});

describe('buildScript', () => {
    it('writes only the settings that were chosen', () => {
        expect(script()).toBe(
            [
                '<script',
                '  src="https://seedbible.org/widget.js"',
                '  data-passage="ROM.8"',
                '  async',
                '></script>',
            ].join('\n')
        );
    });

    it('writes every setting, escaped for an attribute', () => {
        const code = script({
            passage: { ...ROMANS_8, verses: '1-4' },
            extension: EXTENSION,
            heading: 'Say "hi"',
            theme: 'dark',
        });

        expect(code).toContain('data-passage="ROM.8.1-4"');
        expect(code).toContain(`data-extension-set="${EXTENSION.set}"`);
        expect(code).toContain('data-extension-id="example-commentary"');
        expect(code).toContain(
            'data-state="{&quot;passage&quot;:&quot;ROM.8&quot;}"'
        );
        expect(code).toContain('data-heading="Say &quot;hi&quot;"');
        expect(code).toContain('data-theme="dark"');
    });

    it('leaves out words the layout has no room for', () => {
        const code = script({ layout: 'icon-widget', heading: 'Hello' });

        expect(code).toContain('data-layout="icon-widget"');
        expect(code).not.toContain('data-heading');
    });
});

describe('checking what was typed', () => {
    it.each(['16', '1-4', '1-4, 9'])('reads %s as verses', (verses) => {
        expect(areVerses(verses)).toBe(true);
    });

    it.each(['first four', '1-', '8:1', ''])(
        "doesn't read '%s' as verses",
        (verses) => {
            expect(areVerses(verses)).toBe(false);
        }
    );

    it('needs an https set and an ID to offer an extension', () => {
        expect(isExtensionComplete(EXTENSION)).toBe(true);
        expect(isExtensionComplete({ ...EXTENSION, id: ' ' })).toBe(false);
        expect(isExtensionComplete({ ...EXTENSION, set: 'example' })).toBe(
            false
        );
        expect(
            isExtensionComplete({ ...EXTENSION, set: 'http://example.org/s' })
        ).toBe(false);
    });
});
