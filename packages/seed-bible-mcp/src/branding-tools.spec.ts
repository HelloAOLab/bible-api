import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CUSTOMIZATION_MARKER, lightenColor } from './branding';
import { createBibleMcpServer } from './mcp';
import { FakeRecordsServer } from './testing';

const USER = 'user_me';
const PNG = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13,
]);
const SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';

let records: FakeRecordsServer;
let client: Client;

function stored(recordName: string, id: string, overrides = {}) {
    return {
        id,
        name: `Branding ${id}`,
        variants: [
            {
                id: `${id}_light`,
                name: 'Light',
                baseTheme: 'light',
                themes: {},
                highlightColors: {},
                createdAt: 1,
                updatedAt: 1,
            },
        ],
        defaultVariantId: `${id}_light`,
        logoUrl: null,
        createdAt: 1,
        updatedAt: 1,
        extensionSettings: { ext_audioReader: 'auto-installed' },
        futureField: 'kept',
        ...(recordName === USER ? {} : { studioId: recordName }),
        ...overrides,
    };
}

async function connect(fetchImpl: typeof fetch) {
    const server = createBibleMcpServer(
        { recordsEndpoint: records.endpoint, fetch: fetchImpl },
        { userId: USER, sessionKey: records.createSession(USER) }
    );
    const [clientTransport, serverTransport] =
        InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    client = new Client({ name: 'test', version: '1.0.0' });
    await client.connect(clientTransport);
}

beforeEach(async () => {
    records = new FakeRecordsServer();
    records.users.set('me@example.org', USER);
    records.addStudio('studio_a', { [USER]: 'admin' }, 'Grace');
    records.addStudio('studio_b', { [USER]: 'member', user_x: 'admin' });
    records.addStudio('studio_other', { user_x: 'admin' });
    records.put(USER, 'c_own', stored(USER, 'c_own'), [CUSTOMIZATION_MARKER]);
    records.put('studio_a', 'c_a1', stored('studio_a', 'c_a1'), [
        CUSTOMIZATION_MARKER,
    ]);
    records.put('studio_a', 'c_a2', stored('studio_a', 'c_a2'), [
        CUSTOMIZATION_MARKER,
    ]);
    records.put('studio_a', 'c_a3', stored('studio_a', 'c_a3'), [
        CUSTOMIZATION_MARKER,
    ]);
    records.put('studio_b', 'c_b', stored('studio_b', 'c_b'), [
        CUSTOMIZATION_MARKER,
    ]);
    records.put('studio_other', 'c_x', stored('studio_other', 'c_x'), [
        CUSTOMIZATION_MARKER,
    ]);
    // Not brandings: an unrelated item, and a branding's leftover copy.
    records.put(USER, 'note', { hello: 'world' }, ['publicRead']);
    records.put(USER, 'c_a1', stored('studio_a', 'c_a1'), [
        CUSTOMIZATION_MARKER,
    ]);
    await connect(records.fetch);
});

afterEach(async () => {
    await client?.close();
});

async function callTool(name: string, args: Record<string, unknown> = {}) {
    const result = (await client.callTool({ name, arguments: args })) as {
        content: { type: string; text: string }[];
        isError?: boolean;
    };
    const text = result.content[0]!.text;
    if (result.isError) return { error: text };
    return JSON.parse(text);
}

