/**
 * Splits text into search tokens. The index generator and the Worker both use this,
 * so a change here requires FORMAT_VERSION (see format.ts) to be incremented.
 *
 * - Words of scripts that put spaces between words are one token each.
 * - Scripts that don't (Chinese, Japanese, Thai, etc.) are split into overlapping pairs of
 *   characters: 耶和华 becomes 耶和, 和华, 华. Punctuation and spaces between the characters are
 *   ignored, so text can be found without typing its punctuation. Korean is handled the same
 *   way, because its particles are attached to the words.
 */
export interface Token {
    term: string;

    /**
     * The position of the token in the text. Consecutive tokens have consecutive positions.
     */
    position: number;

    /**
     * The range of the token in the original text, in UTF-16 code units.
     */
    start: number;
    end: number;

    /**
     * Where the first character of a pair ends. The same as `end` for the other kinds.
     */
    firstEnd: number;

    /**
     * - `word`: a whole word.
     * - `pair`: two adjacent characters of an unspaced script.
     * - `last`: the last character of a run of an unspaced script, on its own.
     */
    kind: 'word' | 'pair' | 'last';
}

/**
 * A letter or number along with the marks and invisible characters that follow it.
 */
const CLUSTER = /[\p{L}\p{N}][\p{M}\u00ad\u200c\u200d\u2060]*/gu;

const UNSPACED =
    /^[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}\u30fc]/u;

/**
 * Marks that readers leave out when they type: Latin, Greek, and Cyrillic accents, Hebrew
 * points and cantillation, and Arabic vowels. Marks of other scripts (like the vowel signs of
 * Devanagari and Thai) change the word, so they are kept.
 */
const OPTIONAL_MARKS =
    /[\u0300-\u036f\u0483-\u0489\u0591-\u05bd\u05bf\u05c1\u05c2\u05c4\u05c5\u05c7\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06dc\u06df-\u06e4\u06e7\u06e8\u06ea-\u06ed\u1ab0-\u1aff\u1dc0-\u1dff\u20d0-\u20ff\ufe20-\ufe2f\u00ad\u200c\u200d\u2060]/g;

/**
 * Letters that are interchangeable in practice.
 */
const LETTER_FOLDS: Record<string, string> = {
    '\u0671': '\u0627', // Alef wasla -> alef
    '\u0649': '\u064a', // Alef maksura -> yeh
    '\u06cc': '\u064a', // Farsi yeh -> yeh
    '\u06a9': '\u0643', // Keheh -> kaf
    '\u0629': '\u0647', // Teh marbuta -> heh
    '\u0640': '', // Tatweel
    '\u03c2': '\u03c3', // Final sigma -> sigma
    '\u00df': 'ss',
};
const FOLDABLE = new RegExp(`[${Object.keys(LETTER_FOLDS).join('')}]`, 'g');

function normalizeCluster(cluster: string): string {
    if (cluster.length === 1 && cluster < '\u0080') {
        return cluster.toLowerCase();
    }
    return cluster
        .normalize('NFKD')
        .toLowerCase()
        .replace(OPTIONAL_MARKS, '')
        .replace(FOLDABLE, (c) => LETTER_FOLDS[c])
        .normalize('NFC');
}

/**
 * Whether the character is of a script that is split into pairs. Korean does use spaces, but is
 * also split into pairs.
 */
function isPaired(character: string): boolean {
    return UNSPACED.test(character) || /^\p{Script=Hangul}/u.test(character);
}

/**
 * Whether the character is of a script that doesn't put spaces between words.
 */
export function isUnspaced(character: string): boolean {
    return UNSPACED.test(character);
}

export function tokenize(text: string): Token[] {
    const tokens: Token[] = [];
    let position = 0;
    let word: Token | null = null;
    let previous: { text: string; start: number; end: number } | null = null;

    const endWord = () => {
        if (word?.term) {
            word.position = position++;
            tokens.push(word);
        }
        word = null;
    };
    const endRun = () => {
        if (previous) {
            tokens.push({
                term: previous.text,
                position: position++,
                start: previous.start,
                end: previous.end,
                firstEnd: previous.end,
                kind: 'last',
            });
        }
        previous = null;
    };

    for (const match of text.matchAll(CLUSTER)) {
        const start = match.index;
        const end = start + match[0].length;
        const normalized = normalizeCluster(match[0]);

        if (isPaired(match[0])) {
            endWord();
            if (previous) {
                tokens.push({
                    term: previous.text + normalized,
                    position: position++,
                    start: previous.start,
                    end,
                    firstEnd: previous.end,
                    kind: 'pair',
                });
            }
            previous = { text: normalized, start, end };
            continue;
        }

        endRun();
        const current = word as Token | null;
        if (current && current.end === start) {
            current.term += normalized;
            current.end = current.firstEnd = end;
        } else {
            endWord();
            word = {
                term: normalized,
                position: 0,
                start,
                end,
                firstEnd: end,
                kind: 'word',
            };
        }
    }
    endWord();
    endRun();
    return tokens;
}
