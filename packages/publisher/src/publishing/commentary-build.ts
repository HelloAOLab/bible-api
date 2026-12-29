import {
    commentaryChapterAudioApiLink,
    generateApiForDataset,
    generateFilesForApi,
    type ApiOutput,
} from '@helloao/tools/generation/api.js';
import type {
    CommentaryBook,
    CommentaryBookChapter,
} from '@helloao/tools/generation/common-types.js';
import type {
    DatasetCommentaryBook,
    DatasetCommentaryProfile,
} from '@helloao/tools/generation/dataset.js';
import type { PublishableCommentary } from '@helloao/tools/publishing/dataset.js';
import { splitMergableFiles } from '@helloao/tools/publishing/merge.js';
import type { CodeHashes } from '@helloao/tools/publishing/versions.js';
import { getEnglishName, getNativeName } from 'all-iso-language-codes';
import {
    hashCommentaryContent,
    toCommentary,
} from '../imports/content-hash.js';
import { prepare } from '../imports/parse-commentary.js';
import { loadBook, loadProfiles } from '../imports/parsed-files.js';
import type { ParsedBook } from '../imports/report.js';
import { findRecordings, withAudioLinks } from './audio-links.js';
import {
    Build,
    buildsPrefix,
    loadJson,
    saveJson,
    toFile,
    type BuildOptions,
    type BuiltBook,
    type BuiltIndex,
    type CommentarySource,
} from './build.js';
import { PUBLISH_OPTIONS } from './destination.js';

/** What the files of one book depend on in the other books: the links to the next chapter and its audio, and the totals. */
interface OutlineBook {
    info: CommentaryBook;
    chapters: (Omit<CommentaryBookChapter, 'chapter'> & {
        number: number;
        verses: number;
    })[];
}
interface Outline {
    commentary: Omit<PublishableCommentary, 'books' | 'profiles'>;
    books: OutlineBook[];
    /** All files say how many there are. */
    profileCount: number;
}

const toOutlineChapters = (
    chapters: OutlineBook['chapters']
): CommentaryBookChapter[] =>
    chapters.map(({ number, verses, ...audio }) => ({
        chapter: {
            number,
            content: Array.from({ length: verses }, (_, i) => ({
                type: 'verse' as const,
                number: i + 1,
                content: [''],
            })),
        },
        ...audio,
    }));

/** The files of a commentary. */
export class CommentaryBuild extends Build {
    constructor(
        bucket: R2Bucket,
        protected override readonly source: CommentarySource,
        codeHashes: CodeHashes | null,
        options?: BuildOptions
    ) {
        super(bucket, source, codeHashes, options);
    }

    override async buildIndex(): Promise<BuiltIndex> {
        return await this.cached('index.json.gz', async () => {
            const { api, files: all } = this.generate(await this.outline(), {
                profiles: await this.loadProfiles(),
            });
            const { files, merged } = splitMergableFiles(all);
            const completeFiles = completeOf(api);
            const { commentary } = completeFiles[0];
            const paths = [
                commentary.completeCommentaryApiLink,
                commentary.simpleCompleteCommentaryApiLink,
            ];
            // The profiles come before the lists that lead to them.
            const own = [
                ...api.commentaryProfileContents.map(
                    (p) => p.profile.thisProfileLink
                ),
                commentary.listOfProfilesApiLink,
                commentary.listOfBooksApiLink,
            ];
            const contents = new Map(files.map((f) => [f.path, f.content]));
            return {
                files: own.map((path) => toFile(path, contents.get(path))),
                merged,
                complete: completeFiles.map((content, i) => {
                    const books = '"books":[';
                    const json = JSON.stringify({ ...content, books: [] });
                    // A text can't have this, because its quotes would be escaped.
                    const start = json.indexOf(`${books}]`) + books.length;
                    if (start < books.length) {
                        throw new Error('There is no list of books');
                    }
                    return {
                        path: paths[i] ?? '',
                        start: json.slice(0, start),
                        end: json.slice(start),
                    };
                }),
            };
        });
    }

    override async buildBook(bookId: string): Promise<BuiltBook> {
        return await this.cached(`books/${bookId}.json.gz`, async () => {
            const outline = await this.outline();
            const { chapters } = await this.prepareBook(bookId);
            const { api, files } = this.generate(outline, {
                book: { id: bookId, chapters },
            });
            const recordings = findRecordings(
                chapters,
                this.recordingPaths(outline, bookId)
            );
            const index = outline.books.findIndex((b) => b.info.id === bookId);
            return {
                files: files
                    .filter((f) => belongsTo(f.content, bookId))
                    .map((f) => toFile(f.path, f.content)),
                complete: completeOf(api).map((c) =>
                    JSON.stringify(c.books[index])
                ),
                ...(recordings.length > 0 && { recordings }),
            };
        });
    }

