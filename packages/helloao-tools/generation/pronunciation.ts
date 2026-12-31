import type { DatasetLexiconSense } from './common-types.js';

// Bump the recipe version whenever voice settings or encoding change.
export const generatedVersion = 'v2';

export interface RecordingIndexes {
    voices?: {
        thorsten: Record<string, string[]>;
        daniel: Record<string, string>;
        danielAramaic: Record<string, string[]>;
        aramaicReview: Record<string, [string, string | null, string]>;
        danielGreek: Record<string, string[]>;
    };
    /** Imported rows contain the NFC lemma and shared clip ID. */
    hebrew: Record<string, string[]>;
    greek: Record<string, string[]>;
    /** Reviewed rows contain language, lemma, phonemes and an optional clip ID. */
    supplement: Record<string, string[]>;
    /** Synthesized rows contain language, lemma, clip ID and phonemes. */
    generated?: Record<string, string[]>;
}

/** Use the same precedence and stale-record checks for generation and export. */
export function selectRecording(
    {
        id,
        language,
        lemma,
    }: Pick<DatasetLexiconSense, 'id' | 'language' | 'lemma'>,
    indexes: RecordingIndexes
):
    | {
          imported: boolean;
          path: string;
          transcription?: string;
          entry?: string;
      }
    | undefined {
    const spelling = lemma.normalize('NFC');
    const voices = indexes.voices;
    if (voices && language === 'aramaic') {
        const candidate = voices.danielAramaic[id];
        const supplement = indexes.supplement[id];
        const generated = indexes.generated?.[id];
        const review = voices.aramaicReview[id];
        const reading =
            supplement?.[0] === language &&
            supplement[1].normalize('NFC') === spelling
                ? supplement[2]
                : generated?.[0] === language &&
                    generated[1].normalize('NFC') === spelling
                  ? generated[3]
                  : review?.[0].normalize('NFC') === spelling
                    ? review[1]
                    : null;
        if (
            reading &&
            candidate?.[0].normalize('NFC') === spelling &&
            candidate[1] === reading
        ) {
            return { imported: false, path: 'v4/' + candidate[2] + '.mp3' };
        }
    }
    if (voices && language === 'greek') {
        for (const [version, row] of [
            ['v3', voices.thorsten[id]],
            ['v5', voices.danielGreek[id]],
        ] as const) {
            if (row?.[0].normalize('NFC') === spelling) {
                return {
                    imported: false,
                    path: version + '/' + row[1] + '.mp3',
                    transcription: row[2],
                    entry: row[4],
                };
            }
        }
    }
    // The dictionary marks initial stress for these two Hinneh exceptions.
    if (voices && language === 'hebrew') {
        const corrected =
            id === 'H6354' && spelling === 'פַּ֫חַת'.normalize('NFC')
                ? "p'axat"
                : id === 'H8629' && spelling === 'תֵּ֫קַע'.normalize('NFC')
                  ? "t'eka"
                  : undefined;
        if (corrected) return danielReading(corrected, voices.daniel);
    }
    const imported = language === 'aramaic' ? undefined : indexes[language][id];
    if (imported?.[0]?.normalize('NFC') === spelling) {
        return { imported: true, path: `v1/${imported[1]}.mp3` };
    }
    const supplement = indexes.supplement[id];
    if (
        supplement?.[0] === language &&
        supplement[1]?.normalize('NFC') === spelling
    ) {
        if (voices && language === 'hebrew')
            return danielReading(supplement[2], voices.daniel);
        return { imported: false, path: `v1/${supplement[3] ?? id}.mp3` };
    }
    const generated = indexes.generated?.[id];
    if (
        generated?.[0] === language &&
        generated[1]?.normalize('NFC') === spelling
    ) {
        if (voices && language === 'hebrew')
            return danielReading(generated[3], voices.daniel);
        return {
            imported: false,
            path: `${generatedVersion}/${generated[2]}.mp3`,
        };
    }
    return undefined;
}

function danielReading(phonemes: string, readings: Record<string, string>) {
    const stem = readings[phonemes];
    if (!stem)
        throw new Error('Missing Hebrew voice recording for ' + phonemes);
    return { imported: false, path: 'v4/' + stem + '.mp3' };
}
