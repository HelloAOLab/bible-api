/**
 * Golden test for the publishing pipeline (phase 0 of openspec/changes/add-publishing-service).
 *
 * The CLI publishes a translation by importing its sources into SQLite, loading it back,
 * generating the API files and uploading them (the "sync" path). The publisher will instead
 * generate the files straight from the parsed sources with the shared functions in
 * @helloao/tools/publishing, without a database or a file system.
 *
 * This test runs both paths over the same fixtures and requires byte-identical file trees,
 * merged files (available_translations.json, available_commentaries.json) included.
 */
import {
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DOMParser, Element, Node } from 'linkedom';
import { getEnglishName, getNativeName } from 'all-iso-language-codes';
import { log } from '@helloao/tools';
import {
    DatasetOutput,
    generateDataset,
} from '@helloao/tools/generation/dataset.js';
import {
    generateApiForDataset,
    generateFilesForApi,
    GenerateApiOptions,
} from '@helloao/tools/generation/api.js';
import {
    buildMergedFileContents,
    splitMergableFiles,
} from '@helloao/tools/publishing/merge.js';
import { prepareDatasetForPublishing } from '@helloao/tools/publishing/dataset.js';
import { serializeJsonFile } from '@helloao/tools/publishing/serialize.js';
import { loadTranslationFiles } from './files';
import {
    getDb,
    getPrismaDb,
    hashText,
    importDatasetOutput,
    loadDatasets,
} from './db';
import { syncWithConfig } from './sync';
import { CodeHashes } from './processor';

const FIXTURES = path.resolve(__dirname, 'test-fixtures', 'publishing');

const codeHashes: CodeHashes = {
    dataset: 'dataset',
    theographic: 'theographic',
    interlinear: 'interlinear',
    historyGlobe: 'history-globe',
    verseOfTheDay: 'verse-of-the-day',
    api: 'api',
};

/**
 * The generation options of a sync destination with the default settings
 * (complete translation files and simple chapter files on).
 */
const destinationOptions = {
    generateCompleteTranslationFiles: true,
    generateSimpleChapterFiles: true,
} as const;

const silentLogger = {
    log: () => {},
    warn: () => {},
    error: () => {},
};

/**
 * Reads every file under the given directory, by its path relative to the directory (with a leading slash).
 */
function readTree(dir: string): Map<string, string> {
    const files = new Map<string, string>();
    const walk = (current: string) => {
        for (const name of readdirSync(current)) {
            const full = path.join(current, name);
            if (statSync(full).isDirectory()) {
                walk(full);
            } else {
                const relative = path
                    .relative(dir, full)
                    .split(path.sep)
                    .join('/');
                files.set(`/${relative}`, readFileSync(full, 'utf-8'));
            }
        }
    };
    walk(dir);
    return files;
}

/**
 * Generates the API files for the fixtures with only the shared publishing functions,
 * the way the publisher will: parse each source, generate each item on its own,
 * then merge the items' fragments of the mergable files.
 */
async function generateWithSharedFunctions(
    translationDirs: string[]
): Promise<Map<string, string>> {
    // The parsers need a DOMParser and the DOM globals for USX, as in the CLI (see setupDomGlobals() in sync.ts).
    // The publisher Worker will set the same linkedom globals.
    globalThis.Element = Element as any;
    globalThis.Node = Node as any;
    const parser = new DOMParser() as unknown as globalThis.DOMParser;

    const apiOptions: GenerateApiOptions = {
        getEnglishName,
        getNativeName,
        ...destinationOptions,
    };

    const output = new Map<string, string>();
    const fragments: { key: string; merged: Record<string, unknown> }[] = [];
    for (const dir of translationDirs) {
        // Reading the source files is the test's input. The publisher will read them from its source repository.
        const inputFiles = await loadTranslationFiles(dir);
        expect(inputFiles).not.toBeNull();
        const dataset = prepareDatasetForPublishing(
            generateDataset(inputFiles!, parser)
        );

        for (const translation of dataset.translations) {
            const api = generateApiForDataset(
                { translations: [translation], commentaries: [] },
                apiOptions
            );
            const { files, merged } = splitMergableFiles(
                generateFilesForApi(api)
            );
            for (const file of files) {
                const serialized = await serializeJsonFile(
                    file.path,
                    file.content
                );
                output.set(serialized.path, serialized.content);
            }
            fragments.push({ key: `translation:${translation.id}`, merged });
        }
    }

    // Items are merged in order of their kind and ID, like the CLI sync and the publisher.
    fragments.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
    for (const { path: p, content } of buildMergedFileContents(
        fragments.map((f) => ({ merged: f.merged, present: true }))
    )) {
        const serialized = await serializeJsonFile(p, content);
        output.set(serialized.path, serialized.content);
    }
    return output;
}

