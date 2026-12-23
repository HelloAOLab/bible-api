import { expect, it } from 'vitest';
import type { SourceFileType } from '../src/imports/parse-source.js';
import { parseSource } from '../src/imports/parse-source.js';
import { TranslationMetadataSchema } from '../src/imports/metadata.js';
import { PARSE } from '../src/workflows/import-revision.js';
import { useFakeServices } from './helpers/publisher.js';
import {
    createTranslation,
    encode,
    importFiles,
    metadataFile,
    metadataFor,
    type Files,
} from './helpers/sources.js';

useFakeServices();

const read = <T>(files: Record<string, T>) => Object.values(files);
/** Real files, which are cut to a size that has every kind of marker, but parses fast. */
const SEEDS: Record<SourceFileType, string[]> = {
    usfm: read(
        import.meta.glob<string>(
            [
                '../../../bible/bsb/{08RUT,19PSA,41MAT}*.usfm',
                '../../../bible/engwebp/*{RUT,PSA,MAT}*.usfm',
                '../../../bible/arbnav/*PSA*.usfm',
                '../../../bible/hbomas/usfm/*psa*.usfm',
            ],
            { query: '?raw', import: 'default', eager: true }
        )
    ).map((text) => text.slice(0, text.lastIndexOf('\n', 20_000) + 1)),
    usx: read(
        import.meta.glob<string>('../../../bible/webp_usx/*.usx', {
            query: '?raw',
            import: 'default',
            eager: true,
        })
    ).map((text) => {
        const end = text.indexOf('</para>', 20_000) + '</para>'.length;
        return `${text.slice(0, end)}</usx>`;
    }),
    json: read(
        import.meta.glob<string>('../../helloao-tools/parser/test/*.codex', {
            query: '?raw',
            import: 'default',
            eager: true,
        })
    ).map((text) => {
        const { cells } = JSON.parse(text) as { cells: unknown[] };
        return JSON.stringify({ cells: cells.slice(0, 40) }, null, 1);
    }),
};
const FRAGMENTS: Record<SourceFileType, string[]> = {
    usfm: '\\id|\\id XYZ|\\id GEN|\\h|\\c|\\c 0|\\c -1|\\c 99999999999|\\c 2|\\v|\\v 999999999|\\v 1-3|\\v 2a|\\p|\\q1|\\b|\\f + \\ft x|\\f*|\\ft|\\fr 1:1|\\x - |\\x*|\\w a|\\w*|\\w a|strong="H1"\\w*|\\+add|\\add*|\\wj|\\d|\\s|\\r|\\|\\*|\u0000|\uFEFF|\u202E|😀|\uD800'.split(
        /\|(?=\\|\u0000|\uFEFF|\u202E|😀|\uD800)/
    ),
    usx: [
        '<chapter number="2" style="c"/>',
        '<chapter eid="GEN 1"/>',
        '<chapter/>',
        '<verse number="x"/>',
        '<verse number="99999999999"/>',
        '<verse/>',
        '<note style="f">',
        '</note>',
        '<note caller="+" style="f"/>',
        '<char style="wj">x</char>',
        '<para style="b"/>',
        '<para style="d">x</para>',
        '<book code="XYZ" style="id"/>',
        '</para>',
        '&lt;',
        '&nope;',
        '<![CDATA[x]]>',
        '<!-- x -->',
        '<!DOCTYPE x [<!ENTITY a "b">]>',
        '\u0000',
    ],
    json: [
        'null',
        '{}',
        '[]',
        '-1',
        '1e999',
        '"<verse>"',
        '"GEN 999999999:999999999"',
        '"<sup data-footnote=\\"<b>\\">"',
        ',',
        '}',
    ],
};
const CASES_PER_TYPE = 220;

/** Always the same numbers, so that a failure can be repeated. */
function createRandom(seed: number) {
    let state = seed;
    return (max: number) => {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), 1 | state);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) % max;
    };
}

function damage(
    text: string,
    fragments: string[],
    random: (max: number) => number
): string {
    let result = text;
    const count = 1 + random(4);
    for (let i = 0; i < count; i++) {
        const start = random(result.length + 1);
        const end = Math.min(result.length, start + random(400));
        const part = result.slice(start, end);
        const fragment = fragments[random(fragments.length)] ?? '';
        const inserted = [
            // Cut off, removed, repeated, moved, replaced, and one character changed.
            () => null,
            () => '',
            () => part.repeat(2 + random(20)),
            () => result.slice(random(result.length)).slice(0, 300) + part,
            () => fragment.repeat(1 + random(30)),
            () => String.fromCharCode(random(0x250)) + part.slice(1),
        ][random(6)]?.();
        result =
            inserted === null
                ? result.slice(0, start)
                : result.slice(0, start) + (inserted ?? '') + result.slice(end);
    }
    return result;
}

