import { DOMParser } from 'linkedom';
import {
    configure as configureZip,
    TextWriter,
    Uint8ArrayReader,
    ZipReader,
} from '@zip.js/zip.js';
import {
    convertOsisEpub as convertEpub,
    EPUB_TEXT_FILE,
    readEpubFiles as readFiles,
    type Epub,
    type EpubFiles,
    type OsisEpubConversion,
} from '@helloao/tools/sourcing/osis-epub.js';

export type {
    Epub,
    EpubFiles,
    EpubMetadata,
    OsisEpubBook,
    OsisEpubConversion,
} from '@helloao/tools/sourcing/osis-epub.js';

/** The parser that the converters for HTML and EPUB files use. */
export const createDomParser = () =>
    new DOMParser() as unknown as globalThis.DOMParser;

/**
 * Reads the text files, reading order and metadata of an EPUB file.
 * @param data The contents of the EPUB file.
 */
export async function readEpub(data: Uint8Array): Promise<Epub> {
    configureZip({ useWebWorkers: false });
    const zip = new ZipReader(new Uint8ArrayReader(data));
    const files = new Map<string, string>();
    try {
        for (const entry of await zip.getEntries()) {
            if (entry.directory || !EPUB_TEXT_FILE.test(entry.filename)) {
                continue;
            }
            files.set(
                entry.filename,
                await entry.getData!(new TextWriter('utf-8'))
            );
        }
    } finally {
        await zip.close();
    }
    return readEpubFiles(files);
}

/**
 * Finds the reading order and metadata of an EPUB from its text files.
 * @param files The text files of the EPUB, by their path in the zip.
 */
export function readEpubFiles(files: EpubFiles): Epub {
    return readFiles(files, createDomParser());
}

/**
 * Converts an EPUB Bible that was made with osis-converters into USX 3.0.
 * @param epub The EPUB, as read by {@link readEpub}.
 */
export function convertOsisEpub(epub: Epub): OsisEpubConversion {
    return convertEpub(epub, createDomParser());
}
