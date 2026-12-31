/**
 * Checks that the publisher imports and builds translations the way that the CLI does (phases 2 and 3 of
 * openspec/changes/add-publishing-service).
 *
 * The CLI keeps the hashes of what it parsed in SQLite. The publisher keeps them in its reports. When both are the same,
 * so are the books, chapters and verses. The publisher's own tests run its workflow with one of these translations.
 */
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
    cpSync,
    existsSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { DOMParser, Element, Node } from 'linkedom';
import { ModuleKind, transpileModule } from 'typescript';
import { log } from '@helloao/tools';
import { InputTranslationMetadata } from '@helloao/tools/generation/index.js';
import { buildMergedFileContents } from '@helloao/tools/publishing/merge.js';
import { serializeJsonFile } from '@helloao/tools/publishing/serialize.js';
import { getDb, importTranslations } from './db';
import { loadTranslationMetadata } from './files';
import { syncWithConfig } from './sync';

const BIBLES = path.resolve(__dirname, '..', '..', 'bible');
const PUBLISHER = path.resolve(__dirname, '..', 'publisher');

/** The complete translations in the repository. Some are written from right to left, and some have footnotes. */
const TRANSLATIONS = [
    'arbnav',
    'bsb',
    'engwebp',
    'grcbre',
    'grctcg',
    'hbomas',
    'hinirv',
];
/** Only some books, which have no metadata of their own. */
const USX_SAMPLE = 'webp_usx';
const ALL = [...TRANSLATIONS, USX_SAMPLE];

interface Imported {
    sha256: string;
    books: { id: string; sha256: string; chapters: number; verses: number }[];
}

let directory: string;
let published: Map<string, Imported & { errors: object[] }>;

async function loadMetadata(folder: string) {
    const file = path.join(folder, 'metadata.ts');
    if (!existsSync(file)) {
        return await loadTranslationMetadata(folder);
    }
    // Jest can't import the file:// URL that the CLI uses for these, and would check their types.
    const { outputText } = transpileModule(readFileSync(file, 'utf-8'), {
        compilerOptions: { module: ModuleKind.CommonJS },
    });
    const module = { exports: {} as { default: InputTranslationMetadata } };
    new Function('module', 'exports', outputText)(module, module.exports);
    return module.exports.default;
}

/** Copies a translation to where both can read it: its files, and metadata.json. */
async function prepare(name: string): Promise<string> {
    const source = path.join(BIBLES, name);
    const metadata =
        name === USX_SAMPLE
            ? {
                  ...(await loadMetadata(path.join(BIBLES, 'engwebp'))),
                  // Both are published in the same test.
                  id: 'ENGWEBP_USX',
                  // The order of its fields is part of the hash.
                  license: {
                      publicDomain: true,
                      copyleft: false,
                      derivatives: 'allowed',
                      commercialUse: 'allowed',
                      attribution: 'not-required',
                  },
              }
            : await loadMetadata(source);
    const files = path.join(source, 'usfm');
    const target = path.join(directory, name);
    cpSync(existsSync(files) ? files : source, target, { recursive: true });
    rmSync(path.join(target, 'metadata.ts'), { force: true });
    writeFileSync(path.join(target, 'metadata.json'), JSON.stringify(metadata));
    return target;
}

/** The publisher is made of ES modules, which Jest can't load. */
async function runScript(name: string, args: string[]): Promise<string> {
    const { stdout } = await promisify(execFile)(
        path.join(PUBLISHER, 'node_modules', '.bin', 'tsx'),
        [`scripts/${name}`, ...args],
        { cwd: PUBLISHER, maxBuffer: 100 * 1024 * 1024 }
    );
    return stdout;
}