    private recordingPaths({ commentary }: Outline, bookId: string) {
        return (chapter: number, reader: string) =>
            commentaryChapterAudioApiLink(
                commentary.id,
                bookId,
                chapter,
                reader,
                this.pathPrefix
            );
    }

    /** Generates the files, with only the outline of all books except for one. */
    private generate(
        outline: Outline,
        {
            book,
            profiles,
        }: {
            book?: { id: string; chapters: CommentaryBookChapter[] };
            profiles?: DatasetCommentaryProfile[];
        }
    ) {
        const { commentary, books, profileCount } = outline;
        const api = generateApiForDataset(
            {
                translations: [],
                commentaries: [
                    {
                        ...commentary,
                        books: books.map(({ info, chapters }) => ({
                            ...info,
                            chapters: withAudioLinks(
                                info.id === book?.id
                                    ? book.chapters
                                    : toOutlineChapters(chapters),
                                this.origin,
                                this.recordingPaths(outline, info.id)
                            ),
                        })),
                        profiles:
                            profiles ??
                            Array.from({ length: profileCount }, (_, i) => ({
                                id: String(i),
                                subject: '',
                                reference: null,
                                content: [],
                            })),
                    },
                ],
            },
            {
                ...PUBLISH_OPTIONS,
                getEnglishName,
                getNativeName,
                pathPrefix: this.pathPrefix,
            }
        );
        return { api, files: generateFilesForApi(api) };
    }

    private async outline(): Promise<Outline> {
        const { contentSha256, parsedBooks, readMetadata, revisionId } =
            this.source;
        // The same for all builds of the revision.
        const key = `${buildsPrefix(revisionId)}outline.json.gz`;
        const existing = await loadJson<Outline>(this.bucket, key);
        if (existing) {
            return existing;
        }
        const metadata = await readMetadata();
        const books: OutlineBook[] = [];
        for (const { bookId } of parsedBooks) {
            const { chapters, ...info } = await this.prepareBook(bookId);
            books.push({
                info,
                chapters: chapters.map(({ chapter, ...audio }) => ({
                    number: chapter.number,
                    verses: chapter.content.length,
                    ...audio,
                })),
            });
        }
        const profiles = await this.loadProfiles();
        const sha256 = hashCommentaryContent(
            metadata,
            books.map(({ info }) => ({ sha256: info.sha256 ?? '' })),
            profiles
        );
        if (sha256 !== contentSha256) {
            throw new Error('The parsed files are not the ones of the import');
        }
        const {
            books: none,
            profiles: noProfiles,
            ...commentary
        } = toCommentary(metadata);
        const outline: Outline = {
            commentary: { ...commentary, sha256 },
            books,
            profileCount: profiles.length,
        };
        await saveJson(this.bucket, key, outline);
        return outline;
    }

    private async loadProfiles(): Promise<DatasetCommentaryProfile[]> {
        const { parsedProfiles, readMetadata } = this.source;
        if (!parsedProfiles) {
            return [];
        }
        const profiles = await loadProfiles(this.bucket, parsedProfiles);
        return prepare(await readMetadata(), { books: [], profiles }).profiles;
    }

    private async prepareBook(bookId: string): Promise<DatasetCommentaryBook> {
        const parsed = this.source.parsedBooks.find(
            (b: ParsedBook) => b.bookId === bookId
        );
        if (!parsed) {
            throw new Error(`There is no book ${bookId}`);
        }
        // The hash has the ID of the commentary, and the keys do too, so it's never the one of another.
        return await loadBook<DatasetCommentaryBook>(
            this.bucket,
            parsed.key,
            bookId
        );
    }
}

type Complete = NonNullable<ApiOutput['commentaryComplete']>[number];

function completeOf(api: ApiOutput) {
    const [complete] = api.commentaryComplete ?? [];
    const [simple] = api.simpleCommentaryComplete ?? [];
    if (!complete || !simple) {
        throw new Error('There are no complete files');
    }
    return [complete, simple] as const satisfies [
        Complete,
        { books: unknown[] },
    ];
}

/** Whether a generated file is about the book. */
function belongsTo(content: unknown, bookId: string): boolean {
    const { book, bookId: id } = content as {
        book?: { id: string };
        bookId?: string;
    };
    return (book?.id ?? id) === bookId;
}
