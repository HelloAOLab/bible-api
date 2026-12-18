import { matchesHebrewIPA } from './semitic.js';

// Exclude substitute readings (qere), including spoken names that differ from the written word.
export function matchesReading(transliteration, options) {
    if (!transliteration || options?.size !== 1) return false;
    const [ipa] = options.keys();
    const reading = ipa
        .replace(/[ʔˈ]/gu, '')
        .replaceAll('\u0361', '')
        .replaceAll('ʁ', 'r')
        .replaceAll('j', 'y')
        .replaceAll('ɡ', 'g')
        .replaceAll('ʃ', 'sh');
    const expected = transliteration
        .replaceAll('.', '')
        .replace(/([bcdfghjklmnpqrstvwxyz])\1/g, '$1')
        .replaceAll('kh', 'x')
        .replaceAll('ch', 'x')
        .replaceAll('q', 'k')
        .replace(/([aeiou])h$/, '$1');
    return expected === reading;
}

// Pealim marks the final vowel in hayá (https://www.pealim.com/dict/454-lihyot/).
// Both Hinneh candidates were auditioned. Recheck if the recording changes.
const reviewed = {
    H1961: {
        lemma: 'הָיָה',
        ipa: 'haˈja',
        hash: '0c4758df2172154b78b5dcd09cfe06e83ca473adee4e6e805a960f9c216c672f',
    },
};

// Keep every vowel and consonant. Only cantillation and meteg vary by verse.
export const hebrewSpelling = (word) =>
    word.normalize('NFD').replace(/[\u0591-\u05af\u05bd]/gu, '');

// Called only after matching the existing recordings. Never synthesize a stale review.
export function conflictReason({ id, language, lemma }, conflicts) {
    if (reviewed[id]) return 'Reviewed spelling or recording changed';
    const conflict = conflicts[id];
    if (conflict) {
        const [original, reason] = conflict;
        return language === 'hebrew' && original === lemma
            ? reason
            : 'Review changed spelling';
    }
    if (
        language === 'hebrew' &&
        lemma &&
        conflicts[`spelling:${hebrewSpelling(lemma)}`]
    ) {
        return 'Conflicting readings';
    }
}

export function selectHebrew(row, options) {
    if (row.language !== 'hebrew') return {};
    const choice = reviewed[row.id];
    if (choice) {
        if (
            row.lemma === choice.lemma &&
            options?.get(choice.ipa) === choice.hash &&
            matchesReading(
                row.transliteration,
                new Map([[choice.ipa, choice.hash]])
            )
        )
            return { hash: choice.hash };
        return { reason: 'Reviewed spelling or recording changed' };
    }
    if (!options?.size) return {};
    if (options.size > 1) return { reason: 'Conflicting readings' };
    if (!matchesReading(row.transliteration, options)) {
        const [[ipa, hash]] = options;
        if (matchesHebrewIPA(row, ipa)) return { hash, extended: true };
        return { reason: 'Transcription differs from lexicon' };
    }
    return { hash: options.values().next().value };
}
