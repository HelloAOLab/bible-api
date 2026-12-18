import { createHash } from 'node:crypto';
import type { DatasetLexiconSense } from '@helloao/tools/generation/common-types.js';

/** Include unrecorded senses and all inputs to pronunciation selection and synthesis.
 * Ordering differs between the raw STEPBible files and grouped database entries.
 */
export function lexiconFingerprint(senses: DatasetLexiconSense[]): string {
    const rows = senses.map(({ id, language, lemma, transliteration, gloss }) =>
        JSON.stringify([
            id,
            language,
            lemma.normalize('NFC'),
            transliteration,
            gloss,
        ])
    );
    return createHash('sha256').update(rows.sort().join('\n')).digest('hex');
}
