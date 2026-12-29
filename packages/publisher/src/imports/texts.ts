import type { DatasetAuthorText } from '@helloao/tools/generation/dataset.js';
import {
    AuthorSourceSchema,
    buildAuthorText,
    checkAuthorTextTranslation,
    type AuthorTextProblem,
    type AuthorTextSourceDirectory,
} from '@helloao/tools/generation/texts.js';
import { hashJson } from '@helloao/tools/publishing/versions.js';
import { getEnglishName } from 'all-iso-language-codes';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { AuthorIndex, AuthorIndexText } from '../author-index.js';
import { jobs, sourceVersionFiles } from '../db/schema.js';
import type { JobId, ResourceId, Sha256 } from '../ids.js';
import { LIMITS } from '../limits.js';
import {
    findLinkProblems,
    loadAuthorIndexes,
    toTranslationCheck,
} from '../publishing/author-links.js';
import type { SourceRepository } from '../storage/source-repository.js';
import { mapConcurrently } from '../storage/streams.js';
import { startsAsMp3, sumReaders, toReference } from './audio.js';
import { isAudioPath } from './audio-paths.js';
import {
    finish,
    listVersionFiles,
    loadJob,
    NOT_UTF8,
    readText,
    type ImportContext,
} from './import.js';
import { findLocation } from './locations.js';
import { loadResult, parsedTextKey, saveParsedText } from './parsed-files.js';
import {
    Issues,
    MAX_ISSUES,
    MAX_ISSUES_PER_FILE,
    type IssueLists,
    type ReportBook,
    type ReportReader,
} from './report.js';
import { DAMAGED_TEXT } from './metadata.js';
import { isStorable } from './storable.js';
import {
    AUTHOR_PATH,
    parseTextPath,
    TEXT_METADATA,
    type TextFile,
} from './text-paths.js';

// The steps of importing a revision of an author. A text has the place that a book has in a translation: each one is
// parsed, built and compared on its own, its parts are the chapters, and its paragraphs the verses.
// The checks are the ones of the CLI. What depends on other authors is checked when it's published.

export type AuthorMetadata = z.infer<typeof AuthorSourceSchema>;

/** Checks an author.json. */
export function parseAuthor(json: string): {
    author: AuthorMetadata | null;
    issues: Issues;
} {
    const issues = new Issues(MAX_ISSUES_PER_FILE);
    const data = parseJson(json, (message, location) => {
        issues.error({ code: 'metadata_invalid', message, ...location });
    });
    if (data === undefined) {
        return { author: null, issues };
    }
    const result = AuthorSourceSchema.safeParse(data);
    if (!result.success) {
        for (const { path, message } of result.error.issues) {
            issues.error({
                code: 'metadata_invalid',
                message: path.length
                    ? `${path.join('.')}: ${message}`
                    : message,
            });
        }
        return { author: null, issues };
    }
    if (!isStorable(result.data)) {
        issues.error({ code: 'metadata_invalid', message: DAMAGED_TEXT });
    }
    for (const field of ['website', 'imageUrl'] as const) {
        const url = result.data[field];
        if (url !== undefined && !isWebAddress(url)) {
            issues.error({
                code: 'metadata_invalid',
                message: `${field}: ${NOT_WEB_ADDRESS}`,
            });
        }
    }
    return { author: result.data, issues };
}

const NOT_WEB_ADDRESS = 'Use a full web address, such as "https://example.org"';

/** Apps show these as links, so no other protocols. */
function isWebAddress(url: string): boolean {
    return /^https?:\/\//i.test(url) && URL.canParse(url);
}

function parseJson(
    json: string,
    invalid: (
        message: string,
        location: { line?: number; column?: number }
    ) => void
): unknown {
    try {
        return JSON.parse(json.replace(/^\uFEFF/, ''));
    } catch (error) {
        const { message, ...location } = findLocation(error, json);
        invalid(message, location);
        return undefined;
    }
}

export type AuthorManifest = {
    author: AuthorMetadata | null;
    textIds: string[];
    issues: IssueLists;
};

