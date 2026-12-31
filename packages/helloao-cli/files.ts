import { randomUUID } from 'node:crypto';
import {
    FileHandle,
    link,
    mkdir,
    open,
    readFile,
    readdir,
    rename,
    rm,
    rmdir,
    writeFile,
} from 'fs/promises';
import { basename, extname } from 'path';
import * as path from 'path';
import fsExtra from 'fs-extra';
const { existsSync } = fsExtra;
import {
    InputFile,
    InputTranslationMetadata,
    OutputFile,
    OutputFileContent,
    InputCommentaryMetadata,
    InputFileMetadata,
    InputTranslationFile,
    TranslationBookChapterWords,
    CommentaryBookChapterSchema,
    CommentaryBookChapter,
} from '@helloao/tools/generation/common-types.js';
import {
    ZipWriter,
    Writer,
    TextReader,
    Reader,
    Uint8ArrayReader,
} from '@zip.js/zip.js';
import { Readable, Writable } from 'stream';
import hash from 'hash.js';
const { sha256 } = hash;
import { PARSER_VERSION } from '@helloao/tools/parser/usx-parser.js';
import { mergeWith, sortBy } from 'es-toolkit/compat';
import { fromByteArray } from 'base64-js';
import { log } from '@helloao/tools';
import { bookOrderMap } from '@helloao/tools/generation/book-order.js';
import {
    DATASET_VERSION,
    DatasetCommentary,
    DatasetCommentaryBook,
    DatasetDataset,
    DatasetDatasetBook,
    DatasetTranslation,
    DatasetTranslationBook,
} from '@helloao/tools/generation/dataset.js';
import { getBookId } from '@helloao/tools/utils.js';
import { LOCKMAN_PARSER_VERSION } from '@helloao/tools/parser/lockman-parser.js';
import {
    ApiAvailableCommentaries,
    ApiAvailableCommentariesSchema,
    ApiAvailableTranslations,
    ApiCommentaryBookChapter,
    ApiCommentaryBookChapterSchema,
    ApiCommentaryBooks,
    ApiCommentaryBooksSchema,
    ApiCommentaryProfileContent,
    ApiCommentaryProfileContentSchema,
    ApiCommentaryProfiles,
    ApiCommentaryProfilesSchema,
    ApiTranslationBooks,
    ApiTranslationBookChapter,
    ApiTranslationBookChapterWords,
    replaceSpacesWithUnderscores,
} from '@helloao/tools/generation/api.js';
import { ZodType } from 'zod';
import {
    findSwordCommentaryModules,
    getSwordCommentaryMetadata,
    loadSwordCommentaryFile,
} from './sword.js';

/**
 * Defines an interface that contains information about a serialized file.
 */
export interface Uploader {
    /**
     * Gets the ideal batch size for the uploader.
     * Null if the uploader does not need batching.
     */
    idealBatchSize: number | null;

    /**
     * Uploads the given file.
     * @param file The file to upload.
     * @param overwrite Whether the file should be overwritten if it already exists.
     * @returns True if the file was uploaded. False if the file was skipped due to already existing.
     */
    upload(file: SerializedFile, overwrite: boolean): Promise<boolean>;

    /**
     * Deletes the files at the given paths.
     * Paths that don't exist are ignored.
     * Optional because some destinations (like zip files) are always written from scratch.
     * @param paths The paths of the files to delete.
     */
    delete?(paths: string[]): Promise<void>;

    /** Close the uploader. Discard staged output if publication failed. */
    dispose?(publish?: boolean): Promise<void>;
}

/**
 * Defines an interface for a file that has been serialized.
 */
export interface SerializedFile {
    path: string;
    content: string | Readable | Buffer;
    immutable?: boolean;

    /**
     * Gets the base64-encoded SHA256 hash of the content of the file.
     */
    sha256?(): string;
}

/**
 * The options for serializing API files.
 */
export interface SerializeApiOptions {
    /**
     * Whether the output should be pretty-printed.
     */
    pretty?: boolean;
}

/**
 * Serializes the given output files into serialized files using the given options.
 *
 * Each iteration of the given files will be processed as a batch, and any mergable files will automatically be merged together and serialized in the final batch.
 *
 * @param files The files that should be serialized.
 * @param options The options for serialization.
 */
