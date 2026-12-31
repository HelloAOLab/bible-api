import type { ResourceKind } from '../db/schema.js';
import { LIMITS } from '../limits.js';
import { parseTextPath } from './text-paths.js';

// Audio is part of a version, like the text. Its paths say what it is, so there is nothing else to keep track of:
//
//   audio/{reader}/{book}/{chapter}.mp3                 a chapter
//   audio/{reader}/{book}/{chapter}.audioTimings.json   when its verses start
//   audio/{any name}.json                               the timings of many chapters
//
// The audio of an author's texts is next to the parts instead (see text-paths.ts).

export const AUDIO_FOLDER = 'audio/';

/** The same as the ones that the API has already, such as "wordproject_cantonese". They are in the names of files. */
export const READER_PATTERN = /^[a-z0-9]+(?:[_-][a-z0-9]+)*$/;
export const MAX_READER_LENGTH = 64;

export const isReader = (reader: string) =>
    reader.length <= MAX_READER_LENGTH && READER_PATTERN.test(reader);

export interface ChapterAudio {
    reader: string;
    bookId: string;
    chapter: number;
}

/** Whether it's a recording, which can be much larger than other files. */
export const isRecording = (path: string) => /\.mp3$/i.test(path);

/** Whether the file belongs to the audio instead of the text. */
export const isAudioPath = (path: string) =>
    isRecording(path) ||
    (path.startsWith(AUDIO_FOLDER) && /\.json$/i.test(path)) ||
    /\.timings\.json$/i.test(path);

export const recordingPath = ({ reader, bookId, chapter }: ChapterAudio) =>
    `${AUDIO_FOLDER}${reader}/${bookId}/${chapter}.mp3`;
export const timingsPath = ({ reader, bookId, chapter }: ChapterAudio) =>
    `${AUDIO_FOLDER}${reader}/${bookId}/${chapter}.audioTimings.json`;

/** Finds out which chapter a file is for. Returns null if its path doesn't say so. */
export function parseAudioPath(
    path: string
): (ChapterAudio & { type: 'recording' | 'timings' }) | null {
    const [, reader = '', bookId = '', chapter = '', extension = ''] =
        /^audio\/([^/]+)\/([A-Z0-9]{3})\/([1-9]\d{0,2})\.(mp3|audioTimings\.json)$/.exec(
            path
        ) ?? [];
    return isReader(reader)
        ? {
              type: extension === 'mp3' ? 'recording' : 'timings',
              reader,
              bookId,
              chapter: Number(chapter),
          }
        : null;
}

/** What a recording or its timings belong to, for any kind of resource. */
export interface AudioPlace {
    type: 'recording' | 'timings';
    reader: string;
    /** The book or the text. */
    bookId: string;
    /** The chapter or the part. */
    chapter: number;
}

/** Finds out what a file with audio is for. The kinds of resources have different paths. */
export function parseAudioPlace(
    kind: ResourceKind,
    path: string
): AudioPlace | null {
    if (kind !== 'author') {
        return parseAudioPath(path);
    }
    const file = parseTextPath(path);
    return file?.type === 'recording' || file?.type === 'timings'
        ? {
              type: file.type,
              reader: file.audio,
              bookId: file.textId,
              chapter: file.part,
          }
        : null;
}

/** How the files with audio have to be called. */
export const audioPathsOf = (kind: ResourceKind) =>
    kind === 'author'
        ? '"{text}/{part}.{audio}.mp3" and "{text}/{part}.{audio}.timings.json"'
        : '"audio/{reader}/{book}/{chapter}.mp3" and "audio/{reader}/{book}/{chapter}.audioTimings.json"';

/** The limit on the size of a file, except for recordings. The files of SWORD modules have whole testaments. */
export const textLimitOf = (path: string) =>
    /(^|\/)modules\//i.test(path) ? 'module_file_size' : 'file_size';

/** The limit on the size of the file. */
export const sizeLimitOf = (path: string) =>
    isRecording(path) ? 'audio_file_size' : textLimitOf(path);

type RevisionLimit = Extract<
    keyof typeof LIMITS,
    | 'file_count'
    | 'file_size'
    | 'module_file_size'
    | 'revision_size'
    | `audio_${string}`
>;

/** Finds the limit that the files of a revision exceed together. */
export function findExceededLimit(
    files: Iterable<{ path: string; size: number }>
): RevisionLimit | null {
    const totals = { count: 0, size: 0, audioCount: 0, audioSize: 0 };
    for (const { path, size } of files) {
        if (size > LIMITS[sizeLimitOf(path)]) {
            return sizeLimitOf(path);
        }
        if (isAudioPath(path)) {
            totals.audioCount += 1;
            totals.audioSize += size;
        } else {
            totals.count += 1;
            totals.size += size;
        }
    }
    return totals.count > LIMITS.file_count
        ? 'file_count'
        : totals.size > LIMITS.revision_size
          ? 'revision_size'
          : totals.audioCount > LIMITS.audio_file_count
            ? 'audio_file_count'
            : totals.audioSize > LIMITS.audio_size
              ? 'audio_size'
              : null;
}
