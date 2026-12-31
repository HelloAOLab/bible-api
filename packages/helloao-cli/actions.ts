import { stepBibleRevision, verifyLexicon } from './stepbible.js';
import path, { basename, extname } from 'node:path';
import * as database from './db.js';
import {
    insertAuthors,
    loadAuthorTextsSource,
    updateAuthorHashes,
} from './author-texts.js';
import Sql, { Database } from 'better-sqlite3';
import Typesense, {
    Client as TypesenseClient,
    type CollectionSchema,
} from 'typesense';
import { Book, Prisma, PrismaClient } from './prisma-gen/client.js';
import { DOMParser, Element, Node } from 'linkedom';
import { mkdir, readdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import {
    getBookId,
    getFirstNonEmpty,
    normalizeLanguage,
} from '@helloao/tools/utils.js';
import {
    bookOrder,
    dataset,
    InputTranslationMetadata,
    License,
} from '@helloao/tools/generation/index.js';
import * as theographic from '@helloao/tools/generation/theographic.js';
import * as interlinear from '@helloao/tools/generation/interlinear.js';
import * as historyGlobe from '@helloao/tools/generation/history-globe.js';
import * as verseOfTheDay from '@helloao/tools/generation/verse-of-the-day.js';
import fsExtra from 'fs-extra';
const { exists, readFile } = fsExtra;
import { copyFile } from 'node:fs/promises';
import {
    KNOWN_AUDIO_TRANSLATIONS,
    KNOWN_AUDIO_FILE_TRANSLATIONS,
} from '@helloao/tools/generation/audio.js';
import {
    bookChapterCountMap,
    bookOrderMap,
} from '@helloao/tools/generation/book-order.js';
import { downloadFile, unzipToDirectory } from './downloads.js';
import { batch, toAsyncIterable } from '@helloao/tools/parser/iterators.js';
import {
    hashInputFiles,
    loadCommentariesFromDirectory,
    loadDatasetsFromDirectory,
    loadTranslationFiles,
    loadTranslationsFiles,
    loadTranslationsFromDirectory,
} from './files.js';
import {
    DatasetDataset,
    DatasetDatasetBook,
    DatasetOutput,
    DatasetTranslationBook,
    generateDataset,
} from '@helloao/tools/generation/dataset.js';
import {
    serializeAndUploadDatasets,
    UploadApiFromDatabaseOptions,
    UploadApiOptions,
} from './uploads.js';
import { getHttpUrl } from './s3.js';
import { input, select, confirm, checkbox } from '@inquirer/prompts';
import { isValid } from 'all-iso-language-codes';
import { log } from '@helloao/tools';
import { EBibleSource } from './prisma-gen/client.js';
import { DateTime } from 'luxon';
import { BlobReader, ZipReader } from '@zip.js/zip.js';
import { tmpdir } from 'node:os';
import { existsSync, rmSync } from 'fs';
import {
    findBibleMultiConverterJar,
    promptForBibleMultiConverter,
    convertUsfmToUsx3,
    isUsfmPreprocessingOutdated,
    USFM_PREPROCESSING_VERSION,
    printConversionInstructions,
} from './conversion.js';
import { loadMetadataOverride } from './meta.js';
import { fetchBsbTranslation, BSB_TRANSLATION_ID } from './bsb.js';
import {
    IBT_TRANSLATIONS,
    sourceIbtTranslations,
    type FetchIbtTranslationsOptions,
} from './ibt.js';
import {
    chooseSources,
    copyBooksFromList,
    createSourceReport,
    DuplicateTranslation,
    findDuplicateTranslations,
    formatGaps,
    hasCertainGap,
    isEBibleCopy,
    readTranslationBooks,
    SourceChoice,
    updateSourceChoiceGaps,
} from './source-choices.js';
import {
    OPEN_BIBLE_REPORT_FILE,
    OpenBibleScanResult,
    scanOpenBible,
    ScanOpenBibleOptions,
} from './open-bible.js';
import { fetchEBibleMetadata } from './ebible.js';
import {
    parseVerseNumberedAudioTimingsBook,
    toVerseOrderTimings,
    VerseNumberedAudioTimingsBook,
} from './audio-timings.js';
import {
    createEBibleCoverage,
    createFetchBibleMetadata,
    EBibleCoverage,
    downloadFetchBibleTranslation,
    FetchBibleCatalogEntry,
    FetchBibleCatalogOptions,
    fetchFetchBibleCatalog,
    hasFetchBibleSourceChanged,
    isCoveredByEBible,
    isFetchBibleSourceIgnored,
    isFetchBibleTranslationDir,
    loadDownloadedEBibleCoverage,
    mapConcurrent,
    matchesFetchBibleTranslation,
} from './fetch-bible.js';
import { detectEBibleLicense, ebibleIdFromUrl } from './ebible-license.js';
import { importDatasetOutput } from './db.js';
import {
    createReviewRows,
    formatReviewRows,
    getVerseTexts,
    VerseOfTheDayReviewFormat,
} from './verse-of-the-day-review.js';
import { groupBy } from 'es-toolkit/compat';
import {
    fetchOsisTranslations,
    OSIS_TRANSLATIONS,
    OsisTranslationSource,
} from './osis.js';

export { convertOsisToUsfmFiles, fetchOsisTranslations } from './osis.js';
export { getMetaPath, loadMetadataOverride } from './meta.js';
export {
    CONVERSION_INSTRUCTIONS,
    printConversionInstructions,
} from './conversion.js';
export {
    fetchWordprojectTranslations,
    WORDPROJECT_TRANSLATIONS,
} from './wordproject.js';
import {
    isReplacedByWordproject,
    WORDPROJECT_REPLACED_TRANSLATION_IDS,
} from './wordproject.js';

export interface GetTranslationsItem {
    id: string;
    language: string;
    direction: 'ltr' | 'rtl';
    year: number;
    name_local: string;
    name_english: string;
    name_abbrev: string;
    attribution: string;
    attribution_url: string;
    licenses: RuntimeLicense[];
}

export interface RuntimeLicense {
    id: string | null;
    name: string;
    restrictions: MetaRestrictions;
    url: string;
}

export interface MetaRestrictions {
    limit_verses: number | null;
    limit_book_ratio: number | null;
    limit_content_ratio: number | null;
    forbid_commercial: boolean;
    forbid_derivatives: boolean | 'same-license';
    forbid_attributionless: boolean;
    forbid_other: boolean;
}

export interface InitDbOptions {
    /**
     * The path to the source database to copy the schema from.
     */
    source?: string;

    /**
     * Whether to overwrite the existing database.
     */
    overwrite?: boolean;

    /**
     * The languages to copy from the source database. If not specified, then all languages will be copied.
     */
    language?: string[];
}

export interface ConvertToUsx3Options {
    /**
     * Whether to overwrite existing files in output directory.
     */
    overwrite?: boolean;
}

/**
 * The default maximum number of BibleMultiConverter processes that can run at once.
 */
export const DEFAULT_CONVERSION_CONCURRENCY = 10;

export interface SourceTranslationsOptions {
    /**
     * Whether to convert USFM files to USX3 format after download.
     */
    convertToUsx3?: boolean;

    /**
     * Options for USX3 conversion.
     */
    conversionOptions?: ConvertToUsx3Options;

    /**
     * Whether to track downloads in database.
     */
    useDatabase?: boolean;

    /**
     * Path to BibleMultiConverter.jar file. If not provided, will search common locations.
     */
    bibleMultiConverterPath?: string;

    /**
     * The maximum number of BibleMultiConverter processes that can run at once.
     * Lower it to reduce memory usage. Defaults to 10.
     */
    conversionConcurrency?: number;

    /**
     * The maximum heap size of each BibleMultiConverter Java process, passed to Java as -Xmx (e.g. "512m" or "2g").
     * Defaults to Java's own default.
     */
    javaMaxMemory?: string;

    /**
     * Whether to overwrite existing files in output directory.
     *
     * If database tracking is enabled, this will prevent overwriting files that were not tracked in the database.
     */
    overwrite?: boolean;

    /**
     * The database to use for tracking downloads.
     */
    db?: string | null;

    /**
     * The eBible sources to use. If omitted, then they will be downloaded from ebible.org.
     */
    sources?: EBibleSource[];

    /**
     * The IDs of translations that should not be downloaded, in addition to the ones in the output directory's ignorelist.txt.
     */
    ignorelist?: string[];
}

export interface SourceFetchBibleTranslationsOptions
    extends
        Omit<SourceTranslationsOptions, 'sources'>,
        FetchBibleCatalogOptions {
    /**
     * The directory that eBible translations were sourced into (e.g. the output directory of source-translations).
     * Translations in this directory that came from eBible won't be downloaded from fetch.bible.
     * If it is different from the output directory, then translations that were downloaded from fetch.bible
     * but have since been downloaded from eBible are removed from the output directory, so that they aren't imported twice.
     */
    ebibleDir?: string;

    /**
     * Whether to also download translations that are already provided by eBible.
     */
    includeEBible?: boolean;

    /**
     * The translations that are provided by eBible.
     * If omitted, then they will be determined from the database and the ebibleDir.
     */
    ebibleCoverage?: EBibleCoverage;

    /**
     * The fetch.bible translations to use. If omitted, then they will be downloaded from fetch.bible.
     */
    catalog?: FetchBibleCatalogEntry[];

    /**
     * The fetch.bible IDs of translations that should be downloaded from fetch.bible even though eBible provides them
     * (because fetch.bible's copy has more books, see chooseSources()).
     */
    preferredIds?: string[];
}

export interface SourceAllTranslationsOptions extends Omit<
    SourceFetchBibleTranslationsOptions,
    | 'ebibleDir'
    | 'includeEBible'
    | 'ebibleCoverage'
    | 'catalog'
    | 'preferredIds'
> {
    /**
     * Whether translations that eBible doesn't provide should be downloaded from fetch.bible.
     * Defaults to true.
     */
    includeFetchBible?: boolean;

    /**
     * The directory that translations from fetch.bible should be downloaded to.
     * Defaults to the same directory as the eBible translations.
     */
    fetchBibleDir?: string;

    /**
     * The directory that the pinned OSIS translations should be downloaded to.
     * Defaults to the same directory as the eBible translations.
     */
    osisDir?: string;

    /**
     * Whether the pinned OSIS translations should be downloaded.
     * Defaults to true.
     */
    includeOsis?: boolean;

    /**
     * The OSIS translations that should be downloaded.
     * Defaults to the pinned OSIS translations.
     */
    osisSources?: OsisTranslationSource[];

    /**
     * The directory that the Berean Standard Bible (see fetch-bsb) should be downloaded to.
     * Defaults to the same directory as the eBible translations.
     */
    bsbDir?: string;

    /**
     * Whether the Berean Standard Bible should be downloaded from bereanbible.com (instead of eBible).
     * Defaults to true.
     */
    includeBsb?: boolean;

    /**
     * The directory that the translations from ibtrussia.org (see fetch-ibt-translations) should be downloaded to.
     * Defaults to the same directory as the eBible translations.
     */
    ibtDir?: string;

    /**
     * Whether translations should be downloaded from ibtrussia.org (the Institute for Bible Translation).
     * Defaults to true.
     */
    includeIbt?: boolean;

    /**
     * The options for downloading from ibtrussia.org.
     * `all` downloads every translation in the catalog instead of only the ones that are included by default.
     */
    ibtOptions?: Pick<FetchIbtTranslationsOptions, 'all' | 'catalog' | 'fetch'>;

    /**
     * The directory that the state, history, and report of the open.bible scan (see scan-open-bible) are kept in.
     * open.bible is only scanned when this is set. It must not be one of the directories that translations are imported from.
     */
    openBibleDir?: string;

    /**
     * The options for the open.bible scan.
     */
    openBibleOptions?: Omit<ScanOpenBibleOptions, 'catalog' | 'date'>;

    /**
     * The path that the report of which source each translation was downloaded from is written to.
     * Defaults to source-report.md in the current directory.
     */
    reportPath?: string;
}

/**
 * The result of sourcing translations.
 */
export interface SourceTranslationsResult {
    /**
     * The IDs of the translations that were downloaded.
     */
    downloaded: string[];

    /**
     * The IDs of the translations that failed to download or convert.
     */
    failed: string[];

    /**
     * The result of scanning open.bible, if it was scanned.
     */
    openBible?: OpenBibleScanResult;

    /**
     * The translations that are available from both eBible and fetch.bible, and which copy was used.
     */
    sourceChoices?: SourceChoice[];

    /**
     * The translation IDs that are in more than one of the source directories.
     */
    duplicates?: DuplicateTranslation[];

    /**
     * The IDs of the translations that the source does not provide files for.
     */
    unavailable: string[];
}

/**
 * Reads the ignorelist.txt file from the given directory.
 * Each line is the ID of a translation that should not be downloaded. Lines starting with # are comments.
 */
async function readIgnorelist(dir: string): Promise<string[]> {
    const ignorelistPath = path.resolve(dir, 'ignorelist.txt');
    if (!(await exists(ignorelistPath))) {
        return [];
    }
    const ignorelistContent = await readFile(ignorelistPath, 'utf-8');
    return ignorelistContent
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.length > 0 && !line.startsWith('#'));
}

/**
 * Creates metadata.json file in the output directory based on EBible source information.
 */
async function createMetadataJson(
    outputDir: string,
    source: EBibleSource,
    overwrite: boolean = false
): Promise<void> {
    const logger = log.getLogger();
    const metadataPath = path.resolve(outputDir, 'metadata.json');

    const metadataExists = await exists(metadataPath);
    if (!overwrite && metadataExists) {
        logger.log(`Metadata file already exists: ${metadataPath}`);
        return;
    }
    let metadata = await loadMetadataOverride(source.translationId);

    if (!metadata) {
        const language = normalizeLanguage(source.languageCode);
        const englishName = getFirstNonEmpty(
            source.shortTitle
                ?.normalize('NFKC')
                ?.replace(/\p{Diacritic}/gu, '')!,
            source.title
        );

        let shortName: string | null = null;
        if (language === 'eng') {
            // for english translations,
            // use the uppercase letters of the title
            // or translationId
            shortName = source.title
                .replace(/[^A-Z]/g, '')
                .toUpperCase()
                .slice(0, 5);

            if (shortName.length <= 2) {
                // If the short name is too short, fallback to the default short name
                shortName = null;
            }
        }

        if (!shortName) {
            // Skip the language code prefix (e.g., "eng_", "arb_") and use the rest for the short name
            shortName = source.translationId
                .toUpperCase()
                .replace(/[^A-Z0-9]/g, '')
                .slice(3);
        }

        metadata = {
            id: source.translationId,
            name: getFirstNonEmpty(
                source.title,
                source.shortTitle!,
                source.translationId
            ),
            direction: /rtl/gi.test(source.textDirection ?? 'ltr')
                ? 'rtl'
                : 'ltr',
            englishName: englishName,
            language: language,
            licenseUrl: `https://ebible.org/Scriptures/details.php?id=${source.id}`,
            shortName: shortName,
            website: `https://ebible.org/Scriptures/details.php?id=${source.id}`,
        };

        const license = await detectEBibleLicense(source);
        if (license) {
            metadata.license = license;
        }
    }

    await writeFile(metadataPath, JSON.stringify(metadata, null, 2));
    logger.log(`Created metadata.json: ${metadataPath}`);
}

/**
 * Initializes a new Bible API DB.
 * @param dbPath The path to the database. If null or empty, then the "bible-api.db" will be used from the current working directory.
 * @param options The options for the initialization.
 */
