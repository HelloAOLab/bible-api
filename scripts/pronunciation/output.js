import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function previousBaseline() {
    const path = 'temp/pronunciation/corpus/baseline.json';
    return existsSync(path)
        ? JSON.parse(readFileSync(path, 'utf8'))
        : { files: {}, senses: {} };
}

export const output = 'temp/pronunciation/corpus/clips/v1';

export function writeIndex(language, index) {
    const directory = 'temp/pronunciation/corpus/indexes';
    mkdirSync(directory, { recursive: true });
    writeRows(join(directory, language + '.json'), index);
}

export function writeRows(path, index) {
    const rows = Object.entries(index).map(
        ([id, values]) =>
            `  ${JSON.stringify(id)}: [${values.map((value) => JSON.stringify(value)).join(', ')}]`
    );
    writeFileSync(path, `{\n${rows.join(',\n')}\n}\n`);
}

// Keep the previous stem for unchanged readings even when a new sense sorts
// before the original owner. A revision must leave every cached URL intact.
export function writeClip(ids, bytes, baseline, directory = output) {
    const digest = createHash('sha256').update(bytes).digest('hex');
    const previous = ids
        .map((id) => baseline.senses[id])
        .find(
            (path) =>
                /^v1\/[\w-]+\.mp3$/.test(path) &&
                baseline.files[path] === digest
        );
    let stem = previous ? previous.slice(3, -4) : ids[0];
    const path = join(directory, stem + '.mp3');
    const accepted = baseline.files['v1/' + stem + '.mp3'];
    if (
        (accepted && accepted !== digest) ||
        (!accepted && existsSync(path) && !readFileSync(path).equals(bytes))
    ) {
        stem += '-' + digest.slice(0, 20);
    }
    const file = join(directory, stem + '.mp3');
    if (existsSync(file)) {
        if (!readFileSync(file).equals(bytes))
            throw new Error('Existing clip changed: ' + file);
    } else {
        writeFileSync(file, bytes, { flag: 'wx' });
    }
    return stem;
}
