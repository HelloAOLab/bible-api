import { generatedVersion } from '../../packages/helloao-tools/generation/pronunciation.ts';
import { preparationInputs } from './inputs.js';
import { parseArgs } from 'node:util';
import { execFileSync } from 'node:child_process';
import { planRecordings } from './plan.js';
import { writeIndex } from './output.js';

const { senses, existing, conflicts } = preparationInputs();
const { index, reasons, jobs } = planRecordings(senses, existing, conflicts);
const { values, positionals: pilot } = parseArgs({
    allowPositionals: true,
    options: { preview: { type: 'string' } },
});
if (pilot.length && !values.preview)
    throw new Error('Provide --preview <fresh-directory> for sample IDs');
const output = `temp/pronunciation/corpus/clips/${generatedVersion}`;
const batch = pilot.length ? {} : jobs;
for (const id of pilot) {
    if (!index[id])
        throw new Error(id + ': ' + (reasons[id] ?? 'Already recorded'));
    const [, lemma, file, phonemes] = index[id];
    console.log(id, lemma, phonemes, file);
    batch[file] = jobs[file];
}
execFileSync(
    'python3',
    ['scripts/pronunciation/render.py', values.preview ?? output],
    { input: JSON.stringify(batch), stdio: ['pipe', 'inherit', 'inherit'] }
);
if (!values.preview) {
    writeIndex('generated', index);
    console.log(
        Object.keys(index).length,
        'new senses,',
        Object.keys(jobs).length,
        'clips,',
        Object.keys(reasons).length,
        'unresolved'
    );
}
