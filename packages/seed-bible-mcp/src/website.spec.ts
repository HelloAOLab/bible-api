import { renderWebsite } from './website';

describe('renderWebsite()', () => {
    it('puts the endpoint URL into every setup guide', () => {
        const html = renderWebsite({
            endpointUrl: 'https://bible-mcp.example/mcp',
        });

        expect(html).toContain(
            'claude mcp add --transport http seed-bible https://bible-mcp.example/mcp'
        );
        expect(html).toContain(
            '&quot;url&quot;: &quot;https://bible-mcp.example/mcp&quot;'
        );
        expect(html).toContain('&quot;mcp-remote&quot;');
        expect(html).toContain(
            'codex mcp add seed-bible --url https://bible-mcp.example/mcp'
        );
        expect(html).toContain(
            '[mcp_servers.seed-bible]\nurl = &quot;https://bible-mcp.example/mcp&quot;'
        );
    });

    it('gives a no-code settings route for apps that have one', () => {
        const html = renderWebsite({ endpointUrl: 'https://x.example/mcp' });
        const panel = (id: string) =>
            html.slice(
                html.indexOf(`id="panel-${id}"`),
                html.indexOf('</section>', html.indexOf(`id="panel-${id}"`))
            );

        for (const id of ['claude', 'chatgpt', 'vscode', 'other']) {
            expect(panel(id)).toContain('<span class="pill">No code</span>');
            expect(panel(id)).toContain('<code>https://x.example/mcp</code>');
        }
        for (const id of ['cursor', 'claude-code', 'codex']) {
            expect(panel(id)).not.toContain('No code');
        }
    });

    it('lists every tool the server registers', () => {
        const html = renderWebsite({ endpointUrl: 'https://x.example/mcp' });

        for (const tool of [
            'getBibleReference',
            'fetchChapter',
            'fetchVerse',
            'getSeedBibleLink',
            'getVerseOfTheDay',
            'listTranslations',
        ]) {
            expect(html).toContain(`<code>${tool}</code>`);
        }
    });

    it('escapes an endpoint URL taken from a hostile Host header', () => {
        const html = renderWebsite({
            endpointUrl: 'https://"><script>alert(1)</script>/mcp',
        });

        expect(html).not.toContain('<script>alert(1)</script>');
        expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    });

    it('shows the Custom Brandings endpoint only when it is turned on', () => {
        const off = renderWebsite({ endpointUrl: 'https://x.example/mcp' });
        expect(off).not.toContain('Manage your Custom Brandings');

        const on = renderWebsite({
            endpointUrl: 'https://x.example/mcp',
            accountEndpointUrl: 'https://x.example/account/mcp',
        });
        expect(on).toContain('Manage your Custom Brandings');
        expect(on).toContain('data-copy="https://x.example/account/mcp"');
        expect(on).toContain('<code>updateCustomBrandingTheme</code>');
        expect(on).toContain('<code>importYouTubePlaylist</code>');
    });
});
