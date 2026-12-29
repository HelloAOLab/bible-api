import {
    generateApiForDataset,
    generateFilesForApi,
} from '@helloao/tools/generation/api.js';
import type {
    DatasetAuthor,
    DatasetAuthorText,
} from '@helloao/tools/generation/dataset.js';
import {
    authorTextsApiLink,
    compareTexts,
} from '@helloao/tools/generation/texts.js';
import { splitMergableFiles } from '@helloao/tools/publishing/merge.js';
import {
    hashJson,
    type CodeHashes,
} from '@helloao/tools/publishing/versions.js';
import { getEnglishName, getNativeName } from 'all-iso-language-codes';
import { folderOf } from '../api-paths.js';
import { parseReference } from '../imports/audio.js';
import { loadParsedText } from '../imports/parsed-files.js';
import { textRecordingPath } from '../imports/text-paths.js';
import { hashAuthor } from '../imports/texts.js';
import { mapConcurrently } from '../storage/streams.js';
import { hashLinks, type AuthorLinks } from './author-links.js';
import {
    Build,
    buildsPrefix,
    loadJson,
    saveJson,
    toFile,
    type AuthorSource,
    type BuildOptions,
    type BuiltBook,
    type BuiltIndex,
    type Recording,
} from './build.js';
import { PUBLISH_OPTIONS } from './destination.js';

/** The author and all of the texts, without what is in them. */
interface Outline {
    author: Author;
    texts: DatasetAuthorText[];
}

type Author = Pick<
    DatasetAuthor,
    'name' | 'website' | 'description' | 'imageUrl'
>;

/** Leaves out what only the files of the text itself have. */
const withoutContents = (text: DatasetAuthorText): DatasetAuthorText => ({
    ...text,
    parts: text.parts.map((part) => ({
        ...part,
        content: part.content && [],
        audio: {},
        timings: {},
    })),
});

/** The files of an author. A book is a text, and there are no complete files. */
export class AuthorBuild extends Build {
    override readonly linksSha256: string;

    constructor(
        bucket: R2Bucket,
        protected override readonly source: AuthorSource,
        private readonly links: AuthorLinks,
        codeHashes: CodeHashes | null,
        options?: BuildOptions
    ) {
        super(bucket, source, codeHashes, options);
        this.linksSha256 = hashLinks(links);
    }

    /** Makes the list of texts. */
    override async buildIndex(): Promise<BuiltIndex> {
        return await this.cached(this.nameOf('index.json.gz'), async () => {
            const { author, texts } = await this.outline();
            const { files, merged } = this.generate({
                id: this.source.id,
                ...author,
                texts: texts.map((t) => this.link(t)),
                contributions: this.links.contributions,
            });
            const list = authorTextsApiLink(this.source.id, this.pathPrefix);
            return {
                files: files
                    .filter((f) => f.path === list)
                    .map((f) => toFile(f.path, f.content)),
                merged,
                complete: [],
            };
        });
    }

    /** Makes the files of one text. They stay the same if nothing changes that they depend on. */
    override async buildBook(textId: string): Promise<BuiltBook> {
        const { names, translated, translations } = this.links;
        const { id, index, parsedBooks } = this.source;
        const parsed = parsedBooks.find((b) => b.bookId === textId);
        const about = index.texts.find((t) => t.id === textId);
        if (!parsed || !about) {
            throw new Error(`There is no text ${textId}`);
        }
        const hash = hashJson([
            [id, ...about.credits].map((credit) => names[credit] ?? null),
            translated.includes(textId),
            translations[textId] ?? [],
        ]);
        return await this.cached(
            `books/${textId}/${hash}.json.gz`,
            async () => {
                const { author } = await this.outline();
                const text = await loadParsedText(this.bucket, parsed.key);
                const list = authorTextsApiLink(id, this.pathPrefix);
                const { files } = this.generate({
                    id,
                    ...author,
                    texts: [this.withAudioLinks(this.link(text))],
                    contributions: [],
                });
                const recordings = this.findRecordings(text);
                return {
                    files: files
                        .filter((f) => f.path !== list)
                        .map((f) => toFile(f.path, f.content)),
                    complete: [],
                    ...(recordings.length > 0 && { recordings }),
                };
            }
        );
    }

    private generate(author: DatasetAuthor) {
        const api = generateApiForDataset(
            { translations: [], commentaries: [], authors: [author] },
            {
                ...PUBLISH_OPTIONS,
                getEnglishName,
                getNativeName,
                pathPrefix: this.pathPrefix,
            }
        );
        return splitMergableFiles(generateFilesForApi(api));
    }

    /** Adds what comes from other authors. */
    private link(text: DatasetAuthorText): DatasetAuthorText {
        const { names, translated, translations } = this.links;
        return {
            ...text,
            translationOf: translated.includes(text.id)
                ? text.translationOf
                : null,
            translations: translations[text.id] ?? [],
            parts: text.parts.map((part) => ({
                ...part,
                authors: part.authors.map(({ id, role }) => ({
                    id,
                    // Only missing if an admin had to take the author out of the API.
                    name: names[id] ?? id,
                    ...(role !== undefined && { role }),
                })),
            })),
        };
    }

    private recordingPath(textId: string, part: number, audio: string) {
        const folder = folderOf('author', this.source.id);
        return `${this.pathPrefix}${folder}${textRecordingPath({ textId, part, audio })}`;
    }

    private findRecordings({ id, parts }: DatasetAuthorText): Recording[] {
        return parts.flatMap(({ number, audio }) =>
            Object.entries(audio).flatMap(([name, { url }]) => {
                const recording = parseReference(url);
                const path = this.recordingPath(id, number, name);
                return recording ? [{ path, ...recording }] : [];
            })
        );
    }

    /** Replaces the references to recordings with where they will be. */
    private withAudioLinks(text: DatasetAuthorText): DatasetAuthorText {
        return {
            ...text,
            parts: text.parts.map((part) => ({
                ...part,
                audio: Object.fromEntries(
                    Object.entries(part.audio).map(([name, audio]) => [
                        name,
                        parseReference(audio.url)
                            ? {
                                  ...audio,
                                  url:
                                      this.origin +
                                      this.recordingPath(
                                          text.id,
                                          part.number,
                                          name
                                      ),
                              }
                            : audio,
                    ])
                ),
            })),
        };
    }

    private async outline(): Promise<Outline> {
        const { id, contentSha256, parsedBooks, readMetadata, revisionId } =
            this.source;
        const key = `${buildsPrefix(revisionId)}outline.json.gz`;
        const existing = await loadJson<Outline>(this.bucket, key);
        if (existing) {
            return existing;
        }
        const metadata = await readMetadata();
        const all = await mapConcurrently(parsedBooks, 4, async (parsed) => {
            const text = await loadParsedText(this.bucket, parsed.key);
            return { text: withoutContents(text), sha256: hashJson(text) };
        });
        const sha256 = hashAuthor(
            id,
            metadata,
            all.map((t) => ({ id: t.text.id, sha256: t.sha256 }))
        );
        if (sha256 !== contentSha256) {
            throw new Error('The parsed files are not the ones of the import');
        }
        const outline: Outline = {
            // Only leaves out fields that aren't there.
            author: metadata as Author,
            texts: all.map((t) => t.text).sort(compareTexts),
        };
        await saveJson(this.bucket, key, outline);
        return outline;
    }
}
