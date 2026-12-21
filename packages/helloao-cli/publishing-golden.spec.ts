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
 *
 * Known gap (open question in the phase 0 report): the CLI's files carry fields that only the database
 * round trip adds: the `sha256` of each translation and book, the `translationId` of each book, and the
 * database's column order for the translation and book fields. Everything else is identical. Until that is
 * decided, the byte-identical comparison is marked as failing (Jest reports it if it starts to pass), and a
 * second test requires identical content apart from exactly those fields, so any other difference fails.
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
import { generateDataset } from '@helloao/tools/generation/dataset.js';
import {
    generateApiForDataset,
    generateFilesForApi,
    GenerateApiOptions,
} from '@helloao/tools/generation/api.js';
import {
    buildMergedFileContents,
    splitMergableFiles,
} from '@helloao/tools/publishing/merge.js';
import { serializeJsonFile } from '@helloao/tools/publishing/serialize.js';
import { loadTranslationFiles } from './files';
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
        const dataset = generateDataset(inputFiles!, parser);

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

/**
 * The fields that only exist in the CLI's files because the CLI loads items back from its database.
 */
const DATABASE_ONLY_FIELDS = ['sha256', 'translationId'];

function withoutDatabaseOnlyFields(value: Record<string, unknown>) {
    return Object.fromEntries(
        Object.entries(value).filter(
            ([key]) => !DATABASE_ONLY_FIELDS.includes(key)
        )
    );
}

/**
 * Removes the database-only fields from the translation and book objects of an API file.
 */
function stripDatabaseOnlyFields(json: Record<string, unknown>) {
    const result: Record<string, unknown> = { ...json };
    for (const key of ['translation', 'book']) {
        const value = result[key];
        if (value && typeof value === 'object') {
            result[key] = withoutDatabaseOnlyFields(
                value as Record<string, unknown>
            );
        }
    }
    for (const key of ['translations', 'books']) {
        const value = result[key];
        if (Array.isArray(value)) {
            result[key] = value.map((v) => withoutDatabaseOnlyFields(v));
        }
    }
    return result;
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

    it('should generate the same content, apart from the fields that only the database adds', () => {
        for (const [p, content] of cli) {
            expect({
                path: p,
                json: stripDatabaseOnlyFields(JSON.parse(shared.get(p)!)),
            }).toEqual({
                path: p,
                json: stripDatabaseOnlyFields(JSON.parse(content)),
            });
        }
    });

    // Fails until the database-only fields are resolved (see the comment at the top of this file).
    it.failing('should generate byte-identical files', () => {
        for (const [p, content] of cli) {
            expect({ path: p, content: shared.get(p) }).toEqual({
                path: p,
                content,
            });
        }
    });
});
