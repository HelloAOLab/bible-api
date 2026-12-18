import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { lexicon } from './inputs.js';
import { previousBaseline, output, writeIndex, writeClip } from './output.js';

// OpenLXX 64aaf8bba299d3c7c45cbbd4cc62e7d325cae5b1. See scripts/pronunciation/README.md.
const expectedDigest =
    '77cc0599643f5215a214dd8e375c742c090c82b65e3822f2d88882944f01be16';
const source = process.argv[2];
if (!source) throw new Error("Pass the path to OpenLXX's data/audio directory");

const manifest = readFileSync(join(source, 'words.tsv'));
const digest = createHash('sha256').update(manifest);
const clips = new Map();
for (const row of manifest.toString().trimEnd().split('\n').slice(1)) {
    const [file, spelling] = row.split('\t');
    if (!/^[a-z0-9-]+\.mp3$/.test(file) || !spelling)
        throw new Error(`Invalid row: ${row}`);
    const key = spelling.normalize('NFC');
    if (clips.has(key)) throw new Error(`Ambiguous spelling: ${key}`);
    const path = join(source, 'word', file);
    digest.update(readFileSync(path));
    clips.set(key, path);
}
if (digest.digest('hex') !== expectedDigest)
    throw new Error('OpenLXX manifest or audio changed');

const baseline = previousBaseline();
const senses = lexicon('g');
const index = {};
const assets = new Map();
const seen = new Set();
for (const { id, lemma, language } of senses) {
    if (
        language !== 'greek' ||
        !/^G\d+[A-Za-z]*$/.test(id) ||
        typeof lemma !== 'string' ||
        seen.has(id)
    ) {
        throw new Error(`Invalid Greek sense: ${id}`);
    }
    seen.add(id);
    if (!lemma) continue;
    // OpenLXX uses medial sigma in its keys. Keep breathing marks and accents.
    const key = lemma.toLowerCase().normalize('NFC').replaceAll('ς', 'σ');
    const clip = clips.get(key);
    if (!clip) continue;
    if (!assets.has(clip)) assets.set(clip, []);
    assets.get(clip).push(id);
    index[id] = [lemma];
}

mkdirSync(output, { recursive: true });
for (const [clip, ids] of assets) {
    const stem = writeClip(ids, readFileSync(clip), baseline);
    for (const id of ids) index[id].push(stem);
}
writeIndex('greek', index);
const matched = Object.keys(index).length;
console.log(
    `Greek: ${matched}/${senses.length} senses, ${senses.length - matched} missing, ${assets.size} clips`
);
