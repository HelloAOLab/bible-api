import {
    generatedVersion,
    selectRecording,
} from '../../packages/helloao-tools/generation/pronunciation.ts';
import { conflictReason } from './match.js';
import { createHash } from 'node:crypto';
import { koineReading } from './koine.js';
import { semiticReading } from './semitic.js';

export function clipId(language, voice, phonemes) {
    return createHash('sha256')
        .update(JSON.stringify([generatedVersion, language, voice, phonemes]))
        .digest('hex')
        .slice(0, 20);
}

export function planRecordings(senses, existing, conflicts) {
    const index = {},
        reasons = {},
        jobs = {};
    for (const row of senses) {
        const { id, language, lemma } = row;
        if (selectRecording(row, existing)) continue;
        const conflict = conflictReason(row, conflicts);
        if (conflict) {
            reasons[id] = conflict;
            continue;
        }
        const result =
            language === 'greek' ? koineReading(row) : semiticReading(row);
        if (result.reason) {
            reasons[id] = result.reason;
            continue;
        }
        const { voice, phonemes } = result;
        const file = clipId(language, voice, phonemes);
        jobs[file] = [voice, phonemes];
        index[id] = [language, lemma, file, phonemes];
    }
    return { index, reasons, jobs };
}
