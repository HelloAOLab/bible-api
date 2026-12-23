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

interface Language {
    /** The Snowball algorithm. */
    algorithm: string;
    /** Matches the words that the algorithm is for. */
    words: RegExp;
    /** The stems of words that the algorithm confuses with unrelated ones. */
    exceptions?: [words: RegExp, stem: string][];
}

const LATIN = /^\p{Script=Latin}+$/u;

/**
 * The languages that words can be stemmed in, by ISO 639-3 code.
 *
 * Snowball also has algorithms for other languages. The ones for Romanian and Tamil are left out
 * on purpose: this implementation doesn't change Romanian words, and the Tamil one confuses "to
 * you" with "to us".
 */
const LANGUAGES: Record<string, Language> = {
    arb: { algorithm: 'arabic', words: /^\p{Script=Arabic}+$/u },
    ces: { algorithm: 'czech', words: LATIN },
    dan: {
        algorithm: 'danish',
        words: LATIN,
        // "Holy", which would be confused with "whole".
        exceptions: [[/^hellig/, 'hellig']],
    },
    deu: { algorithm: 'german', words: LATIN },
    eng: { algorithm: 'english', words: LATIN },
    fin: { algorithm: 'finnish', words: LATIN },
    fra: { algorithm: 'french', words: LATIN },
    hun: { algorithm: 'hungarian', words: LATIN },
    ita: {
        algorithm: 'italian',
        words: LATIN,
        // "Temple", which would be confused with "time".
        exceptions: [[/^temp(io|ii|li)$/, 'tempio']],
    },
    nld: { algorithm: 'dutch', words: LATIN },
    nob: {
        algorithm: 'norwegian',
        words: LATIN,
        exceptions: [[/^hellig/, 'hellig']],
    },
    por: { algorithm: 'portuguese', words: LATIN },
    rus: { algorithm: 'russian', words: /^\p{Script=Cyrillic}+$/u },
    spa: {
        algorithm: 'spanish',
        words: LATIN,
        // "Fish", which would be confused with "sin".
        exceptions: [[/^(pez|peces)$/, 'pez']],
    },
    swe: {
        algorithm: 'swedish',
        words: LATIN,
        exceptions: [[/^helig/, 'helig']],
    },
    tur: { algorithm: 'turkish', words: LATIN },
};

/**
 * Stems that are shorter than this say too little about the word. For example, the Czech words for
 * "for", "at", and "over" would all have the same stem.
 */
const MIN_STEM_LENGTH = 3;

/**
 * Gets the stemmer for the given language, or null if its words can only be matched exactly.
 *
 * It takes words from the tokenizer, which removes accents. Some algorithms do better with them,
 * but then words that are typed without accents would have different stems.
 */
export function getStemmer(language: string | undefined): Stemmer | null {
    if (!language || !Object.hasOwn(LANGUAGES, language)) {
        return null;
    }
    const { algorithm, words, exceptions = [] } = LANGUAGES[language];
    const stemmer = newStemmer(algorithm);
    return (word) => {
        // Numbers, and words in other scripts.
        if (!words.test(word)) {
            return word;
        }
        if (language === 'eng') {
            return stemmer.stem(modernize(word));
        }
        const exception = exceptions.find(([pattern]) => pattern.test(word));
        if (exception) {
            return exception[1];
        }
        const stem = stemmer.stem(word);
        return stem.length < MIN_STEM_LENGTH ? word : stem;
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
