import { DatasetEntityTypeSchema } from '@helloao/tools/generation/common-types.js';
import { z } from '@hono/zod-openapi';

/** What can be wrong with a revision. Errors stop it from being published, warnings don't. */
export const ERROR_CODES = [
    'audio_invalid',
    'audio_path',
    'data_invalid',
    'duplicate_book',
    'duplicate_chapter',
    'duplicate_entity',
    'duplicate_introduction',
    'duplicate_profile',
    'empty_book',
    'id_mismatch',
    'internal',
    'license_required',
    'metadata_invalid',
    'metadata_missing',
    'missing_book_id',
    'missing_book_name',
    'no_source_files',
    'not_utf8',
    'parse_error',
    'profile_invalid',
    'text_invalid',
    'timings_invalid',
    'too_many_entities',
    'too_many_files',
    'unknown_book',
] as const;
export const WARNING_CODES = [
    'audio_unused',
    'author_links',
    'broken_link',
    'duplicate_verse',
    'empty_chapter',
    'extra_chapters',
    'ignored_file',
    'missing_chapters',
    'missing_verses',
    'parse_warning',
    'peripheral_book',
    'timings_count',
    'timings_without_audio',
    'unknown_field',
    'untimed_words',
] as const;

const locationShape = {
    message: z.string(),
    path: z.string().optional(),
    line: z.number().int().optional(),
    column: z.number().int().optional(),
    book: z.string().optional(),
    chapter: z.number().int().optional(),
};

export const ReportErrorSchema = z
    .object({ code: z.enum(ERROR_CODES), ...locationShape })
    .openapi('ReportError');
export const ReportWarningSchema = z
    .object({ code: z.enum(WARNING_CODES), ...locationShape })
    .openapi('ReportWarning');
export type ReportError = z.infer<typeof ReportErrorSchema>;
export type ReportWarning = z.infer<typeof ReportWarningSchema>;

export const ReportBookSchema = z
    .object({
        id: z.string(),
        name: z.string(),
        path: z.string(),
        chapters: z.number().int(),
        verses: z.number().int(),
        sha256: z.string(),
    })
    .openapi('ReportBook');
export type ReportBook = z.infer<typeof ReportBookSchema>;

export const ReportReaderSchema = z
    .object({
        reader: z.string(),
        chapters: z.number().int().openapi({
            description: 'How many chapters have a recording in this version',
        }),
        timings: z.number().int().openapi({
            description:
                'How many chapters have timings in this version. The recording can also be one that the API links to',
        }),
    })
    .openapi('ReportReader');
export type ReportReader = z.infer<typeof ReportReaderSchema>;

export const ReportSchema = z
    .object({
        audio: z.array(ReportReaderSchema).optional().openapi({
            description: 'The audio that was uploaded, if there is any',
        }),
        books: z.array(ReportBookSchema),
        entities: z
            .array(
                z.object({
                    type: DatasetEntityTypeSchema,
                    count: z.number().int(),
                })
            )
            .optional()
            .openapi({
                description:
                    'How many people, places and so on a dataset has, if there are any',
            }),
        profileCount: z.number().int().optional().openapi({
            description:
                'How many profiles a commentary has, if there are any. They are articles about people and topics',
        }),
        chapterCount: z.number().int(),
        verseCount: z.number().int(),
        errors: z.array(ReportErrorSchema).openapi({
            description: 'The first errors. `errorCount` has the total',
        }),
        errorCount: z.number().int(),
        warnings: z.array(ReportWarningSchema).openapi({
            description: 'The first warnings. `warningCount` has the total',
        }),
        warningCount: z.number().int(),
    })
    .openapi('Report');
export type Report = z.infer<typeof ReportSchema>;

/** What parsing one file gave. The path isn't in it, because the same file can be in several places. */
export type FileResult = {
    books: Omit<ReportBook, 'path'>[];
    /** How many profiles a file of a commentary has, if there are any. */
    profiles?: number;
    issues: IssueLists;
};

export interface ParsedBook {
    bookId: string;
    /**
     * The key of the parsed file that the book is in, in the staging bucket. For datasets, it can also be a part of the
     * entities.
     */
    key: string;
    /** How many of its recordings were uploaded. */
    recordings?: number;
}

/** How many errors and warnings are kept, for each file and in the whole report. */
export const MAX_ISSUES_PER_FILE = 50;
export const MAX_ISSUES = 500;
const MAX_MESSAGE_LENGTH = 500;

/** Collects errors and warnings, but keeps only the first ones, so that a broken file can't fill the database. */
export class Issues {
    readonly errors: ReportError[] = [];
    readonly warnings: ReportWarning[] = [];
    errorCount = 0;
    warningCount = 0;

    constructor(private readonly max: number) {}

    error(error: ReportError) {
        this.errorCount += 1;
        if (this.errors.length < this.max) {
            this.errors.push(shorten(error));
        }
    }

    warn(warning: ReportWarning) {
        this.warningCount += 1;
        if (this.warnings.length < this.max) {
            this.warnings.push(shorten(warning));
        }
    }

    /** Adds what was collected elsewhere, such as for the file with this path. */
    add(other: IssueLists, path?: string) {
        const at = path === undefined ? {} : { path };
        other.errors.forEach((e) => {
            this.error({ ...e, ...at });
        });
        other.warnings.forEach((w) => {
            this.warn({ ...w, ...at });
        });
        // The ones that weren't kept still count.
        this.errorCount += other.errorCount - other.errors.length;
        this.warningCount += other.warningCount - other.warnings.length;
    }

    toJSON(): IssueLists {
        const { errors, errorCount, warnings, warningCount } = this;
        return { errors, errorCount, warnings, warningCount };
    }
}

// An alias instead of an interface, because Workflows only accept those as step results.
export type IssueLists = Pick<
    Report,
    'errors' | 'errorCount' | 'warnings' | 'warningCount'
>;

function shorten<T extends { message: string }>(issue: T): T {
    return issue.message.length <= MAX_MESSAGE_LENGTH
        ? issue
        : {
              ...issue,
              message: `${issue.message.slice(0, MAX_MESSAGE_LENGTH)}…`,
          };
}