export async function* serializeOutputFiles(
    files: AsyncIterable<OutputFile[]>,
    options: SerializeApiOptions
): AsyncGenerator<SerializedFile[]> {
    const mergableFiles = new Map<string, OutputFile[]>();
    for await (let batch of files) {
        let serializedFiles: SerializedFile[] = [];
        for (let file of batch) {
            if (file.mergable) {
                let arr = mergableFiles.get(file.path);
                if (!arr) {
                    arr = [];
                    mergableFiles.set(file.path, arr);
                }
                arr.push(file);
                continue;
            }

            const serialized = await serializeFile(
                file.path,
                file.content,
                options
            );
            if (serialized) {
                serializedFiles.push(serialized);
            }
        }

        yield serializedFiles;
    }

    let serializedFiles: SerializedFile[] = [];
    for (let [path, files] of mergableFiles) {
        const content = mergeFileContents(files.map((f) => f.content));

        if (content) {
            const serialized = await serializeFile(path, content, options);
            if (serialized) {
                serializedFiles.push(serialized);
            }
        }
    }

    yield serializedFiles;
}

/**
 * Merges the contents of mergable files (like available_translations.json) into a single object.
 * Arrays are concatenated in the order that the contents are given.
 * @param contents The contents that should be merged.
 */
export function mergeFileContents(contents: any[]): object {
    let content: object = {};
    for (let c of contents) {
        content = mergeWith(content, c, (objValue, srcValue) => {
            if (Array.isArray(objValue)) {
                return objValue.concat(srcValue);
            }
            return undefined;
        });
    }
    return content;
}

/**
 * Serializes the given output file content into a serialized file.
 * @param path The path that the file should be saved to.
 * @param content The content of the file.
 * @param options The options for serialization.
 */
export async function serializeFile(
    path: string,
    content: OutputFile['content'],
    options: SerializeApiOptions
): Promise<SerializedFile | null> {
    const logger = log.getLogger();
    let fileContent: OutputFileContent;
    if (typeof content === 'function') {
        fileContent = await content();
    } else {
        fileContent = content;
    }

    const ext = extname(path);
    if (ext === '.json') {
        let json: string;
        if (fileContent instanceof ReadableStream) {
            json = '';
            for await (const chunk of Readable.fromWeb(fileContent as any, {
                encoding: 'utf-8',
            })) {
                json += chunk;
            }
        } else {
            json = JSON.stringify(
                content,
                undefined,
                options.pretty ? 2 : undefined
            );
        }

        return {
            path,
            content: json,
            sha256: () =>
                fromByteArray(new Uint8Array(sha256().update(json).digest())),
        };
    } else if (ext === '.mp3') {
        if (fileContent instanceof ReadableStream) {
            return {
                path,
                content: Readable.fromWeb(fileContent as any),
            };
        } else {
            logger.warn('Expected content to be a readable stream for', path);
            logger.warn('Skipping file');
            return null;
        }
    }

    logger.warn('Unknown file type', path);
    logger.warn('Skipping file');
    return null;
}

// /**
//  * Loads the files for the given translations.
//  * @param dir The directory that the translations exist in.
//  */
// export async function loadTranslationsFiles(
//     dirs: string[]
// ): Promise<InputFile[]> {
//     const promises = [] as Promise<InputFile[]>[];
//     for (let dir of dirs) {
//         const fullPath = path.resolve(dir);
//         promises.push(
//             loadTranslationFiles(fullPath).then((files) => files ?? [])
//         );
//     }

//     const allFiles = await Promise.all(promises);
//     const files = allFiles.flat();
//     return files;
// }

/**
 * Loads the files for the given translations.
 * @param dir The directory that the translations exist in.
 */
export async function loadTranslationsFiles(
    dirs: string[]
): Promise<InputFile[]> {
    const promises = [] as Promise<InputFile[]>[];
    for (let dir of dirs) {
        const fullPath = path.resolve(dir);
        promises.push(
            loadTranslationFiles(fullPath).then((files) => files ?? [])
        );
    }

    const allFiles = await Promise.all(promises);
    const files = allFiles.flat();
    return files;
}

/**
 * Loads the files for the given translation.
 * @param translation The directory that the translation exists in.
 * @returns The list of files that were loaded, or null if the translation has no metadata.
 */
