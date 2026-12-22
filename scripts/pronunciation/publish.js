import { voiceArchive } from './voices.js';
import { parseArgs } from 'node:util';
import { join } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { INTERLINEAR_SOURCES } from '../../packages/helloao-cli/actions.ts';
import { lexiconDigests } from '../../packages/helloao-cli/stepbible.ts';
import { download } from './cache.js';
import { lexicon } from './inputs.js';
import { writeIndex, output } from './output.js';
import { assessRecordings } from './verify.js';
import { recordingAssets } from '../../packages/helloao-cli/pronunciations.ts';
import {
    pronunciationRelease,
    releaseObject,
} from '../../packages/helloao-cli/pronunciation-release.ts';
import { uploadFiles } from '../../packages/helloao-cli/uploads.ts';

const { values } = parseArgs({
    options: {
        destination: { type: 'string', default: 's3://ao-bible-api' },
        voices: { type: 'string' },
        profile: { type: 'string' },
        'dry-run': { type: 'boolean' },
    },
});

const cache = 'temp/pronunciation';
mkdirSync(join(cache, 'stepbible'), { recursive: true });
const voiceFile = await voiceArchive(cache, values.voices);
mkdirSync(join(cache, 'corpus'), { recursive: true });
execFileSync('tar', ['-xf', voiceFile, '-C', join(cache, 'corpus')]);
for (const { file, url } of INTERLINEAR_SOURCES) {
    if (Object.hasOwn(lexiconDigests, file))
        await download(url, join(cache, file), lexiconDigests[file]);
}
const revision = '64aaf8bba299d3c7c45cbbd4cc62e7d325cae5b1';
const archive = join(cache, 'source.tar.gz');
await download(
    `https://codeload.github.com/openlxx/openlxx.org/tar.gz/${revision}`,
    archive,
    'd688d5701bff188efa00c4c7d83f94538bad798a5407231c44444981ed97673c',
    180000
);
execFileSync('tar', [
    '-xzf',
    archive,
    '-C',
    cache,
    '--strip-components',
    '2',
    `openlxx.org-${revision}/data/audio`,
]);
function run(script, ...args) {
    execFileSync(
        process.execPath,
        ['--import', 'tsx', `scripts/pronunciation/${script}.mjs`, ...args],
        { stdio: 'inherit' }
    );
}
run('hebrew');
run('greek', join(cache, 'audio'));

// Reviewed Hebrew-voice exceptions. Render in stable order before planning the remaining senses.
const readings = {
    H0002: "'av",
    H0004: "'ev",
    H0007: "av'ad",
    H0069: "'even",
    H0606: "en'aS",
    H0778: "ar'ak",
    H1005: "b'ajit",
    H1123: "b'en",
    H1247: "b'ar",
    H1400: "gev'ar",
    H2166: "zem'an",
    H2298: "x'ad",
    H2493: "x'elem",
    H2530B: "xamu'da",
    H3118: "j'om",
    H4406: "mil'a",
    H4430: "m'elex",
    H4756: "mar'e",
    H5135: "n'ur",
    H5732: "id'an",
    H7308: "r'uax",
    H8001: "Sel'am",
    H8036: "S'um",
    H8065: "Sam'ajin",
};
const senses = new Map(lexicon('h').map((sense) => [sense.id, sense]));
const supplement = {};
const jobs = {};
for (const [id, phonemes] of Object.entries(readings)) {
    const { language, lemma } = senses.get(id);
    const stem = id + '-he';
    supplement[id] = [language, lemma, phonemes, stem];
    jobs[stem] = ['he', phonemes];
}
execFileSync('python3', ['scripts/pronunciation/render.py', output], {
    input: JSON.stringify(jobs),
});
writeIndex('supplement', supplement);
run('generate');

const clips = join(cache, 'corpus/clips');
const { current, report, recordings, indexes, conflicts } = assessRecordings();
writeFileSync(join(cache, 'report.json'), JSON.stringify(report, null, 2));
if (!report.ok) {
    throw new Error(
        'Unverified recordings. Inspect temp/pronunciation/report.json.'
    );
}

const inputs = releaseObject('inputs', {
    baseline: current,
    indexes,
    conflicts,
    missing: report.missing,
});
const manifest = releaseObject('manifest', {
    lexiconSha256: current.lexiconSha256,
    inputsSha256: inputs.id,
    recordings,
});
console.log(report.overall, Object.keys(current.files).length, 'MP3s');
console.log('Release', manifest.id);
if (manifest.id !== pronunciationRelease) {
    throw new Error(
        'Release differs from the reviewed pin in pronunciation-release.ts. No files published.'
    );
}
writeFileSync(join(cache, 'corpus/baseline.json'), JSON.stringify(current));
if (!values['dry-run']) {
    if (
        values.destination.endsWith('.zip') ||
        values.destination.startsWith('console://')
    ) {
        throw new Error('Publish to an S3 bucket or local staging directory.');
    }
    async function* files() {
        yield* recordingAssets(clips, current);
        yield [inputs.file];
        yield [manifest.file];
    }
    await uploadFiles(values.destination, { profile: values.profile }, files());
    console.log('Published', manifest.file.path);
}
