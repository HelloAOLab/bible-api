import { PublisherError } from './errors.js';

/** Limits how many requests each user can make, whichever credentials they use. */
export async function limitRate(limiter: RateLimit, key: string) {
    const { success } = await limiter.limit({ key });
    if (!success) {
        throw new PublisherError({ code: 'rate_limited' });
    }
}