export async function initDb(
    dbPath: string | null,
    options: InitDbOptions
): Promise<void> {
    const logger = log.getLogger();
    logger.log('Initializing new Bible API DB...');

    if (options.source) {
        if (options.source.startsWith('https://')) {
            logger.log('Downloading source database...');
            const databasePath = database.getDbPath(dbPath);
            let progressIncrement = 0.01;
            await downloadFile(options.source, databasePath, (progress) => {
                if (progress >= progressIncrement) {
                    logger.log(`Downloading... ${Math.round(progress * 100)}%`);
                    progressIncrement += 0.01;
                }
            });
        } else {
            const databasePath = database.getDbPath(dbPath);
            if (await exists(databasePath)) {
                if (!options.overwrite) {
                    logger.log('Database already exists.');
                    return;
                } else {
                    logger.log('Overwriting existing database...');
                    await rm(databasePath);
                }
            }
            const db = new Sql(databasePath, {});
            const sourcePath = path.resolve(options.source);

            try {
                logger.log('Copying schema from source DB...');

                if (options.language) {
                    logger.log(
                        'Copying only the following languages:',
                        options.language
                    );

                    const languages = `(${options.language
                        .map((l: string) => `'${l}'`)
                        .join(', ')})`;
                    db.exec(`
                        ATTACH DATABASE "${sourcePath}" AS source;

                        CREATE TABLE "_prisma_migrations" AS SELECT * FROM source._prisma_migrations;
                        
                        CREATE TABLE "Translation" AS SELECT * FROM source.Translation
                        WHERE language IN ${languages};

                        CREATE TABLE "Book" AS SELECT * FROM source.Book
                        INNER JOIN source.Translation ON source.Translation.id = source.Book.translationId
                        WHERE source.Translation.language IN ${languages};

                        CREATE TABLE "Chapter" AS SELECT * FROM source.Chapter
                        INNER JOIN source.Translation ON source.Translation.id = source.Chapter.translationId
                        WHERE source.Translation.language IN ${languages};

                        CREATE TABLE "ChapterVerse" AS SELECT * FROM source.ChapterVerse
                        INNER JOIN source.Translation ON source.Translation.id = source.ChapterVerse.translationId
                        WHERE source.Translation.language IN ${languages};

                        CREATE TABLE "ChapterFootnote" AS SELECT * FROM source.ChapterFootnote
                        INNER JOIN source.Translation ON source.Translation.id = source.ChapterFootnote.translationId
                        WHERE source.Translation.language IN ${languages};

                        CREATE TABLE "ChapterAudioUrl" AS SELECT * FROM source.ChapterAudioUrl
                        INNER JOIN source.Translation ON source.Translation.id = source.ChapterAudioUrl.translationId
                        WHERE source.Translation.language IN ${languages};

                        CREATE TABLE "ChapterAudioTiming" AS SELECT * FROM source.ChapterAudioTiming
                        INNER JOIN source.Translation ON source.Translation.id = source.ChapterAudioTiming.translationId
                        WHERE source.Translation.language IN ${languages};

                        CREATE TABLE "ChapterWords" AS SELECT * FROM source.ChapterWords
                        INNER JOIN source.Translation ON source.Translation.id = source.ChapterWords.translationId
                        WHERE source.Translation.language IN ${languages};

                        CREATE TABLE "Commentary" AS SELECT * FROM source.Commentary
                        WHERE language IN ${languages};

                        CREATE TABLE "CommentaryBook" AS SELECT * FROM source.CommentaryBook
                        INNER JOIN source.Commentary ON source.Commentary.id = source.CommentaryBook.commentaryId
                        WHERE source.Commentary.language IN ${languages};

                        CREATE TABLE "CommentaryChapter" AS SELECT * FROM source.CommentaryChapter
                        INNER JOIN source.Commentary ON source.Commentary.id = source.CommentaryChapter.commentaryId
                        WHERE source.Commentary.language IN ${languages};

                        CREATE TABLE "CommentaryChapterVerse" AS SELECT * FROM source.CommentaryChapterVerse
                        INNER JOIN source.Commentary ON source.Commentary.id = source.CommentaryChapterVerse.commentaryId
                        WHERE source.Commentary.language IN ${languages};

                        CREATE TABLE "Dataset" AS SELECT * FROM source.Dataset
                        WHERE language IN ${languages};

                        CREATE TABLE "DatasetBook" AS SELECT * FROM source.DatasetBook
                        INNER JOIN source.Dataset ON source.Dataset.id = source.DatasetBook.datasetId
                        WHERE source.Dataset.language IN ${languages};

                        CREATE TABLE "DatasetChapter" AS SELECT * FROM source.DatasetChapter
                        INNER JOIN source.Dataset ON source.Dataset.id = source.DatasetChapter.datasetId
                        WHERE source.Dataset.language IN ${languages};

                        CREATE TABLE "DatasetChapterVerse" AS SELECT * FROM source.DatasetChapterVerse
                        INNER JOIN source.Dataset ON source.Dataset.id = source.DatasetChapterVerse.datasetId
                        WHERE source.Dataset.language IN ${languages};

                        CREATE TABLE "DatasetReference" AS SELECT * FROM source.DatasetReference
                        INNER JOIN source.Dataset ON source.Dataset.id = source.DatasetReference.datasetId
                        WHERE source.Dataset.language IN ${languages};

                        CREATE TABLE "DatasetEntity" AS SELECT * FROM source.DatasetEntity
                        INNER JOIN source.Dataset ON source.Dataset.id = source.DatasetEntity.datasetId
                        WHERE source.Dataset.language IN ${languages};
                    `);
                } else {
                    db.exec(`
                        ATTACH DATABASE "${sourcePath}" AS source;

                        CREATE TABLE "_prisma_migrations" AS SELECT * FROM source._prisma_migrations;
                        CREATE TABLE "Translation" AS SELECT * FROM source.Translation;
                        CREATE TABLE "Book" AS SELECT * FROM source.Book;
                        CREATE TABLE "Chapter" AS SELECT * FROM source.Chapter;
                        CREATE TABLE "ChapterVerse" AS SELECT * FROM source.ChapterVerse;
                        CREATE TABLE "ChapterFootnote" AS SELECT * FROM source.ChapterFootnote;
                        CREATE TABLE "ChapterAudioUrl" AS SELECT * FROM source.ChapterAudioUrl;
                        CREATE TABLE "ChapterAudioTiming" AS SELECT * FROM source.ChapterAudioTiming;
                        CREATE TABLE "ChapterWords" AS SELECT * FROM source.ChapterWords;
                        CREATE TABLE "Commentary" AS SELECT * FROM source.Commentary;
                        CREATE TABLE "CommentaryBook" AS SELECT * FROM source.CommentaryBook;
                        CREATE TABLE "CommentaryChapter" AS SELECT * FROM source.CommentaryChapter;
                        CREATE TABLE "CommentaryChapterVerse" AS SELECT * FROM source.CommentaryChapterVerse;
                        CREATE TABLE "Dataset" AS SELECT * FROM source.Dataset;
                        CREATE TABLE "DatasetBook" AS SELECT * FROM source.DatasetBook;
                        CREATE TABLE "DatasetChapter" AS SELECT * FROM source.DatasetChapter;
                        CREATE TABLE "DatasetChapterVerse" AS SELECT * FROM source.DatasetChapterVerse;
                        CREATE TABLE "DatasetReference" AS SELECT * FROM source.DatasetReference;
                        CREATE TABLE "DatasetEntity" AS SELECT * FROM source.DatasetEntity;
                    `);
                }

                logger.log('Done.');
            } finally {
                db.close();
            }
        }
    } else {
        const db = await database.getDb(dbPath);
        db.close();
    }
}

export interface ImportTranslationOptions {
    /**
     * Whether to forcibly import the translations, even if they have already been imported.
     */
    overwrite?: boolean;

    /**
     * The database to import the translations into.
     */
    db?: string | null;
}

/**
 * Imports a translation from the given directory into the database in the current working directory.
 * @param dir The directory that the translation is located in.
 * @param dirs Any extra directories that should be imported.
 * @param options The options for the import.
 */
export async function importTranslation(
    dir: string,
    dirs: string[],
    options: ImportTranslationOptions
): Promise<void> {
    const parser = new DOMParser();
    globalThis.DOMParser = DOMParser as any;
    globalThis.Element = Element as any;
    globalThis.Node = Node as any;

    const db = await database.getDb(options.db);
    try {
        await database.importTranslations(
            db,
            [dir, ...dirs],
            parser,
            !!options.overwrite
        );
    } finally {
        db.close();
    }
}

/**
 * Imports all the translations from the given directory into the database in the current working directory.
 * @param dir The directory that the translations are located in. Can also be a list of directories.
 * @param options The options.
 */
export async function importTranslations(
    dir: string | string[],
    options: ImportTranslationOptions
): Promise<void> {
    const logger = log.getLogger();
    const parser = new DOMParser();
    globalThis.DOMParser = DOMParser as any;
    globalThis.Element = Element as any;
    globalThis.Node = Node as any;

    const db = await database.getDb(options.db);
    try {
        const dirs = Array.isArray(dir) ? dir : [dir];
        const translationDirs: string[] = [];
        for (const d of dirs) {
            const files = await readdir(d);
            for (const f of files) {
                const translationDir = path.resolve(d, f);
                if (isReplacedByWordproject(f, translationDir)) {
                    logger.log(
                        `Skipping ${translationDir} because ${f} is replaced by its Wordproject copy (see fetch-wordproject-translations).`
                    );
                    continue;
                }
                translationDirs.push(translationDir);
            }
        }
        logger.log(`Importing ${translationDirs.length} translations`);
        await database.importTranslations(
            db,
            translationDirs,
            parser,
            !!options.overwrite
        );
    } finally {
        db.close();
    }
}

/**
 * Imports a commentary from the given directory into the database in the current working directory.
 * @param dir The directory that the commentary is located in.
 * @param dirs Any extra directories that should be imported.
 * @param options The options for the import.
 */
export async function importCommentary(
    dir: string,
    dirs: string[],
    options: ImportTranslationOptions
): Promise<void> {
    const parser = new DOMParser();
    globalThis.DOMParser = DOMParser as any;
    globalThis.Element = Element as any;
    globalThis.Node = Node as any;

    const db = await database.getDb(options.db);
    try {
        await database.importCommentaries(
            db,
            [dir, ...dirs],
            parser,
            !!options.overwrite
        );
    } finally {
        db.close();
    }
}

/**
 * Imports all the commentaries from the given directory into the database in the current working directory.
 * @param dir The directory that the commentaries are located in.
 * @param options The options.
 */
export async function importCommentaries(
    dir: string,
    options: ImportTranslationOptions
): Promise<void> {
    const logger = log.getLogger();
    const parser = new DOMParser();
    globalThis.DOMParser = DOMParser as any;
    globalThis.Element = Element as any;
    globalThis.Node = Node as any;

    const db = await database.getDb(options.db);
    try {
        const files = await readdir(dir);
        const commentaryDirs = files.map((f) => path.resolve(dir, f));
        logger.log(`Importing ${commentaryDirs.length} commentaries`);
        await database.importCommentaries(
            db,
            commentaryDirs,
            parser,
            !!options.overwrite
        );
    } finally {
        db.close();
    }
}

/**
 * Imports the API from the given directory into the database in the current working directory.
 * @param dir The directory that the API is located in.
 * @param options The options.
 */
export async function importApi(
    dir: string,
    options: ImportTranslationOptions
) {
    const db = await database.getDb(options.db);
    try {
        const datasets = await loadDatasetsFromDirectory(dir);
        const translations = await loadTranslationsFromDirectory(dir);
        const commentaries = await loadCommentariesFromDirectory(dir);
        importDatasetOutput(db, {
            commentaries,
            translations,
            datasets,
        });
    } finally {
        db.close();
    }
}

/**
 * Imports the Theographic Bible Metadata from the given directory into the database.
 * The directory should contain the JSON files that are downloaded by the fetch-bible-metadata command.
 * @param dir The directory that the Theographic JSON files are located in.
 * @param options The options.
 */
export async function importBibleMetadata(
    dir: string,
    options: ImportTranslationOptions
) {
    const theographicDataset = await loadTheographicDataset(dir);

    const db = await database.getDb(options.db);
    try {
        importDatasetOutput(db, {
            translations: [],
            commentaries: [],
            datasets: [theographicDataset],
        });
    } finally {
        db.close();
    }
}

/**
 * Loads the Theographic Bible Metadata from the given directory and generates the dataset for it.
 * @param dir The directory that the Theographic JSON files are located in.
 */
export async function loadTheographicDataset(
    dir: string
): Promise<DatasetDataset> {
    const logger = log.getLogger();

    async function readJsonFile(name: string): Promise<any> {
        const filePath = path.resolve(dir, name);
        if (!existsSync(filePath)) {
            throw new Error(
                `Could not find ${name} in ${dir}. Run the fetch-bible-metadata command first.`
            );
        }
        return JSON.parse(await readFile(filePath, 'utf-8'));
    }

    const files: theographic.TheographicFiles = {
        books: await readJsonFile('books.json'),
        verses: await readJsonFile('verses.json'),
        people: await readJsonFile('people.json'),
        places: await readJsonFile('places.json'),
        events: await readJsonFile('events.json'),
        peopleGroups: await readJsonFile('peopleGroups.json'),
    };

    logger.log('Generating the Theographic dataset...');
    const theographicDataset =
        theographic.generateDatasetFromTheographic(files);

    logger.log(
        `Generated ${theographicDataset.people?.length ?? 0} people, ` +
            `${theographicDataset.places?.length ?? 0} places, ` +
            `${theographicDataset.events?.length ?? 0} events, ` +
            `and ${theographicDataset.peopleGroups?.length ?? 0} people groups.`
    );

    return theographicDataset;
}

const STEPBIBLE_LEXICONS_URL =
    `https://raw.githubusercontent.com/STEPBible/STEPBible-Data/${stepBibleRevision}`;

/**
 * The interlinear source files that are downloaded by the fetch-interlinear command.
 */
export const INTERLINEAR_SOURCES = [
    {
        file: 'bsb_tables.tsv',
        url: 'https://bereanbible.com/bsb_tables.tsv',
        // Smaller files are error pages that were served with a success status.
        minBytes: 50e6,
    },
    {
        file: 'stepbible/tbesh.txt',
        url: `${STEPBIBLE_LEXICONS_URL}/Lexicons/TBESH%20-%20Translators%20Brief%20lexicon%20of%20Extended%20Strongs%20for%20Hebrew%20-%20STEPBible.org%20CC%20BY.txt`,
        minBytes: 1e6,
    },
    {
        file: 'stepbible/tbesg.txt',
        url: `${STEPBIBLE_LEXICONS_URL}/Lexicons/TBESG%20-%20Translators%20Brief%20lexicon%20of%20Extended%20Strongs%20for%20Greek%20-%20STEPBible.org%20CC%20BY.txt`,
        minBytes: 1e6,
    },
    {
        // The repository has no LICENSE file. The README states the CC BY 4.0 license.
        file: 'stepbible/README.md',
        url: `${STEPBIBLE_LEXICONS_URL}/README.md`,
        minBytes: 1e3,
    },
];

/**
 * Fetches the interlinear sources (the Berean interlinear table and the STEPBible lexicons) and places them in the given directory.
 * Each file is downloaded to a temporary path and moved into place once it has been checked, so a failed download never leaves a partial file behind.
 * @param dir The directory that the files should be placed in.
 */
export async function fetchInterlinear(dir: string) {
    const logger = log.getLogger();

    await Promise.all(
        INTERLINEAR_SOURCES.map(async ({ file, url, minBytes }) => {
            const fullPath = path.resolve(dir, file);
            const partPath = `${fullPath}.part`;
            await mkdir(path.dirname(fullPath), { recursive: true });
            try {
                await downloadFile(url, partPath);
                const { size } = await stat(partPath);
                if (size < minBytes) {
                    throw new Error(
                        `Downloaded ${url} is only ${size} bytes, expected at least ${minBytes} (possibly an HTML error page).`
                    );
                }
                if (file.startsWith('stepbible/tbes')) {
                    verifyLexicon(file, await readFile(partPath));
                }
                await rename(partPath, fullPath);
                logger.log(`Saved ${file} (${(size / 1e6).toFixed(1)} MB)`);
            } catch (err) {
                await rm(partPath, { force: true });
                throw err;
            }
        })
    );
}

/**
 * Imports the interlinear and lexicon datasets from the given directory into the database.
 * The directory should contain the files that are downloaded by the fetch-interlinear command.
 * @param dir The directory that the interlinear source files are located in.
 * @param options The options.
 */
export async function importInterlinear(
    dir: string,
    options: ImportTranslationOptions
) {
    const datasets = await loadInterlinearDatasets(dir);

    const db = await database.getDb(options.db);
    try {
        importDatasetOutput(db, {
            translations: [],
            commentaries: [],
            datasets,
        });
    } finally {
        db.close();
    }
}

/**
 * Loads the interlinear source files from the given directory and generates the interlinear and lexicon datasets for them.
 * @param dir The directory that the interlinear source files are located in.
 */
export async function loadInterlinearDatasets(
    dir: string
): Promise<DatasetDataset[]> {
    const logger = log.getLogger();

    async function readSourceFile(name: string): Promise<string> {
        const filePath = path.resolve(dir, name);
        if (!existsSync(filePath)) {
            throw new Error(
                `Could not find ${name} in ${dir}. Run the fetch-interlinear command first.`
            );
        }
        return await readFile(filePath, 'utf-8');
    }

    const files: interlinear.InterlinearFiles = {
        berean: await readSourceFile('bsb_tables.tsv'),
        tbesh: await readSourceFile('stepbible/tbesh.txt'),
        tbesg: await readSourceFile('stepbible/tbesg.txt'),
    };

    logger.log('Generating the interlinear datasets...');
    const datasets = interlinear.generateDatasetsFromInterlinear(files);

    const [words, lexicon] = datasets;
    logger.log(
        `Generated ${words.books.length} books and ` +
            `${words.books.reduce((n, b) => n + b.chapters.length, 0)} chapters of interlinear words, ` +
            `and ${lexicon.lexicon?.length ?? 0} lexicon entries.`
    );

    return datasets;
}

/**
 * Fetches the History Globe open data (the places and the verse files of every book) and places it in the given directory.
 * @param dir The directory that the files should be placed in.
 */
