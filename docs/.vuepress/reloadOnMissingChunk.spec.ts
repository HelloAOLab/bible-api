import { reloadOnMissingChunk } from './reloadOnMissingChunk';

function setup({ url = 'https://example.com/docs/', onLine = true } = {}) {
    const stored = new Map<string, string>();
    const listeners: ((event: unknown) => void)[] = [];
    let onError: (error: unknown, to: unknown) => void;
    let afterEach: (to: unknown, from: unknown, failure?: unknown) => void;
    const { href, pathname, search } = new URL(url);
    const location = {
        href,
        pathname,
        search,
        reload: jest.fn(),
        assign: jest.fn(),
    };
    const win = {
        location,
        navigator: { onLine },
        sessionStorage: {
            getItem: (key: string) => stored.get(key) ?? null,
            setItem: (key: string, value: string) => stored.set(key, value),
            removeItem: (key: string) => stored.delete(key),
        },
        addEventListener: (_: string, listener: (event: unknown) => void) =>
            listeners.push(listener),
    };
    const router = {
        onError: (handler: typeof onError) => (onError = handler),
        afterEach: (handler: typeof afterEach) => (afterEach = handler),
        resolve: (to: string) => ({ href: `/docs${to}` }),
    };
    reloadOnMissingChunk(router as any, win as any);

    return {
        win,
        location,
        failChunk(to: string) {
            const payload = new TypeError('Failed to fetch');
            listeners.forEach((listener) => listener({ payload }));
            onError(payload, to);
        },
        fail: (to: string) => onError(new Error('Something else'), to),
        succeed: () => afterEach('/', '/'),
    };
}

describe('reloadOnMissingChunk', () => {
    it('should load the page being opened', () => {
        const { location, failChunk } = setup();
        failChunk('/guide/?a=1#b');
        expect(location.assign.mock.calls).toEqual([
            ['https://example.com/docs/guide/?a=1#b'],
        ]);
        expect(location.reload).not.toHaveBeenCalled();
    });

    it('should reload when already at the address', () => {
        const { location, failChunk } = setup();
        failChunk('/#hash');
        expect(location.reload).toHaveBeenCalledTimes(1);
        expect(location.assign).not.toHaveBeenCalled();
    });

    it('should only try once until a navigation succeeds', () => {
        const { location, failChunk, succeed } = setup();
        failChunk('/guide/');
        failChunk('/guide/');
        expect(location.assign).toHaveBeenCalledTimes(1);
        succeed();
        failChunk('/guide/');
        expect(location.assign).toHaveBeenCalledTimes(2);
    });

    it('should ignore other errors', () => {
        const { location, fail } = setup();
        fail('/guide/');
        expect(location.assign).not.toHaveBeenCalled();
    });

    it('should not reload while offline', () => {
        const { location, failChunk } = setup({ onLine: false });
        failChunk('/guide/');
        expect(location.assign).not.toHaveBeenCalled();
    });

    it('should not reload without session storage', () => {
        const { win, location, failChunk } = setup();
        Object.defineProperty(win, 'sessionStorage', {
            get() {
                throw new Error('Denied');
            },
        });
        failChunk('/guide/');
        expect(location.assign).not.toHaveBeenCalled();
    });
});
