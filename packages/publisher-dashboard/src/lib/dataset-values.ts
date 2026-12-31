type JsonObject = Record<string, unknown>;

const isObject = (value: unknown): value is JsonObject =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

/** Lists of short things are in one line. */
const isShort = (text: string) => text.length < 60 && !text.includes('\n');

/** Shows a value of a dataset as people would write it, such as "GEN 1:1–3" for a reference. */
export function describeValue(value: unknown): string {
    if (Array.isArray(value)) {
        const texts = value.map(describeValue);
        return texts.join(texts.every(isShort) ? ', ' : '\n');
    }
    if (!isObject(value)) {
        return typeof value === 'string' ? value : JSON.stringify(value);
    }
    const { book, chapter, verse, endVerse, score, ...rest } = value;
    if (typeof book === 'string' && Object.keys(rest).length === 0) {
        const place = [chapter, verse]
            .filter((n) => n !== undefined)
            .map(String)
            .join(':');
        const end = endVerse === undefined ? '' : `–${describeValue(endVerse)}`;
        const points = score === undefined ? '' : ` (${describeValue(score)})`;
        return `${book} ${place}${end}${points}`;
    }
    // A link to another entity.
    if (typeof value.id === 'string' && typeof value.type === 'string') {
        return typeof value.name === 'string' ? value.name : value.id;
    }
    return Object.entries(value)
        .filter(([name, v]) => v !== null && !/ApiLink$/i.test(name))
        .map(([name, v]) => `${name}: ${describeValue(v)}`)
        .join('; ');
}
