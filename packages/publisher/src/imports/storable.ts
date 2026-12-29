/** What Postgres can't have in its JSON: the character NUL, and halves of characters. Only damaged files have them. */
const DAMAGED = /\0|\p{Surrogate}/gu;

/** Copies a JSON value, with what can't be stored replaced by "\uFFFD". */
export function toStorable<T>(value: T): T {
    if (typeof value === 'string') {
        return value.replace(DAMAGED, '\uFFFD') as T;
    }
    if (Array.isArray(value)) {
        return value.map(toStorable) as T;
    }
    if (typeof value === 'object' && value !== null) {
        return Object.fromEntries(
            Object.entries(value).map(([key, v]) => [
                toStorable(key),
                toStorable(v),
            ])
        ) as T;
    }
    return value;
}

export const isStorable = (value: unknown): boolean =>
    JSON.stringify(toStorable(value)) === JSON.stringify(value);
