import { bookOrderMap } from '@helloao/tools/generation/book-order.js';
import type { DatasetTranslationBook } from '@helloao/tools/generation/dataset.js';
import { prepareDatasetForPublishing } from '@helloao/tools/publishing/dataset.js';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Sha256Schema, type Sha256 } from '../ids.js';
import type { SourceRepository } from '../storage/source-repository.js';
import { mapConcurrently } from '../storage/streams.js';
import {
    isReader,
    isRecording,
    parseAudioPath,
    type ChapterAudio,
} from './audio-paths.js';
import { toTranslation } from './content-hash.js';
import type { TranslationMetadata } from './metadata.js';
import {
    Issues,
    MAX_ISSUES,
    MAX_ISSUES_PER_FILE,
    type IssueLists,
    type ReportReader,
} from './report.js';

// The API has the audio in the chapters, so it becomes a part of the parsed books. Everything that is made from them, such
// as the hashes and the differences between versions, has it then.

/** What was uploaded for one chapter and one reader. */
export interface AudioEntry {
    chapter: number;
    reader: string;
    recording?: { sha256: Sha256; size: number };
    timings?: number[];
}
export type AudioIndex = Record<string, AudioEntry[]>;

interface SourceAudio {
    path: string;
    sha256: Sha256;
    size: number;
}

const verses = z.array(z.number().nonnegative()).min(1);
const partial = z.object({
    translationId: z.string().optional(),
    bookId: z.string().optional(),
    chapterNumber: z.number().int().positive().optional(),
    reader: z.string().optional(),
    verses,
});
/**
 * The files of the API that have the timings of a chapter, a list of them (which the CLI imports too),
 * or only the times.
 */
const TimingsSchema = z.union([
    verses.transform((v) => [{ verses: v }]),
    partial.transform((p) => [p]),
    z.array(partial),
]);

const SHAPE =
    'It has to be a file such as the API has, with "verses": the second at which each verse starts, in order. Or a list of them, with "bookId", "chapterNumber" and "reader"';

const nameOf = ({ reader, bookId, chapter }: ChapterAudio) =>
    `${reader}/${bookId}/${chapter}`;

/** Reads the files with audio, and finds out which chapter each one is for. */
export async function indexAudio(
    sources: Pick<SourceRepository, 'readBlob'>,
    files: readonly SourceAudio[]
): Promise<{ index: AudioIndex; issues: IssueLists }> {
    // The files are done in any order, so the problems are put into theirs afterwards.
    const results = await mapConcurrently(files, 6, async (file) => {
        const issues = new Issues(MAX_ISSUES_PER_FILE);
        const entries = isRecording(file.path)
            ? await readRecording(sources, file, issues)
            : await readTimings(sources, file, issues);
        return { path: file.path, entries, issues };
    });
    const all = new Issues(MAX_ISSUES);
    const found = new Map<string, AudioEntry>();
    const index: AudioIndex = {};
    for (const { path, entries, issues } of results) {
        all.add(issues.toJSON(), path);
        for (const [at, content] of entries) {
            const key = nameOf(at);
            let entry = found.get(key);
            if (!entry) {
                entry = { chapter: at.chapter, reader: at.reader };
                found.set(key, entry);
                (index[at.bookId] ??= []).push(entry);
            }
            if (content.timings && entry.timings) {
                all.error({
                    code: 'timings_invalid',
                    message: `The timings of ${at.reader} are also in another file`,
                    path,
                    book: at.bookId,
                    chapter: at.chapter,
                });
            }
            Object.assign(entry, content);
        }
    }
    for (const entries of Object.values(index)) {
        // So that the same audio always has the same hash.
        entries.sort(
            (a, b) => a.chapter - b.chapter || (a.reader < b.reader ? -1 : 1)
        );
    }
    return { index, issues: all.toJSON() };
}

type Found = [ChapterAudio, Pick<AudioEntry, 'recording' | 'timings'>][];

async function readRecording(
    sources: Pick<SourceRepository, 'readBlob'>,
    { path, sha256, size }: SourceAudio,
    issues: Issues
): Promise<Found> {
    const at = parseAudioPath(path);
    if (!at || !bookOrderMap.has(at.bookId)) {
        issues.error({
            code: 'audio_path',
            message:
                'Audio has to be at audio/{reader}/{book}/{chapter}.mp3, such as audio/hays/GEN/1.mp3. The name of the reader can have small letters, digits, - and _',
        });
        return [];
    }
    if (!(await startsAsMp3(sources, { sha256, size }))) {
        issues.error({
            code: 'audio_invalid',
            message: 'The file is not an MP3',
            book: at.bookId,
            chapter: at.chapter,
        });
        return [];
    }
    return [[at, { recording: { sha256, size } }]];
}