export async function loadTranslationFiles(
    translation: string,
    translationMetadata?: InputTranslationMetadata
): Promise<InputFile[] | null> {
    const logger = log.getLogger();
    const metadata: InputTranslationMetadata | null =
        translationMetadata ?? (await loadTranslationMetadata(translation));

    if (!metadata) {
        logger.error('Could not load metadata for translation!', translation);
        return null;
    }

    let files = await readdir(translation);
    let usfmFiles = files.filter(
        (f) =>
            extname(f) === '.usfm' ||
            extname(f) === '.usx' ||
            extname(f) === '.json' ||
            extname(f) === '.codex' ||
            f.endsWith('.lockman.txt')
    );

    if (usfmFiles.length <= 0) {
        translation = path.resolve(translation, 'usfm');
        if (existsSync(translation)) {
            files = await readdir(translation);
            usfmFiles = files.filter((f) => extname(f) === '.usfm');
        }
    }

    if (usfmFiles.length <= 0) {
        logger.error('Could not find files for translation!', translation);
        return [];
    }

    let promises = [] as Promise<InputFile>[];
    for (let file of usfmFiles) {
        if (path.parse(file).name === 'metadata') {
            continue;
        }
        const filePath = path.resolve(translation, file);
        let fileType = getFileType(file);
        if (!fileType) {
            logger.warn(`Unknown file type for ${filePath}, skipping file.`);
            continue;
        }
        promises.push(loadFile(fileType, filePath, metadata));
    }

    return await Promise.all(promises);
}

/**
 * Loads the files for the given commentaries.
 * @param dir The directory that the commentaries exist in.
 */
export async function loadCommentariesFiles(
    dirs: string[]
): Promise<InputFile[]> {
    const promises = [] as Promise<InputFile[]>[];
    for (let dir of dirs) {
        const fullPath = path.resolve(dir);
        promises.push(
            loadCommentaryFiles(fullPath).then((files) => files ?? [])
        );
    }

    const allFiles = await Promise.all(promises);
    const files = allFiles.flat();
    return files;
}

/**
 * Loads the files for the given commentary.
 * @param commentary The directory that the commentary exists in.
 * @returns The list of files that were loaded, or null if the commentary has no metadata.
 */
export async function loadCommentaryFiles(
    commentary: string
): Promise<InputFile[] | null> {
    const logger = log.getLogger();
    const metadata: InputCommentaryMetadata | null =
        await loadCommentaryMetadata(commentary);

    if (!metadata) {
        logger.error('Could not load metadata for commentary!', commentary);
        return null;
    }

    let files = await readdir(commentary);
    let commentaryFiles = files.filter(
        (f) => extname(f) === '.csv' || f.endsWith('.tyndale.xml')
    );
    const swordModules = await findSwordCommentaryModules(commentary);

    if (commentaryFiles.length <= 0 && swordModules.length <= 0) {
        logger.error('Could not find files for commentary!', commentary);
        return [];
    }

    let promises = [] as Promise<InputFile>[];
    for (let module of swordModules) {
        promises.push(loadSwordCommentaryFile(module, metadata));
    }
    for (let file of commentaryFiles) {
        if (path.parse(file).name === 'metadata') {
            continue;
        }
        const filePath = path.resolve(commentary, file);

        const type =
            extname(filePath) === '.csv'
                ? 'commentary/csv'
                : 'commentary/tyndale-xml';

        promises.push(loadFile(type, filePath, metadata));
    }

    return await Promise.all(promises);
}

/**
 * Imports all the datasets from the given directory into the database in the current working directory.
 * @param dir The directory that the datasets are located in.
 * @param options The options.
 */