/** Checks the author.json, and finds out which texts there are. */
export async function validateAuthor(
    { db, sources }: ImportContext,
    jobId: JobId
): Promise<AuthorManifest> {
    const { revision } = await loadJob(db, jobId);
    const files = await listVersionFiles(db, revision);
    const issues = new Issues(MAX_ISSUES);
    const textIds = new Set<string>();
    let author: AuthorMetadata | null = null;
    for (const { path, sha256 } of files) {
        const file = parseTextPath(path);
        if (file) {
            textIds.add(file.textId);
        } else if (path === AUTHOR_PATH) {
            const text = await readText(sources, sha256);
            if (text === null) {
                issues.error({ ...NOT_UTF8, path });
            } else {
                const parsed = parseAuthor(text);
                author = parsed.author;
                issues.add(parsed.issues, path);
            }
        } else if (isAudioPath(path)) {
            issues.error({
                code: 'audio_path',
                message:
                    'Audio has to be next to the part that it belongs to, at {text}/{part}.{audio}.mp3, such as on-prayer/1.original.mp3. The names of texts and audio can have small letters, digits, - and _',
                path,
            });
        } else {
            issues.warn({
                code: 'ignored_file',
                message: 'The file is stored, but not used',
                path,
            });
        }
    }
    if (!files.some((f) => f.path === AUTHOR_PATH)) {
        issues.error({
            code: 'metadata_missing',
            message: `There is no ${AUTHOR_PATH}`,
            path: AUTHOR_PATH,
        });
    }
    if (textIds.size > LIMITS.text_count) {
        issues.error({
            code: 'too_many_files',
            message: `There are ${textIds.size} texts. The limit "text_count" is ${LIMITS.text_count}`,
        });
        textIds.clear();
    }
    await db
        .update(jobs)
        .set({ stepsTotal: textIds.size })
        .where(eq(jobs.id, jobId));
    return { author, textIds: [...textIds].sort(), issues: issues.toJSON() };
}

/** What importing one text gave. */
export type TextResult = {
    /** Null if it has errors. */
    book: ReportBook | null;
    /** Where the parsed text is. */
    key: string;
    recordings: number;
    readers: ReportReader[];
    index: AuthorIndexText | null;
    issues: IssueLists;
};

/** Parses and checks one text, unless that was done before. */
export async function parseText(
    { db, staging, sources, processorVersion }: ImportContext,
    jobId: JobId,
    textId: string,
    /** How many texts are done after this one. */
    done: number
): Promise<TextResult> {
    const { revision, resource } = await loadJob(db, jobId);
    const files = (
        await db
            .select({
                path: sourceVersionFiles.path,
                sha256: sourceVersionFiles.sha256,
                size: sourceVersionFiles.size,
            })
            .from(sourceVersionFiles)
            .where(
                and(
                    eq(sourceVersionFiles.kind, revision.kind),
                    eq(sourceVersionFiles.resourceId, revision.resourceId),
                    eq(sourceVersionFiles.number, revision.number),
                    sql`starts_with(${sourceVersionFiles.path}, ${`${textId}/`})`
                )
            )
            .orderBy(asc(sourceVersionFiles.path))
    ).flatMap((f): SourceTextFile[] => {
        const file = parseTextPath(f.path);
        return file ? [{ ...f, file }] : [];
    });
    // The database can have another order than the one that the hash was made with.
    files.sort((a, b) => (a.path < b.path ? -1 : 1));
    const first = files.find((f) => f.file.type === 'metadata') ?? files[0];
    if (!first) {
        throw new Error(`There are no files of ${textId}`);
    }
    const hash = hashJson(files.map((f) => [f.path, f.sha256]));
    const key = parsedTextKey(
        first.sha256,
        resource.id,
        hash,
        processorVersion
    );
    let result = await loadResult<TextResult>(staging, key);
    if (!result) {
        const { text, issues } = await readTextFiles(
            sources,
            resource.id,
            textId,
            files
        );
        const sha256 = text && hashJson(text);
        const recordings = files.filter((f) => f.file.type === 'recording');
        result = {
            book: text && {
                id: textId,
                name: text.title,
                path: first.path,
                chapters: text.parts.length,
                verses: text.parts.reduce(
                    (sum, p) => sum + (p.content?.length ?? 0),
                    0
                ),
                sha256: sha256 ?? '',
            },
            key,
            recordings: recordings.length,
            readers: countReaders(files.map((f) => f.file)),
            index: text && indexText(resource.id, text),
            issues: issues.toJSON(),
        };
        await saveParsedText(staging, key, text, result);
    }
    await db
        .update(jobs)
        .set({ stepsDone: sql`greatest(${jobs.stepsDone}, ${done}::int)` })
        .where(eq(jobs.id, jobId));
    return result;
}

/** What is reported if parsing a text takes too much time or memory. */
export function crashedText(textId: string): TextResult {
    const issues = new Issues(1);
    issues.error({
        code: 'parse_error',
        message: 'The text could not be read within the time and memory limits',
        path: `${textId}/${TEXT_METADATA}`,
        book: textId,
    });
    return {
        book: null,
        key: '',
        recordings: 0,
        readers: [],
        index: null,
        issues: issues.toJSON(),
    };
}

