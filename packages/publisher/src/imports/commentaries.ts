import { bookOrderMap } from '@helloao/tools/generation/book-order.js';
import type { DatasetCommentaryBook } from '@helloao/tools/generation/dataset.js';
import { hashJson } from '@helloao/tools/publishing/versions.js';
import { eq, sql } from 'drizzle-orm';
import { jobs, type SourceFormat } from '../db/schema.js';
import type { JobId, Sha256 } from '../ids.js';
import { LIMITS } from '../limits.js';
import type { SourceRepository } from '../storage/source-repository.js';
import { mapConcurrently } from '../storage/streams.js';
import { mergeAudio, summarizeReaders, sumReaders } from './audio.js';
import { isAudioPath } from './audio-paths.js';
import { hashCommentaryContent } from './content-hash.js';
import {
    finish,
    ignoreFile,
    listVersionFiles,
    loadAudioIndex,
    loadJob,
    METADATA_PATH,
    NOT_UTF8,
    PLACEHOLDER,
    readMetadataFile,
    readText,
    warnAboutUnusedBooks,
    type AudioBooks,
    type ImportContext,
} from './import.js';
import { findLocation } from './locations.js';
import {
    parseMetadata,
    type CommentaryMetadata,
    CommentaryMetadataSchema,
} from './metadata.js';
import {
    describeBook,
    mergeBooks,
    mergeProfiles,
    parseCommentaryFile,
    prepare,
    type CommentaryFileType,
} from './parse-commentary.js';
import {
    bookKey,
    loadBook,
    loadProfiles,
    loadResult,
    parsedKey,
    profilesKey,
    saveCommentary,
    saveBook,
    saveProfiles,
} from './parsed-files.js';
import {
    Issues,
    MAX_ISSUES,
    MAX_ISSUES_PER_FILE,
    type FileResult,
    type IssueLists,
    type ReportBook,
    type ReportReader,
} from './report.js';
import {
    findModuleBooks,
    isModuleConfig,
    readModuleBook,
    type ModuleBook,
} from './sword.js';

// The steps of importing a revision of a commentary. They are the ones of a translation, with two differences: a book can
// be in several files, which are put together, and a SWORD module is one step for each of its books.

// These are aliases because Workflows don't accept interfaces as step results.
export type CommentaryFile = {
    path: string;
    sha256: Sha256;
    fileType: CommentaryFileType;
    /** Only for SWORD modules. */
    module?: ModuleBook;
};
export type CommentaryManifest = {
    metadata: CommentaryMetadata | null;
    sourceFormat: SourceFormat | null;
    sources: CommentaryFile[];
    hasAudio: boolean;
    issues: IssueLists;
};

const FORMATS = {
    'commentary/csv': 'csv',
    'commentary/tyndale-xml': 'tyndale',
    'commentary/sword': 'sword',
} as const satisfies Record<CommentaryFileType, SourceFormat>;

function fileTypeOf(path: string): CommentaryFileType | null {
    return isModuleConfig(path)
        ? 'commentary/sword'
        : /\.csv$/i.test(path)
          ? 'commentary/csv'
          : // Only the items of Tyndale's open resources are supported, whatever the files are called.
            /\.xml$/i.test(path)
            ? 'commentary/tyndale-xml'
            : null;
}

/** Checks the metadata, and finds out what has to be parsed. */
export async function validateCommentary(
    { db, sources }: ImportContext,
    jobId: JobId
): Promise<CommentaryManifest> {
    const { revision, resource } = await loadJob(db, jobId);
    const all = await listVersionFiles(db, revision);
    const files = all.filter((f) => !isAudioPath(f.path));
    const issues = new Issues(MAX_ISSUES);
    const metadata = await readMetadataFile(sources, files, issues, (text) =>
        parseMetadata(text, resource.id, CommentaryMetadataSchema)
    );

    const found: CommentaryFile[] = [];
    const used = new Set([METADATA_PATH]);
    for (const { path, sha256 } of files) {
        const fileType = fileTypeOf(path);
        if (!fileType) {
            continue;
        }
        used.add(path);
        if (fileType !== 'commentary/sword') {
            found.push({ path, sha256, fileType });
            continue;
        }
        try {
            const { books, paths } = await findModuleBooks(
                sources,
                sha256,
                files
            );
            paths.forEach((p) => used.add(p));
            found.push(
                ...books.map((module) => ({ path, sha256, fileType, module }))
            );
        } catch (error) {
            issues.error({ code: 'parse_error', ...findLocation(error), path });
        }
    }
    for (const { path } of files) {
        if (!used.has(path)) {
            ignoreFile(path, issues);
        }
    }
    if (found.length === 0 && issues.errorCount === 0) {
        issues.error({
            code: 'no_source_files',
            message:
                'There are no .csv files, .xml files, or SWORD modules (the folders mods.d and modules)',
        });
    }
    if (found.length > LIMITS.source_file_count) {
        issues.error({
            code: 'too_many_files',
            message: `There are ${found.length} source files. The limit "source_file_count" is ${LIMITS.source_file_count}`,
        });
        found.length = 0;
    }
    const formats = [...new Set(found.map((f) => FORMATS[f.fileType]))];
    await db
        .update(jobs)
        .set({ stepsTotal: found.length })
        .where(eq(jobs.id, jobId));
    return {
        metadata,
        sourceFormat: formats.length > 1 ? 'mixed' : (formats[0] ?? null),
        sources: found,
        hasAudio: files.length < all.length,
        issues: issues.toJSON(),
    };
}

