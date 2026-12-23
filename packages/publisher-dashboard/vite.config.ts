import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** What the pages are allowed to do. Cloudflare sends these headers with every file. */
const HEADERS = {
    'Content-Security-Policy': [
        "default-src 'none'",
        "script-src 'self'",
        "style-src 'self'",
        "img-src 'self' data:",
        // The publisher, signing in, and uploads.
        "connect-src 'self' https://*.supabase.co https://*.r2.cloudflarestorage.com",
        "form-action 'self'",
        "base-uri 'none'",
        "frame-ancestors 'none'",
    ].join('; '),
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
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
    plugins: [react(), tailwindcss(), headersFile],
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
