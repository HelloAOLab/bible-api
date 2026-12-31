import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import {
    getAll639_3,
    getEnglishName,
    getNativeName,
} from 'all-iso-language-codes';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** What the pages are allowed to do. Cloudflare sends these headers with every file. */
const HEADERS = {
    'Content-Security-Policy': [
        "default-src 'none'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self' data:",
        // Recordings that somebody has proposed.
        'media-src blob:',
        // The publisher, signing in, and uploads.
        "connect-src 'self' https://*.supabase.co https://*.r2.cloudflarestorage.com",
        // The previews.
        'frame-src https://seedbible.org',
        "form-action 'self'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
    ].join('; '),
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
};

/** The one of the API's website. */
const favicon: Plugin = {
    name: 'favicon',
    generateBundle() {
        const file = '../../docs/.vuepress/public/favicon.png';
        this.emitFile({
            type: 'asset',
            fileName: 'favicon.png',
            source: readFileSync(path.resolve(import.meta.dirname, file)),
        });
    },
};

/** These don't say which language it is. */
const NO_LANGUAGE = new Set(['mis', 'mul', 'und', 'zxx']);

/**
 * The languages that people can choose, with the names that the API has for them. The package has much more that
 * browsers don't need. Each line has the code, the name in English, and the language's own name if it's different.
 */
const languages: Plugin = {
    name: 'languages',
    resolveId: (id) => (id === 'virtual:languages' ? `\0${id}` : undefined),
    load(id) {
        if (id !== '\0virtual:languages') {
            return;
        }
        const lines = getAll639_3()
            .filter((code) => !NO_LANGUAGE.has(code))
            .map((code) => {
                const name = getEnglishName(code) ?? code;
                const ownName = getNativeName(code);
                return [
                    code,
                    name,
                    ...(ownName && ownName !== name ? [ownName] : []),
                ].join('\t');
            });
        return `export default ${JSON.stringify(lines.join('\n'))};`;
    },
};

const headersFile: Plugin = {
    name: 'headers-file',
    generateBundle() {
        const lines = Object.entries(HEADERS).map(([k, v]) => `  ${k}: ${v}`);
        this.emitFile({
            type: 'asset',
            fileName: '_headers',
            source: `/*\n${lines.join('\n')}\n`,
        });
    },
};

// The Worker, started with `pnpm dev` in packages/publisher.
const publisher = 'http://localhost:8787';

export default defineConfig({
    plugins: [react(), tailwindcss(), favicon, languages, headersFile],
    resolve: {
        alias: {
            '@': path.resolve(import.meta.dirname, 'src'),
            '@helloao/tools': path.resolve(
                import.meta.dirname,
                '../helloao-tools'
            ),
        },
    },
    server: {
        proxy: Object.fromEntries(
            ['/v1', '/preview'].map((prefix) => [prefix, publisher])
        ),
    },
    build: { target: 'baseline-widely-available', sourcemap: true },
});