export async function fetchHistoryGlobe(dir: string) {
    const logger = log.getLogger();

    // Every file is downloaded to a temporary path first and moved into place only once
    // all of them have been downloaded and checked, with the index (which lists the books) last.
    // So a failed fetch never leaves a partial file, or a new index next to old verse files, behind.
    const downloaded: string[] = [];
    async function fetchJsonFile(file: string): Promise<any> {
        const url = `${historyGlobe.HISTORY_GLOBE_API_URL}/${file}`;
        const partPath = `${path.resolve(dir, file)}.part`;
        await mkdir(path.dirname(partPath), { recursive: true });
        downloaded.push(file);
        await downloadFile(url, partPath);
        // Error pages that were served with a success status are not valid JSON.
        return JSON.parse(await readFile(partPath, 'utf-8'));
    }

    let books: string[];
    try {
        const index = await fetchJsonFile('index.json');
        books = index.books;
        if (!Array.isArray(books) || books.length <= 0) {
            throw new Error(
                'The History Globe index.json does not list any books.'
            );
        }
        const unknownBooks = books.filter(
            (book) => !theographic.osisBookMap.has(book)
        );
        if (unknownBooks.length > 0) {
            throw new Error(
                `The History Globe index.json lists unknown books: ${unknownBooks.join(', ')}`
            );
        }
        await fetchJsonFile('places.json');
        // Wait for every download to settle, so none is still writing when the files are removed.
        const results = await Promise.allSettled(
            books.map((book) => fetchJsonFile(`verses/${book}.json`))
        );
        for (let result of results) {
            if (result.status === 'rejected') {
                throw result.reason;
            }
        }
    } catch (err) {
        for (let file of downloaded) {
            await rm(`${path.resolve(dir, file)}.part`, { force: true });
        }
        throw err;
    }

    for (let file of [...downloaded.slice(1), downloaded[0]]) {
        const fullPath = path.resolve(dir, file);
        await rename(`${fullPath}.part`, fullPath);
    }

    logger.log(
        `Saved the History Globe places and the verse files of ${books.length} books.`
    );
}

/**
 * Imports the History Globe places dataset from the given directory into the database.
 * The directory should contain the files that are downloaded by the fetch-history-globe command.
 * @param dir The directory that the History Globe files are located in.
 * @param options The options.
 */
export async function importHistoryGlobe(
    dir: string,
    options: ImportTranslationOptions
) {
    const historyGlobeDataset = await loadHistoryGlobeDataset(dir);

    const db = await database.getDb(options.db);
    try {
        importDatasetOutput(db, {
            translations: [],
            commentaries: [],
            datasets: [historyGlobeDataset],
        });
    } finally {
        db.close();
    }
}

/**
 * Loads the History Globe files from the given directory and generates the History Globe places dataset for them.
 * @param dir The directory that the History Globe files are located in.
 */
export async function loadHistoryGlobeDataset(
    dir: string
): Promise<DatasetDataset> {
    const logger = log.getLogger();

    async function readJsonFile(name: string): Promise<any> {
        const filePath = path.resolve(dir, name);
        if (!existsSync(filePath)) {
            throw new Error(
                `Could not find ${name} in ${dir}. Run the fetch-history-globe command first.`
            );
        }
        return JSON.parse(await readFile(filePath, 'utf-8'));
    }

    const index = await readJsonFile('index.json');
    if (
        !Array.isArray(index.books) ||
        !index.books.every((book: string) => theographic.osisBookMap.has(book))
    ) {
        throw new Error(
            `The index.json in ${dir} does not list valid books. Run the fetch-history-globe command again.`
        );
    }
    const files: historyGlobe.HistoryGlobeFiles = {
        places: await readJsonFile('places.json'),
        verses: {},
    };
    for (let book of index.books as string[]) {
        Object.assign(files.verses, await readJsonFile(`verses/${book}.json`));
    }

    logger.log('Generating the History Globe dataset...');
    const historyGlobeDataset =
        historyGlobe.generateDatasetFromHistoryGlobe(files);

    logger.log(`Generated ${historyGlobeDataset.places?.length ?? 0} places.`);
    return historyGlobeDataset;
}

/**
 * Imports the verse of the day dataset into the database.
 * The dataset is built into @helloao/tools, so it doesn't need to be fetched first.
 * @param options The options.
 */
export async function importVerseOfTheDay(options: ImportTranslationOptions) {
    const logger = log.getLogger();

    logger.log('Generating the verse of the day dataset...');
    const verseOfTheDayDataset = verseOfTheDay.generateVerseOfTheDayDataset();

    logger.log(
        `Generated ${verseOfTheDay.VERSES_OF_THE_DAY.length} verses in ${verseOfTheDayDataset.categories?.length ?? 0} categories.`
    );

    const db = await database.getDb(options.db);
    try {
        importDatasetOutput(db, {
            translations: [],
            commentaries: [],
            datasets: [verseOfTheDayDataset],
        });
    } finally {
        db.close();
    }
}

/**
 * The options for reviewing the verse of the day dataset.
 */
export interface ReviewVerseOfTheDayOptions {
    /**
     * Only include the verses in this category.
     */
    category?: string;

    /**
     * The format to print the verses in. Defaults to "table".
     */
    format?: VerseOfTheDayReviewFormat;

    /**
     * The maximum width of a line in the table format.
     * Defaults to the width of the terminal (or 120 when it isn't a terminal).
     */
    width?: number;
}

/**
 * Prints the verses of the verse of the day dataset, with their categories and their text in the translation
 * that is stored in the given directory, so that the list can be reviewed.
 * @param dir The directory that contains the USFM (or USX) files of the translation. e.g. "./bible/bsb"
 * @param options The options.
 */
export async function reviewVerseOfTheDay(
    dir: string,
    options: ReviewVerseOfTheDayOptions = {}
) {
    const format = options.format ?? 'table';
    if (!['table', 'markdown', 'csv'].includes(format)) {
        throw new Error(
            `Unknown format "${format}". Use "table", "markdown", or "csv".`
        );
    }

    let verses = verseOfTheDay.VERSES_OF_THE_DAY;
    if (options.category) {
        const categories: string[] = [
            ...verseOfTheDay.VERSE_OF_THE_DAY_CATEGORIES,
            ...verseOfTheDay.VERSE_OF_THE_DAY_HOLIDAY_IDS,
        ];
        const category = options.category;
        if (!categories.includes(category)) {
            throw new Error(
                `Unknown category "${options.category}". Use one of: ${categories.join(', ')}.`
            );
        }
        verses = verses.filter((v) =>
            (v.categories as string[]).includes(category)
        );
    }

    const parser = new DOMParser();
    globalThis.DOMParser = DOMParser as any;
    globalThis.Element = Element as any;
    globalThis.Node = Node as any;

    // Only the verse text is needed, so the translation's own metadata isn't loaded.
    const files = await loadTranslationFiles(path.resolve(dir), {
        id: 'review',
        name: 'review',
        englishName: 'review',
        shortName: 'review',
        language: 'eng',
        direction: 'ltr',
        licenseUrl: '',
        website: '',
    });
    if (!files || files.length <= 0) {
        throw new Error(`Could not find any translation files in ${dir}.`);
    }

    const texts = getVerseTexts(generateDataset(files, parser as any));
    const rows = createReviewRows(verses, texts);
    const width = options.width ?? process.stdout.columns ?? 120;

    process.stdout.write(formatReviewRows(rows, format, width) + '\n');

    // The summary goes to stderr so that the output can be piped to a file.
    const missing = rows.filter((r) => r.text === null);
    process.stderr.write(
        `${rows.length} verses${options.category ? ` in the ${options.category} category` : ''}.\n`
    );
    if (missing.length > 0) {
        process.stderr.write(
            `${missing.length} verses were not found in the translation: ${missing.map((r) => r.reference).join(', ')}\n`
        );
    }
}

/**
 * A single chapter's worth of audio timing data to import.
 */
export interface AudioTimingRecord {
    /**
     * The ID of the translation.
     */
    translationId: string;

    /**
     * The ID of the book.
     */
    bookId: string;

    /**
     * The number of the chapter.
     */
    chapterNumber: number;

    /**
     * The reader that the timings are for.
     */
    reader: string;

    /**
     * The times (in seconds) that each verse starts, in verse order.
     */
    verses: number[];
}

/**
 * Imports chapter audio timing data from the given JSON file into the database in the
 * current working directory.
 *
 * The file should contain an array of records: `{ translationId, bookId, chapterNumber, reader, verses }`
 * where `verses` is an array of numbers (seconds) - one per verse in the chapter, in order.
 * @param file The path to the JSON file to import.
 * @param options The options.
 */
export async function importAudioTimings(
    file: string,
    options: ImportTranslationOptions
): Promise<void> {
    const logger = log.getLogger();
    const records: AudioTimingRecord[] = JSON.parse(
        await readFile(file, 'utf-8')
    );

    const db = await database.getDb(options.db);
    try {
        const importTimings = db.transaction(() => {
            for (let record of records) {
                database.upsertChapterAudioTiming(
                    db,
                    record.translationId,
                    record.bookId,
                    record.chapterNumber,
                    record.reader,
                    record.verses
                );
            }
        });
        importTimings();
        logger.log(`Imported ${records.length} audio timing records.`);

        // The translation hashes include the audio timings,
        // so they need to be updated for the timings to be picked up by uploads.
        database.updateTranslationHashes(db, [
            ...new Set(records.map((r) => r.translationId)),
        ]);
    } finally {
        db.close();
    }
}

export interface ImportTextsOptions {
    /**
     * The database to import the texts into.
     */
    db?: string | null;

    /**
     * Check the texts and report what would be imported, without changing the database.
     */
    dryRun?: boolean;
}

/**
 * Imports the author texts (sermons, talks, essays) in the given directory into the database.
 * Every author in the directory replaces the stored author with the same ID. Other stored authors are kept.
 *
 * The directory has one subdirectory per author:
 * {author}/author.json, {author}/{id}/text.json, {author}/{id}/{n}.txt and {author}/{id}/{n}.{audio}.timings.json.
 * Everything is checked before anything is imported, and every problem is reported at once.
 * @param dir The directory.
 * @param options The options.
 */
export async function importTexts(
    dir: string,
    options: ImportTextsOptions = {}
): Promise<void> {
    const logger = log.getLogger();
    const { authors, warnings } = await loadAuthorTextsSource(dir);
    for (let warning of warnings) {
        logger.warn(warning);
    }

    const texts = authors.reduce((n, a) => n + a.texts.length, 0);
    const parts = authors.reduce(
        (n, a) => n + a.texts.reduce((m, t) => m + t.parts.length, 0),
        0
    );
    logger.log(
        `Found ${authors.length} authors, ${texts} texts and ${parts} parts.`
    );
    if (options.dryRun) {
        return;
    }

    const db = await database.getDb(options.db);
    try {
        const importAll = db.transaction(() => {
            insertAuthors(db, authors);
            updateAuthorHashes(db);
        });
        importAll();
        logger.log(`Imported ${authors.length} authors.`);
    } finally {
        db.close();
    }
}

export interface ImportAudioTimingsFolderOptions {
    /**
     * The database to import the timings into.
     */
    db?: string | null;

    /**
     * The ID of the translation that the timings are for. (e.g. "BSB")
     */
    translation: string;

    /**
     * The reader (audio version) that the timings are for. (e.g. "souer")
     */
    reader: string;

    /**
     * Only import these books (USFM IDs, e.g. ["GEN", "EXO"]). If omitted, every book file in the folder is imported.
     */
    books?: string[];

    /**
     * Check the timings against the translation and report what would be imported, without writing to the database.
     */
    dryRun?: boolean;
}

/**
 * Imports a folder of per-book audio timing files (one narrator's `<book>.biblejson` files, as in
 * https://github.com/New-York-Chinese-Seventh-day-Adventist/sda-church-app/tree/main/assets/bible/audio-timings)
 * into the database.
 *
 * Those files index each chapter's start times by verse number. They are converted into one time per verse
 * in the order of the translation's verses in the database. A chapter whose times don't line up with the
 * translation's verses is skipped and reported.
 * @param dir The folder that contains the `<book>.biblejson` files.
 * @param options The options.
 */
export async function importAudioTimingsFolder(
    dir: string,
    options: ImportAudioTimingsFolderOptions
): Promise<void> {
    const logger = log.getLogger();
    if (!options.translation) {
        throw new Error('A translation is required. Use --translation <id>.');
    }
    if (!options.reader) {
        throw new Error('A reader is required. Use --reader <reader>.');
    }

    const onlyBooks = options.books?.length
        ? new Set(options.books.map((b) => b.toUpperCase()))
        : null;
    const files = (await readdir(dir))
        .filter((f) => extname(f).toLowerCase() === '.biblejson')
        .filter(
            (f) =>
                !onlyBooks ||
                onlyBooks.has(basename(f, extname(f)).toUpperCase())
        )
        .sort();
    if (files.length === 0) {
        throw new Error(`No .biblejson files were found in ${dir}.`);
    }

    const db = await database.getDb(options.db);
    try {
        const translation = db
            .prepare('SELECT id FROM Translation WHERE id = ?;')
            .get(options.translation);
        if (!translation) {
            throw new Error(
                `The translation "${options.translation}" is not in the database.`
            );
        }

        const getVerseNumbers = db.prepare(
            'SELECT chapterNumber, number FROM ChapterVerse WHERE translationId = ? AND bookId = ? ORDER BY chapterNumber ASC, number ASC;'
        );

        const records: AudioTimingRecord[] = [];
        const skipped: string[] = [];
        for (let file of files) {
            const bookId = basename(file, extname(file)).toUpperCase();
            let book: VerseNumberedAudioTimingsBook;
            try {
                book = parseVerseNumberedAudioTimingsBook(
                    await readFile(path.resolve(dir, file), 'utf-8')
                );
            } catch (err) {
                throw new Error(`${file}: ${(err as Error).message}`);
            }

            const verseNumbersByChapter = new Map<number, number[]>();
            for (let row of getVerseNumbers.all(
                options.translation,
                bookId
            ) as { chapterNumber: number; number: number }[]) {
                let list = verseNumbersByChapter.get(row.chapterNumber);
                if (!list) {
                    list = [];
                    verseNumbersByChapter.set(row.chapterNumber, list);
                }
                list.push(row.number);
            }
            if (verseNumbersByChapter.size === 0) {
                skipped.push(
                    `${bookId}: the book is not in ${options.translation}`
                );
                continue;
            }

            book.chapters.forEach((times, chapterNumber) => {
                if (chapterNumber === 0 || !times) {
                    return;
                }
                const verseNumbers = verseNumbersByChapter.get(chapterNumber);
                if (!verseNumbers) {
                    skipped.push(
                        `${bookId} ${chapterNumber}: the chapter is not in ${options.translation}`
                    );
                    return;
                }
                const result = toVerseOrderTimings(verseNumbers, times);
                if (result.error !== undefined) {
                    skipped.push(`${bookId} ${chapterNumber}: ${result.error}`);
                    return;
                }
                records.push({
                    translationId: options.translation,
                    bookId,
                    chapterNumber,
                    reader: options.reader,
                    verses: result.verses,
                });
            });
        }

        if (skipped.length > 0) {
            logger.warn(
                `Skipped ${skipped.length} chapter(s) or book(s):\n  ${skipped.join('\n  ')}`
            );
        }

        if (options.dryRun) {
            logger.log(
                `Dry run: would import ${records.length} chapters of audio timings for ${options.translation}/${options.reader}.`
            );
            return;
        }

        const importTimings = db.transaction(() => {
            for (let record of records) {
                database.upsertChapterAudioTiming(
                    db,
                    record.translationId,
                    record.bookId,
                    record.chapterNumber,
                    record.reader,
                    record.verses
                );
            }
        });
        importTimings();
        logger.log(
            `Imported ${records.length} chapters of audio timings for ${options.translation}/${options.reader}.`
        );

        if (records.length > 0) {
            // The translation hashes include the audio timings,
            // so they need to be updated for the timings to be picked up by uploads.
            database.updateTranslationHashes(db, [options.translation]);
        }
    } finally {
        db.close();
    }
}

export interface FetchTranslationsOptions {
    /**
     * Fetch all translations. If omitted, only undownloaded translations will be fetched.
     */
    all?: boolean;
}

/**
 * Fetches the specified audio translations and places them in the given directory.
 * Translations should be in the format "translationId/audioId". e.g. "BSB/gilbert"
 * @param dir The directory that the translations should be placed in.
 * @param translations The translations that should be downloaded.
 * @param options The options.
 */
export async function fetchAudio(
    dir: string,
    translations: string[],
    options: FetchTranslationsOptions = {}
): Promise<void> {
    const logger = log.getLogger();
    for (let translation of translations) {
        const [translationId, reader] = translation.split('/');
        const generator =
            KNOWN_AUDIO_TRANSLATIONS.get(translationId)?.get(reader);

        if (!generator) {
            logger.warn('Unknown translation:', translation);
            continue;
        }

        for (let [bookId, chapters] of bookChapterCountMap) {
            for (let chapter = 1; chapter <= chapters; chapter++) {
                const url = generator(bookId, chapter);
                const ext = extname(url);

                const [translationId, reader] = translation.split('/');

                const name = `${chapter}.${reader}${ext}`;
                const fullPath = path.resolve(
                    dir,
                    'audio',
                    translationId,
                    bookId,
                    name
                );

                if (!options.all && (await exists(fullPath))) {
                    continue;
                }

                await downloadFile(url, fullPath);
            }
        }
    }
}

/**
 * Generates the translation files directly from the translations stored in the given input directory.
 * @param input The input directory that the translations are stored in.
 * @param dest The destination to upload the API files to.
 * @param options The options for the generation.
 */