export async function loadTranslationsFromDirectory(
    dir: string
): Promise<DatasetTranslation[]> {
    const logger = log.getLogger();

    let translations: DatasetTranslation[] = [];

    const apiDir = path.resolve(dir, 'api');

    const availableTranslationsPath = path.resolve(
        apiDir,
        'available_translations.json'
    );

    if (!existsSync(availableTranslationsPath)) {
        logger.warn(
            `Could not find available_translations.json at ${availableTranslationsPath}, skipping translation loading.`
        );
        return [];
    }

    const availableTranslations: ApiAvailableTranslations = JSON.parse(
        await readFile(availableTranslationsPath, 'utf-8')
    );
    translations.push(
        ...availableTranslations.translations.map((d: any) => ({
            ...d,
            books: [],
        }))
    );

    for (let dataset of translations) {
        const datasetDir = path.resolve(apiDir, dataset.id);
        const booksList = await readdir(datasetDir, { withFileTypes: true });

        const booksPath = path.resolve(datasetDir, 'books.json');
        const booksData: ApiTranslationBooks | null = existsSync(booksPath)
            ? JSON.parse(await readFile(booksPath, 'utf-8'))
            : null;

        for (let entry of booksList) {
            // The translation directory also contains the files that aren't scoped to a
            // book, like books.json and the complete translation downloads.
            if (!entry.isDirectory()) {
                continue;
            }

            const bookId = entry.name;
            const id = getBookId(bookId);

            if (!id) {
                logger.warn(`Unknown book directory: ${bookId}`);
                continue;
            }

            const bookData = booksData?.books.find((b) => b.id === id);
            if (!bookData) {
                logger.warn(
                    `Could not find book data for book ${id} in translation ${dataset.id}`
                );
            }

            const book: DatasetTranslationBook = {
                id,
                commonName: bookData?.commonName ?? '',
                name: bookData?.name ?? '',
                title: bookData?.title ?? '',
                chapters: [],
                order: bookOrderMap.get(id)!,
            };
            dataset.books.push(book);

            const bookDir = path.resolve(datasetDir, bookId);
            const chapters = await readdir(bookDir);

            for (let chapterFile of chapters) {
                // Book directories also contain the sidecar files for a chapter
                // (audio timings and words) and the other chapter formats
                // (the simplified chapters). They are loaded through the chapter
                // that links to them, not on their own.
                if (!isChapterFile(chapterFile)) {
                    continue;
                }

                const chapterJson: ApiTranslationBookChapter = JSON.parse(
                    await readFile(path.resolve(bookDir, chapterFile), 'utf-8')
                );

                if (chapterJson.chapter) {
                    const words = chapterJson.thisChapterWordsLink
                        ? await readChapterWords(
                              bookDir,
                              chapterJson.chapter.number
                          )
                        : null;

                    book.chapters.push({
                        chapter: chapterJson.chapter,
                        thisChapterAudioLinks:
                            chapterJson.thisChapterAudioLinks,
                        // Audio timings can't be reconstructed from the generated JSON files:
                        // thisChapterAudioTimings there is a map of reader -> URL, not the
                        // raw per-verse timing data. Re-importing timings requires the
                        // `import-audio-timings` CLI command instead.
                        thisChapterAudioTimings: {},
                        ...(words ? { thisChapterWords: words } : {}),
                    });
                } else {
                    logger.warn(`Unknown chapter format: ${chapterFile}`);
                    continue;
                }
            }
        }
    }

    return translations;
}

/**
 * Determines whether the given file name in a book directory is a chapter file,
 * as opposed to one of the sidecar files that a chapter links to.
 * @param fileName The name of the file.
 */
function isChapterFile(fileName: string): boolean {
    return /^[0-9]+\.json$/.test(fileName);
}

/**
 * Reads the word-level annotations for the given chapter from the book directory.
 * Returns null if they could not be read.
 * @param bookDir The directory that the book's files are in.
 * @param chapterNumber The number of the chapter.
 */
async function readChapterWords(
    bookDir: string,
    chapterNumber: number
): Promise<TranslationBookChapterWords | null> {
    const wordsPath = path.resolve(bookDir, `${chapterNumber}.words.json`);

    if (!existsSync(wordsPath)) {
        log.getLogger().warn(
            `Chapter links to word annotations, but ${wordsPath} does not exist.`
        );
        return null;
    }

    const words: ApiTranslationBookChapterWords = JSON.parse(
        await readFile(wordsPath, 'utf-8')
    );

    return words.verses ?? null;
}

async function tryParseJsonFile<T>(
    filePath: string,
    schema: ZodType<T>
): Promise<T | null> {
    if (!existsSync(filePath)) {
        return null;
    }

    try {
        const data = JSON.parse(await readFile(filePath, 'utf-8'));
        return schema.parse(data);
    } catch (err) {
        log.getLogger().error(
            `Failed to parse JSON file at ${filePath}: ${(err as Error).message}`
        );
        throw err;
    }
}

/**
 * Imports all the commentaries from the given directory into the database in the current working directory.
 * @param dir The directory that the commentaries are located in.
 */