export async function startsAsMp3(
    sources: Pick<SourceRepository, 'readBlob'>,
    { sha256, size }: { sha256: Sha256; size: number }
): Promise<boolean> {
    const start = await sources.readBlob(sha256, {
        offset: 0,
        length: Math.min(3, size),
    });
    return isMp3(new Uint8Array(await start.arrayBuffer()));
}

/** Whether it starts with an ID3 tag, or the marker of an MPEG frame of layer 3. */
function isMp3([a = 0, b = 0, c = 0]: Uint8Array): boolean {
    return (
        (a === 0x49 && b === 0x44 && c === 0x33) ||
        (a === 0xff && (b & 0xe0) === 0xe0 && (b & 0x06) === 0x02)
    );
}

async function readTimings(
    sources: Pick<SourceRepository, 'readBlob'>,
    { path, sha256 }: SourceAudio,
    issues: Issues
): Promise<Found> {
    const invalid = (message: string, at: Partial<ChapterAudio> = {}) => {
        issues.error({
            code: 'timings_invalid',
            message,
            ...(at.bookId && { book: at.bookId }),
            ...(at.chapter && { chapter: at.chapter }),
        });
    };
    let data: unknown;
    try {
        data = JSON.parse(
            (await (await sources.readBlob(sha256)).text()).replace(
                /^\uFEFF/,
                ''
            )
        );
    } catch {
        invalid('The file is not JSON');
        return [];
    }
    const parsed = TimingsSchema.safeParse(data);
    if (!parsed.success) {
        invalid(SHAPE);
        return [];
    }
    // The path wins, so that the timings of one translation can be used for another.
    const place = parseAudioPath(path);
    const records: z.infer<typeof partial>[] = parsed.data;
    if (place && records.length !== 1) {
        invalid('A file with this name can only have the timings of a chapter');
        return [];
    }
    const found: Found = [];
    const seen = new Set<string>();
    for (const record of records) {
        const at: Partial<ChapterAudio> = place ?? {
            ...(record.reader !== undefined && { reader: record.reader }),
            ...(record.bookId !== undefined && { bookId: record.bookId }),
            ...(record.chapterNumber !== undefined && {
                chapter: record.chapterNumber,
            }),
        };
        const { reader, bookId, chapter } = at;
        if (
            reader === undefined ||
            bookId === undefined ||
            chapter === undefined ||
            !isReader(reader) ||
            !bookOrderMap.has(bookId)
        ) {
            invalid(
                'It doesn’t say for which reader, book and chapter the timings are. Call the file audio/{reader}/{book}/{chapter}.audioTimings.json, or add "reader", "bookId" and "chapterNumber"',
                at
            );
            continue;
        }
        const full = { reader, bookId, chapter };
        if (seen.has(nameOf(full))) {
            invalid(`The timings of ${reader} are there twice`, full);
            continue;
        }
        seen.add(nameOf(full));
        const early = record.verses.findIndex(
            (time, i) => time < (record.verses[i - 1] ?? 0)
        );
        if (early >= 0) {
            invalid(
                `The times of ${reader} have to go up, but number ${early + 1} is before the one in front of it`,
                full
            );
            continue;
        }
        found.push([full, { timings: record.verses }]);
    }
    return found;
}

// The parsed books are there before it's known where they will be published, so a recording is only a reference in them.
const RECORDING = /^recording:([0-9a-f]{64}):(\d+)$/;

export const toReference = ({
    sha256,
    size,
}: {
    sha256: Sha256;
    size: number;
}) => `recording:${sha256}:${size}`;

/** Gets the recording that a link of a parsed book stands for. Null if it's the link to audio somewhere else. */
export function parseReference(
    link: string
): { sha256: Sha256; size: number } | null {
    const [, sha256, size] = RECORDING.exec(link) ?? [];
    return sha256 === undefined
        ? null
        : { sha256: Sha256Schema.parse(sha256), size: Number(size) };
}

/** The audio of a chapter, which both translations and commentaries can have. */
interface ChapterWithAudio {
    chapter: { number: number; content: readonly { type: string }[] };
    thisChapterAudioLinks: Record<string, string>;
    thisChapterAudioTimings: Record<string, number[]>;
}