/** The hash of every file in a folder, by its path. */
function hashTree(folder: string): Record<string, string> {
    const files = readdirSync(folder, { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.join(entry.parentPath, entry.name))
        .sort();
    return Object.fromEntries(
        files.map((file) => [
            path.relative(folder, file),
            createHash('sha256').update(readFileSync(file)).digest('hex'),
        ])
    );
}

beforeAll(async () => {
    globalThis.DOMParser = DOMParser as any;
    globalThis.Element = Element as any;
    globalThis.Node = Node as any;
    log.setLogger({ log: () => {}, warn: () => {}, error: () => {} });
    directory = mkdtempSync(path.join(tmpdir(), 'publisher-import-'));

    const folders = await Promise.all(ALL.map(prepare));
    const results = JSON.parse(
        await runScript('parse-translation.ts', folders)
    );
    published = new Map(ALL.map((name, i) => [name, results[i]]));
}, 120_000);

afterAll(() => {
    rmSync(directory, { recursive: true, force: true });
});

async function importWithCli(name: string): Promise<Imported> {
    const db = await getDb(path.join(directory, `${name}.db`));
    try {
        const source = path.join(directory, name);
        await importTranslations(db, [source], new DOMParser() as any, true);
        const translations = db
            .prepare('SELECT sha256 FROM Translation')
            .all() as { sha256: string }[];
        expect(translations).toHaveLength(1);
        const books = db
            .prepare(
                `SELECT id, sha256,
                    (SELECT COUNT(*) FROM Chapter c WHERE c.bookId = b.id) AS chapters,
                    (SELECT COUNT(*) FROM ChapterVerse v WHERE v.bookId = b.id) AS verses
                FROM Book b ORDER BY "order"`
            )
            .all() as Imported['books'];
        return { sha256: translations[0].sha256, books };
    } finally {
        db.close();
    }
}

describe('publisher imports', () => {
    it.each(ALL)(
        'should have the same content hashes and counts as the CLI for %s',
        async (name) => {
            const expected = await importWithCli(name);
            expect(published.get(name)).toEqual({ ...expected, errors: [] });
            // Otherwise the comparison says nothing.
            expect(expected.books.length).toBeGreaterThan(2);
            expect(expected.books.every((b) => b.sha256 && b.verses > 0)).toBe(
                true
            );
        },
        60_000
    );
});

describe('publisher builds', () => {
    /** Builds everything with the publisher. Each translation has its own process, but only a few run at once. */
    async function buildWithPublisher(output: string) {
        const merged = new Map<string, Record<string, unknown>>();
        const queue = ALL.values();
        await Promise.all(
            Array.from({ length: 3 }, async () => {
                for (const name of queue) {
                    const folder = path.join(directory, name);
                    const { id } = JSON.parse(
                        readFileSync(
                            path.join(folder, 'metadata.json'),
                            'utf-8'
                        )
                    );
                    merged.set(
                        id,
                        JSON.parse(
                            await runScript('build-translation.ts', [
                                output,
                                folder,
                            ])
                        )
                    );
                }
            })
        );
        for (const file of buildMergedFileContents(
            [...merged.keys()]
                .sort()
                .map((id) => ({ merged: merged.get(id)!, present: true }))
        )) {
            const { content } = await serializeJsonFile(
                file.path,
                file.content
            );
            writeFileSync(path.join(output, file.path), content);
        }
    }

    it('should have the same files as the CLI, byte for byte', async () => {
        const output = path.join(directory, 'publisher-api');
        const [{ errors }] = await Promise.all([
            syncWithConfig({
                baseDir: directory,
                db: 'sync.db',
                sources: ALL.map((name) => ({
                    type: 'translation' as const,
                    path: name,
                })),
                destinations: [
                    { url: 'cli-api', generateOpenApiDocument: false },
                ],
            }),
            buildWithPublisher(output),
        ]);
        expect(errors).toEqual([]);
        const expected = hashTree(path.join(directory, 'cli-api'));
        const actual = hashTree(output);
        // Comparing the names first makes for a shorter message.
        expect(Object.keys(actual)).toEqual(Object.keys(expected));
        expect(
            Object.keys(expected).filter((p) => actual[p] !== expected[p])
        ).toEqual([]);
        expect(Object.keys(expected).length).toBeGreaterThan(10_000);
    }, 180_000);
});