describe('publishing golden test', () => {
    jest.setTimeout(60_000);

    let dir: string;
    let shared: Map<string, string>;
    let cli: Map<string, string>;

    beforeAll(async () => {
        log.setLogger(silentLogger);
        jest.spyOn(console, 'log').mockImplementation(() => {});
        jest.spyOn(console, 'warn').mockImplementation(() => {});
        dir = mkdtempSync(path.join(tmpdir(), 'helloao-golden-'));

        const fixtureIds = readdirSync(FIXTURES).sort();
        expect(fixtureIds).toEqual(['eng_gld', 'eng_gux', 'heb_gld']);

        // Run the shared path first, so it can't rely on globals that the sync sets up.
        shared = await generateWithSharedFunctions(
            fixtureIds.map((id) => path.resolve(FIXTURES, id))
        );

        const result = await syncWithConfig(
            {
                baseDir: dir,
                db: 'bible.db',
                sources: [{ type: 'translations', path: FIXTURES }],
                destinations: [
                    {
                        url: 'api-out',
                        generateOpenApiDocument: false,
                        ...destinationOptions,
                    },
                ],
            },
            { codeHashes }
        );
        expect(result.errors).toEqual([]);
        cli = readTree(path.resolve(dir, 'api-out'));
    });

    afterAll(() => {
        log.setLogger(log.consoleLogger);
        jest.restoreAllMocks();
        rmSync(dir, { recursive: true, force: true });
    });

    it('should generate the same files', () => {
        expect([...shared.keys()].sort()).toEqual([...cli.keys()].sort());
        expect(cli.size).toBe(25);
    });

    it('should cover footnotes, right-to-left text and the merged files', () => {
        const chapter = (p: string) => JSON.parse(cli.get(p)!).chapter;
        expect(chapter('/api/eng_gld/GEN/1.json').footnotes).toHaveLength(1);
        expect(chapter('/api/eng_gux/JHN/1.json').footnotes).toHaveLength(1);
        expect(
            JSON.parse(cli.get('/api/heb_gld/books.json')!).translation
                .textDirection
        ).toBe('rtl');
        expect(
            JSON.parse(
                cli.get('/api/available_translations.json')!
            ).translations.map((t: { id: string }) => t.id)
        ).toEqual(['eng_gld', 'eng_gux', 'heb_gld']);
    });

    it('should generate byte-identical files', () => {
        for (const [p, content] of cli) {
            expect({ path: p, content: shared.get(p) }).toEqual({
                path: p,
                content,
            });
        }
    });

    it('should publish the documented fields of the translations and books', () => {
        const hash = expect.stringMatching(/^[0-9a-f]{64}$/);
        const { translation, books } = JSON.parse(
            cli.get('/api/eng_gld/books.json')!
        );
        expect(translation.sha256).toEqual(hash);
        expect(books[0].sha256).toEqual(hash);
        expect(books[0]).not.toHaveProperty('translationId');

        const complete = JSON.parse(cli.get('/api/eng_gld/complete.json')!);
        expect(complete.translation.sha256).toBe(translation.sha256);
        expect(complete.books[0].sha256).toBe(books[0].sha256);
        expect(
            JSON.parse(cli.get('/api/available_translations.json')!)
                .translations[0].sha256
        ).toBe(translation.sha256);
    });

    it('should only have hashes in the files about whole items', () => {
        const withHashes = [...cli]
            .filter(([, content]) => content.includes('"sha256"'))
            .map(([p]) => p.split('/').at(-1));
        expect([...new Set(withHashes)].sort()).toEqual([
            'available_translations.json',
            'books.json',
            'complete.json',
            'complete.simple.json',
        ]);
    });
});

