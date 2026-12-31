import { existsSync } from 'node:fs';
import path from 'node:path';
import type { LinkedContent } from './seedBibleLink';
import {
    areVerses,
    BADGES_URL,
    buildHtml,
    buildScript,
    ENGLISH,
    isExtensionComplete,
    type EmbedWords,
    type HtmlOptions,
    type ScriptOptions,
} from './seedBibleEmbed';

const ROMANS_8 = { book: 'ROM', chapter: 8, verses: '' };
const EXTENSION = {
    set: 'https://example.org/extensions.json',
    id: 'example-commentary',
    state: '{"passage":"ROM.8"}',
};

const SPANISH: EmbedWords = {
    open: 'Abrir en {{name}}',
    add: 'Añadir a {{name}}',
    readBible: 'Lee la Biblia',
    readChapter: 'Lee {{bookName}} {{chapterNumber}}',
    readPassage: 'Lee este pasaje',
    readNamedPassage: 'Lee {{passage}} en Seed Bible',
    description: 'Una herramienta gratuita.',
    addOurExtension: 'Añade nuestra extensión a Seed Bible',
    openShort: 'Abrir',
    addShort: 'Añadir',
    dismiss: 'Cerrar',
    playlist: 'Una lista de lectura de la Biblia en Seed Bible.',
    readingPlan: 'Un plan de lectura de la Biblia en Seed Bible.',
    addFriend: 'Agregar a {{name}} como amigo',
    friendDescription: '{{name}} quiere ser tu amigo en {{brand}}',
    rightToLeft: false,
    badges: { folder: 'es/', openWidth: 200, addWidth: 210 },
};

const html = (options: Partial<HtmlOptions> = {}) =>
    buildHtml({
        passage: ROMANS_8,
        translation: '',
        linked: null,
        extension: null,
        heading: '',
        message: '',
        layout: 'badge',
        colour: 'black',
        lang: 'en',
        animated: false,
        linkText: '',
        words: ENGLISH,
        ...options,
    });

