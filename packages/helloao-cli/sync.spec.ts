import { lexiconFingerprint } from './lexicon-fingerprint';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import {
    cpSync,
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    utimesSync,
    writeFileSync,
} from 'node:fs';
import { log } from '@helloao/tools';
import {
    getDb,
    getPrismaDb,
    importDatasetOutput,
    upsertChapterAudioTiming,
} from './db';
import { syncDestination, SyncDestinationConfig } from './sync-upload';
import {
    parseLexicon,
    STEPBIBLE_LEXICON_DATASET,
} from '@helloao/tools/generation/interlinear.js';
import {
    createIdFilter,
    LoadedSyncConfig,
    loadSyncConfig,
    SyncOptions,
    syncWithConfig,
} from './sync';
import { CodeHashes } from './processor';
import { importVerseOfTheDay } from './actions';
import {
    createAudioUrlGenerator,
    KNOWN_AUDIO_TRANSLATIONS,
} from '@helloao/tools/generation/audio.js';
import {
    AUDIO_TRANSLATIONS,
    AudioSource,
} from '@helloao/tools/generation/audio-translations.js';

/**
 * An in-memory Typesense server. Maps collection names to their documents (by ID).
 */
const typesenseCollections = new Map<string, Map<string, any>>();
const typesenseRequests: string[] = [];

jest.mock('typesense', () => {
    class FakeClient {
        constructor(public config: any) {}

        collections(name?: string) {
            if (!name) {
                return {
                    create: async (schema: any) => {
                        typesenseRequests.push(`create ${schema.name}`);
                        typesenseCollections.set(schema.name, new Map());
                        return schema;
                    },
                };
            }
            const notFound = () =>
                Object.assign(new Error('Not Found'), { httpStatus: 404 });
            return {
                retrieve: async () => {
                    if (!typesenseCollections.has(name)) {
                        throw notFound();
                    }
                    return {
                        name,
                        fields: [
                            'translation',
                            'reference',
                            'referenceNormalized',
                            'book',
                            'chapter',
                            'verse',
                            'language',
                            'text',
                        ].map((f) => ({ name: f })),
                    };
                },
                documents: () => ({
                    import: async (docs: any[]) => {
                        const collection = typesenseCollections.get(name);
                        if (!collection) {
                            throw notFound();
                        }
                        typesenseRequests.push(
                            `import ${name} ${docs[0]?.translation}`
                        );
                        for (let doc of docs) {
                            collection.set(doc.id, doc);
                        }
                        return docs.map(() => ({ success: true }));
                    },
                    delete: async ({ filter_by }: { filter_by: string }) => {
                        const collection = typesenseCollections.get(name);
                        if (!collection) {
                            throw notFound();
                        }
                        const match = /^translation:=`(.+)`$/.exec(filter_by);
                        if (!match) {
                            throw new Error(`Unsupported filter: ${filter_by}`);
                        }
                        typesenseRequests.push(`delete ${name} ${match[1]}`);
                        let numDeleted = 0;
                        for (let [id, doc] of collection) {
                            if (doc.translation === match[1]) {
                                collection.delete(id);
                                numDeleted++;
                            }
                        }
                        return { num_deleted: numDeleted };
                    },
                }),
            };
        }
    }

    return {
        __esModule: true,
        default: { Client: FakeClient },
        Client: FakeClient,
    };
});

const silentLogger = {
    log: () => {},
    warn: () => {},
    error: () => {},
};

const codeHashes: CodeHashes = {
    dataset: 'dataset-1',
    theographic: 'theographic-1',
    interlinear: 'interlinear-1',
    historyGlobe: 'history-globe-1',
    verseOfTheDay: 'verse-of-the-day-1',
    api: 'api-1',
};

function usfm(bookId: string, chapters: string[][]): string {
    let content = `\\id ${bookId}\n\\h ${bookId}\n\\toc1 ${bookId}\n\\mt1 ${bookId}\n`;
    chapters.forEach((verses, i) => {
        content += `\\c ${i + 1}\n\\p\n`;
        verses.forEach((verse, j) => {
            content += `\\v ${j + 1} ${verse}\n`;
        });
    });
    return content;
}

