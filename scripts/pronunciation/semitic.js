// Israeli reading of STEP's pointed Hebrew and Biblical Aramaic dictionary forms.
const consonants = {
    א: '',
    ב: 'v',
    ג: 'g',
    ד: 'd',
    ה: 'h',
    ו: 'v',
    ז: 'z',
    ח: 'x',
    ט: 't',
    י: 'j',
    כ: 'x',
    ך: 'x',
    ל: 'l',
    מ: 'm',
    ם: 'm',
    נ: 'n',
    ן: 'n',
    ס: 's',
    ע: '',
    פ: 'f',
    ף: 'f',
    צ: 'ts',
    ץ: 'ts',
    ק: 'k',
    ר: 'r',
    ת: 't',
};
const stops = { ב: 'b', כ: 'k', ך: 'k', פ: 'p', ף: 'p' };
const vowels = {
    '\u05b1': 'e',
    '\u05b2': 'a',
    '\u05b3': 'o',
    '\u05b4': 'i',
    '\u05b5': 'e',
    '\u05b6': 'e',
    '\u05b7': 'a',
    '\u05b8': 'a',
    '\u05b9': 'o',
    '\u05ba': 'o',
    '\u05bb': 'u',
    '\u05c7': 'o',
};

function stepSounds(transliteration, spelling, language) {
    const sounds = transliteration
        .replaceAll('ph', 'f')
        .replaceAll('sh', 'S')
        .replace(/[ck]h/g, 'x')
        .replaceAll('q', 'k')
        .replaceAll('y', 'j')
        .replace(/(ts|[bdfghjklmnprstvxzS])\.\1/g, '$1')
        .replaceAll('.', '');
    // STEP also writes -ah for some Aramaic forms ending in aleph.
    if (
        spelling.endsWith('ה') ||
        (language === 'aramaic' && spelling.endsWith('\u05b8א'))
    ) {
        return sounds.replace(/h$/, '');
    }
    return sounds;
}

function wordReading(spelling, expected) {
    const letters = spelling.match(/[א-ת][^א-ת]*/gu);
    let sounds = '';
    let stress;
    let lastVowel;
    for (const [i, cluster] of letters.entries()) {
        const letter = cluster[0];
        const final = i === letters.length - 1;
        const pointed = cluster.includes('\u05bc');
        const marks = cluster.match(/[\u05b0-\u05bb\u05c7]/gu) ?? [];
        if (marks.length > 1) return;
        const [mark] = marks;
        let consonant =
            (pointed ? stops[letter] : undefined) ?? consonants[letter];
        if (letter === 'ש') {
            if (cluster.includes('\u05c1') === cluster.includes('\u05c2'))
                return;
            consonant = cluster.includes('\u05c1') ? 'S' : 's';
        }
        if (consonant === undefined) return;
        let vowel = vowels[mark] ?? '';
        if (letter === 'ו' && (mark === '\u05b9' || (!mark && pointed))) {
            consonant = '';
            vowel = mark ? 'o' : 'u';
        }
        if (letter === 'י' && !mark && !pointed && /[ie]$/.test(sounds))
            consonant = '';
        if (letter === 'ה' && final && !mark && !pointed) consonant = '';
        // A furtive patah precedes its final guttural and never takes stress.
        const furtive =
            final &&
            /[חעה]/u.test(letter) &&
            mark === '\u05b7' &&
            /[eiou]$/.test(sounds);
        if (!furtive) sounds += consonant;
        if (mark === '\u05b0' && expected[sounds.length] === 'e') vowel = 'e';
        if (mark === '\u05b8' && expected[sounds.length] === 'o') vowel = 'o';
        if (vowel && !furtive) lastVowel = sounds.length;
        if (/[\u0591-\u05af]/u.test(cluster)) {
            if (!vowel || furtive) return;
            stress = lastVowel;
        }
        sounds += vowel;
        if (furtive) sounds += consonant;
    }
    if (sounds !== expected || lastVowel === undefined) return;
    // A final segol in a closed syllable can be an unstressed inserted vowel.
    if (
        stress === undefined &&
        /[aeiou].*e[^aeiou]+$/.test(sounds) &&
        /\u05b6[^\u05b0-\u05bb\u05c7]*$/u.test(spelling)
    )
        return;
    if (stress === undefined && /aji[mn]$/.test(sounds)) return;
    const accent = stress ?? lastVowel;
    return sounds.slice(0, accent) + "'" + sounds.slice(accent);
}

export function semiticReading({ id, language, lemma, transliteration }) {
    if (language !== 'hebrew' && language !== 'aramaic')
        return { reason: 'Unsupported language' };
    if (/^H9\d{3}/.test(id)) return { reason: 'Non-lexical marker or affix' };
    if (!lemma || !transliteration || !/^[a-z.]+$/.test(transliteration))
        return { reason: 'Missing or unsupported transliteration' };
    const spelling = lemma.normalize('NFD');
    if ((spelling.match(/[\u0591-\u05af]/gu)?.length ?? 0) > 1)
        return { reason: 'Conflicting stress marks' };
    if (
        !/^[א-ת](?:[א-ת]|[\u0591-\u05bd]|\u05bf|[\u05c1-\u05c2]|\u05c7)*$/u.test(
            spelling
        )
    ) {
        return { reason: 'Compound or unsupported spelling' };
    }
    if (spelling.replace(/[^א-ת]/gu, '') === 'יהוה')
        return { reason: 'Substitute reading' };
    const phonemes = wordReading(
        spelling,
        stepSounds(transliteration, spelling, language)
    );
    if (!phonemes)
        return { reason: 'Pointing, stress or transliteration conflict' };
    return { phonemes, voice: 'he' };
}

// Hinneh marks the stressed syllable. eSpeak marks the stressed vowel here.
export function matchesHebrewIPA(row, ipa) {
    if (row.language !== 'hebrew' || !ipa || ipa.includes("'")) return false;
    const { phonemes } = semiticReading(row);
    if (!phonemes) return false;
    const sounds = ipa
        .replaceAll('ʔ', '')
        .replaceAll('t͡s', 'ts')
        .replaceAll('ʁ', 'r')
        .replaceAll('ɡ', 'g')
        .replaceAll('ʃ', 'S')
        .replace(/ˈ([^aeiou]*)([aeiou])/u, "$1'$2");
    // Monosyllables may omit a stress mark in the catalogue.
    if (!sounds.includes("'") && /^[^aeiou]*[aeiou][^aeiou]*$/.test(sounds)) {
        return sounds === phonemes.replace("'", '');
    }
    return sounds === phonemes;
}