export async function loadCommentariesFromDirectory(
    dir: string
): Promise<DatasetCommentary[]> {
    const logger = log.getLogger();

    let commentaries: DatasetCommentary[] = [];

    const apiDir = path.resolve(dir, 'api');

    const availableCommentariesPath = path.resolve(
        apiDir,
        'available_commentaries.json'
    );

    if (!existsSync(availableCommentariesPath)) {
        logger.warn(
            `Could not find available_commentaries.json at ${availableCommentariesPath}, skipping commentary loading.`
        );
        return [];
    }

    const availableCommentaries: ApiAvailableCommentaries =
        (await tryParseJsonFile(
            availableCommentariesPath,
            ApiAvailableCommentariesSchema
        ))!;
    commentaries.push(
        ...availableCommentaries.commentaries.map((c: any) => ({
            ...c,
            books: [],
            profiles: [],
        }))
    );

    for (let commentary of commentaries) {
        const commentaryDir = path.resolve(apiDir, 'c', commentary.id);
        const entries = await readdir(commentaryDir);

        const booksPath = path.resolve(commentaryDir, 'books.json');
        const booksData: ApiCommentaryBooks | null = await tryParseJsonFile(
            booksPath,
            ApiCommentaryBooksSchema
        );

        const profilesPath = path.resolve(commentaryDir, 'profiles.json');
        const profilesData: ApiCommentaryProfiles | null =
            await tryParseJsonFile(profilesPath, ApiCommentaryProfilesSchema);

        if (profilesData) {
            for (let profile of profilesData.profiles) {
                const profileContentPath = path.resolve(
                    commentaryDir,
                    'profiles',
                    `${replaceSpacesWithUnderscores(profile.id)}.json`
                );

                if (!existsSync(profileContentPath)) {
                    logger.warn(
                        `Could not find profile content for profile ${profile.id} in commentary ${commentary.id}`
                    );
                    continue;
                }

                const profileContent: ApiCommentaryProfileContent =
                    ApiCommentaryProfileContentSchema.parse(
                        JSON.parse(await readFile(profileContentPath, 'utf-8'))
                    );

                commentary.profiles.push({
                    id: profile.id,
                    subject: profile.subject,
                    reference: profile.reference,
                    content: profileContent.content,
                });
            }
        }

        for (let entry of entries) {
            if (
                entry === 'books.json' ||
                entry === 'profiles.json' ||
                entry === 'profiles'
            ) {
                continue;
            }
            const id = getBookId(entry);

            if (!id) {
                logger.warn(`Unknown book directory: ${entry}`);
                continue;
            }

            const bookData = booksData?.books.find((b) => b.id === id);
            if (!bookData) {
                logger.warn(
                    `Could not find book data for book ${id} in commentary ${commentary.id}`
                );
            }

            const book: DatasetCommentaryBook = {
                id,
                name: bookData?.name ?? '',
                commonName: bookData?.commonName ?? '',
                introduction: bookData?.introduction,
                introductionSummary: bookData?.introductionSummary,
                chapters: [],
                order: bookOrderMap.get(id)!,
            };
            commentary.books.push(book);

            const bookDir = path.resolve(commentaryDir, entry);
            const chapters = await readdir(bookDir);

            for (let chapterFile of chapters) {
                // Book directories also contain the other chapter formats
                // (the simplified chapters), which can't be imported as chapters.
                if (!isChapterFile(chapterFile)) {
                    continue;
                }

                const chapterJson: CommentaryBookChapter | null =
                    await tryParseJsonFile(
                        path.resolve(bookDir, chapterFile),
                        CommentaryBookChapterSchema
                    );

                if (!chapterJson) {
                    logger.warn(`Failed to parse chapter file: ${chapterFile}`);
                    continue;
                }

                if (chapterJson.chapter) {
                    book.chapters.push({
                        chapter: chapterJson.chapter,
                    });
                } else {
                    logger.warn(`Unknown chapter format: ${chapterFile}`);
                    continue;
                }
            }
        }
    }

    return commentaries;
}

/**
 * Imports all the datasets from the given directory into the database in the current working directory.
 * @param dir The directory that the datasets are located in.
 * @param options The options.
 */
