import type { ClientConfig } from 'vuepress/client';

type Router = Parameters<NonNullable<ClientConfig['enhance']>>[0]['router'];

const STORAGE_KEY = 'reloaded-for-missing-chunk';

/**
 * Loads the page afresh when the code for it can't be fetched.
 *
 * Each page's code is a separate file with a hash in its name, and a deploy
 * eventually removes the files of older builds. A tab that has been open since
 * before then would fail to navigate, so go to the page with a full load, which
 * gets the current build. This happens once: if the page fails again after the
 * reload, it is left as it is until some navigation succeeds.
 */
export function reloadOnMissingChunk(router: Router, win: Window = window) {
    // Vite reports every failed import here. Only the router knows which page
    // was being opened, and whether it was opened at all or just prefetched.
    let chunkError: unknown;
    win.addEventListener('vite:preloadError', (event) => {
        chunkError = (event as Event & { payload: unknown }).payload;
    });

    router.onError((error, to) => {
        // Offline, a reload would swap a working page for the browser's error.
        if (error !== chunkError || !win.navigator.onLine) {
            return;
        }
        try {
            if (win.sessionStorage.getItem(STORAGE_KEY)) {
                return;
            }
            win.sessionStorage.setItem(STORAGE_KEY, '1');
        } catch {
            // Without storage there is no way to tell a second attempt from
            // the first, and it could reload forever.
            return;
        }

        const target = new URL(router.resolve(to).href, win.location.href);
        if (
            target.pathname === win.location.pathname &&
            target.search === win.location.search
        ) {
            // The first page of a visit, or the back button. Assigning the same
            // address would only scroll if it has a hash.
            win.location.reload();
        } else {
            win.location.assign(target.href);
        }
    });

    router.afterEach((_to, _from, failure) => {
        if (failure) {
            return;
        }
        try {
            win.sessionStorage.removeItem(STORAGE_KEY);
        } catch {
            // Nothing was stored either.
        }
    });
}
