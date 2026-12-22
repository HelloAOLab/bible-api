/**
 * Checks that the publisher imports translations the way that the CLI does (phase 2 of openspec/changes/add-publishing-service).
 *
 * The CLI keeps the hashes of what it parsed in SQLite. The publisher keeps them in its reports. When both are the same,
 * so are the books, chapters and verses. The publisher's own tests run its workflow with one of these translations.
 */
import { execFile } from 'node:child_process';
import {
    cpSync,
    existsSync,
    mkdtempSync,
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
import { getDb, importTranslations } from './db';
import { loadTranslationMetadata } from './files';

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
    const metadata = await loadMetadata(
        name === USX_SAMPLE ? path.join(BIBLES, 'engwebp') : source
    );
    const files = path.join(source, 'usfm');
    const target = path.join(directory, name);
    cpSync(existsSync(files) ? files : source, target, { recursive: true });
    rmSync(path.join(target, 'metadata.ts'), { force: true });
    writeFileSync(path.join(target, 'metadata.json'), JSON.stringify(metadata));
    return target;
}

beforeAll(async () => {
    globalThis.DOMParser = DOMParser as any;
    globalThis.Element = Element as any;
    globalThis.Node = Node as any;
    log.setLogger({ log: () => {}, warn: () => {}, error: () => {} });
    directory = mkdtempSync(path.join(tmpdir(), 'publisher-import-'));

    const folders = await Promise.all(ALL.map(prepare));
    // The publisher is made of ES modules, which Jest can't load.
    const { stdout } = await promisify(execFile)(
        path.join(PUBLISHER, 'node_modules', '.bin', 'tsx'),
        ['scripts/parse-translation.ts', ...folders],
        { cwd: PUBLISHER, maxBuffer: 100 * 1024 * 1024 }
    );
    const results = JSON.parse(stdout);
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