export async function generateTranslationsFiles(
    input: string,
    dest: string,
    options: UploadApiFromDatabaseOptions
): Promise<void> {
    const parser = new DOMParser();
    globalThis.DOMParser = DOMParser as any;
    globalThis.Element = Element as any;
    globalThis.Node = Node as any;

    const dirs = await readdir(path.resolve(input));
    const batchSize =
        typeof options.batchSize === 'number'
            ? options.batchSize
            : parseInt(options.batchSize);
    for (let b of batch(dirs, batchSize)) {
        const files = await loadTranslationsFiles(b);
        const dataset = generateDataset(files, parser as any);
        await serializeAndUploadDatasets(
            dest,
            toAsyncIterable([dataset]),
            options
        );
    }
}

/**
 * Helper function to check if a translation ID matches a source
 */
function matchesTranslation(
    translationQuery: string,
    source: EBibleSource
): boolean {
    const lowerQuery = translationQuery.toLowerCase();
    const lowerSourceId = source.id.toLowerCase();
    const lowerTranslationId = source.translationId.toLowerCase();

    const exactMatch =
        translationQuery === source.translationId ||
        translationQuery === source.id;
    const caseInsensitiveMatch =
        lowerQuery === lowerTranslationId || lowerQuery === lowerSourceId;
    const partialMatch =
        lowerSourceId.includes(lowerQuery) ||
        lowerTranslationId.includes(lowerQuery);

    return exactMatch || caseInsensitiveMatch || partialMatch;
}

/**
 * Determines whether the given eBible source is in the given ignore list.
 * The ignore list can contain eBible IDs or API translation IDs.
 */
/**
 * Uses the books of eBible's copy of a translation that was downloaded before, if it is in the given directory.
 * The copy is only used if it has as many books in each part of the Bible as eBible's catalog says, so that an outdated copy isn't used.
 */
async function useDownloadedEBibleBooks(
    choice: SourceChoice,
    dir: string
): Promise<void> {
    if (!isEBibleCopy(dir)) return;
    const books = await readTranslationBooks(dir);
    if (!books) return;
    const copy = copyBooksFromList(books);
    if (
        copy.OT === choice.ebible.OT &&
        copy.NT === choice.ebible.NT &&
        copy.DC === choice.ebible.DC
    ) {
        choice.ebible.books = copy.books;
    }
}

/**
 * Clears the download records of the given eBible and fetch.bible translations, so that they are downloaded again when they are next chosen.
 */
async function clearDownloadRecords(
    options: { useDatabase?: boolean; db?: string | null },
    ids: { EBibleSource: string[]; FetchBibleSource: string[] }
): Promise<void> {
    if (
        options.useDatabase === false ||
        (ids.EBibleSource.length === 0 && ids.FetchBibleSource.length === 0)
    ) {
        return;
    }
    const db = await database.getDb(options.db);
    try {
        const clearEBible = db.prepare(
            'UPDATE EBibleSource SET usfmDownloadDate = NULL, usfmDownloadPath = NULL WHERE id = @id;'
        );
        const clearFetchBible = db.prepare(
            'UPDATE FetchBibleSource SET downloadDate = NULL, downloadPath = NULL WHERE id = @id;'
        );
        db.transaction(() => {
            for (const id of ids.EBibleSource) clearEBible.run({ id });
            for (const id of ids.FetchBibleSource) clearFetchBible.run({ id });
        })();
    } finally {
        db.close();
    }
}

function isEBibleSourceIgnored(
    source: EBibleSource,
    ignorelist: string[]
): boolean {
    return (
        ignorelist.includes(source.id) ||
        ignorelist.includes(source.translationId)
    );
}

/**
 * Groups sources by which translation query they match
 */
function groupSourcesByTranslation(
    sources: EBibleSource[],
    translationQueries: string[]
): Map<string, EBibleSource[]> {
    const groups = new Map<string, EBibleSource[]>();

    for (const query of translationQueries) {
        const matchingSources = sources.filter((source) =>
            matchesTranslation(query, source)
        );
        if (matchingSources.length > 0) {
            groups.set(query, matchingSources);
        }
    }

    return groups;
}

/**
 * Handles source selection for a single translation query
 */
async function selectSourcesForTranslation(
    translationQuery: string,
    sources: EBibleSource[]
): Promise<EBibleSource[]> {
    const logger = log.getLogger();
    if (sources.length === 0) {
        logger.log(`No sources found for translation: ${translationQuery}`);
        return [];
    }

    if (sources.length === 1) {
        logger.log(
            `Found 1 source for '${translationQuery}': ${sources[0].id} -> ${sources[0].translationId} | ${sources[0].title}`
        );
        logger.log(`Automatically selecting: ${sources[0].id}`);
        return sources;
    }

    // Multiple sources found - prompt user
    logger.log(`\nFound ${sources.length} sources for '${translationQuery}':`);
    sources.forEach((source, index) => {
        logger.log(
            `  ${index + 1}. ${source.id} -> ${source.translationId} | ${source.title} | ${source.languageCode}`
        );
    });

    const SELECT_ALL_VALUE = -1;
    const choices = [
        ...sources.map((source, index) => ({
            name: `${source.id} -> ${source.translationId} | ${source.title} | ${source.languageCode}`,
            value: index,
            checked: false,
        })),
        { name: 'Select All', value: SELECT_ALL_VALUE, checked: false },
    ];

    const selectedIndices: number[] = await checkbox({
        message: `Select sources for '${translationQuery}' (use space to select, enter to confirm):`,
        choices: choices,
        validate: (choices: readonly { value: number }[]) => {
            if (choices.length === 0) {
                return 'Please select at least one source or "Select All"';
            }
            return true;
        },
    });

    // Handle selection
    if (selectedIndices.includes(SELECT_ALL_VALUE)) {
        logger.log(
            `Selected all ${sources.length} sources for '${translationQuery}'.`
        );
        return sources;
    } else {
        const selectedSources = selectedIndices
            .filter((index: number) => index !== SELECT_ALL_VALUE)
            .map((index: number) => sources[index]);
        logger.log(
            `Selected ${selectedSources.length} sources for '${translationQuery}'.`
        );
        return selectedSources;
    }
}

/**
 * Downloads and processes USFM files from eBible.org.
 * Can optionally convert to USX3 format and/or track in database.
 */
export async function sourceTranslations(
    outputDir: string,
    translations?: string[],
    options: SourceTranslationsOptions = {}
): Promise<SourceTranslationsResult> {
    const logger = log.getLogger();
    let {
        convertToUsx3 = false,
        useDatabase = true, // Default to true
        bibleMultiConverterPath,
        overwrite = false,
        conversionConcurrency = DEFAULT_CONVERSION_CONCURRENCY,
        javaMaxMemory,
    } = options;

    const result: SourceTranslationsResult = {
        downloaded: [],
        failed: [],
        unavailable: [],
    };

    let ebibleSources = options.sources;
    if (!ebibleSources) {
        logger.log('Fetching eBible metadata...');
        ebibleSources = await fetchEBibleMetadata();
    }
    logger.log(`Total eBible sources found: ${ebibleSources.length}`);

    logger.log('');
    if (useDatabase) {
        logger.log('DATABASE TRACKING: ENABLED');
        logger.log('   • Will check existing downloads in database');
        logger.log('   • Will skip already downloaded sources');
        logger.log('   • Will update database with download information');
    } else {
        logger.log('DATABASE TRACKING: DISABLED');
        logger.log('   • All matching sources will be processed');
        logger.log('   • No database filtering or updates will be performed');
        logger.log('   • Downloads may overwrite existing files');
    }
    logger.log('');

    // Basic source validation and translation matching
    let filteredSources = ebibleSources.filter((source) => {
        if (!source.FCBHID) {
            return false;
        }
        // If translations are specified, must match at least one
        if (
            translations &&
            translations.length > 0 &&
            !translations.some((t) => matchesTranslation(t, source))
        ) {
            return false;
        }

        return true;
    });

    let db: any = null;
    let sourceExists: any = null;
    let sourceUpsert: any = null;

    const ignorelist = [
        ...new Set([
            ...(await readIgnorelist(outputDir)),
            ...(options.ignorelist ?? []),
            // Translations whose Wordproject copy replaces this source's copy (like amh_amh).
            ...WORDPROJECT_REPLACED_TRANSLATION_IDS,
        ]),
    ];
    if (ignorelist.length > 0) {
        logger.log(`Applying ignorelist: ${ignorelist.length} entries`);
        filteredSources = filteredSources.filter(
            (source) => !isEBibleSourceIgnored(source, ignorelist)
        );
    }

    // Database-based filtering (if database is enabled)
    if (useDatabase) {
        if (!overwrite) {
            // overwrite existing files
            overwrite = true;
            console.warn(
                'Overwriting files is enabled due to database tracking.'
            );
        }

        logger.log('Connecting to database for download tracking...');
        db = await database.getDb(options.db);
        sourceExists = db.prepare(
            'SELECT usfmZipEtag, usfmDownloadDate, usfmPreprocessingVersion FROM EBibleSource WHERE id = @id AND sha256 = @sha256;'
        );
        let skippedByDatabase = 0;
        let sourcesChecked = 0;
        let notDownloaded = 0;
        let outdatedConversion = 0;

        filteredSources = filteredSources.filter((source) => {
            const existingSource = sourceExists.get(source) as {
                usfmZipEtag: string;
                usfmDownloadDate: string;
                usfmPreprocessingVersion: number | null;
            };
            sourcesChecked++;
            if (existingSource) {
                if (
                    !existingSource.usfmDownloadDate ||
                    !existsSync(path.resolve(outputDir, source.translationId))
                ) {
                    // Not downloaded yet, or downloaded to a different directory
                    notDownloaded++;
                    return true;
                }
                source.usfmZipEtag = existingSource.usfmZipEtag;
                source.usfmDownloadDate =
                    existingSource.usfmDownloadDate as any;

                if (
                    convertToUsx3 &&
                    isUsfmPreprocessingOutdated(
                        existingSource.usfmPreprocessingVersion
                    )
                ) {
                    // Converted before the current USFM preprocessing (or not converted at all)
                    outdatedConversion++;
                    return true;
                }

                // If specific translations were requested, include sources that match
                if (
                    translations &&
                    translations.length > 0 &&
                    translations.some((t) => matchesTranslation(t, source))
                ) {
                    return true;
                }

                skippedByDatabase++;
                return false;
            }

            return true;
        });

        if (skippedByDatabase > 0) {
            logger.log(
                `Database filtering: Skipped ${skippedByDatabase} already downloaded sources.`
            );
        } else {
            logger.log(`Database filtering: No sources were skipped.`);
        }

        logger.log(`Database filtering:`);
        logger.log(`   • Checked: ${sourcesChecked}`);
        logger.log(`   • Skipped: ${skippedByDatabase}`);
        logger.log(`   • New: ${notDownloaded}`);
        logger.log(`   • Outdated USX3 conversion: ${outdatedConversion}`);
        logger.log(
            `   • Needs Update: ${filteredSources.length - notDownloaded - outdatedConversion}`
        );

        sourceUpsert = db.prepare(`INSERT INTO EBibleSource(
            id, translationId, title, shortTitle, languageCode, textDirection, copyright, description,
            oldTestamentBooks, oldTestamentChapters, oldTestamentVerses,
            newTestamentBooks, newTestamentChapters, newTestamentVerses,
            apocryphaBooks, apocryphaChapters, apocryphaVerses,
            redistributable, sourceDate, updateDate, usfmDownloadDate,
            usfmDownloadPath, sha256, usfmZipUrl, usfmZipEtag, FCBHID, usfmPreprocessingVersion
        ) VALUES (
            @id, @translationId, @title, @shortTitle, @languageCode, @textDirection, @copyright, @description,
            @oldTestamentBooks, @oldTestamentChapters, @oldTestamentVerses,
            @newTestamentBooks, @newTestamentChapters, @newTestamentVerses,
            @apocryphaBooks, @apocryphaChapters, @apocryphaVerses,
            @redistributable, @sourceDate, @updateDate, @usfmDownloadDate,
            @usfmDownloadPath, @sha256, @usfmZipUrl, @usfmZipEtag, @FCBHID, @usfmPreprocessingVersion
        ) ON CONFLICT(id) DO UPDATE SET
            translationId = excluded.translationId, title = excluded.title, shortTitle = excluded.shortTitle,
            languageCode = excluded.languageCode, textDirection = excluded.textDirection, copyright = excluded.copyright,
            description = excluded.description, oldTestamentBooks = excluded.oldTestamentBooks,
            oldTestamentChapters = excluded.oldTestamentChapters, oldTestamentVerses = excluded.oldTestamentVerses,
            newTestamentBooks = excluded.newTestamentBooks, newTestamentChapters = excluded.newTestamentChapters,
            newTestamentVerses = excluded.newTestamentVerses, apocryphaBooks = excluded.apocryphaBooks,
            apocryphaChapters = excluded.apocryphaChapters, apocryphaVerses = excluded.apocryphaVerses,
            redistributable = excluded.redistributable, sourceDate = excluded.sourceDate,
            updateDate = excluded.updateDate, usfmDownloadDate = excluded.usfmDownloadDate,
            usfmDownloadPath = excluded.usfmDownloadPath, sha256 = excluded.sha256,
            usfmZipUrl = excluded.usfmZipUrl, usfmZipEtag = excluded.usfmZipEtag,
            FCBHID = excluded.FCBHID, usfmPreprocessingVersion = excluded.usfmPreprocessingVersion;
        `);
    } else {
        logger.log('Database connection skipped (tracking disabled)');
    }

    logger.log(`Found ${filteredSources.length} sources to process`);

    // Handle source selection based on whether specific translations were requested
    let selectedSources: EBibleSource[] = [];

    if (translations && translations.length > 0) {
        const sourceGroups = groupSourcesByTranslation(
            filteredSources,
            translations
        );

        if (sourceGroups.size === 0) {
            logger.log(
                'No matching sources found for any of the specified translations.'
            );
            logger.log(
                'Tip: Use the "list-ebible-translations" command to find available translations.'
            );
            return result;
        }

        logger.log(`Processing ${sourceGroups.size} translation(s)...\n`);

        for (const [translationQuery, sources] of sourceGroups) {
            const selected = await selectSourcesForTranslation(
                translationQuery,
                sources
            );
            selectedSources.push(...selected);
        }

        if (selectedSources.length === 0) {
            logger.log('No sources selected for download.');
            return result;
        }

        logger.log(
            `\nTotal selected: ${selectedSources.length} sources from ${sourceGroups.size} translation(s).`
        );
    } else {
        // No specific translations requested - use all filtered sources
        selectedSources = filteredSources;
        if (selectedSources.length === 0) {
            logger.log('No sources found.');
            return result;
        }
    }

    // temporary directory path for USFM downloads
    const tempDir = path.join(
        tmpdir(),
        'bible-api',
        'ebible',
        'usfm-downloads'
    );

    try {
        const downloadBatches: EBibleSource[][] = [];
        const downloadBatchSize = 50;

        while (selectedSources.length > 0) {
            downloadBatches.push(selectedSources.splice(0, downloadBatchSize));
        }

        let numDownloaded = 0;
        let numErrored = 0;
        let numConverted = 0;
        let conversionsNeeded: Array<{
            tempPath: string;
            outputPath: string;
            source: EBibleSource;
        }> = [];
        // Try to find BibleMultiConverter.jar
        let jarPath = convertToUsx3
            ? await findBibleMultiConverterJar(bibleMultiConverterPath)
            : null;

        if (!jarPath && convertToUsx3) {
            jarPath = await promptForBibleMultiConverter();
        }

        if (!jarPath && convertToUsx3) {
            logger.error(
                'BibleMultiConverter JAR not found. Cannot convert USFM to USX3.'
            );
            printConversionInstructions();
            return result;
        }

        console.log(
            `Processing ${downloadBatches.length} batches of ${downloadBatchSize} sources each.`
        );

        for (let i = 0; i < downloadBatches.length; i++) {
            const sources = downloadBatches[i];
            logger.log(
                `Processing batch ${i + 1} of ${downloadBatches.length}`
            );
            await Promise.all(
                sources.map(async (source) => {
                    try {
                        logger.log(`Processing: ${source.translationId}`);
                        let downloaded = false;

                        // Check if USFM zip file exists
                        const detailsPage = await fetch(
                            `https://ebible.org/Scriptures/details.php?id=${source.id}`
                        );
                        const detailsHtml = await detailsPage.text();
                        const hasUsfm = detailsHtml.includes(
                            `${source.id}_usfm.zip`
                        );

                        if (hasUsfm) {
                            const usfmZipUrl = `https://ebible.org/Scriptures/${source.id}_usfm.zip`;
                            source.usfmZipUrl = usfmZipUrl;

                            const usfmResult = await fetch(usfmZipUrl);

                            if (usfmResult.status === 404) {
                                source.usfmZipUrl = null;
                                result.unavailable.push(source.translationId);
                            } else if (usfmResult.status === 200) {
                                source.usfmZipEtag =
                                    usfmResult.headers.get('etag') || null;

                                // Use temp directory for USFM files if converting, otherwise use final output directory
                                const finalOutputPath = path.resolve(
                                    outputDir,
                                    source.translationId
                                );
                                const downloadDir = convertToUsx3
                                    ? path.resolve(
                                          tempDir,
                                          source.translationId
                                      )
                                    : path.resolve(
                                          outputDir,
                                          source.translationId
                                      );

                                if (overwrite) {
                                    if (existsSync(downloadDir)) {
                                        logger.log(
                                            `Overwriting existing directory: ${downloadDir}`
                                        );
                                        await rm(downloadDir, {
                                            recursive: true,
                                            force: true,
                                        });
                                    }

                                    if (existsSync(finalOutputPath)) {
                                        logger.log(
                                            `Overwriting existing directory: ${finalOutputPath}`
                                        );
                                        await rm(finalOutputPath, {
                                            recursive: true,
                                            force: true,
                                        });
                                    }
                                }

                                await mkdir(downloadDir, { recursive: true });
                                await mkdir(finalOutputPath, {
                                    recursive: true,
                                });

                                const reader = new BlobReader(
                                    await usfmResult.blob()
                                );
                                const zip = new ZipReader(reader);
                                const usfmFileCount = await unzipToDirectory(
                                    zip,
                                    downloadDir,
                                    overwrite,
                                    (entry) => entry.filename.endsWith('.usfm')
                                );

                                // Create metadata in output directory
                                await createMetadataJson(
                                    finalOutputPath,
                                    source,
                                    overwrite
                                );

                                if (convertToUsx3) {
                                    if (usfmFileCount > 0) {
                                        // convert USFM files to USX3 format
                                        conversionsNeeded.push({
                                            tempPath: downloadDir,
                                            outputPath: finalOutputPath,
                                            source,
                                        });
                                    } else {
                                        logger.warn(
                                            `No USFM files found for ${source.translationId}.`
                                        );
                                        result.unavailable.push(
                                            source.translationId
                                        );
                                    }
                                } else {
                                    source.usfmDownloadDate =
                                        DateTime.utc().toISO() as any;
                                    source.usfmDownloadPath = finalOutputPath;
                                }

                                numDownloaded++;
                                downloaded = true;
                            } else {
                                numErrored += 1;
                                result.failed.push(source.translationId);
                            }
                        } else {
                            logger.warn(
                                `No USFM zip found for ${source.translationId}. Skipping.`
                            );
                            numErrored++;
                            result.unavailable.push(source.translationId);
                            return;
                        }

                        if (!convertToUsx3 && downloaded) {
                            source.usfmDownloadDate =
                                DateTime.utc().toISO() as any;
                            source.usfmDownloadPath = outputDir;
                            source.usfmPreprocessingVersion = null;
                            if (sourceUpsert) {
                                sourceUpsert.run(source);
                            }
                            result.downloaded.push(source.translationId);
                        }
                    } catch (error) {
                        numErrored++;
                        result.failed.push(source.translationId);
                        logger.error(
                            `Error processing ${source.translationId}:`,
                            error
                        );
                    }
                })
            );
        }

        // Enhanced summary with database tracking info
        logger.log('');
        logger.log('DOWNLOAD SUMMARY:');
        logger.log(`   Downloaded: ${numDownloaded} sources`);
        logger.log(`   Errored: ${numErrored} sources`);
        logger.log('');

        if (convertToUsx3 && conversionsNeeded.length > 0) {
            logger.log(
                `${conversionsNeeded.length} translations need conversion to USX3.`
            );

            logger.log(`Starting automatic conversion using: ${jarPath}`);

            logger.log(
                `Running up to ${conversionConcurrency} conversions at once.`
            );

            await mapConcurrent(
                conversionsNeeded,
                conversionConcurrency,
                async ({ tempPath, outputPath, source }) => {
                    logger.log(`Converting ${source.translationId}...`);

                    const success = await convertUsfmToUsx3(
                        tempPath,
                        outputPath,
                        jarPath!,
                        { javaMaxMemory }
                    );

                    if (success) {
                        if (sourceUpsert) {
                            source.usfmDownloadDate =
                                DateTime.utc().toISO() as any;
                            source.usfmDownloadPath = outputPath;
                            source.usfmPreprocessingVersion =
                                USFM_PREPROCESSING_VERSION;
                            sourceUpsert.run(source);
                        }
                        numConverted++;
                        result.downloaded.push(source.translationId);
                    } else {
                        numErrored++;
                        result.failed.push(source.translationId);
                    }
                }
            );

            // Clean up temp directory
            if (tempDir && existsSync(tempDir)) {
                logger.log(`Cleaning up temporary directory: ${tempDir}`);
                await rm(tempDir, { recursive: true, force: true });
            }

            logger.log(`CONVERSION SUMMARY:`);
            logger.log(`   Converted: ${numConverted}`);
            logger.log(`   Errored: ${numErrored}`);
        } else {
            logger.log(
                'Conversion to USX3 was skipped or no conversions were needed.'
            );
        }
    } finally {
        if (db) {
            db.close();
        }
    }

    return result;
}