export async function loadDatasetsFromDirectory(
    dir: string
): Promise<DatasetDataset[]> {
    const logger = log.getLogger();

    let datasets: DatasetDataset[] = [];

    const apiDir = path.resolve(dir, 'api');

    const availableDatasetsPath = path.resolve(
        apiDir,
        'available_datasets.json'
    );

    if (!existsSync(availableDatasetsPath)) {
        logger.warn(
            `Could not find available_datasets.json at ${availableDatasetsPath}, skipping dataset loading.`
        );
        return [];
    }

    const availableDatasets = JSON.parse(
        await readFile(availableDatasetsPath, 'utf-8')
    );
    datasets.push(
        ...availableDatasets.datasets.map((d: any) => ({
            ...d,
            books: [],
        }))
    );

    const entityCollections = [
        ['people', 'people'],
        ['places', 'places'],
        ['events', 'events'],
        ['groups', 'peopleGroups'],
        ['lexicon', 'lexicon'],
        ['categories', 'categories'],
    ] as const;
    const entityListFiles = new Set([
        'people.json',
        'places.json',
        'events.json',
        'groups.json',
        'lexicon.json',
        'categories.json',
    ]);
    const entityDirs = new Set([
        'people',
        'places',
        'events',
        'groups',
        'lexicon',
        'categories',
    ]);

    for (let dataset of datasets) {
        const datasetDir = path.resolve(apiDir, 'd', dataset.id);
        const booksList = await readdir(datasetDir);

        for (let bookId of booksList) {
            if (
                bookId === 'books.json' ||
                bookId === 'verses.json' ||
                entityListFiles.has(bookId) ||
                entityDirs.has(bookId)
            ) {
                continue;
            }
            const id = getBookId(bookId);

            if (!id) {
                logger.warn(`Unknown book directory: ${bookId}`);
                continue;
            }

            const book: DatasetDatasetBook = {
                id,
                chapters: [],
                order: bookOrderMap.get(id)!,
            };

            const bookDir = path.resolve(datasetDir, bookId);
            const chapters = await readdir(bookDir);

            for (let chapterFile of chapters) {
                const chapterJson = JSON.parse(
                    await readFile(path.resolve(bookDir, chapterFile), 'utf-8')
                );

                if (
                    chapterJson.chapter &&
                    (chapterJson.numberOfPeople !== undefined ||
                        chapterJson.numberOfPlaces !== undefined ||
                        chapterJson.numberOfEvents !== undefined)
                ) {
                    // Entity chapters (people, places, and events that appear
                    // in a chapter) are derived from the dataset's entities
                    // when the API files are generated, so they shouldn't be
                    // imported as chapter data.
                    continue;
                } else if (chapterJson.chapter) {
                    book.chapters.push({
                        chapter: chapterJson.chapter,
                    });
                } else if (chapterJson.content) {
                    const chapterNumber = parseInt(
                        basename(chapterFile, extname(chapterFile))
                    );

                    if (isNaN(chapterNumber)) {
                        logger.warn(`Unknown chapter format: ${chapterFile}`);
                        continue;
                    }

                    book.chapters.push({
                        chapter: {
                            number: chapterNumber,
                            content: chapterJson.content.map((c: any) =>
                                'words' in c
                                    ? { verse: c.verse, words: c.words }
                                    : 'categories' in c
                                      ? {
                                            verse: c.verse,
                                            ...(c.endVerse !== undefined
                                                ? { endVerse: c.endVerse }
                                                : {}),
                                            categories: c.categories,
                                            ...(c.addedIn != null
                                                ? { addedIn: c.addedIn }
                                                : {}),
                                            ...(c.removedIn != null
                                                ? { removedIn: c.removedIn }
                                                : {}),
                                        }
                                      : {
                                            verse: c.verse,
                                            references: (
                                                c.references ?? []
                                            ).map((ref: any) => ({
                                                book: ref.book,
                                                chapter: ref.chapter,
                                                verse: ref.verse,
                                                endVerse: ref.endVerse,
                                                score: ref.score ?? ref.votes,
                                            })),
                                        }
                            ),
                        },
                    });
                } else {
                    logger.warn(`Unknown chapter format: ${chapterFile}`);
                    continue;
                }
            }

            // Books that only contain derived entity chapters have no
            // chapter data of their own, so they shouldn't be imported.
            if (book.chapters.length > 0) {
                dataset.books.push(book);
            }
        }

        // Load the entities (people, places, events, people groups, lexicon entries, and verse categories)
        // for the dataset, if they exist.
        for (let [collection, property] of entityCollections) {
            const collectionDir = path.resolve(datasetDir, collection);
            if (!existsSync(collectionDir)) {
                continue;
            }

            const entities: any[] = [];
            const entityFiles = await readdir(collectionDir);
            for (let entityFile of entityFiles) {
                const entityJson = JSON.parse(
                    await readFile(
                        path.resolve(collectionDir, entityFile),
                        'utf-8'
                    )
                );

                const entity =
                    entityJson.person ??
                    entityJson.place ??
                    entityJson.event ??
                    entityJson.group ??
                    entityJson.entry ??
                    entityJson.category;

                if (!entity) {
                    logger.warn(`Unknown entity format: ${entityFile}`);
                    continue;
                }

                entities.push(stripEntityRefApiLinks(entity));
            }

            if (entities.length > 0) {
                (dataset as any)[property] = sortBy(entities, (e) => e.id);
            }
        }
    }

    return datasets;
}

/**
 * Removes the API links from any entity references in the given entity.
 * API links are added when the API files are generated, so they shouldn't be
 * stored in the database.
 * @param entity The entity to strip the API links from.
 */