/** Adds audio to the chapters of a book. What they have already stays, unless the same reader has a new recording. */
export function mergeAudio<T extends ChapterWithAudio>(
    existing: readonly T[],
    entries: readonly AudioEntry[],
    { bookId, kind }: { bookId: string; kind: 'translation' | 'commentary' },
    issues: Issues
): { chapters: T[]; used: AudioEntry[] } {
    const byChapter = Map.groupBy(entries, (e) => e.chapter);
    const used: AudioEntry[] = [];
    const chapters = existing.map((chapter) => {
        const { number, content } = chapter.chapter;
        const added = byChapter.get(number);
        if (!added) {
            return chapter;
        }
        byChapter.delete(number);
        used.push(...added);
        const links = { ...chapter.thisChapterAudioLinks };
        const allTimings = { ...chapter.thisChapterAudioTimings };
        const count = content.filter((c) => c.type === 'verse').length;
        for (const { reader, recording, timings } of added) {
            const at = { book: bookId, chapter: number };
            if (recording) {
                links[reader] = toReference(recording);
            }
            if (!timings) {
                continue;
            }
            allTimings[reader] = timings;
            if (timings.length !== count) {
                issues.warn({
                    code: 'timings_count',
                    message: `${reader} has the times of ${timings.length} verses, but the chapter has ${count}`,
                    ...at,
                });
            }
            if (!links[reader]) {
                issues.warn({
                    code: 'timings_without_audio',
                    message: `${reader} has timings, but no audio`,
                    ...at,
                });
            }
        }
        return {
            ...chapter,
            thisChapterAudioLinks: links,
            thisChapterAudioTimings: allTimings,
        };
    });
    for (const [chapter, added] of byChapter) {
        issues.warn({
            code: 'audio_unused',
            message: `There is audio of ${added.map((a) => a.reader).join(', ')}, but the chapter isn’t in the ${kind}`,
            book: bookId,
            chapter,
        });
    }
    return { chapters, used };
}

/** Adds audio to a parsed book of a translation. */
export function addAudio(
    book: DatasetTranslationBook,
    entries: readonly AudioEntry[],
    metadata: TranslationMetadata
): {
    book: DatasetTranslationBook;
    sha256: string;
    recordings: number;
    issues: IssueLists;
    used: AudioEntry[];
} {
    const issues = new Issues(MAX_ISSUES_PER_FILE);
    const { chapters, used } = mergeAudio(
        book.chapters,
        entries,
        { bookId: book.id, kind: 'translation' },
        issues
    );
    const [prepared] = prepareDatasetForPublishing({
        translations: [
            {
                ...toTranslation(metadata),
                books: [{ ...book, chapters }],
            },
        ],
        commentaries: [],
    }).translations;
    const result = prepared?.books[0] as DatasetTranslationBook | undefined;
    const sha256 = result?.sha256;
    if (!sha256) {
        throw new Error(`There is no hash of ${book.id}`);
    }
    return {
        book: result,
        sha256,
        recordings: used.filter((e) => e.recording).length,
        issues: issues.toJSON(),
        used,
    };
}

export const hashEntries = (entries: readonly AudioEntry[]) =>
    createHash('sha256').update(JSON.stringify(entries)).digest('hex');

/** Counts the chapters of each reader. */
export function summarizeReaders(
    entries: readonly AudioEntry[]
): ReportReader[] {
    const readers = new Map<string, ReportReader>();
    for (const { reader, recording, timings } of entries) {
        const summary = readers.get(reader) ?? {
            reader,
            chapters: 0,
            timings: 0,
        };
        readers.set(reader, {
            reader,
            chapters: summary.chapters + (recording ? 1 : 0),
            timings: summary.timings + (timings ? 1 : 0),
        });
    }
    return [...readers.values()].sort((a, b) => (a.reader < b.reader ? -1 : 1));
}

/** Adds up what was counted for each reader. */
export function sumReaders(parts: readonly ReportReader[]): ReportReader[] {
    const all = Map.groupBy(parts, (r) => r.reader);
    return [...all.keys()].sort().map((reader) => {
        const own = all.get(reader) ?? [];
        return {
            reader,
            chapters: own.reduce((sum, p) => sum + p.chapters, 0),
            timings: own.reduce((sum, p) => sum + p.timings, 0),
        };
    });
}