/** Where the parsed form of a file is. */
function keyOf(
    { sha256, fileType, module }: CommentaryFile,
    metadata: Pick<CommentaryMetadata, 'id' | 'language'>,
    processorVersion: string
) {
    const key = parsedKey(
        sha256,
        FORMATS[fileType],
        metadata,
        processorVersion
    );
    // The file only says what the module is. The text is in the others.
    return module
        ? `${key}/${module.bookId}-${hashJson(module.files).slice(0, 16)}`
        : key;
}

async function readContent(
    sources: SourceRepository,
    { sha256, module }: CommentaryFile
): Promise<string | null> {
    return module
        ? await readModuleBook(sources, sha256, module)
        : await readText(sources, sha256);
}

/** Parses one file, or one book of a module, unless that was done before. */
export async function parseCommentary(
    { db, staging, sources, processorVersion }: ImportContext,
    jobId: JobId,
    file: CommentaryFile,
    metadata: CommentaryMetadata | null,
    /** How many files are done after this one. */
    done: number
): Promise<FileResult> {
    const { resource } = await loadJob(db, jobId);
    const input = metadata ?? { ...PLACEHOLDER, id: resource.id };
    const key = keyOf(file, input, processorVersion);
    let result = await loadResult<FileResult>(staging, key);
    if (!result) {
        const content = await readContent(sources, file);
        if (content === null) {
            const issues = new Issues(1);
            issues.error(NOT_UTF8);
            return { books: [], issues: issues.toJSON() };
        }
        const parsed = parseCommentaryFile(content, file.fileType, input);
        result = parsed.result;
        await saveCommentary(staging, key, parsed, result);
    }
    await db
        .update(jobs)
        .set({ stepsDone: sql`greatest(${jobs.stepsDone}, ${done}::int)` })
        .where(eq(jobs.id, jobId));
    return result;
}

export interface CommentaryOutcome extends CommentaryFile {
    result: FileResult;
}

/** A book, once everything that belongs to it was put together. */
export type FinishedBook = {
    book: FileResult['books'][number];
    key: string;
    recordings: number;
    readers: ReportReader[];
    issues: IssueLists;
};

/** The books that are in several files, or that have audio. All others are done when their file is. */
export function findUnfinishedBooks(
    files: readonly CommentaryOutcome[],
    audio: AudioBooks | null
): { bookId: string; files: CommentaryFile[] }[] {
    const byBook = new Map<string, CommentaryFile[]>();
    for (const { result, ...file } of files) {
        for (const { id } of result.books) {
            byBook.set(id, [...(byBook.get(id) ?? []), file]);
        }
    }
    return [...byBook]
        .filter(
            ([bookId, own]) => own.length > 1 || audio?.bookIds.includes(bookId)
        )
        .map(([bookId, own]) => ({ bookId, files: own }));
}