function stripEntityRefApiLinks(entity: any): any {
    for (let value of Object.values(entity)) {
        if (Array.isArray(value)) {
            for (let item of value) {
                if (item && typeof item === 'object' && 'apiLink' in item) {
                    delete item.apiLink;
                }
            }
        } else if (value && typeof value === 'object' && 'apiLink' in value) {
            delete (value as any).apiLink;
        }
    }
    return entity;
}

/**
 * Loads the metadata for the given translation.
 * @param translation The translation that the metadata should be loaded for.
 * @returns
 */
export async function loadTranslationMetadata(
    translation: string
): Promise<InputTranslationMetadata | null> {
    const logger = log.getLogger();
    const metadataTs = path.resolve(translation, 'metadata.ts');
    if (existsSync(metadataTs)) {
        const importPath = new URL('file://' + metadataTs).href;
        return (await import(importPath)).default as InputTranslationMetadata;
    } else {
        const metadataJson = path.resolve(translation, 'meta.json');
        if (existsSync(metadataJson)) {
            const data = await readFile(metadataJson, { encoding: 'utf-8' });
            const metadata = JSON.parse(data) as CollectionTranslationMetadata;

            return {
                id: metadata.id ?? metadata.source.id,
                language: metadata.language,
                name: metadata.name.local,
                englishName: metadata.name.english,
                licenseUrl: metadata.copyright.attribution_url,
                website: metadata.copyright.attribution_url,
                shortName: metadata.name.abbrev,
                direction: metadata.direction,
            };
        } else {
            const metadataJson = path.resolve(translation, 'metadata.json');
            if (existsSync(metadataJson)) {
                const data = await readFile(metadataJson, {
                    encoding: 'utf-8',
                });
                return JSON.parse(data) as InputTranslationMetadata;
            }
        }
    }
    logger.error('Could not find metadata for translation!', translation);
    return null;
}

/**
 * Loads the metadata for the given commentary.
 * @param commentary The path to the directory that the commentary is stored in.
 * @returns
 */
export async function loadCommentaryMetadata(
    commentary: string
): Promise<InputCommentaryMetadata | null> {
    const logger = log.getLogger();
    let metadata: InputCommentaryMetadata | null = null;
    const metadataTs = path.resolve(commentary, 'metadata.ts');
    if (existsSync(metadataTs)) {
        metadata = (await import(metadataTs))
            .default as InputCommentaryMetadata;
    } else {
        const metadataJson = path.resolve(commentary, 'metadata.json');
        if (existsSync(metadataJson)) {
            const data = await readFile(metadataJson, {
                encoding: 'utf-8',
            });
            metadata = JSON.parse(data) as InputCommentaryMetadata;
        }
    }

    // SWORD modules describe themselves, so their metadata files only need to contain the values that should be overridden.
    const [swordModule] = await findSwordCommentaryModules(commentary);
    if (swordModule) {
        return {
            ...getSwordCommentaryMetadata(swordModule.config),
            ...metadata,
        };
    }

    if (metadata) {
        return metadata;
    }
    logger.error('Could not find metadata for commentary!', commentary);
    return null;
}

function getFileType(path: string): InputTranslationFile['fileType'] | null {
    if (path.endsWith('.lockman.txt')) {
        return 'lockman';
    } else if (extname(path) === '.usfm') {
        return 'usfm';
    } else if (extname(path) === '.usx') {
        return 'usx';
    } else if (extname(path) === '.json') {
        return 'json';
    } else if (extname(path) === '.codex') {
        return 'json';
    } else {
        return null;
    }
}

/**
 * Loads the file from the given path using the given metadata.
 * @param fileType The type of the file.
 * @param file The file that should be loaded.
 * @param metadata The metadata.
 */
async function loadFile(
    fileType: InputFile['fileType'],
    file: string,
    metadata: InputFileMetadata
): Promise<InputFile> {
    const content = await readFile(file, {
        encoding: 'utf-8',
    });

    const hash = sha256()
        .update(content)

        // Hack to ensure that file hashes are different for different versions of the parser.
        // PARSER_VERSION covers both the USX and USFM parsers, so bump it when either changes.
        .update(
            `${fileType === 'lockman' ? LOCKMAN_PARSER_VERSION : PARSER_VERSION}:${DATASET_VERSION}`
        )
        .digest('hex');

    return {
        content,
        metadata: metadata,
        name: file,
        sha256: hash,
        fileType: fileType as any,
    };
}

