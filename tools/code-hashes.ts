import * as esbuild from 'esbuild';
import { createHash } from 'crypto';
import path from 'path';
import { fileURLToPath } from 'url';

const tools = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../packages/helloao-tools'
);

/**
 * The modules that only contain data which the sync tracks per source, so they are left out of the code hashes.
 * Changing them shouldn't cause every source to be reprocessed. Instead, the sync includes the relevant data
 * in the settings of each source (see packages/helloao-cli/sync.ts), so only the affected sources are reprocessed.
 * These modules must not import any code, since anything that they import would also be left out of the hashes.
 */
const UNHASHED_DATA_MODULES = /(^|[\\/])audio-translations(\.[jt]s)?$/;

/**
 * An esbuild plugin that marks the unhashed data modules as external, so their contents aren't part of the bundle that gets hashed.
 */
const excludeUnhashedDataModules: esbuild.Plugin = {
    name: 'exclude-unhashed-data-modules',
    setup(build) {
        build.onResolve({ filter: UNHASHED_DATA_MODULES }, (args) => ({
            path: args.path,
            external: true,
        }));
    },
};

/**
 * Calculates the hash of the code that the given entry points run.
 * The code is bundled and minified first so that changes to comments, formatting, and types don't change the hash.
 * Third-party packages are left out. Their versions are pinned by the lockfile.
 * Data modules that the sync tracks per source are also left out (see UNHASHED_DATA_MODULES).
 * @param entries The entry points, relative to the tools package.
 */
async function hashCode(entries: string[]): Promise<string> {
    const result = await esbuild.build({
        stdin: {
            contents: entries
                .map((e) => `export * from ${JSON.stringify(`./${e}`)};`)
                .join('\n'),
            resolveDir: tools,
            loader: 'ts',
        },
        bundle: true,
        write: false,
        minify: true,
        legalComments: 'none',
        platform: 'node',
        format: 'esm',
        packages: 'external',
        plugins: [excludeUnhashedDataModules],
    });

    const hash = createHash('sha256');
    for (let file of result.outputFiles) {
        hash.update(file.contents);
    }
    return hash.digest('hex');
}

/**
 * Calculates the hashes of the code that processes sources and generates the API.
 * They are used by the sync command to determine when sources need to be reprocessed (see packages/helloao-cli/processor.ts).
 */
export async function getCodeHashes() {
    return {
        dataset: await hashCode(['generation/dataset.ts']),
        theographic: await hashCode(['generation/theographic.ts']),
        interlinear: await hashCode(['generation/interlinear.ts']),
        historyGlobe: await hashCode(['generation/history-globe.ts']),
        verseOfTheDay: await hashCode(['generation/verse-of-the-day.ts']),
        texts: await hashCode(['generation/texts.ts']),
        api: await hashCode(['generation/api.ts']),
    };
}