const script = (options: Partial<ScriptOptions> = {}) =>
    buildScript({
        passage: ROMANS_8,
        translation: '',
        linked: null,
        extension: null,
        heading: '',
        message: '',
        layout: 'widget',
        theme: '',
        lang: '',
        words: ENGLISH,
        animated: false,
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
        expect(code).toContain('alt="Open in Seed Bible: Romans 8"');
        // A `rel` such as "nofollow" or "noreferrer" would stop it counting as
        // a link, or hide which site sent the visitor.
        expect(code).not.toContain('rel=');
        expect(code).not.toContain('<script');
    });

    it('only uses badges this site serves', () => {
        for (const layout of [
            'badge',
            'card',
            'icon',
            'corner-card',
            'corner-icon',
        ] as const) {
            for (const colour of ['black', 'white', 'both'] as const) {
                for (const extension of [null, EXTENSION]) {
                    const code = html({ layout, colour, extension });
                    const urls = [
                        ...code.matchAll(/(?:src|srcset)="([^"]+)"/g),
                    ].map(([, url]) => url);
                    expect(urls).toHaveLength(
                        layout.endsWith('card') ? 3 : colour === 'both' ? 2 : 1
                    );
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

    it('uses the animated images when asked to', () => {
        const code = html({ animated: true, colour: 'both' });

        expect(code).toContain(
            `src="${BADGES_URL}open-in-seed-bible-black-animated.svg"`
        );
        expect(code).toContain(
            `srcset="${BADGES_URL}open-in-seed-bible-white-animated.svg"`
        );
        expect(html()).not.toContain('animated');
    });

    it('gives the still image to visitors who want less motion', () => {
        const sources = [
            ...html({ animated: true, colour: 'both' }).matchAll(
                /<source media="([^"]+)" srcset="([^"]+)"/g
            ),
        ].map(([, media, file]) => [media, file.replace(BADGES_URL, '')]);

        // In this order, because a browser uses the first that matches.
        expect(sources).toEqual([
            [
                '(prefers-reduced-motion: reduce) and (prefers-color-scheme: dark)',
                'open-in-seed-bible-white.svg',
            ],
            [
                '(prefers-reduced-motion: reduce)',
                'open-in-seed-bible-black.svg',
            ],
            [
                '(prefers-color-scheme: dark)',
                'open-in-seed-bible-white-animated.svg',
            ],
        ]);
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

    describe("in the page's language", () => {
        const spanish = (options: Partial<HtmlOptions> = {}) =>
            html({
                lang: 'es',
                words: SPANISH,
                bookName: 'Romanos',
                ...options,
            });

        it('uses that language’s badge, words and book name', () => {
            const code = spanish();

            expect(code).toContain(
                `src="${BADGES_URL}es/open-in-seed-bible-black.svg"`
            );
            expect(code).toContain('alt="Abrir en Seed Bible: Romanos 8"');
            expect(code).toContain('width="200"');
            expect(linkOf(code).searchParams.get('lang')).toBe('es');
            expect(spanish({ layout: 'text' })).toContain(
                '>Lee Romanos 8 en Seed Bible</a>'
            );
        });

        it('offers an extension with that language’s badge', () => {
            const badge = spanish({ extension: EXTENSION });
            expect(badge).toContain('es/add-to-seed-bible-black.svg');
            expect(badge).toContain('width="210"');

            const card = spanish({ layout: 'card', extension: EXTENSION });
            expect(card).toContain('>Añadir a</span>');
            expect(card).toContain('>Añade nuestra extensión a Seed Bible</a>');
        });

        it('leaves the passage unnamed rather than name it in English', () => {
            expect(spanish({ bookName: null })).toContain(
                'alt="Abrir en Seed Bible"'
            );
            expect(spanish({ bookName: null, layout: 'text' })).toContain(
                '>Abrir en Seed Bible</a>'
            );
            expect(spanish({ layout: 'card' })).toContain('>Lee Romanos 8<');
            const card = spanish({ bookName: null, layout: 'card' });
            expect(card).toContain('>Lee este pasaje<');
        });

        it('uses the icon every language shares, with a translated label', () => {
            const code = spanish({ layout: 'icon' });

            expect(code).toContain(`${BADGES_URL}seed-bible-icon-black.svg`);
            expect(code).toContain('alt="Abrir en Seed Bible: Romanos 8"');
        });

        it('opens the front page in it too', () => {
            expect(linkOf(spanish({ passage: null })).href).toBe(
                'https://seedbible.org/?lang=es'
            );
        });

        it('lays a card out right to left when the language is', () => {
            const words = { ...SPANISH, rightToLeft: true };

            expect(spanish({ layout: 'card', words })).toContain('dir="rtl"');
            expect(spanish({ layout: 'card' })).not.toContain('dir="rtl"');
        });
    });

    it.each([
        [{ book: '1KI', chapter: 10, verses: '' }, 'Read 1 Kings 10'],
        [{ ...ROMANS_8, verses: '1 - 4' }, 'Read Romans 8:1-4'],
        [{ book: 'PSA', chapter: 23, verses: '' }, 'Read Psalm 23'],
        [null, 'Read the Bible'],
    ])('heads the card for %j like the script does', (passage, heading) => {
        expect(html({ layout: 'card', passage })).toContain(`>${heading}</a>`);
    });

    it('links both the heading and the bar of a card to the passage', () => {
        const links = [
            ...html({ layout: 'card' }).matchAll(/<a href="([^"]+)"/g),
        ].map(([, href]) => href);

        expect(links).toHaveLength(2);
        expect(links[0]).toContain('book=ROM');
        expect(links[1]).toBe(links[0]);
    });

    it('puts the words of a card where the language does', () => {
        const words = { ...ENGLISH, open: '{{name}}アプリで開く' };
        const card = html({ layout: 'card', words });

        expect(card.indexOf('>Seed Bible</span>')).toBeLessThan(
            card.indexOf('>アプリで開く</span>')
        );
    });

    it('floats a card in the corner that closes without a script', () => {
        const code = html({ layout: 'corner-card', words: SPANISH });

        expect(code).toMatch(/<dialog open [^>]*position: fixed/);
        expect(code).toMatch(
            /<form [^>]*method="dialog"[^>]*>\s*<button aria-label="Cerrar"/
        );
        expect(code).not.toContain('<script');
        expect(html({ layout: 'card' })).not.toContain('<dialog');
    });

    it('floats an icon in the corner, which says what it does', () => {
        const code = html({ layout: 'corner-icon' });

        expect(code).toContain('position: fixed');
        expect(code).toContain('title="Open in Seed Bible"');
        expect(code).toContain('alt="Open in Seed Bible: Romans 8"');
        expect(code).not.toContain('<button');
    });

    it('is the same card without its animation, for editors that remove styles', () => {
        const plain = (code: string) =>
            code
                .replace(/<style>[\s\S]*<\/style>\s*/, '')
                .replace(/<\/?picture[^>]*>|<source[^>]*>/g, '')
                .replace(/ class="[^"]*"|-animated/g, '')
                .replace(/\s+/g, '');

        const animated = html({ layout: 'card', animated: true });
        expect(animated).toContain('<style>');
        expect(plain(animated)).toBe(plain(html({ layout: 'card' })));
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
            lang: 'es',
        });

        expect(code).toContain('data-passage="ROM.8.1-4"');
        expect(code).toContain(`data-extension-set="${EXTENSION.set}"`);
        expect(code).toContain('data-extension-id="example-commentary"');
        expect(code).toContain(
            'data-state="{&quot;passage&quot;:&quot;ROM.8&quot;}"'
        );
        expect(code).toContain('data-heading="Say &quot;hi&quot;"');
        expect(code).toContain('data-theme="dark"');
        expect(code).toContain('data-lang="es"');
    });

    it('asks for the animation only when it is chosen', () => {
        expect(script({ animated: true })).toContain('data-animate="true"');
        expect(script()).not.toContain('data-animate');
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

describe('what a pasted link opens', () => {
    const PLAYLIST: LinkedContent = {
        origin: 'https://seedbible.org',
        page: {
            kind: 'playlist',
            locator: 'user.playlist_1',
            slug: 'the-romans-road',
            lang: 'en',
        },
        name: 'The "Romans" Road',
        description: 'Key verses in Romans.',
        image: null,
        logo: null,
        colours: null,
        branding: null,
    };
    const FRIEND: LinkedContent = {
        ...PLAYLIST,
        page: { kind: 'friend', userId: 'abc' },
        name: 'Ruth $& Boaz',
        description: null,
    };
    const BRANDING: LinkedContent = {
        ...PLAYLIST,
        page: null,
        name: null,
        description: null,
        branding: {
            locator: 'studio.customization_1',
            record: 'studio.customization_1',
            name: 'Grace Church',
            description: 'A church in Ohio.',
        },
    };
    const linkTo = (linked: LinkedContent, options = {}) => ({
        passage: null,
        linked,
        ...options,
    });

    it('titles the card after a playlist, and links to its page', () => {
        const code = html(linkTo(PLAYLIST, { layout: 'card' }));

        expect(linkOf(code).href).toBe(
            'https://seedbible.org/en/playlist/user.playlist_1/the-romans-road'
        );
        expect(code).toContain('>The &quot;Romans&quot; Road</a>');
        expect(code).toContain('>Key verses in Romans.</div>');
    });

    it('opens it in the page’s language', () => {
        const code = html(linkTo(PLAYLIST, { lang: 'es', words: SPANISH }));

        expect(linkOf(code).pathname).toMatch(/^\/es\/playlist\//);
        expect(linkOf(code).search).toBe('');
    });

    it('says what a playlist or plan is when it has no description', () => {
        const linked: LinkedContent = {
            ...PLAYLIST,
            page: {
                kind: 'readingPlan',
                locator: 'user.plan_1',
                slug: '',
                lang: null,
            },
            description: null,
        };
        const code = html(linkTo(linked, { layout: 'card', words: SPANISH }));

        expect(code).toContain('Un plan de lectura de la Biblia');
        expect(linkOf(code).pathname).toBe('/en/reading-plan/user.plan_1');
    });

    it('shortens long titles and descriptions at a word', () => {
        const linked = { ...PLAYLIST, name: 'word '.repeat(40).trim() };
        const text = html(linkTo(linked, { layout: 'text' }));

        expect(text).toMatch(/>(word )+word…<\/a>/);
        expect(/>(.*)</.exec(text)![1].length).toBeLessThanOrEqual(60);
    });

    it('invites visitors to add a friend by name', () => {
        const code = html(linkTo(FRIEND, { layout: 'card' }));

        expect(linkOf(code).searchParams.get('addFriend')).toBe('abc');
        expect(code).toContain('>Add Ruth $&amp; Boaz as a friend</a>');
        expect(code).toContain(
            'Ruth $&amp; Boaz wants to be your friend on Seed Bible'
        );
    });

    it('opens a passage in a branding, naming both', () => {
        const code = html({
            linked: BRANDING,
            layout: 'card',
            translation: 'BSB',
        });

        expect(Object.fromEntries(linkOf(code).searchParams)).toEqual({
            book: 'ROM',
            chapter: '8',
            translation: 'BSB',
            lang: 'en',
            customization: 'studio.customization_1',
        });
        expect(code).toContain('>Read Romans 8</a>');
        expect(code).toContain('>Grace Church</div>');
    });

    it.each([
        ['Grace Church', 'Grace Church Bible'],
        ['My Custom Bible', 'My Custom Bible'],
        ['Tom & "Co" $&', 'Tom & "Co" $& Bible'],
    ])('goes by the name of the branding %s', (name, called) => {
        const linked = {
            ...BRANDING,
            branding: { ...BRANDING.branding!, name },
        };
        const escaped = called.replace(/&/g, '&amp;').replace(/"/g, '&quot;');

        for (const layout of ['badge', 'card', 'corner-card'] as const) {
            const code = html(linkTo(linked, { layout }));
            expect(code).toContain(`>${escaped}</span>`);
            expect(code).not.toContain('Seed Bible');
        }
        for (const layout of ['icon', 'corner-icon'] as const) {
            expect(html(linkTo(linked, { layout }))).toContain(
                `Open in ${escaped}`
            );
        }
        expect(html({ linked, layout: 'text' })).toContain(
            `>Read Romans 8 in ${escaped}</a>`
        );
        expect(script(linkTo(linked))).toContain(`data-name="${escaped}"`);
    });

    it('is still Seed Bible outside a branding', () => {
        expect(script(linkTo(PLAYLIST))).not.toContain('data-name');
        expect(html(linkTo(PLAYLIST, { layout: 'card' }))).toContain(
            '>Seed Bible</span>'
        );
    });

    describe('looks', () => {
        const RED = {
            background: '#f7f7f6',
            text: '#363c38',
            button: '#ba0c2f',
            buttonText: '#ffffff',
        };
        const YELLOW = { ...RED, button: '#ffe066', buttonText: '#111111' };
        const LOOKS: LinkedContent = {
            ...BRANDING,
            logo: {
                url: 'https://example.org/logo.png?a=1&b=2',
                darkUrl: 'https://example.org/white.png',
            },
            colours: { light: RED, dark: YELLOW },
        };

        it.each(['card', 'corner-card'] as const)(
            'shows the logo and colours on a %s',
            (layout) => {
                const light = html(linkTo(LOOKS, { layout }));
                expect(light).toContain(
                    ' src="https://example.org/logo.png?a=1&amp;b=2"'
                );
                expect(light).toContain('background: #ba0c2f; color: #ffffff');
                expect(light).not.toMatch(/badges\/seed-bible-(mark|icon)/);

                const dark = html(linkTo(LOOKS, { layout, colour: 'white' }));
                expect(dark).toContain(' src="https://example.org/white.png"');
                expect(dark).toContain('background: #ffe066');
            }
        );

        it.each([
            ['badge', '#ba0c2f'],
            ['icon', '#f7f7f6'],
            ['corner-icon', '#f7f7f6'],
        ] as const)(
            'draws a %s with the logo and colours, still saying what it opens',
            (layout, background) => {
                const code = html(linkTo(LOOKS, { layout }));

                expect(code).toContain(`background: ${background}`);
                expect(code).toContain('https://example.org/logo.png');
                expect(code).not.toContain('/badges/');
                expect(code).toMatch(
                    /(alt|aria-label)="Open in Grace Church Bible: Grace Church"/
                );
                expect(code).not.toContain('<style>');
                expect(
                    html(linkTo(LOOKS, { layout, animated: true }))
                ).toContain('class="seed-bible-logo"');
            }
        );

        it('shows a cover beside the text and the logo on the button', () => {
            const linked: LinkedContent = {
                ...LOOKS,
                image: { url: 'https://example.org/cover.jpg', style: 'cover' },
            };
            const code = html(linkTo(linked, { layout: 'card' }));

            expect(code.indexOf('cover.jpg')).toBeGreaterThan(-1);
            expect(code.indexOf('logo.png')).toBeGreaterThan(
                code.indexOf('cover.jpg')
            );
            expect(script(linkTo(linked))).toContain(
                'data-image="https://example.org/cover.jpg"\n  data-image-style="cover"'
            );
        });

        it('gives them to the script, for light and dark visitors', () => {
            const code = script(linkTo(LOOKS));

            // To get the current ones, over these.
            expect(code).toContain(
                'src="https://seedbible.org/widget.js?customization=studio.customization_1"'
            );
            expect(code).toContain(
                'data-logo="https://example.org/logo.png?a=1&amp;b=2"'
            );
            expect(code).toContain(
                'data-dark-logo="https://example.org/white.png"'
            );
            expect(code).toContain(
                'data-colors="#f7f7f6 #363c38 #ba0c2f #ffffff"'
            );
            expect(code).toContain(
                'data-dark-colors="#f7f7f6 #363c38 #ffe066 #111111"'
            );
        });
    });

    it('leaves the branding’s name for the script to look up', () => {
        const bare = script(linkTo(BRANDING));
        expect(bare).not.toContain('data-heading');
        expect(bare).toContain('data-message="A church in Ohio."');

        const passage = { book: 'JHN', chapter: 3, verses: '' };
        expect(script(linkTo(BRANDING, { passage }))).not.toContain(
            'data-message'
        );
        expect(html(linkTo(BRANDING, { passage, layout: 'card' }))).toContain(
            'Grace Church'
        );
    });

    it.each([
        ['a playlist without a description', PLAYLIST],
        ['a friend', FRIEND],
    ])(
        'puts no copy of the branding’s name in the script for %s',
        (_, page) => {
            const linked: LinkedContent = {
                ...page,
                description: null,
                branding: BRANDING.branding,
            };

            expect(script(linkTo(linked))).not.toContain('data-message');
            expect(html(linkTo(linked, { layout: 'card' }))).toContain(
                'Grace Church Bible'
            );
        }
    );

    it('lets the card’s own words set their direction', () => {
        const code = html(
            linkTo(
                { ...PLAYLIST, name: 'رجاء', description: 'سبع قراءات.' },
                { layout: 'card' }
            )
        );

        expect(code).toMatch(/<a [^>]*dir="auto"[^>]*>رجاء<\/a>/);
        expect(code).toMatch(/<div [^>]*dir="auto"[^>]*>سبع قراءات\.<\/div>/);
    });

    it('stays on a branding’s own domain', () => {
        const linked: LinkedContent = {
            ...BRANDING,
            origin: 'https://bible.grace.org',
            branding: { ...BRANDING.branding!, locator: null },
        };

        expect(linkOf(html(linkTo(linked))).href).toBe(
            'https://bible.grace.org/?lang=en'
        );
        expect(script(linkTo(linked))).toContain(
            'src="https://seedbible.org/widget.js?customization=studio.customization_1"'
        );
    });

    it('gives the script the link and its words', () => {
        const code = script(linkTo(PLAYLIST));

        expect(code).toContain(
            'data-link="https://seedbible.org/en/playlist/user.playlist_1/the-romans-road"'
        );
        expect(code).toContain('data-heading="The &quot;Romans&quot; Road"');
        expect(code).toContain('data-message="Key verses in Romans."');
        expect(code).not.toContain('data-passage');
        expect(script(linkTo(PLAYLIST, { layout: 'inline' }))).not.toContain(
            'data-heading'
        );
    });

    it('lets the site’s own words win', () => {
        const options = linkTo(PLAYLIST, { heading: 'Our series' });

        expect(script(options)).toContain('data-heading="Our series"');
        expect(html({ ...options, layout: 'card' })).toContain('>Our series<');
    });

    it('leaves a passage’s title to the script, in the visitor’s language', () => {
        const code = script({ translation: 'BSB' });

        expect(code).toContain(
            'data-link="https://seedbible.org/?book=ROM&amp;chapter=8&amp;translation=BSB"'
        );
        expect(code).not.toContain('data-heading');
    });
});