describe('branding tools', () => {
    it('lists every branding the user made or was added to', async () => {
        const result = await callTool('listCustomBrandings');
        expect(result.brandings.map((b: any) => [b.id, b.role]).sort()).toEqual(
            [
                ['c_a1', 'admin'],
                ['c_a2', 'admin'],
                ['c_a3', 'admin'],
                ['c_b', 'member'],
                ['c_own', 'owner'],
            ]
        );
        const a1 = result.brandings.find((b: any) => b.id === 'c_a1');
        expect(a1.link).toBe(
            'https://seedbible.org/?customization=studio_a.c_a1'
        );
    });

    it('shows a branding’s details', async () => {
        const result = await callTool('getCustomBranding', {
            brandingId: 'c_b',
        });
        expect(result).toMatchObject({
            id: 'c_b',
            role: 'member',
            defaultThemes: {
                light: 'c_b_light',
                dark: null,
                fallback: 'c_b_light',
            },
            extensions: { settings: { ext_audioReader: 'auto-installed' } },
        });
        expect(result.themes[0]).toMatchObject({
            id: 'c_b_light',
            defaultFor: ['light', 'fallback'],
            effective: { primaryColor: '#e07b4c' },
        });

        expect(
            (await callTool('getCustomBranding', { brandingId: 'c_x' })).error
        ).toMatch(/no Custom Branding/);
    });

    it('creates a branding in a new studio', async () => {
        const result = await callTool('createCustomBranding', {
            name: 'Grace Fellowship',
            defaultTranslationId: 'web',
        });
        expect(result).toMatchObject({
            name: 'Grace Fellowship',
            role: 'admin',
            shared: true,
            defaultTranslationId: 'ENGWEBP',
        });
        const studioId = [...records.studioNames.entries()].find(
            ([, name]) => name === 'Grace Fellowship'
        )![0];
        const saved = records.get(studioId, result.id) as any;
        expect(saved).toMatchObject({
            studioId,
            extensionSettings: {
                'example-extension': 'hidden',
                ext_audioReader: 'auto-installed',
            },
            variants: [{ baseTheme: 'light', themes: {} }],
        });
        expect(records.records.get(studioId)!.get(result.id)!.markers).toEqual([
            CUSTOMIZATION_MARKER,
        ]);
    });

    it('changes general details and keeps fields it doesn’t know', async () => {
        const result = await callTool('updateCustomBranding', {
            brandingId: 'c_a2',
            name: 'New name',
            defaultTranslationId: 'BSB',
        });
        expect(result).toMatchObject({
            name: 'New name',
            defaultTranslationId: 'BSB',
        });
        const saved = records.get('studio_a', 'c_a2') as any;
        expect(saved.futureField).toBe('kept');
        expect(saved.updatedAt).toBeGreaterThan(1);

        await callTool('updateCustomBranding', {
            brandingId: 'c_a2',
            defaultTranslationId: null,
        });
        expect(
            (records.get('studio_a', 'c_a2') as any).defaultTranslationId
        ).toBeUndefined();
    });

    it('uploads a logo from base64 into the branding’s record', async () => {
        const result = await callTool('setCustomBrandingLogo', {
            brandingId: 'c_own',
            imageBase64: Buffer.from(PNG).toString('base64'),
        });
        expect(result.logoUrl).toMatch(/^https:\/\/files\.test\/user_me\//);
        expect(records.files.get(result.logoUrl)!.type).toBe('image/png');
        expect((records.get(USER, 'c_own') as any).logoUrl).toBe(
            result.logoUrl
        );

        const removed = await callTool('setCustomBrandingLogo', {
            brandingId: 'c_own',
            remove: true,
        });
        expect(removed.logoUrl).toBeNull();
    });

    it('downloads a logo from a URL', async () => {
        await client.close();
        await connect(async (input, init) => {
            const url = String(input instanceof Request ? input.url : input);
            if (url === 'https://church.example/logo.png') {
                return new Response(PNG, {
                    headers: { 'Content-Type': 'image/png' },
                });
            }
            return records.fetch(input, init);
        });
        const result = await callTool('setCustomBrandingLogo', {
            brandingId: 'c_a1',
            imageUrl: 'https://church.example/logo.png',
        });
        expect(result.logoUrl).toMatch(/^https:\/\/files\.test\/studio_a\//);
    });

    it('refuses images that aren’t images, and private URLs', async () => {
        expect(
            (
                await callTool('setCustomBrandingLogo', {
                    brandingId: 'c_own',
                    imageBase64: Buffer.from('hello').toString('base64'),
                })
            ).error
        ).toMatch(/isn't an image/);
        expect(
            (
                await callTool('setCustomBrandingLogo', {
                    brandingId: 'c_own',
                    imageUrl: 'http://169.254.169.254/latest',
                })
            ).error
        ).toMatch(/Can't download/);
    });

    it('sets and removes an SVG icon', async () => {
        const icons = await callTool('setCustomBrandingIcon', {
            brandingId: 'c_a1',
            icon: 'books',
            svg: SVG,
        });
        expect(icons.books).toMatch(/\.svg$/);
        expect(records.files.get(icons.books)!.type).toBe('image/svg+xml');

        expect(
            await callTool('setCustomBrandingIcon', {
                brandingId: 'c_a1',
                icon: 'books',
                remove: true,
            })
        ).toEqual({});

        expect(
            (
                await callTool('setCustomBrandingIcon', {
                    brandingId: 'c_a1',
                    icon: 'books',
                    svg: '<html></html>',
                })
            ).error
        ).toBeDefined();
    });

    it('configures a theme like the app’s editor does', async () => {
        const theme = await callTool('updateCustomBrandingTheme', {
            brandingId: 'c_a1',
            themeId: 'Light',
            colors: { primaryColor: '#1e3a8a', background: '#fffdf7' },
            fonts: { verseFontFamily: 'Lora' },
            highlightColors: { yellow: { color: '#fde68a' } },
        });
        expect(theme.colors).toEqual({
            primaryColor: '#1e3a8a',
            secondaryColor: lightenColor('#1e3a8a', 0.35),
            tertiaryColor: lightenColor('#1e3a8a', 0.55),
            background: '#fffdf7',
        });
        expect(theme.fonts).toEqual({ verseFontFamily: 'Lora, sans-serif' });
        expect(theme.highlightColors).toEqual({
            yellow: { color: '#fde68a' },
        });
        const saved = records.get('studio_a', 'c_a1') as any;
        expect(saved.variants[0].themes.primaryColor).toBe('#1e3a8a');

        const bad = await callTool('updateCustomBrandingTheme', {
            brandingId: 'c_a1',
            themeId: 'c_a1_light',
            colors: { notAColor: '#fff' },
        });
        expect(bad.error).toMatch(/isn't a theme color/);
    });

    it('adds a Dark theme as the Dark default, then deletes it', async () => {
        const added = await callTool('addCustomBrandingTheme', {
            brandingId: 'c_a3',
            name: 'Night',
            baseTheme: 'dark',
            colors: { primaryColor: '#fbbf24' },
            makeDefault: true,
        });
        expect(added).toMatchObject({
            name: 'Night',
            baseTheme: 'dark',
            defaultFor: ['dark'],
        });
        let saved = records.get('studio_a', 'c_a3') as any;
        expect(saved.defaultDarkVariantId).toBe(added.id);
        expect(saved.defaultLightVariantId).toBe('c_a3_light');
        expect(saved.defaultVariantId).toBe('c_a3_light');

        const after = await callTool('deleteCustomBrandingTheme', {
            brandingId: 'c_a3',
            themeId: added.id,
        });
        expect(after.themes.map((t: any) => t.id)).toEqual(['c_a3_light']);
        saved = records.get('studio_a', 'c_a3') as any;
        expect(saved.defaultDarkVariantId).toBeUndefined();

        expect(
            (
                await callTool('deleteCustomBrandingTheme', {
                    brandingId: 'c_a3',
                    themeId: 'c_a3_light',
                })
            ).error
        ).toMatch(/at least one theme/);
    });

    it('describes the theme options', async () => {
        const options = await callTool('getThemeOptions');
        expect(options.baseThemes.map((t: any) => t.id)).toEqual([
            'light',
            'dark',
        ]);
        expect(options.colors[0].fields[0]).toEqual({
            key: 'primaryColor',
            label: 'Primary',
            light: '#e07b4c',
            dark: '#f5f5f5',
        });
    });

    it('tells the person to sign in again when the session has ended', async () => {
        records.sessions.clear();
        const result = await callTool('listCustomBrandings');
        expect(result.error).toMatch(/sign in again/i);
    });

    it('shows the signed-in account', async () => {
        expect(await callTool('getSeedBibleAccount')).toEqual({
            userId: USER,
            name: 'Test Person',
            email: 'me@example.org',
        });
    });
});
