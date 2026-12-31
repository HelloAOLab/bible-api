import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { DatasetLexiconSense } from '@helloao/tools/generation/common-types.js';
import type { SerializedFile } from './files.js';
import {
    audioRoot,
    describeRecording,
    loadPronunciations,
} from './pronunciations.js';
import { defaultProviderForOptions, parseS3Url, S3Uploader } from './s3.js';
import type { UploadApiOptions } from './uploads.js';

// Promote a verified release by changing this pin. Older links stay immutable.
export const pronunciationRelease =
    '28bfb3925bb48d2edf97cb51317ffc00b2c78045eadabd11624d99a9709bde27';

export interface PlaybackManifest {
    lexiconSha256: string;
    inputsSha256: string;
    recordings: Record<
        string,
        [
            path: string,
            imported: boolean,
            transcription?: string | null,
            entry?: string | null,
        ]
    >;
}

export function releaseObject(kind: 'inputs' | 'manifest', value: unknown) {
    const content = Buffer.from(JSON.stringify(value));
    const digest = createHash('sha256').update(content).digest();
    const id = digest.toString('hex');
    const file: SerializedFile = {
        path: audioRoot + kind + '/' + id + '.json',
        content,
        immutable: true,
        sha256: () => digest.toString('base64'),
    };
    return { id, file };
}

export function releaseReader(destination: string, options: UploadApiOptions) {
    const url = parseS3Url(destination);
    if (url) {
        const storage = new S3Uploader(
            url.bucketName,
            url.objectKey,
            defaultProviderForOptions(options),
            options.s3Region
        );
        return (key: string) => storage.read(key);
    }
    if (destination.includes('://') || destination.endsWith('.zip')) {
        throw new Error(
            'Published recordings require an S3 or directory destination'
        );
    }
    return (key: string) => readFile(join(destination, key));
}

export async function readReleaseObject(
    read: (key: string) => Promise<Buffer>,
    kind: 'inputs' | 'manifest',
    id: string
) {
    if (!/^[a-f0-9]{64}$/.test(id))
        throw new Error('Invalid pronunciation release ID');
    const bytes = await read(audioRoot + kind + '/' + id + '.json');
    if (createHash('sha256').update(bytes).digest('hex') !== id) {
        throw new Error('Pronunciation ' + kind + ' checksum mismatch');
    }
    return JSON.parse(bytes.toString('utf8'));
}

export async function publishedRecordings(
    read: (key: string) => Promise<Buffer>,
    id = pronunciationRelease
) {
    const manifest: PlaybackManifest = await readReleaseObject(
        read,
        'manifest',
        id
    );
    return {
        lexiconSha256: manifest.lexiconSha256,
        baselineDigest: id,
        // The manual publisher has already uploaded all dependencies.
        async *assets(): AsyncGenerator<SerializedFile[]> {},
        lookup(sense: DatasetLexiconSense) {
            const clip = manifest.recordings[sense.id];
            return clip ? describeRecording(sense, ...clip) : null;
        },
    };
}

export async function resolvePronunciations(
    destination: string,
    options: UploadApiOptions,
    baseDir = '.'
) {
    if (!options.pronunciations) return undefined;
    if (options.pronunciations === 'published') {
        return publishedRecordings(releaseReader(destination, options));
    }
    return loadPronunciations(resolve(baseDir, options.pronunciations));
}
