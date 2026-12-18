import type { DatasetLexiconSense } from './common-types.js';

// Bump the recipe version whenever voice settings or encoding change.
export const generatedVersion = 'v2';

export interface RecordingIndexes {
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
) {
    const spelling = lemma.normalize('NFC');
    const imported = language === 'aramaic' ? undefined : indexes[language][id];
    if (imported?.[0]?.normalize('NFC') === spelling) {
        return { imported: true, path: `v1/${imported[1]}.mp3` };
    }
    const supplement = indexes.supplement[id];
    if (
        supplement?.[0] === language &&
        supplement[1]?.normalize('NFC') === spelling
    ) {
        return { imported: false, path: `v1/${supplement[3] ?? id}.mp3` };
    }
    const generated = indexes.generated?.[id];
    if (
        generated?.[0] === language &&
        generated[1]?.normalize('NFC') === spelling
    ) {
        return {
            imported: false,
            path: `${generatedVersion}/${generated[2]}.mp3`,
        };
    }
    return undefined;
}
