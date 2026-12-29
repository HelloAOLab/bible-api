/** For the tests with damaged files. */

/** Always the same numbers, so that a failure can be repeated. */
export function createRandom(seed: number) {
    let state = seed;
    return (max: number) => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) % max;
    };
}

export function damage(
    text: string,
    fragments: string[],
    random: (max: number) => number
): string {
    let result = text;
    const count = 1 + random(4);
    for (let i = 0; i < count; i++) {
        const start = random(result.length + 1);
        const end = Math.min(result.length, start + random(400));
        const part = result.slice(start, end);
        const fragment = fragments[random(fragments.length)] ?? '';
        const inserted = [
            // Cut off, removed, repeated, moved, replaced, and one character changed.
            () => null,
            () => '',
            () => part.repeat(2 + random(20)),
            () => result.slice(random(result.length)).slice(0, 300) + part,
            () => fragment.repeat(1 + random(30)),
            () => String.fromCharCode(random(0x250)) + part.slice(1),
        ][random(6)]?.();
        result =
            inserted === null
                ? result.slice(0, start)
                : result.slice(0, start) + (inserted ?? '') + result.slice(end);
    }
    return result;
}

/** Workers only move their clock after waiting for something. */
export async function now() {
    await new Promise((resolve) => setTimeout(resolve, 0));
    return performance.now();
}
