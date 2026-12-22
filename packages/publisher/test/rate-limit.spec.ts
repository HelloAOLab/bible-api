import { expect, it } from 'vitest';
import {
    api,
    createTestToken,
    createUser,
    useFakeServices,
} from './helpers/publisher.js';

useFakeServices();

it('limits the changes that each user can make per minute', async () => {
    const [user, other] = await Promise.all([createUser(), createUser()]);
    const { secret } = await createTestToken(user, ['read']);
    // Twice the limit and a bit, so that it's also reached if a new minute starts in between.
    // Half are made with a token, because the limit is per user, not per credential.
    const statuses: number[] = [];
    for (let i = 0; i < 13; i++) {
        const batch = await Promise.all(
            Array.from({ length: 10 }, (_, j) =>
                api(j % 2 ? user : secret, 'POST', '/v1/groups', {})
            )
        );
        statuses.push(...batch.map((r) => r.status));
    }
    const refused = statuses.filter((s) => s === 429).length;
    expect(refused).toBeGreaterThanOrEqual(10);
    expect(statuses.length - refused).toBeGreaterThanOrEqual(60);

    // Reads have their own limit, and other users aren't affected.
    expect((await api(user, 'GET', '/v1/me')).status).toBe(200);
    expect((await api(other, 'POST', '/v1/groups', {})).status).toBe(422);
}, 30_000);
