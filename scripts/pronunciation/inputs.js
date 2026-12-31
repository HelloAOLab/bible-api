import { verifyLexicon } from '../../packages/helloao-cli/stepbible.ts';
import { readFileSync } from 'node:fs';
import { parseLexicon } from '../../packages/helloao-tools/generation/interlinear.ts';

export function readJson(file) {
    return JSON.parse(readFileSync(file, 'utf8'));
}

export function lexicon(book) {
    const file = `stepbible/tbes${book}.txt`;
    const bytes = readFileSync('temp/pronunciation/' + file);
    verifyLexicon(file, bytes);
    return parseLexicon(bytes.toString('utf8'));
}

export function preparationInputs(
    indexDirectory = 'temp/pronunciation/corpus/indexes',
    conflictFile = 'temp/pronunciation/corpus/conflicts.json'
) {
    return {
        senses: [...lexicon('h'), ...lexicon('g')],
        existing: Object.fromEntries(
            ['hebrew', 'greek', 'supplement'].map((name) => [
                name,
                readJson(`${indexDirectory}/${name}.json`),
            ])
        ),
        conflicts: readJson(conflictFile),
    };
}
