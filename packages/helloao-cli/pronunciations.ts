import { lexiconFingerprint } from './lexicon-fingerprint.js';
import { STEPBIBLE_LEXICON_DATASET } from '@helloao/tools/generation/interlinear.js';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type {
    DatasetLexiconPronunciation,
    DatasetLexiconSense,
} from '@helloao/tools/generation/common-types.js';
import type { DatasetOutput } from '@helloao/tools/generation/dataset.js';
import {
    RecordingIndexes,
    selectRecording,
} from '@helloao/tools/generation/pronunciation.js';
import type { SerializedFile } from './files.js';

export interface Baseline {
    lexiconSha256: string;
    files: Record<string, string>;
    senses: Record<string, string>;
}

export const audioRoot = '/api/audio/lexicon/';
const traditions = {
    hebrew: 'israeliHebrew',
    aramaic: 'biblicalAramaic',
    greek: 'imperialKoine',
} as const;

export function describeRecording(
    sense: DatasetLexiconSense,
    path: string,
    imported: boolean
): DatasetLexiconPronunciation {
    const common = {
        audioLink: audioRoot + path,
        tradition: traditions[sense.language],
    };
    if (!imported) return { ...common, source: 'eSpeak NG' };
    return sense.language === 'greek'
        ? {
              ...common,
              source: 'Greek Source Bible (CC0)',
              attributionUrl: 'https://openlxx.org/listen/',
              licenseUrl: 'https://creativecommons.org/publicdomain/zero/1.0/',
          }
        : {
              ...common,
              source: 'Hinneh / Love Jesus Software',
              attributionUrl: 'https://hinneh.us/',
              licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
          };
}

export async function* recordingAssets(clips: string, baseline: Baseline) {
    const paths = [...new Set(Object.values(baseline.senses))];
    if (!paths.length || paths.length !== Object.keys(baseline.files).length) {
        throw new Error('Incomplete pronunciation baseline');
    }
    for (const path of paths) {
        if (
            !/^v\d+\/[\w-]+\.mp3$/.test(path) ||
            !/^[a-f0-9]{64}$/.test(baseline.files[path])
        ) {
            throw new Error('Invalid pronunciation asset: ' + path);
        }
    }

    async function asset(path: string): Promise<SerializedFile> {
        const content = await readFile(join(clips, path));
        const digest = createHash('sha256').update(content).digest();
        if (digest.toString('hex') !== baseline.files[path]) {
            throw new Error('Pronunciation checksum mismatch: ' + path);
        }
        return {
            path: audioRoot + path,
            content,
            immutable: true,
            sha256: () => digest.toString('base64'),
        };
    }

    // Bound memory and file handles even for destinations without batching.
    for (let i = 0; i < paths.length; i += 64) {
        yield await Promise.all(paths.slice(i, i + 64).map(asset));
    }
}

export async function loadPronunciations(directory: string) {
    async function json(path: string) {
        return JSON.parse(
            await readFile(join(directory, path + '.json'), 'utf8')
        );
    }
    const baseline: Baseline = await json('baseline');
    const indexes: RecordingIndexes = {
        hebrew: await json('indexes/hebrew'),
        greek: await json('indexes/greek'),
        supplement: await json('indexes/supplement'),
        generated: await json('indexes/generated'),
    };
    function lookup(
        sense: DatasetLexiconSense
    ): DatasetLexiconPronunciation | null {
        const recording = selectRecording(sense, indexes);
        const path = recording?.path;
        if (path !== baseline.senses[sense.id]) {
            throw new Error('Unverified pronunciation for ' + sense.id);
        }
        if (!recording) return null;
        return describeRecording(sense, recording.path, recording.imported);
    }

    const baselineDigest = createHash('sha256')
        .update(JSON.stringify({ baseline, indexes }))
        .digest('hex');
    return {
        assets: () => recordingAssets(join(directory, 'clips'), baseline),
        lookup,
        lexiconSha256: baseline.lexiconSha256,
        baselineDigest,
    };
}

export async function* withPronunciations(
    datasets: AsyncIterable<DatasetOutput>,
    recordings?: Awaited<ReturnType<typeof loadPronunciations>>
) {
    let found = false;
    for await (const batch of datasets) {
        for (const dataset of batch.datasets ?? []) {
            if (dataset.id !== STEPBIBLE_LEXICON_DATASET.id) continue;
            found = true;
            if (
                recordings &&
                lexiconFingerprint(
                    (dataset.lexicon ?? []).flatMap((entry) => entry.senses)
                ) !== recordings.lexiconSha256
            ) {
                throw new Error(
                    'Database lexicon differs from the reviewed pronunciation baseline'
                );
            }
            dataset.lexicon = dataset.lexicon?.map((entry) => ({
                ...entry,
                senses: entry.senses.map((sense) => ({
                    ...sense,
                    pronunciation: recordings?.lookup(sense) ?? null,
                })),
            }));
        }
        yield batch;
    }
    if (recordings && !found)
        throw new Error(`Missing ${STEPBIBLE_LEXICON_DATASET.id} dataset`);
}