interface SourceTextFile {
    path: string;
    sha256: Sha256;
    size: number;
    file: TextFile;
}

function countReaders(files: readonly TextFile[]): ReportReader[] {
    return sumReaders(
        files.flatMap((f) =>
            f.type === 'recording' || f.type === 'timings'
                ? [
                      {
                          reader: f.audio,
                          chapters: f.type === 'recording' ? 1 : 0,
                          timings: f.type === 'timings' ? 1 : 0,
                      },
                  ]
                : []
        )
    );
}

const isKnownLanguage = (code: string) =>
    /^[a-z]{3}$/.test(code) && !!getEnglishName(code);

async function readTextFiles(
    sources: SourceRepository,
    authorId: ResourceId,
    textId: string,
    files: readonly SourceTextFile[]
): Promise<{ text: DatasetAuthorText | null; issues: Issues }> {
    const issues = new Issues(MAX_ISSUES_PER_FILE);
    const source: AuthorTextSourceDirectory = {
        id: textId,
        path: textId,
        metadata: undefined,
        parts: {},
        timings: {},
        recordings: {},
    };
    const { recordings = {} } = source;
    await mapConcurrently(files, 4, async ({ path, sha256, size, file }) => {
        if (file.type === 'recording') {
            if (!(await startsAsMp3(sources, { sha256, size }))) {
                issues.error({
                    code: 'audio_invalid',
                    message: 'The file is not an MP3',
                    path,
                    book: textId,
                    chapter: file.part,
                });
            }
            (recordings[file.part] ??= {})[file.audio] = toReference({
                sha256,
                size,
            });
            return;
        }
        const content = await readText(sources, sha256);
        if (content === null) {
            issues.error({ ...NOT_UTF8, path, book: textId });
        } else if (file.type === 'part') {
            source.parts[file.part] = content;
        } else {
            const data = parseJson(content, (message, location) => {
                issues.error({
                    code:
                        file.type === 'metadata'
                            ? 'metadata_invalid'
                            : 'timings_invalid',
                    message,
                    path,
                    book: textId,
                    ...location,
                });
            });
            if (file.type === 'metadata') {
                source.metadata = data;
            } else {
                (source.timings[file.part] ??= {})[file.audio] = data;
            }
        }
    });
    // The files are done in any order, but the same ones should always give the same text.
    source.recordings = Object.fromEntries(
        Object.entries(recordings).map(([part, byAudio]) => [
            part,
            Object.fromEntries(
                Object.entries(byAudio).sort(([a], [b]) => (a < b ? -1 : 1))
            ),
        ])
    );
    source.timings = Object.fromEntries(
        Object.entries(source.timings).map(([part, byAudio]) => [
            part,
            Object.fromEntries(
                Object.entries(byAudio).sort(([a], [b]) => (a < b ? -1 : 1))
            ),
        ])
    );
    if (issues.errorCount > 0) {
        // Everything else that would be found is only because of these.
        return { text: null, issues };
    }
    // The names of other authors can change at any time, so they are added when the files are made.
    const built = buildAuthorText(authorId, source, {
        isKnownLanguage,
        getAuthorName: () => '',
    });
    for (const problem of built.problems) {
        issues.error({ ...describeProblem(textId, problem) });
    }
    for (const problem of built.warnings) {
        issues.warn({
            ...describeProblem(textId, problem),
            code: 'untimed_words',
        });
    }
    if (!built.text) {
        return { text: null, issues };
    }
    checkAddresses(built.text, issues);
    return {
        text: issues.errorCount === 0 ? normalize(built.text) : null,
        issues,
    };
}

function describeProblem(
    textId: string,
    { path, field, message }: AuthorTextProblem
) {
    const file = parseTextPath(path);
    const text = message.charAt(0).toUpperCase() + message.slice(1);
    return {
        code:
            field === 'licenseUrl'
                ? ('license_required' as const)
                : file?.type === 'timings'
                  ? ('timings_invalid' as const)
                  : ('text_invalid' as const),
        message: field ? `${field}: ${message}` : text,
        path,
        book: textId,
        ...(file && 'part' in file && { chapter: file.part }),
    };
}