describe('sync', () => {
    // These tests run the whole sync pipeline (fresh database, migrations, generation and upload)
    // several times per test. They take about a second each on their own, but on a busy CI runner
    // (especially macOS) they can take over 5x longer and exceed Jest's default 5 second timeout.
    jest.setTimeout(30_000);

    let dir: string;
    let config: LoadedSyncConfig;
    let dbPath: string;
    let apiDir: string;

    function writeTranslation(
        name: string,
        id: string,
        books: Record<string, string>,
        language: string = 'eng'
    ) {
        const translationDir = path.resolve(dir, 'sources', name);
        mkdirSync(translationDir, { recursive: true });
        writeFileSync(
            path.resolve(translationDir, 'metadata.json'),
            JSON.stringify({
                id,
                name: `Translation ${id}`,
                englishName: `Translation ${id}`,
                shortName: id,
                language,
                direction: 'ltr',
                licenseUrl: 'https://example.com/license',
                website: 'https://example.com',
            })
        );
        for (let [file, content] of Object.entries(books)) {
            writeFileSync(path.resolve(translationDir, file), content);
        }
        return translationDir;
    }

    function readApiFile(p: string) {
        return JSON.parse(readFileSync(path.resolve(apiDir, p), 'utf-8'));
    }

    function readVerses(p: string): string[] {
        return readApiFile(p)
            .chapter.content.filter((c: any) => c.type === 'verse')
            .map((v: any) => v.content.join(''));
    }

    async function runSync(options: SyncOptions = {}) {
        return await syncWithConfig(config, {
            codeHashes,
            ...options,
        });
    }

    async function query<T>(sql: string, ...params: any[]): Promise<T[]> {
        const db = await getDb(dbPath);
        try {
            return db.prepare(sql).all(...params) as T[];
        } finally {
            db.close();
        }
    }

    beforeEach(() => {
        log.setLogger(silentLogger);
        jest.spyOn(console, 'log').mockImplementation(() => {});

        dir = mkdtempSync(path.join(tmpdir(), 'helloao-sync-'));
        dbPath = path.resolve(dir, 'bible.db');
        apiDir = path.resolve(dir, 'api-out');

        writeTranslation('aaa', 'AAA', {
            'GEN.usfm': usfm('GEN', [['In the beginning.', 'And the earth.']]),
            'EXO.usfm': usfm('EXO', [['These are the names.']]),
        });
        writeTranslation('bbb', 'BBB', {
            'GEN.usfm': usfm('GEN', [['Au commencement.']]),
        });

        config = {
            baseDir: dir,
            db: 'bible.db',
            sources: [{ type: 'translations', path: 'sources' }],
            destinations: [
                {
                    url: 'api-out',
                    generateOpenApiDocument: false,
                    generateCompleteTranslationFiles: false,
                    generateSimpleChapterFiles: false,
                },
            ],
        };
    });

    afterEach(() => {
        log.setLogger(log.consoleLogger);
        jest.restoreAllMocks();
        rmSync(dir, { recursive: true, force: true });
    });

    it('should import and upload new sources', async () => {
        const result = await runSync();

        expect(result.errors).toEqual([]);
        expect(result.import!.imported).toEqual([
            'translation:sources/aaa',
            'translation:sources/bbb',
        ]);
        expect(result.uploads[0].uploaded).toHaveLength(2);

        const available = readApiFile('api/available_translations.json');
        expect(available.translations.map((t: any) => t.id)).toEqual([
            'AAA',
            'BBB',
        ]);
        expect(readVerses('api/AAA/GEN/1.json')).toEqual([
            'In the beginning.',
            'And the earth.',
        ]);
        expect(existsSync(path.resolve(apiDir, 'api/BBB/GEN/1.json'))).toBe(
            true
        );
    });

    it('syncs changed recordings before the lexicon and retains published clips on removal', async () => {
        const destination = {
            url: 'api-out',
            pronunciations: 'recordings',
            generateOpenApiDocument: false,
        };
        const recordings = path.join(dir, 'recordings');
        const indexes = path.join(recordings, 'indexes');
        mkdirSync(indexes, { recursive: true });
        mkdirSync(path.join(recordings, 'clips/v1'), { recursive: true });
        for (const name of ['greek', 'generated', 'supplement']) {
            writeFileSync(path.join(indexes, name + '.json'), '{}');
        }
        const senses = parseLexicon(
            'H0001\tH0001\t-\tab\tab\tH:N\tfather\tdefinition'
        );
        function prepare(name: string) {
            const clip = 'v1/' + name + '.mp3';
            writeFileSync(path.join(recordings, 'clips', clip), name);
            writeFileSync(
                path.join(indexes, 'hebrew.json'),
                JSON.stringify({ H0001: ['ab', name] })
            );
            writeFileSync(
                path.join(recordings, 'baseline.json'),
                JSON.stringify({
                    files: {
                        [clip]: createHash('sha256').update(name).digest('hex'),
                    },
                    lexiconSha256: lexiconFingerprint(senses),
                    senses: { H0001: clip },
                })
            );
            return 'api/audio/lexicon/' + clip;
        }

        const db = await getDb(dbPath);
        const prisma = await getPrismaDb(dbPath);
        const items = [
            { kind: 'dataset' as const, id: STEPBIBLE_LEXICON_DATASET.id },
        ];
        const sync = (
            target: SyncDestinationConfig = destination,
            selected = items
        ) =>
            syncDestination(db, prisma, target, selected, dir, {
                codeHashes,
            });
        const entry = 'api/d/stepbible-lexicon/lexicon/H0001.json';
        const pronunciation = () =>
            readApiFile(entry).entry.senses[0].pronunciation;
        try {
            importDatasetOutput(db, {
                translations: [],
                commentaries: [],
                datasets: [
                    {
                        ...STEPBIBLE_LEXICON_DATASET,
                        books: [],
                        lexicon: [
                            {
                                id: 'H0001',
                                language: 'hebrew',
                                senses,
                            },
                        ],
                    },
                ],
            });
            const first = prepare('first');
            expect((await sync()).errors).toEqual([]);
            expect(pronunciation().audioLink).toBe('/' + first);
            expect((await sync()).uploaded).toEqual([]);

            const changedCode = {
                codeHashes: { ...codeHashes, pronunciations: 'new-credits' },
            };
            expect(
                (
                    await syncDestination(
                        db,
                        prisma,
                        destination,
                        items,
                        dir,
                        changedCode
                    )
                ).uploaded
            ).toEqual(items);
            expect(
                (
                    await syncDestination(
                        db,
                        prisma,
                        destination,
                        items,
                        dir,
                        changedCode
                    )
                ).uploaded
            ).toEqual([]);

            const zip = { ...destination, url: 'recordings.zip' };
            const archive = path.join(dir, zip.url);
            expect((await sync(zip)).errors).toEqual([]);
            const previous = readFileSync(archive);
            prepare('broken');
            writeFileSync(path.join(recordings, 'clips/v1/broken.mp3'), 'bad');
            expect((await sync(zip)).errors.join()).toMatch(/checksum/);
            expect(readFileSync(archive)).toEqual(previous);
            prepare('broken');
            expect((await sync(zip)).uploaded).toEqual(items);
            expect(readFileSync(archive)).not.toEqual(previous);

            const next = prepare('next');
            const collision = path.join(apiDir, next);
            writeFileSync(collision, 'different bytes');
            expect((await sync()).errors.join()).toMatch(/Immutable asset/);
            expect(pronunciation().audioLink).toBe('/' + first);
            rmSync(collision);
            expect((await sync()).errors).toEqual([]);
            expect(pronunciation().audioLink).toBe('/' + next);
            expect(readFileSync(path.join(apiDir, first), 'utf8')).toBe(
                'first'
            );

            const textOnly = { ...destination, pronunciations: undefined };
            expect((await sync(textOnly)).errors).toEqual([]);
            expect(pronunciation()).toBeNull();
            expect((await sync(destination, [])).errors).toEqual([]);
            expect(existsSync(path.join(apiDir, entry))).toBe(false);
            expect(readFileSync(collision, 'utf8')).toBe('next');
        } finally {
            await prisma.$disconnect();
            db.close();
        }
    });

    it('should do nothing when nothing has changed', async () => {
        await runSync();
        const result = await runSync();

        expect(result.import!.plan.imports).toEqual([]);
        expect(result.import!.plan.unchanged).toBe(2);
        expect(result.uploads[0].uploaded).toEqual([]);
        expect(result.uploads[0].uploadedMergedFiles).toBe(false);
    });

    it('should not reimport sources whose files were touched but not changed', async () => {
        await runSync();

        const file = path.resolve(dir, 'sources', 'aaa', 'GEN.usfm');
        const future = new Date(Date.now() + 60_000);
        utimesSync(file, future, future);

        const result = await runSync();
        expect(result.import!.plan.imports).toEqual([]);
        expect(result.import!.plan.touched.map((s) => s.key)).toEqual([
            'translation:sources/aaa',
        ]);

        const second = await runSync();
        expect(second.import!.plan.touched).toEqual([]);
    });

    it('should only reimport and upload the sources that changed', async () => {
        await runSync();

        writeTranslation('aaa', 'AAA', {
            'GEN.usfm': usfm('GEN', [['In the beginning, God.', 'Earth.']]),
        });

        const result = await runSync();
        expect(
            result.import!.plan.imports.map((s) => [s.key, s.reason])
        ).toEqual([['translation:sources/aaa', 'changed']]);
        expect(result.uploads[0].uploaded).toEqual([
            { kind: 'translation', id: 'AAA' },
        ]);

        expect(readVerses('api/AAA/GEN/1.json')).toEqual([
            'In the beginning, God.',
            'Earth.',
        ]);
    });

    describe('known audio translations', () => {
        function setAudio(
            translationId: string,
            readers: Record<string, AudioSource>
        ) {
            AUDIO_TRANSLATIONS[translationId] = readers;
            KNOWN_AUDIO_TRANSLATIONS.set(
                translationId,
                new Map(
                    Object.entries(readers).map(([reader, source]) => [
                        reader,
                        createAudioUrlGenerator(source),
                    ])
                )
            );
        }

        afterEach(() => {
            delete AUDIO_TRANSLATIONS['AAA'];
            KNOWN_AUDIO_TRANSLATIONS.delete('AAA');
        });

        it('should only reimport and upload the translations whose audio changed', async () => {
            await runSync();

            setAudio('AAA', {
                reader: {
                    type: 'free-use-bible-api',
                    translation: 'AAA',
                    reader: 'reader',
                },
            });

            const result = await runSync();
            expect(
                result.import!.plan.imports.map((s) => [s.key, s.reason])
            ).toEqual([['translation:sources/aaa', 'changed']]);
            expect(result.import!.plan.processorChanged).toEqual([]);
            expect(result.uploads[0].uploaded).toEqual([
                { kind: 'translation', id: 'AAA' },
            ]);
            expect(
                readApiFile('api/AAA/GEN/1.json').thisChapterAudioLinks
            ).toEqual({
                reader: 'https://audio.bible.helloao.org/api/AAA/GEN/1/audio/reader.mp3',
            });

            const unchanged = await runSync();
            expect(unchanged.import!.plan.imports).toEqual([]);

            setAudio('AAA', {
                other: {
                    type: 'free-use-bible-api',
                    translation: 'AAA',
                    reader: 'other',
                },
            });

            const changed = await runSync();
            expect(
                changed.import!.plan.imports.map((s) => [s.key, s.reason])
            ).toEqual([['translation:sources/aaa', 'changed']]);
            expect(
                readApiFile('api/AAA/GEN/1.json').thisChapterAudioLinks
            ).toEqual({
                other: 'https://audio.bible.helloao.org/api/AAA/GEN/1/audio/other.mp3',
            });
        });
    });

    it('should reimport and reupload a source when only its metadata changes', async () => {
        await runSync();

        const metadataPath = path.resolve(
            dir,
            'sources',
            'bbb',
            'metadata.json'
        );
        const metadata = JSON.parse(readFileSync(metadataPath, 'utf-8'));
        writeFileSync(
            metadataPath,
            JSON.stringify({
                ...metadata,
                licenseUrl: 'https://example.com/new-license',
            })
        );

        const result = await runSync();
        expect(result.import!.imported).toEqual(['translation:sources/bbb']);
        expect(result.uploads[0].uploaded).toEqual([
            { kind: 'translation', id: 'BBB' },
        ]);
        expect(
            readApiFile('api/available_translations.json').translations.find(
                (t: any) => t.id === 'BBB'
            ).licenseUrl
        ).toBe('https://example.com/new-license');
    });

    it('should remove books that were deleted from a source from the database and the destination', async () => {
        await runSync();
        expect(existsSync(path.resolve(apiDir, 'api/AAA/EXO/1.json'))).toBe(
            true
        );

        rmSync(path.resolve(dir, 'sources', 'aaa', 'EXO.usfm'));
        const result = await runSync();

        expect(result.uploads[0].deletedFiles).toBeGreaterThan(0);
        expect(existsSync(path.resolve(apiDir, 'api/AAA/EXO'))).toBe(false);
        expect(existsSync(path.resolve(apiDir, 'api/AAA/GEN/1.json'))).toBe(
            true
        );
        expect(
            await query(
                "SELECT * FROM Chapter WHERE translationId = 'AAA' AND bookId = 'EXO';"
            )
        ).toEqual([]);
    });

    it('should remove deleted sources from the database and the destination', async () => {
        await runSync();

        rmSync(path.resolve(dir, 'sources', 'bbb'), { recursive: true });
        const result = await runSync();

        expect(result.import!.removed).toEqual(['translation:sources/bbb']);
        expect(result.uploads[0].removed).toEqual([
            { kind: 'translation', id: 'BBB' },
        ]);
        expect(
            await query("SELECT * FROM Translation WHERE id = 'BBB';")
        ).toEqual([]);
        expect(
            await query(
                "SELECT * FROM ChapterVerse WHERE translationId = 'BBB';"
            )
        ).toEqual([]);
        expect(existsSync(path.resolve(apiDir, 'api/BBB/GEN/1.json'))).toBe(
            false
        );
        expect(
            readApiFile('api/available_translations.json').translations.map(
                (t: any) => t.id
            )
        ).toEqual(['AAA']);
    });

    it('should never import or upload excluded sources', async () => {
        config.exclude = ['bbb'];
        const result = await runSync();

        expect(result.import!.imported).toEqual(['translation:sources/aaa']);
        expect(
            await query("SELECT * FROM Translation WHERE id = 'BBB';")
        ).toEqual([]);
        expect(existsSync(path.resolve(apiDir, 'api/BBB'))).toBe(false);
    });

    it('should remove sources that become excluded', async () => {
        await runSync();

        config.sources[0].exclude = ['BBB'];
        const result = await runSync();

        expect(result.import!.removed).toEqual(['translation:sources/bbb']);
        expect(
            await query("SELECT * FROM Translation WHERE id = 'BBB';")
        ).toEqual([]);
        expect(existsSync(path.resolve(apiDir, 'api/BBB/GEN/1.json'))).toBe(
            false
        );
    });

    it('should only import included sources', async () => {
        config.include = ['AAA'];
        const result = await runSync();

        expect(result.import!.imported).toEqual(['translation:sources/aaa']);
    });

    it('should reprocess every source when the processor changes', async () => {
        await runSync();

        const result = await runSync({
            skipUpload: true,
            codeHashes: { ...codeHashes, dataset: 'dataset-2' },
        });

        expect(result.import!.plan.processorChanged).toEqual(['translation']);
        expect(
            result.import!.plan.imports.map((s) => [s.key, s.reason])
        ).toEqual([
            ['translation:sources/aaa', 'processor'],
            ['translation:sources/bbb', 'processor'],
        ]);
    });

    it('should not reupload items whose content did not change after reprocessing', async () => {
        await runSync();

        const result = await runSync({
            codeHashes: { ...codeHashes, dataset: 'dataset-2' },
        });

        expect(result.import!.imported).toHaveLength(2);
        expect(result.uploads[0].uploaded).toEqual([]);
    });

    it('should not reprocess sources when processor changes are ignored', async () => {
        await runSync();

        const ignored = await runSync({
            skipUpload: true,
            ignoreProcessorChanges: true,
            codeHashes: { ...codeHashes, dataset: 'dataset-2' },
        });
        expect(ignored.import!.plan.imports).toEqual([]);

        // The sources keep their old processor version, so they are reprocessed later.
        const later = await runSync({
            skipUpload: true,
            codeHashes: { ...codeHashes, dataset: 'dataset-2' },
        });
        expect(later.import!.plan.imports).toHaveLength(2);
    });

    it('should reupload every item when the API generator changes', async () => {
        await runSync();

        const result = await runSync({
            codeHashes: { ...codeHashes, api: 'api-2' },
        });

        expect(result.import!.plan.imports).toEqual([]);
        expect(result.uploads[0].uploaded).toHaveLength(2);
    });

    it('should keep separately imported audio timings when a source is reimported', async () => {
        await runSync();

        const db = await getDb(dbPath);
        try {
            upsertChapterAudioTiming(db, 'AAA', 'GEN', 1, 'reader', [0, 5]);
        } finally {
            db.close();
        }

        writeTranslation('aaa', 'AAA', {
            'GEN.usfm': usfm('GEN', [['Changed.', 'Also changed.']]),
        });
        await runSync({ skipUpload: true });

        expect(
            await query(
                "SELECT reader, timingsJson FROM ChapterAudioTiming WHERE translationId = 'AAA';"
            )
        ).toEqual([{ reader: 'reader', timingsJson: '[0,5]' }]);
    });

    it('should report what would change without changing anything in a dry run', async () => {
        const result = await runSync({ dryRun: true });

        expect(result.import!.plan.imports).toHaveLength(2);
        expect(result.import!.imported).toEqual([]);
        expect(await query('SELECT * FROM Translation;')).toEqual([]);
        expect(existsSync(apiDir)).toBe(false);
    });

    it('should not import a source that produces an item that another source already provides', async () => {
        writeTranslation('copy', 'AAA', {
            'GEN.usfm': usfm('GEN', [['A copy.']]),
        });

        const result = await runSync({ skipUpload: true });

        expect(result.import!.imported).toEqual([
            'translation:sources/aaa',
            'translation:sources/bbb',
        ]);
        expect(result.errors).toEqual([
            expect.stringContaining('translation:sources/copy'),
        ]);
    });

    it('should import and upload the verse of the day dataset with the other sources', async () => {
        config.sources.push({ type: 'verse-of-the-day' });
        const result = await runSync();

        expect(result.errors).toEqual([]);
        expect(result.import!.imported).toEqual([
            'translation:sources/aaa',
            'translation:sources/bbb',
            'verse-of-the-day:',
        ]);
        expect(result.uploads[0].uploaded).toContainEqual({
            kind: 'dataset',
            id: 'verse-of-the-day',
        });

        expect(
            readApiFile('api/available_datasets.json').datasets.map(
                (d: any) => d.id
            )
        ).toEqual(['verse-of-the-day']);
        expect(
            readApiFile('api/available_translations.json').translations.map(
                (t: any) => t.id
            )
        ).toEqual(['AAA', 'BBB']);
        const verses = readApiFile('api/d/verse-of-the-day/verses.json');
        expect(verses.verses).toContainEqual(
            expect.objectContaining({ book: 'JHN', chapter: 3, verse: 16 })
        );
        expect(verses.holidays.length).toBeGreaterThan(0);
        expect(
            existsSync(
                path.resolve(apiDir, 'api/d/verse-of-the-day/JHN/3.json')
            )
        ).toBe(true);

        const second = await runSync();
        expect(second.import!.plan.imports).toEqual([]);
        expect(second.import!.plan.unchanged).toBe(3);
        expect(second.uploads[0].uploaded).toEqual([]);
    });

    it('should reprocess the verse of the day dataset when its code changes, without reuploading the same content', async () => {
        config.sources.push({ type: 'verse-of-the-day' });
        await runSync();

        const result = await runSync({
            codeHashes: { ...codeHashes, verseOfTheDay: 'verse-of-the-day-2' },
        });

        expect(result.import!.plan.processorChanged).toEqual([
            'verse-of-the-day',
        ]);
        expect(
            result.import!.plan.imports.map((s) => [s.key, s.reason])
        ).toEqual([['verse-of-the-day:', 'processor']]);
        expect(result.uploads[0].uploaded).toEqual([]);
    });

    it('should remove the verse of the day dataset when it is removed from the config', async () => {
        config.sources.push({ type: 'verse-of-the-day' });
        await runSync();

        config.sources.pop();
        const result = await runSync();

        expect(result.import!.removed).toEqual(['verse-of-the-day:']);
        expect(
            await query("SELECT * FROM Dataset WHERE id = 'verse-of-the-day';")
        ).toEqual([]);
        expect(
            existsSync(
                path.resolve(apiDir, 'api/d/verse-of-the-day/verses.json')
            )
        ).toBe(false);
        expect(readApiFile('api/available_datasets.json').datasets).toEqual([]);
    });

    it('should not import the verse of the day dataset when it is excluded', async () => {
        config.sources.push({ type: 'verse-of-the-day' });
        config.exclude = ['verse-of-the-day'];
        const result = await runSync();

        expect(result.errors).toEqual([]);
        expect(
            await query("SELECT * FROM Dataset WHERE id = 'verse-of-the-day';")
        ).toEqual([]);
        expect(existsSync(path.resolve(apiDir, 'api/d/verse-of-the-day'))).toBe(
            false
        );
    });

    it('should only allow sources without a path for the verse of the day', async () => {
        const configPath = path.resolve(dir, 'sync.config.json');
        writeFileSync(
            configPath,
            JSON.stringify({
                sources: [
                    { type: 'verse-of-the-day' },
                    { type: 'translations', path: 'sources' },
                ],
            })
        );
        expect((await loadSyncConfig(configPath)).sources).toHaveLength(2);

        writeFileSync(
            configPath,
            JSON.stringify({ sources: [{ type: 'translations' }] })
        );
        await expect(loadSyncConfig(configPath)).rejects.toThrow(
            /path is required/
        );
    });

    it('should fail when a configured source directory is missing', async () => {
        config.sources.push({ type: 'translations', path: 'missing' });

        await expect(runSync()).rejects.toThrow(/does not exist/);
    });

    it('should write every item to zip destinations', async () => {
        config.destinations = [
            { url: 'api.zip', generateOpenApiDocument: false },
        ];

        const first = await runSync();
        expect(first.uploads[0].uploaded).toHaveLength(2);
        expect(existsSync(path.resolve(dir, 'api.zip'))).toBe(true);

        const second = await runSync();
        expect(second.uploads[0].uploaded).toEqual([]);

        rmSync(path.resolve(dir, 'api.zip'));
        const recreated = await runSync();
        expect(recreated.uploads[0].uploaded).toHaveLength(2);
        expect(existsSync(path.resolve(dir, 'api.zip'))).toBe(true);

        writeTranslation('bbb', 'BBB', {
            'GEN.usfm': usfm('GEN', [['Changed.']]),
        });
        const third = await runSync();
        expect(third.uploads[0].uploaded).toHaveLength(2);
    });

    it('should import and upload the History Globe dataset', async () => {
        const historyGlobeDir = path.resolve(dir, 'history-globe');
        mkdirSync(path.resolve(historyGlobeDir, 'verses'), {
            recursive: true,
        });
        writeFileSync(
            path.resolve(historyGlobeDir, 'index.json'),
            JSON.stringify({ books: ['Gen'] })
        );
        writeFileSync(
            path.resolve(historyGlobeDir, 'places.json'),
            JSON.stringify([
                {
                    id: 'a15257a',
                    name: 'Jerusalem',
                    kind: 'settlement',
                    lon: 35.2304,
                    lat: 31.77655,
                },
            ])
        );
        writeFileSync(
            path.resolve(historyGlobeDir, 'verses', 'Gen.json'),
            JSON.stringify({ 'Gen.14.18': ['a15257a'] })
        );
        config.sources.push(
            { type: 'history-globe', path: 'history-globe' },
            { type: 'verse-of-the-day' }
        );

        const result = await runSync();

        expect(result.errors).toEqual([]);
        expect(result.import!.imported).toContain(
            'history-globe:history-globe'
        );
        expect(
            readApiFile('api/available_datasets.json').datasets.map(
                (d: any) => d.id
            )
        ).toEqual(['history-globe', 'verse-of-the-day']);

        const second = await runSync();
        expect(second.import!.plan.imports).toEqual([]);
    });

    it('should report the items in the database that no source provides', async () => {
        await importVerseOfTheDay({ db: dbPath });

        const result = await runSync();

        expect(result.errors).toEqual([]);
        expect(result.unmanaged).toEqual([
            { kind: 'dataset', id: 'verse-of-the-day' },
        ]);
        expect(
            existsSync(path.resolve(apiDir, 'api/available_datasets.json'))
        ).toBe(false);

        // Adding the source to the config publishes the item.
        config.sources.push({ type: 'verse-of-the-day' });
        const second = await runSync();

        expect(second.errors).toEqual([]);
        expect(second.unmanaged).toEqual([]);
        expect(
            readApiFile('api/available_datasets.json').datasets.map(
                (d: any) => d.id
            )
        ).toEqual(['verse-of-the-day']);
    });

    describe('typesense destinations', () => {
        const typesenseUrl = 'https://typesense.example.com';

        function verseIds(collection: string): string[] {
            return [
                ...(typesenseCollections.get(collection)?.keys() ?? []),
            ].sort();
        }

        beforeEach(() => {
            typesenseCollections.clear();
            typesenseRequests.length = 0;
            config.destinations = [
                {
                    type: 'typesense',
                    url: typesenseUrl,
                    apiKey: 'test-key',
                },
            ];
        });

        it('should upload the verses of every translation when no translations are listed', async () => {
            const result = await runSync();

            expect(result.errors).toEqual([]);
            expect(result.uploads[0].uploaded.map((i) => i.id)).toEqual([
                'AAA',
                'BBB',
            ]);
            expect(verseIds('bibleVerses.eng')).toEqual([
                'AAA_EXO_1_1',
                'AAA_GEN_1_1',
                'AAA_GEN_1_2',
                'BBB_GEN_1_1',
            ]);
            expect(
                typesenseCollections.get('bibleVerses.eng')!.get('AAA_GEN_1_2')
            ).toEqual({
                id: 'AAA_GEN_1_2',
                translation: 'AAA',
                reference: 'Genesis 1:2',
                referenceNormalized: 'GEN 1:2',
                book: 'GEN',
                chapter: 1,
                verse: 2,
                language: 'eng',
                text: 'And the earth.',
            });
        });

        it('should only upload the listed translations', async () => {
            config.destinations = [
                {
                    type: 'typesense',
                    url: typesenseUrl,
                    apiKey: 'test-key',
                    translations: ['bbb'],
                },
            ];

            const result = await runSync();

            expect(result.errors).toEqual([]);
            expect(result.uploads[0].uploaded.map((i) => i.id)).toEqual([
                'BBB',
            ]);
            expect(verseIds('bibleVerses.eng')).toEqual(['BBB_GEN_1_1']);
        });

        it('should only upload the translations that changed', async () => {
            await runSync();
            typesenseRequests.length = 0;

            const unchanged = await runSync();
            expect(unchanged.uploads[0].uploaded).toEqual([]);
            expect(typesenseRequests).toEqual([]);

            writeTranslation('aaa', 'AAA', {
                'GEN.usfm': usfm('GEN', [['In the beginning, God.']]),
            });
            rmSync(path.resolve(dir, 'sources', 'aaa', 'EXO.usfm'));

            const changed = await runSync();
            expect(changed.errors).toEqual([]);
            expect(changed.uploads[0].uploaded.map((i) => i.id)).toEqual([
                'AAA',
            ]);
            // Verses that were removed from the translation are removed from the index.
            expect(verseIds('bibleVerses.eng')).toEqual([
                'AAA_GEN_1_1',
                'BBB_GEN_1_1',
            ]);
            expect(
                typesenseCollections.get('bibleVerses.eng')!.get('AAA_GEN_1_1')
                    .text
            ).toBe('In the beginning, God.');
        });

        it('should delete the verses of translations that are removed from the list', async () => {
            await runSync();

            config.destinations = [
                {
                    type: 'typesense',
                    url: typesenseUrl,
                    apiKey: 'test-key',
                    translations: ['AAA'],
                },
            ];
            const result = await runSync();

            expect(result.errors).toEqual([]);
            expect(result.uploads[0].uploaded).toEqual([]);
            expect(result.uploads[0].removed).toEqual([
                { kind: 'translation', id: 'BBB' },
            ]);
            expect(verseIds('bibleVerses.eng')).toEqual([
                'AAA_EXO_1_1',
                'AAA_GEN_1_1',
                'AAA_GEN_1_2',
            ]);
        });

        it('should delete the verses of translations that are deleted from the sources', async () => {
            await runSync();

            rmSync(path.resolve(dir, 'sources', 'bbb'), { recursive: true });
            const result = await runSync();

            expect(result.errors).toEqual([]);
            expect(result.uploads[0].removed).toEqual([
                { kind: 'translation', id: 'BBB' },
            ]);
            expect(verseIds('bibleVerses.eng')).toEqual([
                'AAA_EXO_1_1',
                'AAA_GEN_1_1',
                'AAA_GEN_1_2',
            ]);
        });

        it('should skip translations whose language has no locale without retrying them', async () => {
            writeTranslation(
                'ccc',
                'CCC',
                { 'GEN.usfm': usfm('GEN', [['Verse.']]) },
                'xyz'
            );

            const result = await runSync();
            expect(result.errors).toEqual([]);
            expect((result.uploads[0] as any).skipped).toEqual([
                { kind: 'translation', id: 'CCC' },
            ]);
            expect(typesenseCollections.has('bibleVerses.xyz')).toBe(false);

            const second = await runSync();
            expect(second.uploads[0].uploaded).toEqual([]);
        });

        it('should not upload anything in a dry run', async () => {
            await runSync({ skipUpload: true });

            const result = await runSync({ dryRun: true });

            expect(result.uploads[0].uploaded.map((i) => i.id)).toEqual([
                'AAA',
                'BBB',
            ]);
            expect(typesenseRequests).toEqual([]);
            expect(typesenseCollections.size).toBe(0);
        });

        it('should report an error when there is no API key', async () => {
            const previous = process.env.TYPESENSE_API_KEY;
            delete process.env.TYPESENSE_API_KEY;
            try {
                config.destinations = [
                    { type: 'typesense', url: typesenseUrl },
                ];
                const result = await runSync();

                expect(result.errors).toHaveLength(1);
                expect(result.errors[0]).toContain('TYPESENSE_API_KEY');
                expect(typesenseRequests).toEqual([]);
            } finally {
                if (previous !== undefined) {
                    process.env.TYPESENSE_API_KEY = previous;
                }
            }
        });

        it('should upload to file and Typesense destinations independently', async () => {
            config.destinations = [
                {
                    url: 'api-out',
                    generateOpenApiDocument: false,
                    generateCompleteTranslationFiles: false,
                    generateSimpleChapterFiles: false,
                },
                {
                    type: 'typesense',
                    url: typesenseUrl,
                    apiKey: 'test-key',
                    translations: ['AAA'],
                },
            ];

            const result = await runSync();

            expect(result.errors).toEqual([]);
            expect(result.uploads[0].uploaded).toHaveLength(2);
            expect(result.uploads[1].uploaded.map((i) => i.id)).toEqual([
                'AAA',
            ]);
            expect(
                readApiFile('api/available_translations.json').translations
            ).toHaveLength(2);

            const onlyTypesense = await runSync({
                destinations: [typesenseUrl],
                reuploadAll: true,
            });
            expect(onlyTypesense.uploads).toHaveLength(1);
            expect(onlyTypesense.uploads[0].destination).toBe(typesenseUrl);
        });

        it('should validate Typesense destinations in the config file', async () => {
            const configPath = path.resolve(dir, 'sync.config.json');
            writeFileSync(
                configPath,
                JSON.stringify({
                    sources: [],
                    destinations: [
                        {
                            type: 'typesense',
                            url: typesenseUrl,
                            translations: ['BSB', 'eng_*'],
                        },
                    ],
                })
            );
            const loaded = await loadSyncConfig(configPath);
            expect(loaded.destinations).toEqual([
                {
                    type: 'typesense',
                    url: typesenseUrl,
                    translations: ['BSB', 'eng_*'],
                },
            ]);

            writeFileSync(
                configPath,
                JSON.stringify({
                    sources: [],
                    destinations: [{ type: 'typesense', url: 'not a url' }],
                })
            );
            await expect(loadSyncConfig(configPath)).rejects.toThrow(
                'Invalid sync config'
            );
        });
    });

    describe('api sources', () => {
        let apiConfig: LoadedSyncConfig;

        // Generates API files from the translation sources into api-out, so they can be used as an api source.
        async function generateApiFiles() {
            const result = await runSync();
            expect(result.errors).toEqual([]);
        }

        async function runApiSync(options: SyncOptions = {}) {
            return await syncWithConfig(apiConfig, {
                codeHashes,
                ...options,
            });
        }

        function readApiOut2(p: string) {
            return JSON.parse(
                readFileSync(path.resolve(dir, 'api-out-2', p), 'utf-8')
            );
        }

        beforeEach(() => {
            config.sources.push({ type: 'verse-of-the-day' });
            apiConfig = {
                baseDir: dir,
                db: 'api.db',
                sources: [{ type: 'api', path: 'api-out' }],
                destinations: [
                    {
                        url: 'api-out-2',
                        generateOpenApiDocument: false,
                        generateCompleteTranslationFiles: false,
                        generateSimpleChapterFiles: false,
                    },
                ],
            };
        });

        it('should import and upload every item in the API files', async () => {
            await generateApiFiles();
            const result = await runApiSync();

            expect(result.errors).toEqual([]);
            expect(result.import!.imported).toEqual(['api:api-out']);
            expect(result.uploads[0].uploaded).toEqual(
                expect.arrayContaining([
                    { kind: 'translation', id: 'AAA' },
                    { kind: 'translation', id: 'BBB' },
                    { kind: 'dataset', id: 'verse-of-the-day' },
                ])
            );

            expect(
                readApiOut2('api/available_translations.json').translations.map(
                    (t: any) => t.id
                )
            ).toEqual(['AAA', 'BBB']);
            expect(readApiOut2('api/AAA/GEN/1.json')).toEqual(
                readApiFile('api/AAA/GEN/1.json')
            );
            expect(readApiOut2('api/d/verse-of-the-day/verses.json')).toEqual(
                readApiFile('api/d/verse-of-the-day/verses.json')
            );

            const second = await runApiSync();
            expect(second.import!.plan.imports).toEqual([]);
            expect(second.uploads[0].uploaded).toEqual([]);
        });

        it('should reimport the API files when they change', async () => {
            await generateApiFiles();
            await runApiSync();

            writeTranslation('bbb', 'BBB', {
                'GEN.usfm': usfm('GEN', [['Changed.']]),
            });
            await generateApiFiles();
            const result = await runApiSync();

            expect(result.errors).toEqual([]);
            expect(result.import!.plan.imports.map((s) => s.reason)).toEqual([
                'changed',
            ]);
            expect(result.uploads[0].uploaded).toEqual([
                { kind: 'translation', id: 'BBB' },
            ]);
            expect(
                readApiOut2('api/BBB/GEN/1.json').chapter.content.filter(
                    (c: any) => c.type === 'verse'
                )[0].content
            ).toEqual(['Changed.']);
        });

        it('should remove items that are removed from the API files', async () => {
            await generateApiFiles();
            await runApiSync();

            rmSync(path.resolve(dir, 'sources', 'bbb'), { recursive: true });
            await generateApiFiles();
            const result = await runApiSync();

            expect(result.errors).toEqual([]);
            const db = await getDb(path.resolve(dir, 'api.db'));
            try {
                expect(
                    db.prepare('SELECT id FROM Translation ORDER BY id;').all()
                ).toEqual([{ id: 'AAA' }]);
            } finally {
                db.close();
            }
            expect(result.uploads[0].removed).toEqual([
                { kind: 'translation', id: 'BBB' },
            ]);
            expect(existsSync(path.resolve(dir, 'api-out-2', 'api/BBB'))).toBe(
                false
            );
        });

        it('should apply the include and exclude filters to the items in the API files', async () => {
            await generateApiFiles();
            apiConfig.sources[0].exclude = ['BBB', 'verse-of-the-day'];
            const result = await runApiSync();

            expect(result.errors).toEqual([]);
            expect(
                readApiOut2('api/available_translations.json').translations.map(
                    (t: any) => t.id
                )
            ).toEqual(['AAA']);
            expect(existsSync(path.resolve(dir, 'api-out-2', 'api/d'))).toBe(
                false
            );

            // Changing the filters reprocesses the source.
            apiConfig.sources[0].exclude = [];
            const second = await runApiSync();
            expect(second.import!.plan.imports.map((s) => s.reason)).toEqual([
                'changed',
            ]);
            expect(
                readApiOut2('api/available_translations.json').translations.map(
                    (t: any) => t.id
                )
            ).toEqual(['AAA', 'BBB']);
        });

        it('should not import API files whose items another api source already provides', async () => {
            await generateApiFiles();
            cpSync(
                path.resolve(dir, 'api-out'),
                path.resolve(dir, 'api-copy'),
                { recursive: true }
            );
            apiConfig.sources.push({ type: 'api', path: 'api-copy' });
            const result = await runApiSync({ skipUpload: true });

            expect(result.import!.imported).toEqual(['api:api-out']);
            expect(result.errors).toEqual([
                expect.stringContaining('api:api-copy'),
            ]);
        });

        describe('overrides', () => {
            // Generates API files for a fixed version of the AAA translation into fix-api.
            async function generateFix(verse: string) {
                const fixDir = path.resolve(dir, 'fixes', 'aaa');
                mkdirSync(fixDir, { recursive: true });
                writeFileSync(
                    path.resolve(fixDir, 'metadata.json'),
                    readFileSync(
                        path.resolve(dir, 'sources', 'aaa', 'metadata.json')
                    )
                );
                writeFileSync(
                    path.resolve(fixDir, 'GEN.usfm'),
                    usfm('GEN', [[verse]])
                );
                const result = await syncWithConfig(
                    {
                        baseDir: dir,
                        db: 'fix.db',
                        sources: [{ type: 'translation', path: 'fixes/aaa' }],
                        destinations: [
                            {
                                url: 'fix-api',
                                generateOpenApiDocument: false,
                                generateCompleteTranslationFiles: false,
                                generateSimpleChapterFiles: false,
                            },
                        ],
                    },
                    { codeHashes }
                );
                expect(result.errors).toEqual([]);
            }

            async function translationIds() {
                return (
                    await query<{ id: string }>(
                        'SELECT id FROM Translation ORDER BY id;'
                    )
                ).map((t) => t.id);
            }

            beforeEach(() => {
                config.sources = [{ type: 'translations', path: 'sources' }];
            });

            it('should use the items from api sources instead of the same items from other sources', async () => {
                await generateFix('Fixed.');
                config.sources.push({ type: 'api', path: 'fix-api' });
                const result = await runSync();

                expect(result.errors).toEqual([]);
                expect(await translationIds()).toEqual(['AAA', 'BBB']);
                expect(readVerses('api/AAA/GEN/1.json')).toEqual(['Fixed.']);
                expect(existsSync(path.resolve(apiDir, 'api/AAA/EXO'))).toBe(
                    false
                );
                expect(readVerses('api/BBB/GEN/1.json')).toEqual([
                    'Au commencement.',
                ]);

                const second = await runSync();
                expect(second.errors).toEqual([]);
                expect(second.import!.plan.imports).toEqual([]);
                expect(second.uploads[0].uploaded).toEqual([]);
            });

            it('should replace items that were already imported from other sources when an api source is added', async () => {
                await runSync();
                expect(readVerses('api/AAA/GEN/1.json')).toEqual([
                    'In the beginning.',
                    'And the earth.',
                ]);

                await generateFix('Fixed.');
                // The order of the sources doesn't matter.
                config.sources.unshift({ type: 'api', path: 'fix-api' });
                const result = await runSync();

                expect(result.errors).toEqual([]);
                expect(
                    result.import!.plan.imports.map((s) => [s.key, s.reason])
                ).toEqual([
                    ['api:fix-api', 'new'],
                    ['translation:sources/aaa', 'changed'],
                ]);
                expect(result.uploads[0].uploaded).toEqual([
                    { kind: 'translation', id: 'AAA' },
                ]);
                expect(readVerses('api/AAA/GEN/1.json')).toEqual(['Fixed.']);
                expect(existsSync(path.resolve(apiDir, 'api/AAA/EXO'))).toBe(
                    false
                );
                expect(
                    readApiFile(
                        'api/available_translations.json'
                    ).translations.map((t: any) => t.id)
                ).toEqual(['AAA', 'BBB']);

                const second = await runSync();
                expect(second.import!.plan.imports).toEqual([]);
                expect(second.uploads[0].uploaded).toEqual([]);
            });

            it('should update the item when the api source changes', async () => {
                await generateFix('Fixed.');
                config.sources.push({ type: 'api', path: 'fix-api' });
                await runSync();

                await generateFix('Fixed again.');
                const result = await runSync();

                expect(result.errors).toEqual([]);
                expect(result.import!.plan.imports.map((s) => s.key)).toEqual([
                    'api:fix-api',
                ]);
                expect(readVerses('api/AAA/GEN/1.json')).toEqual([
                    'Fixed again.',
                ]);
            });

            it('should restore the original item when the api source is removed', async () => {
                await generateFix('Fixed.');
                config.sources.push({ type: 'api', path: 'fix-api' });
                await runSync();

                config.sources.pop();
                const result = await runSync();

                expect(result.errors).toEqual([]);
                expect(result.import!.removed).toEqual(['api:fix-api']);
                expect(result.import!.imported).toEqual([
                    'translation:sources/aaa',
                ]);
                expect(await translationIds()).toEqual(['AAA', 'BBB']);
                expect(readVerses('api/AAA/GEN/1.json')).toEqual([
                    'In the beginning.',
                    'And the earth.',
                ]);
                expect(
                    existsSync(path.resolve(apiDir, 'api/AAA/EXO/1.json'))
                ).toBe(true);
            });

            it('should restore the original item when it is excluded from the api source', async () => {
                await generateFix('Fixed.');
                config.sources.push({ type: 'api', path: 'fix-api' });
                await runSync();

                config.sources[1].exclude = ['AAA'];
                const result = await runSync();

                expect(result.errors).toEqual([]);
                expect(readVerses('api/AAA/GEN/1.json')).toEqual([
                    'In the beginning.',
                    'And the earth.',
                ]);
            });

            it('should not process sources that are overridden, so broken sources can be fixed', async () => {
                // A translation without any books can't be imported.
                rmSync(path.resolve(dir, 'sources', 'aaa', 'GEN.usfm'));
                rmSync(path.resolve(dir, 'sources', 'aaa', 'EXO.usfm'));
                const broken = await runSync({ skipUpload: true });
                expect(broken.errors).toEqual([
                    expect.stringContaining('translation:sources/aaa'),
                ]);

                await generateFix('Fixed.');
                config.sources.push({ type: 'api', path: 'fix-api' });
                const result = await runSync();

                expect(result.errors).toEqual([]);
                expect(readVerses('api/AAA/GEN/1.json')).toEqual(['Fixed.']);
            });

            it('should keep the original item when the api source fails to import', async () => {
                await runSync();
                await generateFix('Fixed.');
                rmSync(path.resolve(dir, 'fix-api', 'api', 'AAA'), {
                    recursive: true,
                });
                config.sources.push({ type: 'api', path: 'fix-api' });
                const result = await runSync();

                expect(result.errors).toEqual([
                    expect.stringContaining('api:fix-api'),
                ]);
                expect(await translationIds()).toEqual(['AAA', 'BBB']);
                expect(readVerses('api/AAA/GEN/1.json')).toEqual([
                    'In the beginning.',
                    'And the earth.',
                ]);
            });

            it('should override datasets from other sources', async () => {
                // api-out gets the verse of the day dataset and the translations.
                config.sources.push({ type: 'verse-of-the-day' });
                await runSync();

                apiConfig.sources.push({ type: 'verse-of-the-day' });
                const result = await runApiSync();

                expect(result.errors).toEqual([]);
                expect(result.uploads[0].uploaded).toContainEqual({
                    kind: 'dataset',
                    id: 'verse-of-the-day',
                });
                expect(
                    readApiOut2('api/d/verse-of-the-day/verses.json')
                ).toEqual(readApiFile('api/d/verse-of-the-day/verses.json'));

                const second = await runApiSync();
                expect(second.import!.plan.imports).toEqual([]);
            });

            it('should override datasets when a translation source has no metadata', async () => {
                config.sources.push({ type: 'verse-of-the-day' });
                await runSync();

                mkdirSync(path.resolve(dir, 'sources', 'nometa'));
                writeFileSync(
                    path.resolve(dir, 'sources', 'nometa', 'GEN.usfm'),
                    usfm('GEN', [['No metadata.']])
                );
                apiConfig.sources.push(
                    { type: 'translations', path: 'sources' },
                    { type: 'verse-of-the-day' }
                );
                const result = await runApiSync({ skipUpload: true });

                expect(result.import!.imported).toContain('api:api-out');
                expect(result.errors).toEqual([
                    expect.stringContaining('translation:sources/nometa'),
                ]);
            });
        });

        it('should fail to import a directory without an api folder', async () => {
            apiConfig.sources = [{ type: 'api', path: 'sources' }];
            const result = await runApiSync({ skipUpload: true });

            expect(result.errors).toEqual([
                expect.stringContaining('Could not find the api directory'),
            ]);
        });
    });
});

describe('createIdFilter()', () => {
    it('should include everything when there are no patterns', () => {
        const filter = createIdFilter();
        expect(filter('BSB')).toBe(true);
    });

    it('should support wildcards and ignore case', () => {
        const filter = createIdFilter(['eng_*'], ['eng_kjv?']);
        expect(filter('ENG_WEB')).toBe(true);
        expect(filter('eng_kjv2')).toBe(false);
        expect(filter('fra_lsg')).toBe(false);
    });

    it('should include an item if any of its names match and exclude it if any of its names match', () => {
        const filter = createIdFilter(['bsb'], ['private']);
        expect(filter('BSB', 'bsb_usfm')).toBe(true);
        expect(filter('XYZ', 'bsb')).toBe(true);
        expect(filter('BSB', 'private')).toBe(false);
    });
});
