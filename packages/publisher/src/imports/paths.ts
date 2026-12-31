import { PublisherError } from '../errors.js';

const MAX_PATH_LENGTH = 255;

/** Checks the path of an uploaded file, so that it's safe to use as a file name when the sources are downloaded. */
export function parseFilePath(input: string): string {
    const path = input.normalize('NFC');
    const reason = findProblem(path);
    if (reason) {
        throw new PublisherError({ code: 'invalid_path', path, reason });
    }
    return path;
}

function findProblem(path: string): string | null {
    if (path.length === 0 || path.length > MAX_PATH_LENGTH) {
        return `use 1 to ${MAX_PATH_LENGTH} characters`;
    }
    if (/[\p{Cc}\p{Cs}\\]/u.test(path)) {
        return "it can't have control characters or backslashes";
    }
    if (path.split('/').some((s) => s === '' || s === '.' || s === '..')) {
        return 'it has to be a relative path without empty, "." or ".." parts';
    }
    return null;
}

/** Whether the file is only there because of the program that made the archive. */
export function isClutter(path: string): boolean {
    return /(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$|desktop\.ini$)/.test(
        path
    );
}

/** Removes the folder that contains all files, if there is one. Zipping a folder adds it. The folder of a text of an author stays, because its name is the ID of the text. */
export function withoutCommonFolder(paths: readonly string[]): string[] {
    const folder = /^[^/]+\//.exec(paths[0] ?? '')?.[0];
    return folder &&
        paths.every((p) => p.startsWith(folder)) &&
        !paths.includes(`${folder}text.json`)
        ? paths.map((p) => p.slice(folder.length))
        : [...paths];
}
