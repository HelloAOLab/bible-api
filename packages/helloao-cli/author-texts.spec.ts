import path from 'node:path';
import { tmpdir } from 'node:os';
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { log } from '@helloao/tools';
import { AuthorTextsSourceError } from '@helloao/tools/generation/texts.js';
import { getDb, getPrismaDb } from './db';
import {
    insertAuthors,
    loadAuthorDatasets,
    loadAuthorTextsSource,
    readAuthors,
    updateAuthorHashes,
} from './author-texts';
import { LoadedSyncConfig, syncWithConfig } from './sync';
import { CodeHashes } from './processor';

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
    texts: 'texts-1',
    api: 'api-1',
};

describe('author texts', () => {
    jest.setTimeout(30_000);

    let dir: string;
    let textsDir: string;

    function write(p: string, content: string | object) {
        const file = path.resolve(textsDir, p);
        mkdirSync(path.dirname(file), { recursive: true });
        writeFileSync(
            file,
            typeof content === 'string'
                ? content
                : JSON.stringify(content, null, 2)
        );
    }

    function writeFixture() {
        write('gracechurch/author.json', {
            name: 'Grace Church',
            website: 'https://example.com',
        });
        write('jsmith/author.json', { name: 'John Smith' });
        write('jdoe/author.json', { name: 'Jane Doe' });
        write('traducciones/author.json', { name: 'Traducciones' });
        write('gracechurch/easter-2024/text.json', {
            title: 'Easter',
            language: 'eng',
            additionalLanguages: ['spa'],
            licenseUrl: 'https://example.com/license',
            date: '2024-03-31T10:30:00-05:00',
            location: {
                name: 'Grace Community Church',
                locality: 'Dallas',
                region: 'TX',
                country: 'US',
            },
            authors: [
                { id: 'jsmith', role: 'speaker' },
                { id: 'jdoe', role: 'interpreter' },
            ],
            audio: {
                original: {
                    type: 'free-use-bible-api',
                    parts: [1, 2],
                    isTranscriptSource: true,
                },
            },
        });
        write(
            'gracechurch/easter-2024/1.txt',
            'Grace to you.\nAnd peace.\n\nLet us pray.\n'
        );
        write('gracechurch/easter-2024/1.original.timings.json', {
            words: [
                { text: 'Grace', start: 0.12, end: 0.48 },
                { text: 'to', start: 0.48, end: 0.6 },
                { text: 'you', start: 0.6, end: 0.95 },
            ],
        });
        write('traducciones/pascua-2024/text.json', {
            title: 'Pascua',
            language: 'spa',
            licenseUrl: 'https://example.com/license',
            translationOf: { authorId: 'gracechurch', id: 'easter-2024' },
            authors: [{ id: 'jdoe', role: 'translator' }],
        });
        write('traducciones/pascua-2024/1.txt', 'Gracia a vosotros.');
        write('traducciones/pascua-2024/2.txt', 'Preguntas.');
    }

    beforeEach(() => {
        log.setLogger(silentLogger);
        jest.spyOn(console, 'log').mockImplementation(() => {});
        dir = mkdtempSync(path.join(tmpdir(), 'helloao-texts-'));
        textsDir = path.resolve(dir, 'texts');
        writeFixture();
    });

    afterEach(() => {
        log.setLogger(log.consoleLogger);
        jest.restoreAllMocks();
        rmSync(dir, { recursive: true, force: true });
    });

    it('should read and check a texts directory', async () => {
        const { authors, warnings } = await loadAuthorTextsSource(textsDir);
        expect(authors.map((a) => a.id)).toEqual([
            'gracechurch',
            'jdoe',
            'jsmith',
            'traducciones',
        ]);
        expect(warnings).toEqual([
            expect.stringContaining('5 of 8 words have no timing'),
        ]);
        const part2 = authors[0].texts[0].parts[1];
        expect(part2.content).toBeNull();
        expect(part2.audio.original.url).toBe(
            'https://audio.bible.helloao.org/api/t/gracechurch/easter-2024/2/audio/original.mp3'
        );
    });

    it('should report every problem at once', async () => {
        write('gracechurch/bad/text.json', {
            title: 'Bad',
            language: 'xx',
            licenseUrl: 'https://example.com',
            date: '2024-03-31T10:30:00',
        });
        write('gracechurch/bad/1.txt', 'x');
        write('gracechurch/bad/3.txt', 'y');

        let error: AuthorTextsSourceError | undefined;
        try {
            await loadAuthorTextsSource(textsDir);
        } catch (err) {
            error = err as AuthorTextsSourceError;
        }
        expect(error).toBeInstanceOf(AuthorTextsSourceError);
        expect(error!.problems).toEqual([
            expect.stringContaining('needs a UTC offset'),
        ]);

        write('gracechurch/bad/text.json', {
            title: 'Bad',
            language: 'xx',
            licenseUrl: 'https://example.com',
        });
        await expect(loadAuthorTextsSource(textsDir)).rejects.toMatchObject({
            problems: [
                expect.stringContaining('"xx" is not a known ISO 639-3 code'),
                expect.stringContaining('part 2 is missing'),
            ],
        });
    });

    it('should store authors and load them back unchanged', async () => {
        const { authors } = await loadAuthorTextsSource(textsDir);
        const dbPath = path.resolve(dir, 'bible.db');
        const db = await getDb(dbPath);
        try {
            insertAuthors(db, authors);
            updateAuthorHashes(db);
            expect(readAuthors(db)).toEqual(authors);

            const hashes = db
                .prepare('SELECT id, sha256 FROM Author ORDER BY id;')
                .all() as { id: string; sha256: string }[];
            expect(hashes.every((h) => /^[0-9a-f]{64}$/.test(h.sha256))).toBe(
                true
            );
        } finally {
            db.close();
        }

        const prisma = await getPrismaDb(dbPath);
        try {
            const loaded = [];
            for await (let output of loadAuthorDatasets(prisma, 2)) {
                loaded.push(...output.authors);
            }
            expect(loaded).toEqual(authors);

            const only = [];
            for await (let output of loadAuthorDatasets(prisma, 50, ['jdoe'])) {
                only.push(...output.authors);
            }
            expect(only).toEqual([authors.find((a) => a.id === 'jdoe')]);
        } finally {
            await prisma.$disconnect();
        }
    });

    describe('sync', () => {
        let config: LoadedSyncConfig;
        let apiDir: string;

        function readApiFile(p: string) {
            return JSON.parse(readFileSync(path.resolve(apiDir, p), 'utf-8'));
        }

        beforeEach(() => {
            apiDir = path.resolve(dir, 'api-out');
            config = {
                baseDir: dir,
                db: 'bible.db',
                sources: [{ type: 'texts', path: 'texts' }],
                destinations: [
                    { url: 'api-out', generateOpenApiDocument: false },
                ],
            };
        });

        it('should import and upload author texts', async () => {
            const result = await syncWithConfig(config, { codeHashes });
            expect(result.errors).toEqual([]);
            expect(result.import!.imported).toEqual(['texts:texts']);
            expect(
                result.uploads[0].uploaded.map((i) => `${i.kind}:${i.id}`)
            ).toEqual([
                'author:gracechurch',
                'author:jdoe',
                'author:jsmith',
                'author:traducciones',
            ]);

            expect(
                readApiFile('api/available_authors.json').authors.map(
                    (a: any) => [a.id, a.numberOfTexts]
                )
            ).toEqual([
                ['gracechurch', 1],
                ['jdoe', 0],
                ['jsmith', 0],
                ['traducciones', 1],
            ]);

            const jdoe = readApiFile('api/t/jdoe/texts.json');
            expect(jdoe.texts).toEqual([]);
            expect(jdoe.contributions.map((c: any) => c.link)).toEqual([
                '/api/t/gracechurch/easter-2024/1.json',
                '/api/t/traducciones/pascua-2024/1.json',
            ]);

            const part1 = readApiFile('api/t/gracechurch/easter-2024/1.json');
            expect(part1.text.translations).toEqual([
                {
                    authorId: 'traducciones',
                    id: 'pascua-2024',
                    title: 'Pascua',
                    language: 'spa',
                    link: '/api/t/traducciones/pascua-2024/1.json',
                },
            ]);
            expect(part1.date).toBe('2024-03-31T10:30:00-05:00');
            expect(part1.thisPartAudioTimings).toEqual({
                original:
                    '/api/t/gracechurch/easter-2024/1.original.audioTimings.json',
            });

            const part2 = readApiFile('api/t/gracechurch/easter-2024/2.json');
            expect(part2.hasText).toBe(false);
            expect(part2.translationPartLinks).toEqual({
                'traducciones/pascua-2024':
                    '/api/t/traducciones/pascua-2024/2.json',
            });

            const timings = readApiFile(
                'api/t/gracechurch/easter-2024/1.original.audioTimings.json'
            );
            expect(timings.words[2]).toEqual({
                block: 0,
                item: 0,
                start: 9,
                end: 12,
                startTime: 0.6,
                endTime: 0.95,
            });
            expect(timings.blocks).toEqual([0.12, null]);
        });

        it('should reupload credited authors when a text changes, and remove deleted authors', async () => {
            await syncWithConfig(config, { codeHashes });

            write('gracechurch/easter-2024/text.json', {
                ...JSON.parse(
                    readFileSync(
                        path.resolve(
                            textsDir,
                            'gracechurch/easter-2024/text.json'
                        ),
                        'utf-8'
                    )
                ),
                title: 'Easter Sunday',
            });
            let result = await syncWithConfig(config, { codeHashes });
            expect(result.errors).toEqual([]);
            // jdoe and jsmith list the text, and traducciones links to it.
            expect(result.uploads[0].uploaded.map((i) => i.id).sort()).toEqual([
                'gracechurch',
                'jdoe',
                'jsmith',
            ]);
            expect(
                readApiFile('api/t/jsmith/texts.json').contributions[0].title
            ).toBe('Easter Sunday');

            rmSync(path.resolve(textsDir, 'traducciones'), {
                recursive: true,
            });
            result = await syncWithConfig(config, { codeHashes });
            expect(result.errors).toEqual([]);
            expect(result.uploads[0].removed).toEqual([
                { kind: 'author', id: 'traducciones' },
            ]);
            expect(
                existsSync(
                    path.resolve(
                        apiDir,
                        'api/t/traducciones/pascua-2024/1.json'
                    )
                )
            ).toBe(false);
            expect(
                readApiFile('api/available_authors.json').authors.map(
                    (a: any) => a.id
                )
            ).toEqual(['gracechurch', 'jdoe', 'jsmith']);
            expect(
                readApiFile('api/t/gracechurch/easter-2024/1.json').text
                    .translations
            ).toEqual([]);
        });

        it('should report a broken texts source without importing it', async () => {
            write('gracechurch/easter-2024/1.original.timings.json', {
                words: [{ text: 'mercy', start: 4.2, end: 5 }],
            });
            const result = await syncWithConfig(config, { codeHashes });
            expect(result.errors).toEqual([
                expect.stringContaining(
                    'Could not find the word "mercy" (4.2s)'
                ),
            ]);
        });
    });

    it('should refuse a translation with the ID "t"', async () => {
        const source = path.resolve(dir, 'translations', 't');
        mkdirSync(source, { recursive: true });
        writeFileSync(
            path.resolve(source, 'metadata.json'),
            JSON.stringify({
                id: 't',
                name: 'T',
                englishName: 'T',
                shortName: 'T',
                language: 'eng',
                direction: 'ltr',
                licenseUrl: 'https://example.com/license',
                website: 'https://example.com',
            })
        );
        writeFileSync(
            path.resolve(source, 'GEN.usfm'),
            '\\id GEN\n\\h GEN\n\\toc1 GEN\n\\mt1 GEN\n\\c 1\n\\p\n\\v 1 In the beginning.\n'
        );
        const result = await syncWithConfig(
            {
                baseDir: dir,
                db: 'bible.db',
                sources: [{ type: 'translations', path: 'translations' }],
                destinations: [],
            },
            { codeHashes }
        );
        expect(result.errors).toEqual([
            expect.stringContaining('The translation ID "t" can\'t be used'),
        ]);
    });
});
