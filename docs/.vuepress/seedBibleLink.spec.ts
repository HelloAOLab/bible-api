import { DARK } from './seedBibleColours';
import {
    LinkProblem,
    lookUpLink,
    parseSeedBibleLink,
    type ParsedLink,
} from './seedBibleLink';

const USER = '1d1ee72c-4457-4570-bef8-c38f90ab3422';
const PLAYLIST = `${USER}.playlist_1`;

describe('parseSeedBibleLink', () => {
    it.each([
        ['https://seedbible.org/en/AAB/1-kings/10', '1KI', 10, '', 'AAB', 'en'],
        [
            'https://seedbible.org/BSB/romans/8?verse=28',
            'ROM',
            8,
            '28',
            'BSB',
            null,
        ],
        [
            'seedbible.org/es/spa_onbv/song-of-solomon/2?verse=1-4,9',
            'SNG',
            2,
            '1-4,9',
            'spa_onbv',
            'es',
        ],
        [
            'https://seedbible.org/?book=PSA&chapter=23&lang=fr',
            'PSA',
            23,
            '',
            '',
            'fr',
        ],
        ['  https://alpha.seedbible.org/?book=JUD  ', 'JUD', 1, '', '', null],
    ] as const)(
        'reads the passage in %s',
        (text, book, chapter, verses, translation, lang) => {
            expect(parseSeedBibleLink(text)).toEqual({
                origin: 'https://seedbible.org',
                page: null,
                passage: { book, chapter, verses },
                translation,
                lang,
                branding: null,
            });
        }
    );

    it('reads a playlist, also one that’s playing or being edited', () => {
        const page = {
            kind: 'playlist',
            locator: PLAYLIST,
            slug: 'the-romans-road',
            lang: 'en',
        };
        const address = `https://seedbible.org/en/playlist/${PLAYLIST}/the-romans-road`;
        for (const link of [address, `${address}/3`, `${address}/edit`]) {
            expect(parseSeedBibleLink(link)?.page).toEqual(page);
        }
    });

    it('reads a reading plan, and the older kind of link', () => {
        expect(
            parseSeedBibleLink(
                `https://seedbible.org/es/reading-plan/${USER}.plan_1`
            )?.page
        ).toEqual({
            kind: 'readingPlan',
            locator: `${USER}.plan_1`,
            slug: '',
            lang: 'es',
        });
        expect(
            parseSeedBibleLink(`https://seedbible.org/?playlist=${PLAYLIST}`)
                ?.page
        ).toMatchObject({ kind: 'playlist', locator: PLAYLIST });
    });

    it('reads a friend link, before and after it redirects', () => {
        for (const [path, lang] of [
            ['', null],
            ['es/today', 'es'],
        ]) {
            expect(
                parseSeedBibleLink(
                    `https://seedbible.org/${path}?addFriend=${USER}`
                )
            ).toMatchObject({ page: { kind: 'friend', userId: USER }, lang });
        }
    });

    it('reads a Custom Branding, leaving out an offer to claim it', () => {
        const link = parseSeedBibleLink(
            'https://seedbible.org/en/today?customization=studio.customization_1&claim=1'
        );

        expect(link?.branding).toBe('studio.customization_1');
        expect(JSON.stringify(link)).not.toContain('claim');
    });

    it.each([
        '',
        'hello',
        'javascript:alert(1)',
        'https://seedbible.org/',
        'https://seedbible.org/en/settings/main',
        'https://seedbible.org/en/AAB/not-a-book/1',
        'https://seedbible.org/?addFriend=nobody',
        'https://seedbible.org/?friendRequest=123',
        'https://seedbible.org/?sessionId=session-1',
    ])('has nothing to link to in "%s"', (text) => {
        expect(parseSeedBibleLink(text)).toBeNull();
    });
});