const cases = (Object.keys(SEEDS) as SourceFileType[]).flatMap((type) =>
    Array.from({ length: CASES_PER_TYPE }, (_, i) => {
        const seeds = SEEDS[type];
        const random = createRandom(i + 1);
        return {
            name: `${type} ${i}`,
            type,
            text: damage(
                seeds[i % seeds.length] ?? '',
                FRAGMENTS[type],
                random
            ),
        };
    })
);

/** Workers only move their clock after waiting for something. */
async function now() {
    await new Promise((resolve) => setTimeout(resolve, 0));
    return performance.now();
}

const STEP_LIMIT_MS = 60_000;

it('has a corpus of real files', () => {
    expect(PARSE.timeout).toBe('1 minute');
    expect(cases.length).toBeGreaterThanOrEqual(500);
    for (const [type, seeds] of Object.entries(SEEDS)) {
        expect(seeds.length, type).toBeGreaterThan(2);
        for (const seed of seeds) {
            const { result } = parseSource(
                seed,
                type as SourceFileType,
                TranslationMetadataSchema.parse(metadataFor('eng_x'))
            );
            // They have to be good before they are damaged.
            expect(result.issues.errors, seed.slice(0, 100)).toEqual([]);
        }
    }
});

it.each(['usfm', 'usx', 'json'] as const)(
    'never crashes or takes long to parse damaged %s',
    { timeout: 100_000 },
    async (type) => {
        const metadata = TranslationMetadataSchema.parse(metadataFor('eng_x'));
        let failed = 0;
        for (const { name, text } of cases.filter((c) => c.type === type)) {
            const start = await now();
            const { result, books } = parseSource(text, type, metadata);
            const time = (await now()) - start;
            expect(time, name).toBeLessThan(STEP_LIMIT_MS / 10);
            const { errors, errorCount } = result.issues;
            expect(
                errorCount > 0 ||
                    books.length > 0 ||
                    result.issues.warningCount > 0,
                name
            ).toBe(true);
            for (const { message } of errors) {
                expect(message, name).not.toBe('');
            }
            failed += errorCount > 0 ? 1 : 0;
        }
        // Otherwise the corpus tests nothing.
        expect(failed).toBeGreaterThan(CASES_PER_TYPE / 10);
        expect(failed).toBeLessThan(CASES_PER_TYPE);
    }
);

it.each(['usfm', 'usx', 'json'] as const)(
    'ends with a report when damaged %s is imported',
    { timeout: 100_000 },
    async (type) => {
        const translation = await createTranslation();
        const files: Files = { 'metadata.json': metadataFile(translation.id) };
        for (const [i, { text }] of cases
            .filter((c) => c.type === type)
            .entries()) {
            files[`${i}.${type === 'json' ? 'codex' : type}`] = encode(
                // Unpaired surrogates can't be uploaded.
                text.toWellFormed()
            );
        }
        const { revision, job } = await importFiles(translation, files);
        expect(revision.state).toBe('failed');
        expect(revision.report?.errorCount).toBeGreaterThan(0);
        expect(revision.report?.errors.map((e) => e.code)).not.toContain(
            'internal'
        );
        expect(
            revision.report?.errors.filter((e) =>
                e.message.includes('time and memory limits')
            )
        ).toEqual([]);
        expect(job?.state).toBe('failed');
    }
);

/** Small files that would make the parsers run for minutes, or run out of memory, without the limits. */
const START = {
    usfm: '\\id GEN\n\\h Genesis\n\\c 1\n\\p\n\\v 1 x',
    usx: '<usx><book code="GEN" style="id"/><para style="h">Genesis</para><chapter number="1" style="c" sid="GEN 1"/><para style="p"><verse number="1" style="v" sid="GEN 1:1"/>x',
};
it.each<[string, SourceFileType, string]>([
    ['warnings', 'usfm', START.usfm + '\\ft x '.repeat(500_000)],
    ['chapters', 'usfm', '\\id GEN\n\\h Genesis\n' + '\\c 1 '.repeat(500_000)],
    [
        'verses in a paragraph',
        'usx',
        `${START.usx}${'<verse number="1" style="v"/>x'.repeat(100_000)}</para></usx>`,
    ],
    [
        'notes in a paragraph',
        'usx',
        `${START.usx}${'<note style="f"><char style="ft">x</char></note>'.repeat(50_000)}</para></usx>`,
    ],
    [
        'nested elements',
        'usx',
        `${START.usx}${'<char style="add">'.repeat(100_000)}${'</char>'.repeat(100_000)}</para></usx>`,
    ],
    [
        'missing verses',
        'usx',
        `${START.usx}<verse number="999999999" style="v"/>x</para></usx>`,
    ],
])('refuses endless %s quickly', { timeout: 60_000 }, async (_, type, text) => {
    const start = await now();
    const { result } = parseSource(
        text,
        type,
        TranslationMetadataSchema.parse(metadataFor('eng_x'))
    );
    expect(result.issues.errors).toMatchObject([{ code: 'parse_error' }]);
    expect((await now()) - start).toBeLessThan(STEP_LIMIT_MS / 3);
});