/**
 * Downloads translations from fetch.bible (https://fetch.bible).
 * Translations that are already provided by eBible are skipped, and changes are tracked in the database
 * so that only new and changed translations are downloaded.
 * Can optionally convert USFM files to USX3 format.
 * @param outputDir The directory that the translations should be downloaded to. Each translation is placed in a subdirectory named after its translation ID.
 * @param translations The translations that should be downloaded. If omitted, then all translations are downloaded.
 * @param options The options.
 */
export async function sourceFetchBibleTranslations(
    outputDir: string,
    translations?: string[],
    options: SourceFetchBibleTranslationsOptions = {}
): Promise<SourceTranslationsResult> {
    const logger = log.getLogger();
    const {
        convertToUsx3 = false,
        useDatabase = true,
        bibleMultiConverterPath,
        overwrite = false,
        includeEBible = false,
        conversionConcurrency = DEFAULT_CONVERSION_CONCURRENCY,
        javaMaxMemory,
    } = options;
    const hasTranslations = !!translations && translations.length > 0;

    const result: SourceTranslationsResult = {
        downloaded: [],
        failed: [],
        unavailable: [],
    };

    let catalog = options.catalog;
    if (!catalog) {
        logger.log('Fetching fetch.bible metadata...');
        catalog = await fetchFetchBibleCatalog(options);
    }
    logger.log(`Total fetch.bible sources found: ${catalog.length}`);

    let selected = catalog;
    if (hasTranslations) {
        selected = selected.filter((entry) =>
            translations.some((t) =>
                matchesFetchBibleTranslation(t, entry.source)
            )
        );
        if (selected.length === 0) {
            logger.log(
                'No matching fetch.bible sources found for any of the specified translations.'
            );
            logger.log(
                'Tip: Use the "list-fetch-bible-translations" command to find available translations.'
            );
            return result;
        }
    }

    const ignorelist = [
        ...new Set([
            ...(await readIgnorelist(outputDir)),
            ...(options.ignorelist ?? []),
            // Translations whose Wordproject copy replaces this source's copy (like amh_amh).
            ...WORDPROJECT_REPLACED_TRANSLATION_IDS,
        ]),
    ];
    if (ignorelist.length > 0) {
        logger.log(`Applying ignorelist: ${ignorelist.length} entries`);
        selected = selected.filter(
            (entry) => !isFetchBibleSourceIgnored(entry.source, ignorelist)
        );
    }

    let db: Database | null = null;
    const tempDir = path.join(
        tmpdir(),
        'bible-api',
        'fetch-bible',
        'usfm-downloads'
    );

    try {
        if (useDatabase) {
            logger.log('Connecting to database for download tracking...');
            db = await database.getDb(options.db);
        } else {
            logger.log('Database connection skipped (tracking disabled)');
        }

        if (!includeEBible) {
            const coverage = await loadDownloadedEBibleCoverage(
                db,
                options.ebibleDir
            );
            if (options.ebibleCoverage) {
                for (const id of options.ebibleCoverage.ebibleIds) {
                    coverage.ebibleIds.add(id);
                }
                for (const id of options.ebibleCoverage.translationIds) {
                    coverage.translationIds.add(id);
                }
            }

            // When eBible translations are kept in a separate directory, a translation that was downloaded
            // from fetch.bible and later downloaded from eBible would otherwise be in both directories.
            const separateEBibleDir =
                !!options.ebibleDir &&
                path.resolve(options.ebibleDir) !== path.resolve(outputDir);
            const clearDownload = db?.prepare(
                'UPDATE FetchBibleSource SET downloadDate = NULL, downloadPath = NULL WHERE id = @id;'
            );
            let removed = 0;

            const preferred = new Set(
                (options.preferredIds ?? []).map((id) => id.toLowerCase())
            );
            let providedByEBible = 0;
            selected = selected.filter((entry) => {
                if (preferred.has(entry.source.id.toLowerCase())) {
                    return true;
                }
                if (isCoveredByEBible(entry.source, coverage)) {
                    providedByEBible++;
                    const fetchBiblePath = path.resolve(
                        outputDir,
                        entry.source.translationId
                    );
                    const ebiblePath = path.resolve(
                        options.ebibleDir ?? outputDir,
                        entry.source.translationId
                    );
                    if (
                        separateEBibleDir &&
                        isFetchBibleTranslationDir(fetchBiblePath) &&
                        existsSync(ebiblePath) &&
                        !isFetchBibleTranslationDir(ebiblePath)
                    ) {
                        logger.log(
                            `Removing ${fetchBiblePath} because ${entry.source.translationId} is now provided by eBible (${ebiblePath}).`
                        );
                        rmSync(fetchBiblePath, {
                            recursive: true,
                            force: true,
                        });
                        clearDownload?.run({ id: entry.source.id });
                        removed++;
                    }
                    if (hasTranslations) {
                        logger.log(
                            `Skipping ${entry.source.id} because ${entry.source.translationId} is provided by eBible. Use --include-ebible to download it anyway.`
                        );
                    }
                    return false;
                }
                return true;
            });
            logger.log(
                `eBible reconciliation: Skipped ${providedByEBible} translations that are provided by eBible.`
            );
            if (removed > 0) {
                logger.log(
                    `eBible reconciliation: Removed ${removed} fetch.bible translations that are now provided by eBible.`
                );
            }
        }

        let sourceUpsert: Sql.Statement | null = null;
        const preferredIds = new Set(
            (options.preferredIds ?? []).map((id) => id.toLowerCase())
        );
        if (db) {
            const sourceExists = db.prepare(
                'SELECT sha256, gitTreeSha, downloadDate, downloadPath, usfmPreprocessingVersion FROM FetchBibleSource WHERE id = @id;'
            );
            let unchanged = 0;
            let newSources = 0;
            let changedSources = 0;
            let outdatedConversion = 0;

            selected = selected.filter((entry) => {
                const existing = sourceExists.get({ id: entry.source.id }) as
                    | {
                          sha256: string | null;
                          gitTreeSha: string | null;
                          downloadDate: string | null;
                          downloadPath: string | null;
                          usfmPreprocessingVersion: number | null;
                      }
                    | undefined;
                const outputPath = path.resolve(
                    outputDir,
                    entry.source.translationId
                );

                if (
                    !existing ||
                    !existing.downloadDate ||
                    existing.downloadPath !== outputPath ||
                    !existsSync(outputPath) ||
                    // The directory holds eBible's copy, which this one replaces
                    (preferredIds.has(entry.source.id.toLowerCase()) &&
                        !isFetchBibleTranslationDir(outputPath))
                ) {
                    newSources++;
                    return true;
                } else if (hasFetchBibleSourceChanged(existing, entry.source)) {
                    changedSources++;
                    return true;
                } else if (
                    convertToUsx3 &&
                    entry.source.sourceFormat === 'usfm' &&
                    isUsfmPreprocessingOutdated(
                        existing.usfmPreprocessingVersion
                    )
                ) {
                    // Converted before the current USFM preprocessing (or not converted at all)
                    outdatedConversion++;
                    return true;
                } else if (hasTranslations) {
                    // Explicitly requested translations are always re-downloaded
                    return true;
                }

                unchanged++;
                return false;
            });

            logger.log(`Database filtering:`);
            logger.log(`   • Skipped (unchanged): ${unchanged}`);
            logger.log(`   • New: ${newSources}`);
            logger.log(`   • Needs Update: ${changedSources}`);
            logger.log(`   • Outdated USX3 conversion: ${outdatedConversion}`);

            sourceUpsert = db.prepare(`INSERT INTO FetchBibleSource(
                id, translationId, languageCode, name, englishName, abbreviation, textDirection, year,
                ebibleId, sourceService, sourceFormat, sourceUpdated, sourceRevision,
                attribution, attributionUrl, gitCommitSha, gitTreeSha, downloadDate, downloadPath, sha256,
                usfmPreprocessingVersion
            ) VALUES (
                @id, @translationId, @languageCode, @name, @englishName, @abbreviation, @textDirection, @year,
                @ebibleId, @sourceService, @sourceFormat, @sourceUpdated, @sourceRevision,
                @attribution, @attributionUrl, @gitCommitSha, @gitTreeSha, @downloadDate, @downloadPath, @sha256,
                @usfmPreprocessingVersion
            ) ON CONFLICT(id) DO UPDATE SET
                translationId = excluded.translationId, languageCode = excluded.languageCode,
                name = excluded.name, englishName = excluded.englishName, abbreviation = excluded.abbreviation,
                textDirection = excluded.textDirection, year = excluded.year, ebibleId = excluded.ebibleId,
                sourceService = excluded.sourceService, sourceFormat = excluded.sourceFormat,
                sourceUpdated = excluded.sourceUpdated, sourceRevision = excluded.sourceRevision,
                attribution = excluded.attribution, attributionUrl = excluded.attributionUrl,
                gitCommitSha = excluded.gitCommitSha, gitTreeSha = excluded.gitTreeSha,
                downloadDate = excluded.downloadDate, downloadPath = excluded.downloadPath,
                sha256 = excluded.sha256, usfmPreprocessingVersion = excluded.usfmPreprocessingVersion;
            `);
        } else if (!overwrite) {
            const before = selected.length;
            selected = selected.filter((entry) => {
                const outputPath = path.resolve(
                    outputDir,
                    entry.source.translationId
                );
                if (!existsSync(outputPath)) {
                    return true;
                }
                // A translation that replaces eBible's copy is downloaded over it when they share a directory.
                return (
                    preferredIds.has(entry.source.id.toLowerCase()) &&
                    !isFetchBibleTranslationDir(outputPath)
                );
            });
            logger.log(
                `Skipped ${before - selected.length} translations that already exist in ${outputDir}. Use --overwrite to download them anyway.`
            );
        }

        logger.log(`Found ${selected.length} fetch.bible sources to process`);
        if (selected.length === 0) {
            return result;
        }

        let jarPath: string | null = null;
        const needsConversion =
            convertToUsx3 &&
            selected.some((entry) => entry.source.sourceFormat === 'usfm');
        if (needsConversion) {
            jarPath =
                (await findBibleMultiConverterJar(bibleMultiConverterPath)) ??
                (await promptForBibleMultiConverter());
            if (!jarPath) {
                logger.error(
                    'BibleMultiConverter JAR not found. Cannot convert USFM to USX3.'
                );
                printConversionInstructions();
                return result;
            }
        }

        const recordDownload = (
            entry: FetchBibleCatalogEntry,
            outputPath: string,
            converted: boolean
        ) => {
            entry.source.downloadDate = DateTime.utc().toISO() as any;
            entry.source.downloadPath = outputPath;
            entry.source.usfmPreprocessingVersion = converted
                ? USFM_PREPROCESSING_VERSION
                : null;
            sourceUpsert?.run(entry.source);
            result.downloaded.push(entry.source.translationId);
        };

        const conversionsNeeded: {
            tempPath: string;
            outputPath: string;
            entry: FetchBibleCatalogEntry;
        }[] = [];

        await mapConcurrent(selected, 5, async (entry) => {
            const { source } = entry;
            const format = source.sourceFormat;
            const outputPath = path.resolve(outputDir, source.translationId);
            const convert = format === 'usfm' && convertToUsx3;
            const downloadDir = convert
                ? path.resolve(tempDir, source.translationId)
                : outputPath;

            try {
                logger.log(
                    `Processing: ${source.id} -> ${source.translationId}`
                );

                if (entry.books.length === 0) {
                    logger.warn(
                        `No books found for ${source.translationId}. Skipping.`
                    );
                    result.unavailable.push(source.translationId);
                    return;
                }

                const metadata =
                    (await loadMetadataOverride(source.translationId)) ??
                    createFetchBibleMetadata(entry);
                await downloadFetchBibleTranslation(entry, {
                    outputPath,
                    downloadDir,
                    metadata,
                });

                if (convert) {
                    conversionsNeeded.push({
                        tempPath: downloadDir,
                        outputPath,
                        entry,
                    });
                } else {
                    recordDownload(entry, outputPath, false);
                }
            } catch (err) {
                logger.error(`Error processing ${source.translationId}:`, err);
                result.failed.push(source.translationId);
            }
        });

        logger.log('');
        logger.log('DOWNLOAD SUMMARY:');
        logger.log(
            `   Downloaded: ${result.downloaded.length + conversionsNeeded.length} sources`
        );
        logger.log(`   Errored: ${result.failed.length} sources`);
        logger.log('');

        if (conversionsNeeded.length > 0) {
            logger.log(
                `${conversionsNeeded.length} translations need conversion to USX3.`
            );
            logger.log(`Starting automatic conversion using: ${jarPath}`);

            let numConverted = 0;
            logger.log(
                `Running up to ${conversionConcurrency} conversions at once.`
            );
            await mapConcurrent(
                conversionsNeeded,
                conversionConcurrency,
                async ({ tempPath, outputPath, entry }) => {
                    logger.log(`Converting ${entry.source.translationId}...`);
                    const success = await convertUsfmToUsx3(
                        tempPath,
                        outputPath,
                        jarPath!,
                        { javaMaxMemory }
                    );
                    if (success) {
                        recordDownload(entry, outputPath, true);
                        numConverted++;
                    } else {
                        result.failed.push(entry.source.translationId);
                    }
                }
            );

            logger.log(`CONVERSION SUMMARY:`);
            logger.log(`   Converted: ${numConverted}`);
            logger.log(
                `   Errored: ${conversionsNeeded.length - numConverted}`
            );
        }
    } finally {
        if (existsSync(tempDir)) {
            logger.log(`Cleaning up temporary directory: ${tempDir}`);
            await rm(tempDir, { recursive: true, force: true });
        }
        if (db) {
            db.close();
        }
    }

    return result;
}

