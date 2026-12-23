/**
 * Clean page addresses: `support.md` is served at `/support/` rather than
 * VuePress's default `/support.html`.
 *
 * The site is static files behind CloudFront (cloudfront/docs-index.js) and
 * Cloudflare Workers, and both serve a directory address from its index.html,
 * so each page is built as `support/index.html`.
 *
 * Pages used to live at the `.html` address, and other sites, published
 * packages and AI assistants still link there. `keepHtmlAddresses` leaves a
 * full copy of each page at its old address. Its canonical link names the
 * clean one, and the router moves the address bar there once it loads.
 */
import { copyFile } from 'node:fs/promises';
import path from 'node:path';

/** The parts of a VuePress page used here. */
interface BuiltPage {
    path: string;
    pathInferred: string | null;
    htmlFilePath: string;
}

/** The parts of the VuePress app used here. */
interface BuiltApp {
    pages: BuiltPage[];
    dir: { dest: (...args: string[]) => string };
}

/**
 * The address for a source file, relative to the docs directory:
 * `es/guide/downloads.md` becomes `/es/guide/downloads/`, and a README is its
 * directory (`guide/README.md` becomes `/guide/`).
 */
export const cleanPath = (file: string): string => {
    const route = file
        .split(path.sep)
        .join('/')
        .replace(/\.md$/, '')
        .replace(/(^|\/)(README|index)$/i, '$1')
        .replace(/\/$/, '');
    return route ? `/${route}/` : '/';
};

/** The old `.html` file for a built page, or null if it never had one. */
export const oldHtmlFile = (
    page: Pick<BuiltPage, 'path' | 'pathInferred'>
): string | null =>
    page.pathInferred?.endsWith('.html') && page.pathInferred !== page.path
        ? page.pathInferred.replace(/^\//, '')
        : null;

/** Copies every built page to the `.html` address it used to have. */
export const keepHtmlAddresses = async (app: BuiltApp): Promise<void> => {
    await Promise.all(
        app.pages.map(async (page) => {
            const file = oldHtmlFile(page);
            if (file) {
                await copyFile(page.htmlFilePath, app.dir.dest(file));
            }
        })
    );
};
