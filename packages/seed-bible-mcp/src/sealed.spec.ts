import { seal, unseal } from './sealed';

describe('sealed tokens', () => {
    it('opens a token it sealed', async () => {
        const token = await seal('secret', 'access', { a: 1 }, 60_000);
        expect(await unseal('secret', 'access', token)).toEqual({ a: 1 });
    });

    it('refuses a token made for another purpose', async () => {
        const token = await seal('secret', 'code', { a: 1 }, 60_000);
        expect(await unseal('secret', 'access', token)).toBeNull();
    });

    it('refuses a token sealed with another secret', async () => {
        const token = await seal('secret', 'access', { a: 1 }, 60_000);
        expect(await unseal('other secret', 'access', token)).toBeNull();
    });

    it('refuses an expired token', async () => {
        const token = await seal('secret', 'access', { a: 1 }, 1000, 5000);
        expect(await unseal('secret', 'access', token, 5999)).toEqual({
            a: 1,
        });
        expect(await unseal('secret', 'access', token, 6000)).toBeNull();
    });

    it('keeps a token with no expiry forever', async () => {
        const token = await seal('secret', 'client', { a: 1 }, 0, 5000);
        expect(
            await unseal('secret', 'client', token, Number.MAX_SAFE_INTEGER)
        ).toEqual({ a: 1 });
    });

    it('refuses a tampered or malformed token', async () => {
        const token = await seal('secret', 'access', { a: 1 }, 60_000);
        const last = token.at(-1) === 'A' ? 'B' : 'A';
        expect(
            await unseal('secret', 'access', token.slice(0, -1) + last)
        ).toBeNull();
        expect(await unseal('secret', 'access', 'not a token!')).toBeNull();
        expect(await unseal('secret', 'access', '')).toBeNull();
        expect(await unseal('secret', 'access', undefined)).toBeNull();
    });
});