/**
 * Downloads translations from both eBible and fetch.bible, ready to be imported with import-translations.
 * By default, translations from both sources are put in the same directory, but fetch.bible translations can be put in a separate directory with the fetchBibleDir option.
 *
 * The translation lists from both sources are reconciled so that each translation is downloaded from only one source:
 * - Translations that are available from eBible are downloaded from eBible.
 * - Translations that are only available from fetch.bible (or that eBible doesn't provide files for) are downloaded from fetch.bible.
 * - The pinned OSIS translations (see fetch-osis-translations) are downloaded from their pinned URLs and converted to USFM.
 *   Their IDs are never downloaded from eBible or fetch.bible.
 * - The Berean Standard Bible (see fetch-bsb) is downloaded from bereanbible.com instead of eBible, since eBible's copy is often out of date.
 *
 * Only new and changed translations are downloaded (when database tracking is enabled),
 * USFM files are converted to USX3 (unless disabled), and a metadata.json is created for each translation.
 * @param outputDir The directory that the translations should be downloaded to (or just the eBible translations, if fetchBibleDir is set).
 * @param translations The translations that should be downloaded. If omitted, then all translations are downloaded.
 * @param options The options.
 */
export async function sourceAllTranslations(
    outputDir: string,
    translations?: string[],
    options: SourceAllTranslationsOptions = {}
): Promise<SourceTranslationsResult> {
    const logger = log.getLogger();
    const {
        convertToUsx3 = true,
        includeFetchBible = true,
        fetchBibleDir: _,
        osisDir: __,
        includeOsis = true,
        osisSources = OSIS_TRANSLATIONS,
        bsbDir: ___,
        includeBsb = true,
        ibtDir: ____,
        includeIbt = true,
        ibtOptions = {},
        openBibleDir,
        openBibleOptions,
        reportPath = path.resolve('source-report.md'),
        ...sourceOptions
    } = options;
    const fetchBibleDir = options.fetchBibleDir ?? outputDir;
    const osisDir = options.osisDir ?? outputDir;
    const bsbDir = options.bsbDir ?? outputDir;
    const ibtDir = options.ibtDir ?? outputDir;
    const ibtCatalog = ibtOptions.catalog ?? IBT_TRANSLATIONS;
    // The directories that translations are sourced into, without duplicates
    const sourceDirs = [
        outputDir,
        ...(includeFetchBible ? [fetchBibleDir] : []),
        ...(includeOsis ? [osisDir] : []),
        ...(includeBsb ? [bsbDir] : []),
        ...(includeIbt ? [ibtDir] : []),
    ].filter(
        (dir, index, all) =>
            all.findIndex((d) => path.resolve(d) === path.resolve(dir)) ===
            index
    );
    if (
        openBibleDir &&
        sourceDirs.some(
            (dir) => path.resolve(dir) === path.resolve(openBibleDir)
        )
    ) {
        throw new Error(
            `The open.bible directory (${openBibleDir}) can't be one of the directories that translations are imported from. Use a separate directory.`
        );
    }
    const result: SourceTranslationsResult = {
        downloaded: [],
        failed: [],
        unavailable: [],
    };

    let bibleMultiConverterPath = options.bibleMultiConverterPath;
    if (convertToUsx3) {
        bibleMultiConverterPath =
            (await findBibleMultiConverterJar(bibleMultiConverterPath)) ??
            (await promptForBibleMultiConverter()) ??
            undefined;
        if (!bibleMultiConverterPath) {
            logger.error(
                'BibleMultiConverter JAR not found. Cannot convert USFM to USX3.'
            );
            printConversionInstructions();
            return result;
        }
    }

    logger.log(
        includeFetchBible
            ? 'Fetching eBible and fetch.bible metadata...'
            : 'Fetching eBible metadata...'
    );
    const [ebibleSources, catalog] = await Promise.all([
        fetchEBibleMetadata(),
        includeFetchBible
            ? fetchFetchBibleCatalog(options)
            : Promise.resolve([] as FetchBibleCatalogEntry[]),
    ]);

    // The ignorelists of every directory apply to every source
    const ignorelist: string[] = [...(options.ignorelist ?? [])];
    for (const dir of sourceDirs) {
        ignorelist.push(...(await readIgnorelist(dir)));
    }

    const requested = new Set(
        (translations ?? []).map((id) => id.toLowerCase())
    );
    const osisSelected = includeOsis
        ? osisSources.filter(
              (source) =>
                  !ignorelist.includes(source.metadata.id) &&
                  (requested.size === 0 ||
                      requested.has(source.metadata.id.toLowerCase()))
          )
        : [];
    const bsbSelected =
        includeBsb &&
        !ignorelist.includes(BSB_TRANSLATION_ID) &&
        (requested.size === 0 ||
            requested.has(BSB_TRANSLATION_ID.toLowerCase()));
    // Translations given by ID are downloaded from ibtrussia.org even if they aren't included by default
    const ibtSelected = includeIbt
        ? ibtCatalog.filter(
              (t) =>
                  !ignorelist.includes(t.id) &&
                  (requested.size === 0
                      ? ibtOptions.all || t.includeByDefault
                      : requested.has(t.id.toLowerCase()))
          )
        : [];
    // The pinned OSIS translations, the BSB, and the IBT translations are never sourced from eBible or fetch.bible, so that they aren't imported twice.
    const otherSourcesIgnorelist = [
        ...ignorelist,
        ...(includeOsis ? osisSources.map((source) => source.metadata.id) : []),
        ...(includeBsb ? [BSB_TRANSLATION_ID] : []),
        ...(includeIbt ? ibtCatalog.map((t) => t.id) : []),
    ];

    // eBible sources that source-translations is able to download
    const ebibleAvailable = ebibleSources.filter(
        (source) =>
            !!source.FCBHID &&
            !isEBibleSourceIgnored(source, otherSourcesIgnorelist)
    );
    const ebibleCatalogCoverage = createEBibleCoverage(ebibleAvailable);
    const fetchBibleOnly = catalog.filter(
        (entry) => !isCoveredByEBible(entry.source, ebibleCatalogCoverage)
    );

    // Translations that both eBible and fetch.bible have are downloaded from the one with the most books.
    const choices = chooseSources(ebibleAvailable, catalog);
    const isChoiceSelected = (choice: SourceChoice) =>
        requested.size === 0 ||
        [choice.translationId, choice.ebible.id, choice.fetchBible.id].some(
            (id) => requested.has(id.toLowerCase())
        );
    const fromFetchBible = new Map(
        choices
            .filter((c) => c.chosen === 'fetch-bible')
            .map((c) => [c.fetchBible.id, c])
    );
    // The books of eBible's copies that were downloaded before, which the counts in eBible's catalog don't list.
    // Read now, since a copy is replaced when fetch.bible's copy is chosen instead.
    for (const choice of choices) {
        await useDownloadedEBibleBooks(
            choice,
            path.resolve(outputDir, choice.translationId)
        );
    }
    // fetch.bible's copy keeps eBible's translation ID, so that the translation keeps its ID in the API
    const fetchBibleCatalog = catalog.map((entry) => {
        const choice = fromFetchBible.get(entry.source.id);
        return choice
            ? {
                  ...entry,
                  source: {
                      ...entry.source,
                      translationId: choice.translationId,
                  },
              }
            : entry;
    });
    const separateFetchBibleDir =
        path.resolve(fetchBibleDir) !== path.resolve(outputDir);

    logger.log('');
    logger.log('TRANSLATION SOURCES:');
    logger.log(`   eBible: ${ebibleAvailable.length} translations`);
    if (includeFetchBible) {
        logger.log(
            `   fetch.bible: ${catalog.length} translations (${catalog.length - fetchBibleOnly.length} are also available from eBible)`
        );
        logger.log(
            `   Translations that will be sourced from fetch.bible: ${fetchBibleOnly.length + fromFetchBible.size}`
        );
        logger.log(
            `   (${fromFetchBible.size} of them are also on eBible, but fetch.bible has more books)`
        );
    }
    if (includeOsis) {
        logger.log(`   Pinned OSIS: ${osisSources.length} translations`);
    }
    if (includeBsb) {
        logger.log(`   bereanbible.com: ${BSB_TRANSLATION_ID}`);
    }
    if (includeIbt) {
        logger.log(
            `   ibtrussia.org: ${ibtSelected.length} of ${ibtCatalog.length} translations`
        );
    }
    if (openBibleDir) {
        logger.log(
            '   open.bible: scanned for translations that are new or have more books than the API'
        );
    }
    logger.log('');

    // The download records of the copies that were removed, so that they are downloaded again if they are chosen later
    const clearedDownloads = {
        EBibleSource: [] as string[],
        FetchBibleSource: [] as string[],
    };

    // When eBible's copy is used and it shares a directory with fetch.bible, an earlier fetch.bible copy is in the way:
    // eBible's download would be merged into it.
    if (includeFetchBible && !separateFetchBibleDir) {
        for (const choice of choices) {
            const dir = path.resolve(outputDir, choice.translationId);
            if (
                choice.chosen === 'ebible' &&
                isChoiceSelected(choice) &&
                isFetchBibleTranslationDir(dir)
            ) {
                logger.log(
                    `Removing the fetch.bible copy of ${choice.translationId} (${dir}) so that eBible's copy, which has at least as many books, can replace it.`
                );
                await rm(dir, { recursive: true, force: true });
                clearedDownloads.FetchBibleSource.push(choice.fetchBible.id);
            }
        }
    }

    logger.log('=== Sourcing translations from eBible ===');
    const ebibleResult = await sourceTranslations(outputDir, translations, {
        ...sourceOptions,
        convertToUsx3,
        bibleMultiConverterPath,
        sources: ebibleSources,
        // The translations whose fetch.bible copy is used aren't downloaded from eBible
        ignorelist: [
            ...otherSourcesIgnorelist,
            ...[...fromFetchBible.values()].map((c) => c.ebible.id),
        ],
    });

    // Translations that eBible lists but doesn't provide files for can be sourced from fetch.bible instead.
    const ebibleUnavailable = new Set(
        ebibleResult.unavailable.map((id) => id.toLowerCase())
    );
    if (ebibleUnavailable.size > 0) {
        logger.log(
            includeFetchBible
                ? `${ebibleUnavailable.size} translations could not be downloaded from eBible. They will be sourced from fetch.bible if available.`
                : `${ebibleUnavailable.size} translations could not be downloaded from eBible.`
        );
    }
    const ebibleCoverage = createEBibleCoverage(
        ebibleAvailable.filter(
            (source) =>
                !ebibleUnavailable.has(source.translationId.toLowerCase())
        )
    );

    let fetchBibleResult: SourceTranslationsResult = {
        downloaded: [],
        failed: [],
        unavailable: [],
    };
    if (includeFetchBible) {
        logger.log('');
        logger.log('=== Sourcing translations from fetch.bible ===');
        fetchBibleResult = await sourceFetchBibleTranslations(
            fetchBibleDir,
            translations,
            {
                ...sourceOptions,
                convertToUsx3,
                bibleMultiConverterPath,
                catalog: fetchBibleCatalog,
                ebibleCoverage,
                ebibleDir: outputDir,
                ignorelist: otherSourcesIgnorelist,
                preferredIds: [...fromFetchBible.keys()],
            }
        );

        // Remove the copies that were replaced, so that only one copy of each translation is imported
        for (const choice of choices) {
            if (!isChoiceSelected(choice)) continue;
            const ebiblePath = path.resolve(outputDir, choice.translationId);
            const fetchBiblePath = path.resolve(
                fetchBibleDir,
                choice.translationId
            );
            if (
                choice.chosen === 'fetch-bible' &&
                isFetchBibleTranslationDir(fetchBiblePath)
            ) {
                if (separateFetchBibleDir && isEBibleCopy(ebiblePath)) {
                    logger.log(
                        `Removing eBible's copy of ${choice.translationId} (${ebiblePath}) because fetch.bible's copy has more books.`
                    );
                    await rm(ebiblePath, { recursive: true, force: true });
                }
                clearedDownloads.EBibleSource.push(choice.ebible.id);
            } else if (
                choice.chosen === 'ebible' &&
                separateFetchBibleDir &&
                isEBibleCopy(ebiblePath) &&
                isFetchBibleTranslationDir(fetchBiblePath)
            ) {
                logger.log(
                    `Removing the fetch.bible copy of ${choice.translationId} (${fetchBiblePath}) because eBible's copy has at least as many books.`
                );
                await rm(fetchBiblePath, { recursive: true, force: true });
                clearedDownloads.FetchBibleSource.push(choice.fetchBible.id);
            }
        }
    }

    const osisResult: SourceTranslationsResult = {
        downloaded: [],
        failed: [],
        unavailable: [],
    };
    if (includeOsis) {
        logger.log('');
        logger.log('=== Sourcing pinned OSIS translations ===');
        for (const source of osisSelected) {
            try {
                osisResult.downloaded.push(
                    ...(await fetchOsisTranslations(osisDir, [source], {
                        skipUnchanged: !options.overwrite,
                    }))
                );
            } catch (err) {
                logger.error(`Error processing ${source.metadata.id}:`, err);
                osisResult.failed.push(source.metadata.id);
            }
        }
    }

    const bsbResult: SourceTranslationsResult = {
        downloaded: [],
        failed: [],
        unavailable: [],
    };
    if (bsbSelected) {
        logger.log('');
        logger.log('=== Sourcing the BSB from bereanbible.com ===');
        try {
            if (
                await fetchBsbTranslation(bsbDir, {
                    convertToUsx3,
                    bibleMultiConverterPath,
                    javaMaxMemory: options.javaMaxMemory,
                    overwrite: options.overwrite,
                })
            ) {
                bsbResult.downloaded.push(BSB_TRANSLATION_ID);
            }
        } catch (err) {
            logger.error(`Error processing ${BSB_TRANSLATION_ID}:`, err);
            bsbResult.failed.push(BSB_TRANSLATION_ID);
        }
    }

    const ibtResult: SourceTranslationsResult = {
        downloaded: [],
        failed: [],
        unavailable: [],
    };
    if (ibtSelected.length > 0) {
        logger.log('');
        logger.log('=== Sourcing translations from ibtrussia.org ===');
        const sourced = await sourceIbtTranslations(ibtDir, {
            fetch: ibtOptions.fetch,
            catalog: ibtCatalog,
            translations: ibtSelected.map((t) => t.id),
            overwrite: options.overwrite,
        });
        ibtResult.downloaded.push(...sourced.downloaded);
        ibtResult.failed.push(...sourced.failed);
    }

    if (openBibleDir) {
        logger.log('');
        logger.log('=== Scanning open.bible ===');
        if (requested.size > 0) {
            logger.log(
                'Skipping the open.bible scan because only some translations were requested.'
            );
        } else {
            try {
                result.openBible = await scanOpenBible(
                    openBibleDir,
                    openBibleOptions
                );
            } catch (err) {
                // The scan only reports, so it shouldn't stop the translations from being imported.
                logger.error('Could not scan open.bible:', err);
            }
        }
    }

    await clearDownloadRecords(sourceOptions, clearedDownloads);

    // Report which copy of each translation was used, and what it is missing
    for (const choice of choices) {
        if (choice.chosen === 'ebible') {
            // The copy that is used is the one on disk
            const books = await readTranslationBooks(
                path.resolve(outputDir, choice.translationId)
            );
            if (
                books &&
                isEBibleCopy(path.resolve(outputDir, choice.translationId))
            ) {
                choice.ebible = {
                    id: choice.ebible.id,
                    ...copyBooksFromList(books),
                };
            }
        }
        updateSourceChoiceGaps(choice);
    }
    result.sourceChoices = choices;
    result.duplicates = await findDuplicateTranslations(sourceDirs);
    try {
        await writeFile(
            reportPath,
            createSourceReport(choices, result.duplicates, result.openBible)
        );
    } catch (err) {
        logger.error(
            `Could not write the source report to ${reportPath}:`,
            err
        );
    }

    const fetchBibleDownloaded = new Set(fetchBibleResult.downloaded);
    result.downloaded = [
        ...ebibleResult.downloaded,
        ...fetchBibleResult.downloaded,
        ...osisResult.downloaded,
        ...bsbResult.downloaded,
        ...ibtResult.downloaded,
    ];
    result.failed = [
        ...ebibleResult.failed,
        ...fetchBibleResult.failed,
        ...osisResult.failed,
        ...bsbResult.failed,
        ...ibtResult.failed,
    ];
    result.unavailable = [
        ...ebibleResult.unavailable.filter(
            (id) => !fetchBibleDownloaded.has(id)
        ),
        ...fetchBibleResult.unavailable,
    ];

    logger.log('');
    logger.log('SOURCING SUMMARY:');
    logger.log(`   Downloaded from eBible: ${ebibleResult.downloaded.length}`);
    if (includeFetchBible) {
        logger.log(
            `   Downloaded from fetch.bible: ${fetchBibleResult.downloaded.length}`
        );
    }
    if (includeOsis) {
        logger.log(
            `   Downloaded from pinned OSIS sources: ${osisResult.downloaded.length}`
        );
    }
    if (includeBsb) {
        logger.log(
            `   Downloaded from bereanbible.com: ${bsbResult.downloaded.length}`
        );
    }
    if (includeIbt) {
        logger.log(
            `   Downloaded from ibtrussia.org: ${ibtResult.downloaded.length}`
        );
    }
    logger.log(`   Errored: ${result.failed.length}`);
    if (choices.length > 0) {
        const missing = choices.filter((c) => hasCertainGap(c.gaps));
        const possiblyMissing = choices.filter(
            (c) => c.gaps.length > 0 && !hasCertainGap(c.gaps)
        );
        logger.log(
            `   Translations on both eBible and fetch.bible: ${choices.length} (${fromFetchBible.size} used fetch.bible's copy because it has more books)`
        );
        logger.log(
            `   The copy that is used is missing books that the other copy has: ${missing.length} (and ${possiblyMissing.length} may be)`
        );
        for (const choice of missing) {
            logger.log(
                `      ${choice.translationId} (${choice.chosen}): ${formatGaps(choice.gaps)}`
            );
        }
    }
    if (result.duplicates.length > 0) {
        logger.log(
            `   Translation IDs in more than one source directory: ${result.duplicates.map((d) => d.translationId).join(', ')}`
        );
    }
    logger.log(`   Source report: ${reportPath}`);
    if (result.openBible) {
        const { changes } = result.openBible;
        logger.log(
            `   open.bible: ${changes.added.length} added, ${changes.changed.length} changed, ${changes.newCandidates.length} newly found to be new or expanded (see ${path.join(openBibleDir!, OPEN_BIBLE_REPORT_FILE)})`
        );
    }
    if (result.downloaded.length > 0) {
        logger.log('');
        logger.log(
            `Import the translations with: helloao import-translations ${sourceDirs.join(' ')}`
        );
    }

    return result;
}

