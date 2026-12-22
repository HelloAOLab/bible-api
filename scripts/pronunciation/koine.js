// Imperial Koine rules and grc phonemes from the Greek Source Bible (CC0).
// See scripts/pronunciation/README.md for the pinned edition.
const vowels = { α: 'a', ε: 'E', η: 'e', ι: 'i', ο: 'o', υ: 'y', ω: 'o' };
const pairs = {
    αι: 'E',
    ει: 'i',
    οι: 'y',
    ου: 'u',
    αυ: 'av',
    ευ: 'Ev',
    ηυ: 'ev',
};
const consonants = {
    β: 'v',
    γ: 'Q',
    δ: 'D',
    ζ: 'z',
    θ: 'T',
    κ: 'k',
    λ: 'l',
    μ: 'm',
    ν: 'n',
    ξ: 'ks',
    π: 'p',
    ρ: 'r',
    σ: 's',
    τ: 't',
    φ: 'f',
    χ: 'x',
    ψ: 'ps',
};
const onsets = new Set(
    'pr pl pn ps tr tl kr kl kn ks kt pt fr fl fT Tr Tl Tn xr xl xT vr vl Qr Ql Qn Dr mn tm sp st sk sf sT sx sm zm zv str spr skl'.split(
        ' '
    )
);
const accent = /[\u0300\u0301\u0342]/u;

function consonantSounds(sounds) {
    return sounds
        .replaceAll('QQ', 'Ng')
        .replace(/Q(?=[kx])/g, 'N')
        .replace(/Q(?=[ieEy])/g, 'j')
        .replace(/([aEeiouy])v(?=[ptkfTxs])/g, '$1f')
        .replace(/s(?=[vQjDzmnlrNg])/g, 'z')
        .replace(/([^aEeiouy])\1+/g, '$1');
}

// eSpeak's stress marker precedes the whole syllable, including its initial consonants.
function withStress(sounds, stressed) {
    const nuclei = [...sounds.matchAll(/[aEeiouy]/g)].map(
        (match) => match.index
    );
    if (!nuclei.length) return { reason: 'No Greek vowel' };
    if (nuclei.length > 1 && stressed === undefined)
        return { reason: 'Unmarked Greek stress' };
    let start = 0;
    if (stressed > 0) {
        const end = nuclei[stressed];
        const cluster = sounds.slice(nuclei[stressed - 1] + 1, end);
        let count = Math.min(3, cluster.length);
        while (count > 1 && !onsets.has(cluster.slice(-count))) count--;
        start = end - count;
    }
    return {
        phonemes: sounds.slice(0, start) + "'" + sounds.slice(start),
        voice: 'grc',
    };
}

export function koineReading({ lemma, language, gloss }) {
    if (language !== 'greek' || !lemma)
        return { reason: 'Missing Greek spelling' };
    const word = lemma.toLowerCase().normalize('NFD').replaceAll('ς', 'σ');
    // Lists of alternatives, affixes, numerals and phrases need separate review.
    if (
        !/^(?:[α-ω][\u0300\u0301\u0308\u0313\u0314\u0342\u0345]*)+$/u.test(
            word
        ) ||
        /^\d+$/.test(gloss)
    )
        return { reason: 'Unsupported Greek headword' };

    const letters = word.split(/(?=[α-ω])/u);
    let sounds = '';
    let syllable = 0;
    let stressed;
    for (let i = 0; i < letters.length; i++) {
        const letter = letters[i];
        const base = letter[0];
        if (consonants[base]) {
            if (letter.length > 1 && !/^ρ[\u0313\u0314]$/u.test(letter)) {
                return { reason: 'Unexpected Greek consonant mark' };
            }
            sounds += consonants[base];
            continue;
        }
        const next = letters[i + 1];
        // A breathing or accent on the first vowel, or diaeresis on the second, separates them.
        const pair =
            next &&
            !/[\u0313\u0314]/u.test(letter) &&
            !accent.test(letter) &&
            !next.includes('\u0308') &&
            pairs[base + next[0]];
        if (pair) i++;
        if (accent.test(letters[i])) {
            if (stressed !== undefined)
                return { reason: 'Ambiguous Greek stress' };
            stressed = syllable;
        }
        sounds += pair || vowels[base];
        syllable++;
    }
    return withStress(consonantSounds(sounds), stressed);
}
