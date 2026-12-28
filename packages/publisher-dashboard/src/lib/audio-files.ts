import {
    AUDIO_FOLDER,
    isAudioPath,
    isRecording,
    parseAudioPath,
    recordingPath,
    timingsPath,
} from '@helloao/publisher/audio-paths.js';
import {
    bookChapterCountMap,
    bookIdMap,
} from '@helloao/tools/generation/book-order.js';
import type { NewFile } from '../api/files.js';
import { check, unzip } from './read-files.js';

// Recordings are called all kinds of things, such as "BSB_01_Gen_001_H.mp3", "1 John 3.mp3" or "GEN/1.mp3".

export interface AudioFiles {
    /** What will be uploaded, with what each file was called. */
    files: (NewFile & { name: string })[];
    /** The files whose names don't say which chapter they are. */
    unknown: string[];
}

/** Gets the audio out of what somebody chose, and finds out which chapter each file is for. */
export async function readAudioFiles(
    chosen: readonly File[],
    reader: string,
    {
        splitTimings = false,
    }: {
        /** Makes a file for each chapter out of lists of timings. Proposals can only have those. */
        splitTimings?: boolean;
    } = {}
): Promise<AudioFiles> {
    const found: NewFile[] = [];
    for (const file of chosen) {
        if (/\.zip$/i.test(file.name)) {
            // Its name can be the only thing that says which book it is.
            const folder = file.name.replace(/\.zip$/i, '');
            for (const { path, content } of await unzip(file)) {
                const isPath = parseAudioPath(path) !== null;
                found.push({
                    path: isPath ? path : `${folder}/${path}`,
                    content,
                });
            }
        } else {
            found.push({ path: file.name, content: file });
        }
    }
    const files = new Map<string, AudioFiles['files'][number]>();
    const unknown: string[] = [];
    for (const { path: name, content } of found) {
        const placed = await place(name, content, reader);
        if (!placed) {
            unknown.push(name);
            continue;
        }
        const parts =
            splitTimings && !parseAudioPath(placed.path)
                ? await split(placed.content, name)
                : [placed];
        for (const part of parts) {
            const other = files.get(part.path);
            if (other) {
                throw new Error(
                    `${other.name} and ${name} would both be ${describe(part.path)}. Rename one of them.`
                );
            }
            files.set(part.path, { ...part, name });
        }
    }
    check([...files.values()]);
    return { files: [...files.values()], unknown };
}

const describe = (path: string) => {
    const at = parseAudioPath(path);
    return at ? `${at.bookId} ${at.chapter}` : path;
};

/** Makes a file for each chapter that a list of timings has. */
async function split(list: Blob, name: string): Promise<NewFile[]> {
    const records = JSON.parse(await list.text()) as Record<string, unknown>[];
    return records.map((record) => {
        const { reader, bookId, chapterNumber } = record;
        const path = timingsPath({
            reader: String(reader),
            bookId: String(bookId),
            chapter: Number(chapterNumber),
        });
        if (!parseAudioPath(path)) {
            throw new Error(
                `${name} has timings that don’t say which reader, book and chapter they are for: ${JSON.stringify(record).slice(0, 100)}`
            );
        }
        return { path, content: new Blob([JSON.stringify(record)]) };
    });
}

async function place(
    name: string,
    content: Blob,
    reader: string
): Promise<NewFile | null> {
    if (parseAudioPath(name)) {
        return { path: name, content };
    }
    if (isRecording(name)) {
        const at = findChapter(name);
        return at && { path: recordingPath({ reader, ...at }), content };
    }
    if (!/\.json$/i.test(name)) {
        return null;
    }
    let data: unknown;
    try {
        data = JSON.parse((await content.text()).replace(/^\uFEFF/, ''));
    } catch {
        return null;
    }
    if (Array.isArray(data) && data.some((d) => typeof d === 'object')) {
        // The timings of many chapters, which can say who the reader is.
        const records = data.map((d: object) => ({ reader, ...d }));
        const base = name.split('/').at(-1) ?? '';
        const path = `${AUDIO_FOLDER}${base}`;
        return isAudioPath(path)
            ? { path, content: new Blob([JSON.stringify(records)]) }
            : null;
    }
    if (typeof data !== 'object' || data === null) {
        return null;
    }
    // Files of the API say which chapter they are for. Their name is only "1.hays.audioTimings.json".
    const { bookId, chapterNumber } = data as {
        bookId?: unknown;
        chapterNumber?: unknown;
    };
    const at =
        typeof bookId === 'string' && typeof chapterNumber === 'number'
            ? { bookId, chapter: chapterNumber }
            : findChapter(name);
    return at && { path: timingsPath({ reader, ...at }), content };
}

/** The words for each book, longest first, so that "1 John" isn't taken for "John". */
const BOOKS: [string, string][] = [...bookChapterCountMap.keys()]
    .flatMap((id): [string, string][] => {
        const name =
            bookIdMap.get('en')?.get(id)?.commonName.toLowerCase() ?? '';
        return [
            [id.toLowerCase(), id],
            [name, id],
            [name.replace(' ', ''), id],
        ];
    })
    .concat([
        ['psalm', 'PSA'],
        ['song of songs', 'SNG'],
        // What openbible.com calls it.
        ['tts', 'TIT'],
    ])
    .filter(([word]) => word !== '')
    .sort(([a], [b]) => b.length - a.length);

/** Finds the book and the chapter in the name of a file. Returns null if they aren't clear. */
export function findChapter(
    path: string
): { bookId: string; chapter: number } | null {
    const text = path
        .toLowerCase()
        .replace(/(\.audiotimings)?\.(mp3|json)$/, '')
        .replace(/[^\p{L}\p{N}]+/gu, ' ');
    // First where the number comes right after the book. The name of a reader can be one of a book too.
    for (const between of ['\\s*', '\\s(?:.*?\\s)?']) {
        for (const [word, bookId] of BOOKS) {
            const match = new RegExp(
                `(?:^|\\s)${word}${between}0*([1-9]\\d{0,2})(?!\\d)`,
                'u'
            ).exec(text);
            if (match) {
                return inBook(bookId, Number(match[1]));
            }
        }
    }
    // Such as "Jude.mp3".
    for (const [word, bookId] of BOOKS) {
        if (
            bookChapterCountMap.get(bookId) === 1 &&
            new RegExp(`(?:^|\\s)${word}(?:\\s|$)`, 'u').test(text)
        ) {
            return { bookId, chapter: 1 };
        }
    }
    return null;
}

const inBook = (bookId: string, chapter: number) =>
    chapter <= (bookChapterCountMap.get(bookId) ?? 0)
        ? { bookId, chapter }
        : null;