/**
 * Lists the translations that are available from fetch.bible.
 * @param searchTerm The term to filter the translations by.
 */
export async function listFetchBibleTranslations(
    searchTerm?: string,
    options: FetchBibleCatalogOptions = {}
): Promise<void> {
    const logger = log.getLogger();
    logger.log('Fetching fetch.bible metadata...');
    let catalog = await fetchFetchBibleCatalog(options);

    if (searchTerm) {
        const lowerSearch = searchTerm.toLowerCase();
        catalog = catalog.filter(
            (entry) =>
                matchesFetchBibleTranslation(searchTerm, entry.source) ||
                entry.source.name.toLowerCase().includes(lowerSearch) ||
                !!entry.source.englishName
                    ?.toLowerCase()
                    .includes(lowerSearch) ||
                entry.source.languageCode.toLowerCase() === lowerSearch
        );
    }

    if (catalog.length === 0) {
        logger.log(
            searchTerm
                ? `No translations found matching "${searchTerm}".`
                : 'No translations found.'
        );
        return;
    }

    logger.log(`Found ${catalog.length} translations:`);
    logger.log('');
    for (const { source } of catalog) {
        const ebible = source.ebibleId ? ` | eBible: ${source.ebibleId}` : '';
        logger.log(
            `${source.id} -> ${source.translationId} | ${source.englishName || source.name} | ${source.languageCode} | ${source.sourceFormat}${ebible}`
        );
    }
}

export async function listEBibleTranslations(
    searchTerm?: string
): Promise<void> {
    const logger = log.getLogger();
    logger.log('Fetching eBible translation list...');
    const ebibleSources = await fetchEBibleMetadata();

    let filteredSources = ebibleSources;

    if (searchTerm) {
        const search = searchTerm.toLowerCase();
        filteredSources = ebibleSources.filter(
            (source) =>
                source.id.toLowerCase().includes(search) ||
                source.translationId.toLowerCase().includes(search) ||
                source.title.toLowerCase().includes(search) ||
                source.languageCode.toLowerCase().includes(search)
        );
        logger.log(
            `Found ${filteredSources.length} translations matching "${searchTerm}":`
        );
    } else {
        logger.log(
            `All ${filteredSources.length} available eBible translations:`
        );
    }

    logger.log('Format: [ID] -> [TranslationID] | [Title] | [Language]');
    logger.log('─'.repeat(80));

    filteredSources.forEach((source) => {
        logger.log(
            `${source.id} -> ${source.translationId} | ${source.title} | ${source.languageCode}`
        );
    });

    if (searchTerm && filteredSources.length === 0) {
        logger.log('No translations found. Try a different search term.');
        logger.log(
            'Tip: Try searching for language codes like "en", "es", "fr", etc.'
        );
    }
}

export interface RefreshEBibleLicensesOptions {
    /**
     * The database to update.
     */
    db?: string | null;

    /**
     * The directory that contains the sourced translations (e.g. the output directory of source-translations).
     * If provided, the metadata.json files in this directory will also be updated with the detected licenses
     * so that the licenses are preserved when the translations are re-imported.
     */
    dir?: string;
}

/**
 * Detects the licenses of the eBible translations that are already in the database and stores them.
 * This avoids having to re-download and re-import translations just to pick up license information.
 * @param translations The IDs of the translations that should be refreshed. If empty, all eBible translations are refreshed.
 * @param options The options.
 */
export async function refreshEBibleLicenses(
    translations: string[],
    options: RefreshEBibleLicensesOptions
): Promise<void> {
    const logger = log.getLogger();
    const db = await database.getDb(options.db);
    try {
        const rows = db
            .prepare('SELECT id, licenseUrl, website FROM Translation;')
            .all() as { id: string; licenseUrl: string; website: string }[];

        const requested = new Set(translations);
        const targets: { id: string; ebibleId: string }[] = [];
        for (let row of rows) {
            if (requested.size > 0 && !requested.has(row.id)) {
                continue;
            }
            const ebibleId =
                ebibleIdFromUrl(row.licenseUrl) ?? ebibleIdFromUrl(row.website);
            if (ebibleId) {
                targets.push({ id: row.id, ebibleId });
            } else if (requested.has(row.id)) {
                logger.warn(
                    `${row.id} is not an eBible translation. Skipping.`
                );
            }
        }

        for (let id of requested) {
            if (!rows.some((r) => r.id === id)) {
                logger.warn(`${id} was not found in the database. Skipping.`);
            }
        }

        if (targets.length === 0) {
            logger.log('No eBible translations found to refresh.');
            return;
        }

        // The copyright text is used as a fallback when the details page has no Creative Commons license.
        const copyrights = new Map<string, string>();
        const storedSources = db
            .prepare('SELECT id, copyright FROM EBibleSource;')
            .all() as { id: string; copyright: string }[];
        for (let source of storedSources) {
            copyrights.set(source.id.toLowerCase(), source.copyright);
        }
        try {
            for (let source of await fetchEBibleMetadata()) {
                copyrights.set(source.id.toLowerCase(), source.copyright);
            }
        } catch (err) {
            logger.warn(
                'Failed to fetch the eBible translation list. Using the copyright text stored in the database.',
                err
            );
        }

        logger.log(`Refreshing licenses for ${targets.length} translations...`);

        const updateLicense = db.prepare(
            'UPDATE Translation SET license = @license WHERE id = @id;'
        );
        const licenses = new Map<string, License>();
        for (let [index, target] of targets.entries()) {
            const progress = `[${index + 1}/${targets.length}]`;
            const license = await detectEBibleLicense({
                id: target.ebibleId,
                copyright: copyrights.get(target.ebibleId.toLowerCase()) ?? '',
            });

            if (!license) {
                logger.log(
                    `${progress} ${target.id}: No license detected. Leaving unchanged.`
                );
                continue;
            }

            updateLicense.run({
                id: target.id,
                license: JSON.stringify(license),
            });
            licenses.set(target.id, license);
            logger.log(`${progress} ${target.id}: ${JSON.stringify(license)}`);
        }

        logger.log(
            `Updated licenses for ${licenses.size} of ${targets.length} translations.`
        );

        if (options.dir) {
            const updatedFiles = await updateMetadataLicenses(
                options.dir,
                licenses
            );
            logger.log(
                `Updated ${updatedFiles} metadata.json files in ${options.dir}.`
            );
        }
    } finally {
        db.close();
    }
}

/**
 * Sets the license in the metadata.json file of each translation in the given directory.
 * @param dir The directory that contains the translation directories.
 * @param licenses The map of translation IDs to their licenses.
 * @returns The number of metadata.json files that were updated.
 */
async function updateMetadataLicenses(
    dir: string,
    licenses: Map<string, License>
): Promise<number> {
    let updated = 0;
    const entries = await readdir(dir, { withFileTypes: true });
    for (let entry of entries) {
        if (!entry.isDirectory()) {
            continue;
        }
        const metadataPath = path.resolve(dir, entry.name, 'metadata.json');
        if (!(await exists(metadataPath))) {
            continue;
        }
        const metadata = JSON.parse(await readFile(metadataPath, 'utf-8'));
        const license = licenses.get(metadata.id);
        if (!license) {
            continue;
        }
        metadata.license = license;
        await writeFile(metadataPath, JSON.stringify(metadata, null, 2));
        updated++;
    }
    return updated;
}

/**
 * Generates the translation files directly from the translation stored in the given input directory.
 * @param input The input directory that the translation is stored in.
 * @param dest The destination to upload the API files to.
 * @param options The options for the generation.
 */
export async function generateTranslationFiles(
    input: string,
    dest: string,
    options: UploadApiOptions
): Promise<void> {
    const logger = log.getLogger();
    const parser = new DOMParser();
    globalThis.DOMParser = DOMParser as any;
    globalThis.Element = Element as any;
    globalThis.Node = Node as any;

    const files = await loadTranslationFilesOrAskForMetadata(
        path.resolve(input)
    );
    if (!files) {
        logger.log('No translation files found.');
        return;
    }

    const dataset = generateDataset(files, parser as any);
    await serializeAndUploadDatasets(dest, toAsyncIterable([dataset]), options);
}

/**
 * The options for uploading the test translations.
 */
export interface UploadTestTranslationOptions extends UploadApiOptions {
    /**
     * The s3 URL to upload the translations to.
     * Defaults to "s3://ao-bible-api-public-uploads"
     */
    s3Url?: string;

    /**
     * The metadata that should be used for the translation.
     */
    translationMetadata?: InputTranslationMetadata;

    /**
     * The map of book IDs to common names.
     */
    bookNameMap?: Map<string, { commonName: string }>;
}

export interface UploadTestTranslationResult {
    /**
     * The S3 URL where the translations were uploaded to.
     */
    uploadS3Url: string;

    /**
     * The HTTP URL that the version can be accessed at.
     */
    url: string;

    /**
     * The URL that the available translations can be accessed at.
     */
    availableTranslationsUrl: string;

    /**
     * The version that was uploaded.
     * This is a SHA-256 hash of the input files.
     */
    version: string;
}

/**
 * Generates the API files directly from the translations stored in the given input directory and
 * uploads them to the HelloAO test s3 bucket.
 *
 * Requires access to the HelloAO test s3 bucket. Email hello@helloao.org for access.
 *
 * @param input The input directory that the translations are stored in.
 * @param options The options to use for the upload.
 */
export async function uploadTestTranslations(
    input: string,
    options: UploadTestTranslationOptions
): Promise<UploadTestTranslationResult> {
    const parser = new DOMParser();
    globalThis.DOMParser = DOMParser as any;
    globalThis.Element = Element as any;
    globalThis.Node = Node as any;

    const dirs = await readdir(path.resolve(input));
    const files = await loadTranslationsFiles(dirs);
    const hash = hashInputFiles(files);

    const dataset = generateDataset(files, parser as any, options.bookNameMap);
    const url = options.s3Url || 's3://ao-bible-api-public-uploads';

    await serializeAndUploadDatasets(url, toAsyncIterable([dataset]), {
        ...options,
        pathPrefix: `/${hash}`,
    });

    const urls = getUrls(url);

    return {
        ...urls,
        version: hash,
        availableTranslationsUrl: `${urls.url}/${hash}/api/available_translations.json`,
    };
}

/**
 * Generates the API files directly from the given translation and
 * uploads them to the HelloAO test s3 bucket.
 *
 * Requires access to the HelloAO test s3 bucket. Email hello@helloao.org for access.
 *
 * @param input The input directory that the translations are stored in.
 * @param options The options to use for the upload.
 */
export async function uploadTestTranslation(
    input: string,
    options: UploadTestTranslationOptions
): Promise<UploadTestTranslationResult | undefined> {
    const logger = log.getLogger();
    const parser = new DOMParser();
    globalThis.DOMParser = DOMParser as any;
    globalThis.Element = Element as any;
    globalThis.Node = Node as any;

    const inputPath = path.resolve(input);
    const files = await loadTranslationFilesOrAskForMetadata(
        inputPath,
        options.translationMetadata
    );

    if (!files || files.length <= 0) {
        logger.log('No translation files found.');
        return;
    }

    const hash = hashInputFiles(files);
    const dataset = generateDataset(files, parser as any, options.bookNameMap);
    const url = options.s3Url || 's3://ao-bible-api-public-uploads';

    await serializeAndUploadDatasets(url, toAsyncIterable([dataset]), {
        ...options,
        pathPrefix: `/${hash}`,
    });

    const urls = getUrls(url);

    return {
        ...urls,
        version: hash,
        availableTranslationsUrl: `${urls.url}/${hash}/api/available_translations.json`,
    };
}

function getUrls(dest: string) {
    const url = getHttpUrl(dest);

    return {
        uploadS3Url: dest,
        url: url as string,
    };
}

async function loadTranslationFilesOrAskForMetadata(
    dir: string,
    translationMetadata?: InputTranslationMetadata
) {
    const logger = log.getLogger();
    let files = await loadTranslationFiles(dir, translationMetadata);

    if (!files) {
        logger.log(`No metadata found for the translation in ${dir}`);

        const enterMetadata = await confirm({
            message: 'Do you want to enter the metadata for the translation?',
        });

        if (!enterMetadata) {
            return null;
        }

        const defaultId = basename(dir);
        const metadata = await askForMetadata(defaultId);

        const saveMetadata = await confirm({
            message: 'Do you want to save this metadata?',
        });

        if (saveMetadata) {
            await writeFile(
                path.resolve(dir, 'metadata.json'),
                JSON.stringify(metadata, null, 2)
            );
        }

        files = await loadTranslationFiles(dir);
    }

    return files;
}

/**
 * Asks the user for the metadata for the translation.
 */
export interface UploadTypesenseVersesOptions {
    translations?: string[];
    language?: string;
}

export interface TypesenseSearchOptions {
    translation?: string;
    book?: string;
    chapter?: string | number;
    language?: string;
    search?: string;
}

/**
 * Copied from https://github.com/wooorm/iso-639-3/blob/3b13f85fc82183a39b45d856fcd27660b026e507/iso6393-to-1.js
 *
 * (The MIT License)
 *
 * Copyright (c) 2014 Titus Wormer <tituswormer@gmail.com>
 *
 * Permission is hereby granted, free of charge, to any person obtaining
 * a copy of this software and associated documentation files (the
 * 'Software'), to deal in the Software without restriction, including
 * without limitation the rights to use, copy, modify, merge, publish,
 * distribute, sublicense, and/or sell copies of the Software, and to
 * permit persons to whom the Software is furnished to do so, subject to
 * the following conditions:
 *
 * The above copyright notice and this permission notice shall be
 * included in all copies or substantial portions of the Software.
 *
 * THE SOFTWARE IS PROVIDED 'AS IS', WITHOUT WARRANTY OF ANY KIND,
 * EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
 * MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
 * IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY
 * CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT,
 * TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE
 * SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
 */