/** Puts the parts of a book from several files together, and adds its audio. */
export async function finishBook(
    { db, staging, processorVersion }: ImportContext,
    jobId: JobId,
    bookId: string,
    files: readonly CommentaryFile[],
    metadata: CommentaryMetadata,
    hasAudio: boolean
): Promise<FinishedBook> {
    const { revision } = await loadJob(db, jobId);
    const keys = files.map((f) => keyOf(f, metadata, processorVersion));
    const parts: DatasetCommentaryBook[] = [];
    for (const key of keys) {
        parts.push(
            await loadBook<DatasetCommentaryBook>(
                staging,
                bookKey(key, bookId),
                bookId
            )
        );
    }
    const issues = new Issues(MAX_ISSUES_PER_FILE);
    const merged = mergeBooks(parts, issues);
    const entries = hasAudio
        ? ((await loadAudioIndex(staging, revision.id))[bookId] ?? [])
        : [];
    const { chapters, used } = mergeAudio(
        merged.chapters.map(
            ({
                chapter,
                thisChapterAudioLinks = {},
                thisChapterAudioTimings = {},
            }) => ({ chapter, thisChapterAudioLinks, thisChapterAudioTimings })
        ),
        entries,
        { bookId, kind: 'commentary' },
        issues
    );
    const {
        books: [book],
    } = prepare(metadata, { books: [{ ...merged, chapters }], profiles: [] });
    if (!book) {
        throw new Error(`There is no ${bookId}`);
    }
    // Next to the first part, so that it's deleted along with it.
    const key = `${bookKey(keys[0] ?? '', bookId)}/${hashJson([keys, entries])}`;
    await saveBook(staging, key, book);
    return {
        book: describeBook(book),
        key,
        recordings: used.filter((e) => e.recording).length,
        readers: summarizeReaders(used),
        issues: issues.toJSON(),
    };
}

/** Writes the report, and makes the revision ready, or fails it. */
export async function summarizeCommentary(
    { db, staging, processorVersion, targets }: ImportContext,
    jobId: JobId,
    { metadata, ...manifest }: CommentaryManifest,
    files: readonly CommentaryOutcome[],
    finished: readonly FinishedBook[],
    audio: AudioBooks | null
): Promise<void> {
    const issues = new Issues(MAX_ISSUES);
    issues.add(manifest.issues);
    const keys = metadata
        ? files.map((f) => keyOf(f, metadata, processorVersion))
        : [];
    const books = new Map<
        string,
        ReportBook & { key: string; recordings?: number }
    >();
    files.forEach(({ path, result }, i) => {
        issues.add(result.issues, path);
        for (const book of result.books) {
            if (!books.has(book.id)) {
                books.set(book.id, {
                    ...book,
                    path,
                    key: bookKey(keys[i] ?? '', book.id),
                });
            }
        }
    });
    for (const { book, key, recordings, issues: own } of finished) {
        issues.add(own);
        const { path = '' } = books.get(book.id) ?? {};
        books.set(book.id, {
            ...book,
            path,
            key,
            ...(recordings > 0 && { recordings }),
        });
    }
    if (audio) {
        issues.add(audio.issues);
        warnAboutUnusedBooks(audio, books, 'commentary', issues);
    }
    if (files.length > 0 && books.size === 0 && issues.errorCount === 0) {
        issues.error({
            code: 'no_source_files',
            message: 'None of the files has notes on a book of the Bible',
        });
    }

    const withProfiles = files.flatMap(({ result }, i) =>
        result.profiles ? [keys[i] ?? ''] : []
    );
    const parts = metadata
        ? await mapConcurrently(withProfiles, 4, (key) =>
              loadProfiles(staging, profilesKey(key))
          )
        : [];
    const profiles = mergeProfiles(parts.flat(), issues);

    const sorted = [...books.values()].sort(
        (a, b) => (bookOrderMap.get(a.id) ?? 0) - (bookOrderMap.get(b.id) ?? 0)
    );
    const report = {
        books: sorted.map(({ key, recordings, ...book }) => book),
        ...(audio && {
            audio: sumReaders(finished.flatMap((b) => b.readers)),
        }),
        ...(profiles.length > 0 && { profileCount: profiles.length }),
        chapterCount: sorted.reduce((sum, b) => sum + b.chapters, 0),
        verseCount: sorted.reduce((sum, b) => sum + b.verses, 0),
        ...issues.toJSON(),
    };
    const version = { sourceFormat: manifest.sourceFormat, processorVersion };
    if (issues.errorCount > 0 || !metadata) {
        await finish(db, jobId, { report }, version);
        return;
    }
    let parsedProfiles: string | null = null;
    if (withProfiles[0] !== undefined) {
        parsedProfiles = `${profilesKey(withProfiles[0])}/${hashJson(profiles)}`;
        await saveProfiles(staging, parsedProfiles, profiles);
    }
    await finish(
        db,
        jobId,
        {
            report,
            urls: targets.map((t) => t.url),
            contentSha256: hashCommentaryContent(metadata, sorted, profiles),
            parsedBooks: sorted.map(({ id, key, recordings }) => ({
                bookId: id,
                key,
                ...(recordings && { recordings }),
            })),
            parsedProfiles,
        },
        version
    );
}
