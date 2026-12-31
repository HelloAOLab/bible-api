import {
    isClutter,
    parseFilePath,
    withoutCommonFolder,
} from '@helloao/publisher/paths.js';
import {
    findExceededLimit,
    sizeLimitOf,
} from '@helloao/publisher/audio-paths.js';
import { LIMITS } from '@helloao/publisher/limits.js';
import {
    BlobReader,
    BlobWriter,
    configure,
    ZipReader,
    type FileEntry,
} from '@zip.js/zip.js';
import type { NewFile } from '../api/files.js';

// The Content-Security-Policy doesn't allow the workers that it makes.
configure({ useWebWorkers: false });

const MB = 1024 * 1024;

/** Gets the files to upload from what somebody chose. Zips are unpacked, and the same files are left out as on the server. */
export async function readFiles(chosen: readonly File[]): Promise<NewFile[]> {
    const files = new Map<string, NewFile>();
    // Files of a folder that somebody chose say where they were in it.
    const paths = withoutCommonFolder(
        chosen.map((f) => f.webkitRelativePath || f.name)
    );
    for (const [i, file] of chosen.entries()) {
        const found = /\.zip$/i.test(file.name)
            ? await unzip(file)
            : [{ path: paths[i] ?? file.name, content: file }];
        for (const { path, content } of found) {
            if (isClutter(path)) {
                continue;
            }
            // Some programs call USFM files this. The API only knows the other name.
            const name = parseFilePath(path.replace(/\.sfm$/i, '.usfm'));
            if (files.has(name)) {
                throw new Error(`There are two files with the name ${name}.`);
            }
            files.set(name, { path: name, content });
        }
    }
    check([...files.values()]);
    return [...files.values()];
}

/** Unpacks a zip, without the folder that everything is in. */
export async function unzip(file: File): Promise<NewFile[]> {
    const reader = new ZipReader(new BlobReader(file));
    try {
        const entries = (await reader.getEntries()).filter(
            (e): e is FileEntry => !e.directory && !isClutter(e.filename)
        );
        if (entries.some((e) => e.encrypted)) {
            throw new Error(`${file.name} has a password.`);
        }
        // Before anything is unpacked, because that could fill the memory.
        check(
            entries.map((e) => ({
                path: e.filename,
                content: { size: e.uncompressedSize },
            }))
        );
        const paths = withoutCommonFolder(entries.map((e) => e.filename));
        const files: NewFile[] = [];
        for (const [i, entry] of entries.entries()) {
            files.push({
                path: paths[i] ?? entry.filename,
                content: await entry.getData(new BlobWriter()),
            });
        }
        return files;
    } catch (error) {
        throw error instanceof Error && error.message.endsWith('.')
            ? error
            : new Error(`${file.name} is damaged, or isn’t a zip.`, {
                  cause: error,
              });
    } finally {
        await reader.close();
    }
}

export function check(files: { path: string; content: { size: number } }[]) {
    const limit = findExceededLimit(
        files.map(({ path, content: { size } }) => ({ path, size }))
    );
    switch (limit) {
        case null:
            return;
        case 'file_count':
        case 'audio_file_count':
            throw new Error(
                `There are ${files.length} files. The most is ${LIMITS[limit]}.`
            );
        case 'file_size':
        case 'module_file_size':
        case 'audio_file_size': {
            const large = files.find(
                (f) => f.content.size > LIMITS[sizeLimitOf(f.path)]
            );
            throw new Error(
                `${large?.path} is larger than ${LIMITS[limit] / MB} MB.`
            );
        }
        case 'revision_size':
        case 'audio_size':
            throw new Error(
                `The files are larger than ${LIMITS[limit] / MB} MB together.`
            );
    }
}