const ISO_639_3_TO_1_LOCALE: Record<string, string> = {
    aar: 'aa',
    abk: 'ab',
    afr: 'af',
    aka: 'ak',
    amh: 'am',
    ara: 'ar',
    arg: 'an',
    asm: 'as',
    ava: 'av',
    ave: 'ae',
    aym: 'ay',
    aze: 'az',
    bak: 'ba',
    bam: 'bm',
    bel: 'be',
    ben: 'bn',
    bis: 'bi',
    bod: 'bo',
    bos: 'bs',
    bre: 'br',
    bul: 'bg',
    cat: 'ca',
    ces: 'cs',
    cha: 'ch',
    che: 'ce',
    chu: 'cu',
    chv: 'cv',
    cor: 'kw',
    cos: 'co',
    cre: 'cr',
    cym: 'cy',
    dan: 'da',
    deu: 'de',
    div: 'dv',
    dzo: 'dz',
    ell: 'el',
    eng: 'en',
    epo: 'eo',
    est: 'et',
    eus: 'eu',
    ewe: 'ee',
    fao: 'fo',
    fas: 'fa',
    fij: 'fj',
    fin: 'fi',
    fra: 'fr',
    fry: 'fy',
    ful: 'ff',
    gla: 'gd',
    gle: 'ga',
    glg: 'gl',
    glv: 'gv',
    grn: 'gn',
    guj: 'gu',
    hat: 'ht',
    hau: 'ha',
    hbs: 'sh',
    heb: 'he',
    her: 'hz',
    hin: 'hi',
    hmo: 'ho',
    hrv: 'hr',
    hun: 'hu',
    hye: 'hy',
    ibo: 'ig',
    ido: 'io',
    iii: 'ii',
    iku: 'iu',
    ile: 'ie',
    ina: 'ia',
    ind: 'id',
    ipk: 'ik',
    isl: 'is',
    ita: 'it',
    jav: 'jv',
    jpn: 'ja',
    kal: 'kl',
    kan: 'kn',
    kas: 'ks',
    kat: 'ka',
    kau: 'kr',
    kaz: 'kk',
    khm: 'km',
    kik: 'ki',
    kin: 'rw',
    kir: 'ky',
    kom: 'kv',
    kon: 'kg',
    kor: 'ko',
    kua: 'kj',
    kur: 'ku',
    lao: 'lo',
    lat: 'la',
    lav: 'lv',
    lim: 'li',
    lin: 'ln',
    lit: 'lt',
    ltz: 'lb',
    lub: 'lu',
    lug: 'lg',
    mah: 'mh',
    mal: 'ml',
    mar: 'mr',
    mkd: 'mk',
    mlg: 'mg',
    mlt: 'mt',
    mon: 'mn',
    mri: 'mi',
    msa: 'ms',
    mya: 'my',
    nau: 'na',
    nav: 'nv',
    nbl: 'nr',
    nde: 'nd',
    ndo: 'ng',
    nep: 'ne',
    nld: 'nl',
    nno: 'nn',
    nob: 'nb',
    nor: 'no',
    nya: 'ny',
    oci: 'oc',
    oji: 'oj',
    ori: 'or',
    orm: 'om',
    oss: 'os',
    pan: 'pa',
    pli: 'pi',
    pol: 'pl',
    por: 'pt',
    pus: 'ps',
    que: 'qu',
    roh: 'rm',
    ron: 'ro',
    run: 'rn',
    rus: 'ru',
    sag: 'sg',
    san: 'sa',
    sin: 'si',
    slk: 'sk',
    slv: 'sl',
    sme: 'se',
    smo: 'sm',
    sna: 'sn',
    snd: 'sd',
    som: 'so',
    sot: 'st',
    spa: 'es',
    sqi: 'sq',
    srd: 'sc',
    srp: 'sr',
    ssw: 'ss',
    sun: 'su',
    swa: 'sw',
    swe: 'sv',
    tah: 'ty',
    tam: 'ta',
    tat: 'tt',
    tel: 'te',
    tgk: 'tg',
    tgl: 'tl',
    tha: 'th',
    tir: 'ti',
    ton: 'to',
    tsn: 'tn',
    tso: 'ts',
    tuk: 'tk',
    tur: 'tr',
    twi: 'tw',
    uig: 'ug',
    ukr: 'uk',
    urd: 'ur',
    uzb: 'uz',
    ven: 've',
    vie: 'vi',
    vol: 'vo',
    wln: 'wa',
    wol: 'wo',
    xho: 'xh',
    yid: 'yi',
    yor: 'yo',
    zha: 'za',
    zho: 'zh',
    zul: 'zu',
};

/**
 * Creates a Typesense client for the given node URLs (like "https://search.example.com").
 * @param nodes The URLs of the Typesense nodes.
 * @param apiKey The Typesense API key.
 */
export function createTypesenseClient(
    nodes: string[],
    apiKey: string
): TypesenseClient {
    const parsedNodes = nodes.map((node) => {
        const url = new URL(node);
        const protocol = url.protocol.replace(':', '');
        const host = url.hostname;
        const port = url.port
            ? parseInt(url.port, 10)
            : protocol === 'https'
              ? 443
              : 80;
        return { host, port, protocol };
    });

    return new Typesense.Client({
        nodes: parsedNodes,
        apiKey,
        connectionTimeoutSeconds: 10,
    });
}

/**
 * Gets the name of the Typesense collection that the verses of translations in the given language are uploaded to.
 * @param languageCode The ISO 639-3 language code of the translation.
 */
export function getTypesenseVerseCollectionName(languageCode: string): string {
    return `bibleVerses.${languageCode}`;
}

/**
 * Creates the Typesense collection for the verses of the given language, or adds the missing fields to it if it already exists.
 * @param client The Typesense client.
 * @param languageCode The ISO 639-3 language code.
 * @returns The name of the collection, or null if the language has no ISO 639-1 locale, which Typesense needs to stem the verse text.
 */
export async function ensureTypesenseVerseCollection(
    client: TypesenseClient,
    languageCode: string
): Promise<string | null> {
    const logger = log.getLogger();
    const locale = ISO_639_3_TO_1_LOCALE[languageCode] ?? null;

    if (!locale) {
        logger.warn(
            `No ISO-639-1 locale mapping found for language code '${languageCode}'. Skipping.`
        );
        return null;
    }

    const collectionName = getTypesenseVerseCollectionName(languageCode);
    const schema = {
        name: collectionName,
        fields: [
            { name: 'translation', type: 'string' as const },
            { name: 'reference', type: 'string' as const },
            { name: 'referenceNormalized', type: 'string' as const },
            { name: 'book', type: 'string' as const },
            { name: 'chapter', type: 'int32' as const },
            { name: 'verse', type: 'int32' as const },
            { name: 'language', type: 'string' as const },
            {
                name: 'text',
                type: 'string' as const,
                stem: true,
                locale,
            },
        ],
        token_separators: [':'],
    };

    let existing: CollectionSchema | null;
    try {
        existing = await client.collections(collectionName).retrieve();
    } catch {
        existing = null;
    }

    if (existing) {
        logger.log(`Collection '${collectionName}' already exists.`);

        const existingFields = existing.fields.map((f) => f.name);
        const missingFields = schema.fields.filter(
            (f) => !existingFields.includes(f.name)
        );

        if (missingFields.length > 0) {
            logger.log(
                `Collection '${collectionName}' is missing fields: ${missingFields.map((f) => f.name).join(', ')}. Updating schema...`
            );
            await client
                .collections(collectionName)
                .update({ fields: missingFields });
        }
    } else {
        logger.log(
            `Creating collection '${collectionName}' with locale '${locale}'...`
        );
        await client.collections().create(schema);
        logger.log(`Collection '${collectionName}' created.`);
    }

    return collectionName;
}

/**
 * Upserts every verse of the given translation into the given Typesense collection.
 * @param client The Typesense client.
 * @param db The database.
 * @param translation The translation.
 * @param collectionName The name of the collection (see ensureTypesenseVerseCollection()).
 * @returns The number of verses that were uploaded.
 */
export async function uploadTypesenseTranslationVerses(
    client: TypesenseClient,
    db: PrismaClient,
    translation: { id: string; language: string },
    collectionName: string
): Promise<number> {
    const logger = log.getLogger();
    const BATCH_SIZE = 1000;

    logger.log(
        `Processing translation: ${translation.id} -> ${collectionName}`
    );

    const books = new Map<string, Book>(
        (
            await db.book.findMany({
                where: { translationId: translation.id },
            })
        ).map((b) => [b.id, b])
    );

    let skip = 0;
    while (true) {
        const verses = await db.chapterVerse.findMany({
            where: { translationId: translation.id },
            select: {
                translationId: true,
                bookId: true,
                chapterNumber: true,
                number: true,
                text: true,
            },
            orderBy: [
                { bookId: 'asc' },
                { chapterNumber: 'asc' },
                { number: 'asc' },
            ],
            skip,
            take: BATCH_SIZE,
        });

        if (verses.length === 0) {
            break;
        }

        const documents = verses.map((verse) => {
            const book = books.get(verse.bookId);
            if (!book) {
                logger.warn(
                    `Book not found for translation ${verse.translationId} and book ID ${verse.bookId}`
                );
            }
            return {
                id: `${verse.translationId}_${verse.bookId}_${verse.chapterNumber}_${verse.number}`,
                translation: verse.translationId,
                reference: `${book ? book.commonName : verse.bookId} ${verse.chapterNumber}:${verse.number}`,
                referenceNormalized: `${verse.bookId} ${verse.chapterNumber}:${verse.number}`,
                book: verse.bookId,
                chapter: verse.chapterNumber,
                verse: verse.number,
                language: translation.language,
                text: verse.text,
            };
        });

        await client
            .collections(collectionName)
            .documents()
            .import(documents, { action: 'upsert' });

        logger.log(
            `  Uploaded ${skip + verses.length} verses for ${translation.id}`
        );

        skip += verses.length;
        if (verses.length < BATCH_SIZE) {
            break;
        }
    }

    return skip;
}

/**
 * Deletes every verse of the given translation from the given Typesense collection.
 * Does nothing if the collection doesn't exist.
 * @param client The Typesense client.
 * @param translationId The ID of the translation.
 * @param collectionName The name of the collection.
 */
export async function deleteTypesenseTranslationVerses(
    client: TypesenseClient,
    translationId: string,
    collectionName: string
): Promise<void> {
    try {
        await client
            .collections(collectionName)
            .documents()
            .delete({
                filter_by: `translation:=\`${translationId}\``,
            });
    } catch (err) {
        if ((err as any)?.httpStatus === 404) {
            return;
        }
        throw err;
    }
}

export async function uploadTypesenseVerses(
    nodes: string[],
    apiKey: string,
    db: PrismaClient,
    options: UploadTypesenseVersesOptions
): Promise<void> {
    const logger = log.getLogger();
    const client = createTypesenseClient(nodes, apiKey);

    let translationWhere: Prisma.TranslationWhereInput | undefined =
        options.translations && options.translations.length > 0
            ? { id: { in: options.translations } }
            : undefined;

    if (options.language) {
        if (!translationWhere) {
            translationWhere = {};
        }
        translationWhere.language = options.language;
    }

    const translations = await db.translation.findMany({
        where: translationWhere,
        select: { id: true, language: true },
    });

    const translationsByLanguage = groupBy(translations, (t) => t.language);

    logger.log(`Uploading verses for ${translations.length} translation(s)...`);
    logger.log(
        `Grouped into ${Object.keys(translationsByLanguage).length} language collection(s).`
    );

    for (const [languageCode, languageTranslations] of Object.entries(
        translationsByLanguage
    )) {
        const collectionName = await ensureTypesenseVerseCollection(
            client,
            languageCode
        );
        if (!collectionName) {
            continue;
        }

        for (const translation of languageTranslations) {
            await uploadTypesenseTranslationVerses(
                client,
                db,
                translation,
                collectionName
            );
        }
    }

    logger.log('Done uploading verses to Typesense language collections.');
}

export async function searchTypesenseVerses(
    nodes: string[],
    apiKey: string,
    options: TypesenseSearchOptions
) {
    const client = createTypesenseClient(nodes, apiKey);

    const filterByParts = [] as string[];
    if (options.translation) {
        filterByParts.push(`translation:=${options.translation}`);
    }
    if (options.book) {
        filterByParts.push(`book:=${options.book}`);
    }
    if (options.chapter !== undefined && options.chapter !== null) {
        const chapter = Number.parseInt(String(options.chapter), 10);
        if (!Number.isNaN(chapter)) {
            filterByParts.push(`chapter:=${chapter}`);
        }
    }
    if (options.language) {
        filterByParts.push(`language:=${options.language}`);
    }

    const collectionName = `bibleVerses.${options.language || 'en'}`;

    return await client
        .collections(collectionName)
        .documents()
        .search({
            q: options.search?.trim() ? options.search : '*',
            query_by: ['referenceNormalized', 'reference', 'text'],
            filter_by:
                filterByParts.length > 0
                    ? filterByParts.join(' && ')
                    : undefined,
            per_page: 50,
        });
}

export async function askForMetadata(
    defaultId?: string
): Promise<InputTranslationMetadata> {
    const id = await input({
        message: 'Enter the translation ID',
        default: defaultId,
    });
    const language = await input({
        message: 'Enter the ISO 639 translation language',
        validate: (input: string) => {
            return isValid(input) ? true : 'Invalid language code.';
        },
        required: true,
    });
    const direction = await select({
        message: 'Enter the text direction of the language',
        choices: [
            { name: 'Left-to-right', value: 'ltr' },
            { name: 'Right-to-left', value: 'rtl' },
        ],
        default: 'ltr',
    });
    const shortName = await input({
        message: 'Enter the short name of the translation',
        default: id,
        required: false,
    });
    const name = await input({
        message: 'Enter the name of the translation',
        required: true,
    });
    const englishName = await input({
        message: 'Enter the English name of the translation',
        default: name,
    });
    const licenseUrl = await input({
        message: 'Enter the license URL for the translation',
        required: true,
    });
    const website = await input({
        message: 'Enter the website URL for the translation',
        required: true,
        default: licenseUrl,
    });

    return {
        id,
        language,
        direction: direction as InputTranslationMetadata['direction'],
        shortName,
        name,
        englishName,
        licenseUrl,
        website,
    };
}

export interface CopyOpenBibleAudioOptions {
    /**
     * The translation ID to copy (e.g. "BSB"). If omitted, all known translations are copied.
     */
    translation?: string;

    /**
     * The readers to copy (e.g. ["hays", "souer"]). If omitted, all known readers for the translation are copied.
     */
    readers?: string[];

    /**
     * Whether to overwrite existing files.
     */
    overwrite?: boolean;
}

/**
 * Copies .mp3 files from the OpenBible filename format to the Free Use Bible API format:
 * /api/{translationId}/{bookId}/{chapterNumber}/audio/{reader}.mp3
 * @param srcDir The source directory containing .mp3 files in OpenBible filename format.
 * @param destDir The destination directory for files in API format.
 * @param options The options.
 */
export async function copyOpenBibleAudio(
    srcDir: string,
    destDir: string,
    options: CopyOpenBibleAudioOptions = {}
): Promise<void> {
    const logger = log.getLogger();

    // let folder = `${translation}_${bookOrder}_Chapters_${reader}`;

    const folders = new Map<string, Map<string, string>>([
        [
            'BSB',
            new Map([
                ['hays', 'BSB_Chapters_Hays'],
                ['souer', 'BSB_Chapters_Souer'],
                ['david', 'BSB_Chapters_David'],
            ]),
        ],
    ]);

    const translationsToProcess: Array<[string, string]> = options.translation
        ? (options.readers?.length
              ? options.readers
              : Array.from(
                    KNOWN_AUDIO_FILE_TRANSLATIONS.get(
                        options.translation
                    )?.keys() ?? []
                )
          ).map((reader) => [options.translation!, reader])
        : Array.from(KNOWN_AUDIO_FILE_TRANSLATIONS.entries()).flatMap(
              ([translationId, readers]) =>
                  Array.from(readers.keys()).map((reader): [string, string] => [
                      translationId,
                      reader,
                  ])
          );

    type CopyTask = {
        translationId: string;
        reader: string;
        bookId: string;
        chapter: number;
        filename: string;
        srcPath: string;
        destPath: string;
    };

    const tasks: CopyTask[] = [];

    for (const [translationId, reader] of translationsToProcess) {
        const generator =
            KNOWN_AUDIO_FILE_TRANSLATIONS.get(translationId)?.get(reader);

        if (!generator) {
            logger.warn(
                'Unknown translation/reader:',
                `${translationId}/${reader}`
            );
            continue;
        }

        const folder = folders.get(translationId)?.get(reader);
        if (!folder) {
            logger.warn(
                'No folder mapping found for translation/reader:',
                `${translationId}/${reader}`
            );
            continue;
        }

        for (const [bookId, chapters] of bookChapterCountMap) {
            for (let chapter = 1; chapter <= chapters; chapter++) {
                const filename = generator(bookId, chapter);
                tasks.push({
                    translationId,
                    reader,
                    bookId,
                    chapter,
                    filename,
                    srcPath: path.resolve(srcDir, folder, filename),
                    destPath: path.resolve(
                        destDir,
                        'api',
                        translationId,
                        bookId,
                        chapter.toString(),
                        'audio',
                        `${reader}.mp3`
                    ),
                });
            }
        }
    }

    for (const task of tasks) {
        const { filename, srcPath, destPath } = task;
        if (!(await exists(srcPath))) {
            logger.warn('Source file not found:', srcPath);
            continue;
        }

        if (!options.overwrite && (await exists(destPath))) {
            continue;
        }

        await mkdir(path.dirname(destPath), { recursive: true });
        await copyFile(srcPath, destPath);
        logger.log(
            `Copied: ${filename} -> ${path.relative(destDir, destPath)}`
        );
    }
}