describe('lookUpLink', () => {
    /** Seed Bible's records, by "recordName/address", and its domains. */
    const serve = (
        records: Record<string, unknown>,
        domains: Record<string, unknown> = {}
    ) =>
        (async (input: string) => {
            const { pathname, searchParams } = new URL(input);
            const found = pathname.endsWith('/domains')
                ? domains[searchParams.get('hostname')!]
                : records[
                      `${searchParams.get('recordName')}/${searchParams.get('address')}`
                  ];
            const body = pathname.endsWith('/domains')
                ? { success: true, ...(found as object) }
                : { success: true, data: found };
            return new Response(JSON.stringify(found ? body : {}), {
                status: found ? 200 : 404,
            });
        }) as typeof fetch;
    const parse = (text: string) => parseSeedBibleLink(text) as ParsedLink;
    const CHURCH = {
        id: 'customization_1',
        name: 'Grace Church',
        about: { description: 'A church\nin Ohio.' },
    };

    it('finds a playlist’s title and description', async () => {
        const content = await lookUpLink(
            parse(`https://seedbible.org/en/playlist/${PLAYLIST}/x`),
            serve({
                [`${USER}/playlist_1`]: {
                    title: ' The Romans Road ',
                    description: null,
                },
            })
        );

        expect(content).toMatchObject({
            name: 'The Romans Road',
            description: null,
            branding: null,
        });
    });

    it('asks nothing about a passage', async () => {
        const fetchImpl = jest.fn();

        expect(
            await lookUpLink(
                parse('https://seedbible.org/en/AAB/1-kings/10'),
                fetchImpl
            )
        ).toBeNull();
        expect(fetchImpl).not.toHaveBeenCalled();
    });

    it('finds a person’s name', async () => {
        const link = parse(`https://seedbible.org/?addFriend=${USER}`);

        expect(
            await lookUpLink(
                link,
                serve({ [`${USER}/profile`]: { name: 'Ruth' } })
            )
        ).toMatchObject({ name: 'Ruth' });
        await expect(lookUpLink(link, serve({}))).rejects.toThrow(LinkProblem);
    });

    it('finds a branding, also after it moved', async () => {
        const link = parse(
            'https://seedbible.org/?customization=old.customization_1'
        );
        const content = await lookUpLink(
            link,
            serve({
                'old/customization_1': {
                    movedTo: { recordName: 'studio', id: 'customization_1' },
                },
                'studio/customization_1': CHURCH,
            })
        );

        expect(content?.branding).toEqual({
            locator: 'old.customization_1',
            record: 'old.customization_1',
            name: 'Grace Church',
            description: 'A church in Ohio.',
        });
    });

    it('recognises a branding’s own domain, and no other website', async () => {
        const fetchImpl = serve(
            { 'studio/customization_1': CHURCH },
            {
                'bible.grace.org': {
                    studioId: 'studio',
                    appConfig: { customization: 'studio.customization_1' },
                },
                'bible.fake.org': {
                    studioId: 'other',
                    appConfig: { customization: 'studio.customization_1' },
                },
            }
        );

        expect(
            await lookUpLink(parse('https://bible.grace.org/'), fetchImpl)
        ).toMatchObject({
            origin: 'https://bible.grace.org',
            branding: {
                locator: null,
                record: 'studio.customization_1',
                name: 'Grace Church',
            },
        });
        for (const site of [
            'https://example.org/',
            'https://bible.fake.org/',
        ]) {
            await expect(lookUpLink(parse(site), fetchImpl)).rejects.toThrow(
                'isn’t a link to Seed Bible'
            );
        }
    });

    describe('looks', () => {
        const theme = (id: string, baseTheme: string, rest = {}) => ({
            id,
            baseTheme,
            themes: {},
            ...rest,
        });
        const looksOf = async (record: object) => {
            const content = await lookUpLink(
                parse('https://seedbible.org/?customization=s.customization_1'),
                serve({ 's/customization_1': { name: 'Grace', ...record } })
            );
            return { logo: content!.logo, colours: content!.colours };
        };
        const RED = {
            background: '#F7F7F6',
            fontColor: '#363c38',
            primaryColor: 'rgb(186, 12, 47)',
            primaryFontColor: '#fff',
        };
        const RED_PALETTE = {
            background: '#f7f7f6',
            text: '#363c38',
            button: '#ba0c2f',
            buttonText: '#ffffff',
        };

        it('takes each theme’s own logo and colours', async () => {
            expect(
                await looksOf({
                    logoUrl: 'https://example.org/logo.png',
                    defaultLightVariantId: 'l',
                    defaultDarkVariantId: 'd',
                    defaultVariantId: 'l',
                    variants: [
                        theme('l', 'light', { themes: RED }),
                        theme('d', 'dark', {
                            logoUrl: 'https://example.org/white.png',
                        }),
                    ],
                })
            ).toEqual({
                logo: {
                    url: 'https://example.org/logo.png',
                    darkUrl: 'https://example.org/white.png',
                },
                colours: { light: RED_PALETTE, dark: DARK },
            });
        });

        it('uses its only theme on any background', async () => {
            const { colours } = await looksOf({
                defaultVariantId: 'l',
                variants: [theme('l', 'light', { themes: RED })],
            });

            expect(colours).toEqual({ light: RED_PALETTE, dark: RED_PALETTE });
        });

        it('keeps the button’s words readable', async () => {
            const { colours } = await looksOf({
                defaultVariantId: 'l',
                variants: [
                    theme('l', 'light', {
                        themes: {
                            primaryColor: '#ffe066',
                            primaryFontColor: '#ffffff',
                        },
                    }),
                ],
            });

            expect(colours?.light.buttonText).toBe('#111111');
        });

        it('has none of its own without them, or with ones that aren’t safe', async () => {
            expect(
                await looksOf({
                    logoUrl: 'javascript:alert(1)',
                    defaultVariantId: 'l',
                    variants: [
                        theme('l', 'light', {
                            themes: { primaryColor: 'red;"><script>' },
                        }),
                    ],
                })
            ).toEqual({ logo: null, colours: null });
        });

        it('shows a playlist’s cover and a person’s photo', async () => {
            const picture = 'https://example.org/picture.jpg';
            const records = serve({
                [`${USER}/playlist_1`]: { title: 'P', heroImageUrl: picture },
                [`${USER}/profile`]: { name: 'Ruth', pictureUrl: picture },
            });
            const playlist = await lookUpLink(
                parse(`https://seedbible.org/en/playlist/${PLAYLIST}`),
                records
            );
            const person = await lookUpLink(
                parse(`https://seedbible.org/?addFriend=${USER}`),
                records
            );

            expect(playlist?.image).toMatchObject({
                url: picture,
                style: 'cover',
            });
            expect(person?.image).toMatchObject({
                url: picture,
                style: 'round',
            });
        });
    });

    it('says when a playlist is gone or a plan is a draft', async () => {
        await expect(
            lookUpLink(
                parse(`https://seedbible.org/en/playlist/${PLAYLIST}`),
                serve({})
            )
        ).rejects.toThrow('couldn’t find that playlist');
        await expect(
            lookUpLink(
                parse(`https://seedbible.org/en/reading-plan/${USER}.plan_1`),
                serve({
                    [`${USER}/plan_1`]: { title: 'Romans', status: 'draft' },
                })
            )
        ).rejects.toThrow('still a draft');
    });

    it('tells a failed look-up from something missing', async () => {
        const failed = lookUpLink(
            parse(`https://seedbible.org/en/playlist/${PLAYLIST}`),
            async () => new Response('{}', { status: 500 })
        );

        await expect(failed).rejects.toThrow();
        await expect(failed).rejects.not.toBeInstanceOf(LinkProblem);
    });
});