function checkAddresses(
    { id, licenseUrl, parts }: DatasetAuthorText,
    issues: Issues
) {
    const at = { path: `${id}/text.json`, book: id };
    if (!isWebAddress(licenseUrl)) {
        issues.error({
            code: 'license_required',
            message: `licenseUrl: ${NOT_WEB_ADDRESS}`,
            ...at,
        });
    }
    for (const { number, audio } of parts) {
        for (const [name, { url }] of Object.entries(audio)) {
            if (!url.startsWith('recording:') && !isWebAddress(url)) {
                issues.error({
                    code: 'text_invalid',
                    message: `audio.${name}.urls.${number}: ${NOT_WEB_ADDRESS}`,
                    ...at,
                    chapter: number,
                });
            }
        }
    }
}

/** The CLI keeps texts in a database, which can't tell apart an empty field and a missing one. */
function normalize({
    licenseNotes,
    licenseNotice,
    ...text
}: DatasetAuthorText): DatasetAuthorText {
    return {
        ...text,
        ...(licenseNotes && { licenseNotes }),
        ...(licenseNotice && { licenseNotice }),
    };
}

function indexText(
    authorId: ResourceId,
    { id, title, date, language, translationOf, parts }: DatasetAuthorText
): AuthorIndexText {
    const credits = parts.flatMap((p) => p.authors.map((a) => a.id));
    return {
        id,
        title,
        date,
        language,
        numberOfParts: parts.length,
        translationOf,
        credits: [...new Set(credits)]
            .filter((credit) => credit !== authorId)
            .sort(),
    };
}

/** The hash of what an author's version contains. The texts have to be sorted by ID. */
export const hashAuthor = (
    id: ResourceId,
    author: AuthorMetadata,
    texts: readonly { id: string; sha256: string }[]
): Sha256 =>
    hashJson([id, author, texts.map((t) => [t.id, t.sha256])]) as Sha256;

/** Writes the report, and makes the revision ready, or fails it. */
export async function summarizeAuthor(
    { db, processorVersion, targets }: ImportContext,
    jobId: JobId,
    { author, issues: found, textIds }: AuthorManifest,
    results: readonly TextResult[]
): Promise<void> {
    const { resource } = await loadJob(db, jobId);
    const issues = new Issues(MAX_ISSUES);
    issues.add(found);
    results.forEach((r) => {
        issues.add(r.issues);
    });
    const books = results.flatMap((r) => r.book ?? []);
    const index: AuthorIndex = {
        name: author?.name ?? '',
        texts: results.flatMap((r) => r.index ?? []),
    };
    // A text with errors isn't in the index, and would look like it doesn't exist.
    if (index.texts.length === textIds.length) {
        checkOwnTranslations(resource.id, index, issues);
        for (const { target, url } of targets) {
            if (!resource.targets.includes(target)) {
                continue;
            }
            const others = await loadAuthorIndexes(db, url);
            for (const { textId, message } of findLinkProblems(
                resource,
                index,
                others,
                target
            )) {
                issues.warn({
                    code: 'author_links',
                    message: `${message} The revision can’t be published before that is solved`,
                    path: `${textId}/text.json`,
                    book: textId,
                });
            }
        }
    }
    const readers = sumReaders(results.flatMap((r) => r.readers));
    const report = {
        books,
        ...(readers.length > 0 && { audio: readers }),
        chapterCount: books.reduce((sum, b) => sum + b.chapters, 0),
        verseCount: books.reduce((sum, b) => sum + b.verses, 0),
        ...issues.toJSON(),
    };
    await finish(
        db,
        jobId,
        issues.errorCount === 0 && author
            ? {
                  report,
                  urls: targets.map((t) => t.url),
                  contentSha256: hashAuthor(resource.id, author, books),
                  parsedBooks: results.map(({ book, key, recordings }) => ({
                      bookId: book?.id ?? '',
                      key,
                      ...(recordings > 0 && { recordings }),
                  })),
                  authorIndex: index,
              }
            : { report },
        { processorVersion }
    );
}

/** Its own texts never change without a new version, so these are errors. */
function checkOwnTranslations(
    authorId: ResourceId,
    { texts }: AuthorIndex,
    issues: Issues
) {
    for (const text of texts) {
        const link = text.translationOf;
        if (link?.authorId !== authorId) {
            continue;
        }
        const original = texts.find((t) => t.id === link.id);
        const problem = checkAuthorTextTranslation(
            toTranslationCheck(text),
            link,
            original && toTranslationCheck(original)
        );
        if (problem) {
            issues.error(
                describeProblem(text.id, {
                    ...problem,
                    path: `${text.id}/text.json`,
                })
            );
        }
    }
}
