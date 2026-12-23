/// <reference path="./snowball-stemmers.d.ts" />
import { newStemmer } from 'snowball-stemmers';

/**
 * Reduces a word to the form that it shares with the other words of its family, so that
 * "justified" finds "justification". The result isn't always a word.
 *
 * The index generator and the Worker both use this, so a change here requires FORMAT_VERSION
 * (see format.ts) to be incremented.
 */
export type Stemmer = (word: string) => string;

/**
 * The Snowball algorithms of the languages that have commentaries, by ISO 639-3 code.
 */
const ALGORITHMS: Record<string, string> = {
    eng: 'english',
    deu: 'german',
    nld: 'dutch',
};

/**
 * Gets the stemmer for the given language, or null if its words can only be matched exactly.
 */
export function getStemmer(language: string | undefined): Stemmer | null {
    if (!language || !Object.hasOwn(ALGORITHMS, language)) {
        return null;
    }
    const stemmer = newStemmer(ALGORITHMS[language]);
    return (word) => {
        // The tokenizer already removed accents. This leaves numbers and Greek or Hebrew words.
        if (!/^[a-z]+$/.test(word)) {
            return word;
        }
        return stemmer.stem(language === 'eng' ? modernize(word) : word);
    };
}

/**
 * Words that end in "eth" without being verbs, and that would be confused with other words.
 */
const NOT_VERBS = new Set([
    'bosheth',
    'cheth',
    'daleth',
    'emeth',
    'hareth',
    'nazareth',
    'peleth',
    'remeth',
    'sheth',
    'teeth',
    'topheth',
]);

/**
 * Replaces the endings of English words that Snowball doesn't connect to the rest of their family.
 */
function modernize(word: string): string {
    // Snowball reduces "justification" to "justif", but "justify" to "justifi".
    const noun = /^(.+if)ications?$/.exec(word);
    if (noun) {
        return `${noun[1]}y`;
    }

    // Many commentaries quote the King James Version: "believeth", "sitteth", "goeth", "seeth".
    if (
        /^.{2,}eth$/.test(word) &&
        !/tieth$/.test(word) &&
        !NOT_VERBS.has(word)
    ) {
        if (word.endsWith('eeth')) {
            return word.slice(0, -2);
        }
        return word.endsWith('oeth')
            ? word.slice(0, -3)
            : `${word.slice(0, -3)}ed`;
    }
    return word;
}
