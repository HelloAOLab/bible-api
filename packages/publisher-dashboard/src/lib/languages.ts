import lines from 'virtual:languages';

export interface Language {
    /** The ISO 639-3 code. */
    code: string;
    /** In English. */
    name: string;
    /** What its speakers call it, if that's different. */
    ownName: string | null;
}

/** Without accents, so that people don't have to type them. */
const simplify = (text: string) =>
    text
        .normalize('NFD')
        .replace(/\p{Diacritic}/gu, '')
        .toLowerCase()
        .trim();

const LANGUAGES = lines
    .split('\n')
    .map((line) => {
        const [code = '', name = '', ownName = null] = line.split('\t');
        return {
            language: { code, name, ownName } satisfies Language,
            names: [name, ownName ?? ''].map(simplify),
        };
    })
    .sort((a, b) => a.language.name.localeCompare(b.language.name, 'en'));

const BY_CODE = new Map(
    LANGUAGES.map(({ language }) => [language.code, language])
);

/** A file can have a code that isn't in the list, such as "zh-Hant". It has no name then. */
export const getLanguage = (code: string): Language =>
    BY_CODE.get(code) ?? { code, name: '', ownName: null };

export const labelOf = ({ code, name }: Language) =>
    name ? `${name} (${code})` : code;

/** How well a language fits. The best is 0, and null doesn't fit. */
function rank(code: string, names: string[], query: string): number | null {
    if (code === query || names.includes(query)) {
        return 0;
    }
    const tests: ((name: string) => boolean)[] = [
        (name) => name.startsWith(query),
        (name) => name.split(/[\s(-]+/).some((word) => word.startsWith(query)),
        (name) => name.includes(query),
    ];
    const index = tests.findIndex((test) => names.some(test));
    return index >= 0 ? index + 1 : code.startsWith(query) ? 4 : null;
}

/** Finds languages by their names or codes. The ones that fit best come first. */
export function findLanguages(text: string, limit: number): Language[] {
    const query = simplify(text);
    return LANGUAGES.flatMap(({ language, names }) => {
        const r = rank(language.code, names, query);
        return r === null ? [] : { language, rank: r };
    })
        .sort((a, b) => a.rank - b.rank)
        .slice(0, limit)
        .map((found) => found.language);
}