export interface CollectionTranslationMetadata {
    name: {
        local: string;
        abbrev: string;
        english: string;
    };
    language: string;
    year: number;
    direction: 'ltr' | 'rtl';
    copyright: {
        licenses: any[];
        attribution: string;
        attribution_url: string;
    };
    id: string | null;
    source: {
        id: string;
    };
}

/**
 * Defines an uploader that is able to upload files to a directory.
 */
export class FilesUploader implements Uploader {
    private _dir: string;

    constructor(dir: string) {
        this._dir = dir;
    }

    get idealBatchSize(): number | null {
        return null;
    }

    async upload(file: SerializedFile, overwrite: boolean): Promise<boolean> {
        const filePath = path.resolve(this._dir, makeRelativePath(file.path));
        await mkdir(path.dirname(filePath), { recursive: true });

        if (file.immutable) {
            // Publish complete bytes exclusively, even if another export is running.
            const temporary = filePath + '.' + randomUUID() + '.tmp';
            try {
                await writeFile(temporary, file.content, { flag: 'wx' });
                await link(temporary, filePath);
                return true;
            } catch (error: any) {
                if (error.code !== 'EEXIST') throw error;
                if (
                    Buffer.isBuffer(file.content) &&
                    file.content.equals(await readFile(filePath))
                )
                    return false;
                throw new Error('Immutable asset changed: ' + file.path);
            } finally {
                await rm(temporary, { force: true });
            }
        }
        if (overwrite || !existsSync(filePath)) {
            await writeFile(filePath, file.content, 'utf-8');
            return true;
        }

        return false;
    }

    async delete(paths: string[]): Promise<void> {
        const root = path.resolve(this._dir);
        for (let p of paths) {
            const filePath = path.resolve(root, makeRelativePath(p));
            await rm(filePath, { force: true });

            // Remove the directories that are left empty, up to the root directory.
            let dir = path.dirname(filePath);
            while (dir.startsWith(root + path.sep)) {
                try {
                    await rmdir(dir);
                } catch {
                    // The directory isn't empty (or was already removed).
                    break;
                }
                dir = path.dirname(dir);
            }
        }
    }
}

/**
 * Defines an uploader that is able to upload files into a zip file.
 */
export class ZipUploader implements Uploader {
    private readonly temporary: string;
    private writer?: Promise<ZipWriter<unknown>>;
    private handle?: FileHandle;
    private disposed = false;

    constructor(private readonly filePath: string) {
        this.temporary = path.resolve(filePath) + '.' + randomUUID() + '.tmp';
    }

    private async openArchive() {
        this.handle = await open(this.temporary, 'wx');
        return new ZipWriter(Writable.toWeb(this.handle.createWriteStream()));
    }

    get idealBatchSize(): number | null {
        return 50;
    }

    async upload(file: SerializedFile, _overwrite: boolean): Promise<boolean> {
        const zip = await (this.writer ??= this.openArchive());

        let reader: Reader<any> | ReadableStream;
        if (file.content instanceof Readable) {
            reader = Readable.toWeb(file.content) as any;
        } else if (Buffer.isBuffer(file.content)) {
            reader = new Uint8ArrayReader(file.content);
        } else if (typeof file.content === 'string') {
            reader = new TextReader(file.content);
        } else {
            throw new Error('Unknown file content type');
        }

        await zip.add(trimRelativePath(file.path), reader);
        return true;
    }

    async dispose(publish = true): Promise<void> {
        if (this.disposed) return;
        this.disposed = true;
        try {
            if (publish) {
                const zip = await (this.writer ??= this.openArchive());
                await zip.close();
                await this.handle?.close();
                await rename(this.temporary, this.filePath);
            }
        } finally {
            if (this.handle) {
                await this.handle.close();
                await rm(this.temporary, { force: true });
            }
        }
    }
}

function trimRelativePath(path: string): string {
    if (path.startsWith('./')) {
        return path.substring(2);
    } else if (path.startsWith('../')) {
        return path.substring(3);
    } else if (path.startsWith('/')) {
        return path.substring(1);
    }

    return path;
}

function makeRelativePath(path: string): string {
    if (path.startsWith('/')) {
        return '.' + path;
    }
    return path;
}

/**
 * Calculates the SHa256 hash of the given input files.
 * @param files The files to hash.
 */
export function hashInputFiles(files: InputFile[]): string {
    let sha = sha256();
    for (let file of files) {
        if (file.sha256) {
            sha.update(file.sha256);
        } else {
            sha.update(file.content);
        }
    }
    return sha.digest('hex');
}
