import { mkdirSync } from 'node:fs';
import { basename, join } from 'node:path';
import { download } from './cache.js';
import { hebrewSpelling, selectHebrew } from './match.js';
import { lexicon } from './inputs.js';
import {
    previousBaseline,
    output,
    writeIndex,
    writeRows,
    writeClip,
} from './output.js';

const root =
    'https://raw.githubusercontent.com/loveJesus/visual-biblical-language-reader-chirho/f71e10c1ae69f493b61a518e783de2d00ebb0a38/data-chirho/media-library-chirho';
const manifestHash =
    'd20b749b706f7f98542c475c3d12b771bde01bcc9b320a3ef6f73794f837268e';
const cache = 'temp/pronunciation/hinneh';
mkdirSync(cache, { recursive: true });
mkdirSync(output, { recursive: true });

const manifest = JSON.parse(
    await download(
        root + '/manifest-chirho.json',
        join(cache, 'manifest-chirho.json'),
        manifestHash
    )
);

const clips = new Map();
for (const {
    path_chirho: path,
    sha256_chirho: hash,
} of manifest.shards_chirho) {
    if (!path.startsWith('word-audio-chirho/')) continue;
    const shard = JSON.parse(
        await download(root + '/' + path, join(cache, basename(path)), hash)
    );
    for (const item of shard.records_chirho) {
        if (
            item.language_chirho !== 'he' ||
            item.pronunciation_chirho !== 'israeli_hebrew' ||
            item.recording_license_chirho !== 'CC-BY-4.0' ||
            !item.ipa_chirho
        )
            continue;
        for (const alias of item.aliases_chirho) {
            const spelling = hebrewSpelling(alias.text_chirho);
            if (!clips.has(spelling)) clips.set(spelling, new Map());
            clips.get(spelling).set(item.ipa_chirho, item.asset_sha256_chirho);
        }
    }
}
const baseline = previousBaseline();
const senses = lexicon('h');
const index = {};
const files = new Map();
const conflicts = {};
const extendedMatches = [];
for (const row of senses) {
    const { id, language, lemma } = row;
    if (language !== 'hebrew' || !lemma || !/^H\d+[A-Za-z]*$/.test(id))
        continue;
    const { hash, reason, extended } = selectHebrew(
        row,
        clips.get(hebrewSpelling(lemma))
    );
    if (reason) conflicts[id] = [lemma, reason];
    if (!hash) continue;
    if (extended) {
        extendedMatches.push({ id, lemma, hash });
        continue;
    }
    if (!files.has(hash)) files.set(hash, []);
    files.get(hash).push(id);
    index[id] = [lemma];
}
// Preserve published filenames when an earlier sense gains a match.
for (const { id, lemma, hash } of extendedMatches) {
    if (!files.has(hash)) files.set(hash, []);
    files.get(hash).push(id);
    index[id] = [lemma];
}
console.log(
    'Hebrew',
    Object.keys(index).length,
    'senses',
    files.size,
    'clips',
    Object.keys(conflicts).length,
    'unresolved'
);
const pending = files.entries();
async function worker() {
    for (const [hash, ids] of pending) {
        const bytes = await download(
            'https://hinneh.us/audio-chirho/sha256-chirho/' +
                hash +
                '-chirho.mp3',
            join(cache, hash + '.mp3'),
            hash
        );
        const stem = writeClip(ids, bytes, baseline);
        for (const id of ids) index[id].push(stem);
    }
}
await Promise.all(Array.from({ length: 6 }, worker));
writeIndex('hebrew', index);
// Include disputed spellings even if no current sense uses them.
for (const spelling of [...clips.keys()].sort()) {
    const options = clips.get(spelling);
    if (options.size > 1)
        conflicts[`spelling:${spelling}`] = [...options.keys()].sort();
}
writeRows('temp/pronunciation/corpus/conflicts.json', conflicts);
