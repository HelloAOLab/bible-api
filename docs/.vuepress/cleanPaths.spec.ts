import { cleanPath, oldHtmlFile } from './cleanPaths';

describe('cleanPath', () => {
    it.each([
        ['README.md', '/'],
        ['support.md', '/support/'],
        ['guide/README.md', '/guide/'],
        ['guide/getting-started.md', '/guide/getting-started/'],
        ['es/README.md', '/es/'],
        ['es/guide/downloads.md', '/es/guide/downloads/'],
        ['seed-bible/reference/index.md', '/seed-bible/reference/'],
    ])('should serve %s at %s', (file, expected) => {
        expect(cleanPath(file)).toBe(expected);
    });
});

describe('oldHtmlFile', () => {
    it('should keep the .html address of a page that had one', () => {
        expect(
            oldHtmlFile({
                path: '/es/guide/downloads/',
                pathInferred: '/es/guide/downloads.html',
            })
        ).toBe('es/guide/downloads.html');
    });

    it.each([
        { path: '/guide/', pathInferred: '/guide/' },
        { path: '/404.html', pathInferred: null },
    ])('should leave $path alone', (page) => {
        expect(oldHtmlFile(page)).toBeNull();
    });
});
