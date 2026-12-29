import {
    AUTHOR_PATH,
    parseTextPath,
    TEXT_METADATA,
} from '@helloao/publisher/text-paths.js';
import type { NewFile } from '../api/files.js';
import { check, readFiles } from './read-files.js';

/** Gets the files of an author from a folder or a zip. They have to be in folders for each text. */
export async function readAuthorFiles(
    chosen: readonly File[]
): Promise<NewFile[]> {
    const files = await readFiles(chosen);
    if (!files.some((f) => f.path === AUTHOR_PATH || parseTextPath(f.path))) {
        throw new Error(
            `None of these files can be used. Each text needs its own folder, with a ${TEXT_METADATA} and its parts, such as “on-prayer/1.txt”.`
        );
    }
    return files;
}

/** Finds out which part of a text each file is. Their names only have to have its number. */
export function readParts(textId: string, chosen: readonly File[]): NewFile[] {
    const parts = new Map<number, NewFile>();
    for (const file of chosen) {
        const numbers = file.name
            .replace(/\.txt$/i, '')
            .match(/\d+/g)
            ?.map(Number);
        // A single file doesn't need a number.
        const part = numbers ? numbers.at(-1) : 1;
        const path = `${textId}/${part}.txt`;
        if (part === undefined || !parseTextPath(path)) {
            throw new Error(
                `${file.name} doesn’t say which part it is. Call it “1.txt” for the first part, “2.txt” for the second, and so on.`
            );
        }
        if (parts.has(part)) {
            throw new Error(
                `There are two files for part ${part}. Call them “1.txt”, “2.txt” and so on.`
            );
        }
        parts.set(part, { path, content: file });
    }
    check([...parts.values()]);
    return [...parts.values()];
}