/**
 * The fixtures above are all translations without audio. This covers the other kinds of items and fields:
 * preparing an item has to give the same result before it's stored in the CLI's database and after it's loaded back.
 */
describe('publishing items from the database', () => {
    const metadata = {
        website: 'https://example.com',
        licenseUrl: 'https://example.com/license',
        language: 'eng',
        textDirection: 'ltr' as const,
    };
    const verse = (number: number, text: string) => ({
        type: 'verse' as const,
        number,
        content: [text],
    });

    const source: DatasetOutput = {
        translations: [
            {
                ...metadata,
                id: 'audio',
                name: 'Audio',
                englishName: 'Audio',
                shortName: 'AUD',
                licenseNotes: 'Notes',
                licenseNotice: 'Notice',
                license: {
                    attribution: 'required',
                    commercialUse: 'allowed',
                    derivatives: 'allowed',
                    copyleft: false,
                    publicDomain: false,
                },
                books: [
                    {
                        id: 'TOB',
                        name: 'Tobit',
                        commonName: 'Tobit',
                        shortName: 'Tob',
                        title: null,
                        order: 68,
                        isApocryphal: true,
                        chapters: [
                            {
                                chapter: {
                                    number: 1,
                                    content: [verse(1, 'One')],
                                    footnotes: [],
                                },
                                thisChapterAudioLinks: {
                                    zed: 'https://example.com/z.mp3',
                                    abe: 'https://example.com/a.mp3',
                                },
                                thisChapterAudioTimings: {
                                    zed: [0, 1.5],
                                    abe: [0],
                                },
                                thisChapterWords: {
                                    1: [{ start: 0, end: 3, strongs: 'H1' }],
                                } as any,
                            },
                        ],
                    },
                ],
            },
        ],
        commentaries: [
            {
                ...metadata,
                id: 'comment',
                licenseNotice: 'Commentary notice',
                name: 'Commentary',
                englishName: 'Commentary',
                books: [
                    {
                        id: 'GEN',
                        name: 'Genesis',
                        commonName: 'Genesis',
                        introduction: 'Introduction',
                        order: 1,
                        chapters: [
                            {
                                chapter: {
                                    number: 1,
                                    introduction: 'Chapter introduction',
                                    content: [verse(1, 'Comment')],
                                },
                            },
                        ],
                    },
                ],
                profiles: [
                    {
                        id: 'moses',
                        subject: 'Moses',
                        reference: null,
                        content: ['Prophet'],
                    },
                    {
                        id: 'aaron',
                        subject: 'Aaron',
                        reference: { book: 'EXO', chapter: 4, verse: 14 },
                        content: ['Priest'],
                    },
                ],
            },
        ],
        datasets: [
            {
                ...metadata,
                id: 'refs',
                name: 'References',
                englishName: 'References',
                books: [
                    {
                        id: 'GEN',
                        order: 1,
                        chapters: [
                            {
                                chapter: {
                                    number: 1,
                                    content: [
                                        {
                                            verse: 1,
                                            references: [
                                                {
                                                    book: 'EXO',
                                                    chapter: 1,
                                                    verse: 1,
                                                    score: 1,
                                                },
                                                {
                                                    book: 'JHN',
                                                    chapter: 1,
                                                    verse: 1,
                                                    score: 9,
                                                },
                                            ],
                                        },
                                    ],
                                },
                            },
                        ],
                    },
                ],
                people: [
                    { id: 'b', name: 'B' },
                    { id: 'a', name: 'A' },
                ] as any,
            },
        ],
    };

    it('should only change the files that contain what changed', () => {
        const generate = (dataset: DatasetOutput) =>
            new Map(
                generateFilesForApi(
                    generateApiForDataset(
                        prepareDatasetForPublishing(dataset),
                        {
                            ...destinationOptions,
                            generateCompleteCommentaryFiles: true,
                        }
                    )
                ).map((f) => [f.path, JSON.stringify(f.content)])
            );
        const changed = structuredClone(source);
        const texts = [
            changed.translations[0]!.books[0]!,
            changed.commentaries[0]!.books[0]!,
        ];
        for (const book of texts) {
            // The first chapter stays as it is.
            book.chapters.push({
                ...structuredClone(book.chapters[0]!),
                chapter: {
                    ...structuredClone(book.chapters[0]!.chapter),
                    number: 2,
                },
            } as any);
        }
        const people = changed.datasets![0]!.people!;
        people.forEach((p) => (p.references = []));
        const before = generate(changed);
        for (const book of texts) {
            (book.chapters[1]!.chapter.content[0] as any).content = ['Two'];
        }
        people[0]!.name = 'C';
        const after = generate(changed);

        expect([...after.keys()]).toEqual([...before.keys()]);
        expect(
            [...after.keys()]
                .filter((p) => after.get(p) !== before.get(p))
                .sort()
        ).toEqual([
            '/api/audio/TOB/2.json',
            '/api/audio/TOB/2.simple.json',
            '/api/audio/books.json',
            '/api/audio/complete.json',
            '/api/audio/complete.simple.json',
            '/api/available_commentaries.json',
            '/api/available_datasets.json',
            '/api/available_translations.json',
            '/api/c/comment/GEN/2.json',
            '/api/c/comment/GEN/2.simple.json',
            '/api/c/comment/books.json',
            '/api/c/comment/complete.json',
            '/api/c/comment/complete.simple.json',
            '/api/d/refs/books.json',
            '/api/d/refs/people.json',
            '/api/d/refs/people/b.json',
        ]);
    });

    it('should prepare the same items before and after they are stored', async () => {
        log.setLogger(silentLogger);
        const dir = mkdtempSync(path.join(tmpdir(), 'helloao-prepare-'));
        const dbPath = path.join(dir, 'bible.db');
        const db = await getDb(dbPath);
        const prisma = await getPrismaDb(dbPath);
        try {
            importDatasetOutput(db, source);

            const loaded: DatasetOutput = {
                translations: [],
                commentaries: [],
                datasets: [],
            };
            for await (const output of loadDatasets(prisma)) {
                loaded.translations.push(...output.translations);
                loaded.commentaries.push(...output.commentaries);
                loaded.datasets!.push(...(output.datasets ?? []));
            }

            const direct = prepareDatasetForPublishing(source);
            const fromDatabase = prepareDatasetForPublishing(loaded, hashText);
            expect(JSON.stringify(fromDatabase)).toBe(JSON.stringify(direct));

            expect(fromDatabase.commentaries[0]!.licenseNotice).toBe(
                'Commentary notice'
            );

            // The CLI detects changes with the same hashes that it publishes.
            const storedHash = (table: string) =>
                (
                    db.prepare(`SELECT sha256 FROM ${table};`).get() as {
                        sha256: string;
                    }
                ).sha256;
            expect(storedHash('Translation')).toBe(
                direct.translations[0]!.sha256
            );
            expect(storedHash('Book')).toBe(
                direct.translations[0]!.books[0]!.sha256
            );
            expect(storedHash('Commentary')).toBe(
                direct.commentaries[0]!.sha256
            );
        } finally {
            await prisma.$disconnect();
            db.close();
            log.setLogger(log.consoleLogger);
            rmSync(dir, { recursive: true, force: true });
        }
    });
});
