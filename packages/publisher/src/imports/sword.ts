import {
    getSwordCommentaryFileNames,
    getSwordConfigValue,
    isSwordCommentaryModule,
    listSwordCommentaryBooks,
    parseSwordConfig,
    readSwordCommentaryEntries,
    type SwordModuleConfig,
    type SwordTestamentFiles,
} from '@helloao/tools/parser/sword-module.js';
import type { SwordCommentaryContent } from '@helloao/tools/parser/sword-commentary-parser.js';
import type { BookId } from '@helloao/tools/utils.js';
import { inflateSync } from 'node:zlib';
import type { Sha256 } from '../ids.js';
import type { SourceRepository } from '../storage/source-repository.js';

// CrossWire has most of the free commentaries as SWORD modules: a .conf file, and binary files for each testament. A zip
// from there works as it is. Modules can be much larger than other files, so each book is read on its own.

type Sources = Pick<SourceRepository, 'readBlob'>;
/** The files of a module that belong to one testament. A type alias, because Workflows only accept those. */
export type ModuleFiles = {
    index: Sha256;
    data: Sha256;
    blocks?: Sha256;
};
export type ModuleBook = { bookId: string; files: ModuleFiles };

/** Whether it says what a module is. */
export const isModuleConfig = (path: string) =>
    /^mods\.d\/[^/]+\.conf$/i.test(path);

async function readConfig(sources: Sources, sha256: Sha256) {
    // Not all of them are UTF-8, but what matters here is ASCII.
    return parseSwordConfig(await (await sources.readBlob(sha256)).text());
}

async function readFiles(
    sources: Sources,
    { index, data, blocks }: ModuleFiles,
    withData: boolean
): Promise<SwordTestamentFiles> {
    const read = async (sha256: Sha256) =>
        new Uint8Array(await (await sources.readBlob(sha256)).arrayBuffer());
    return {
        index: await read(index),
        ...(blocks && { blocks: await read(blocks) }),
        data: withData ? await read(data) : new Uint8Array(),
    };
}

/** Finds the files of a module, and which books it has. Throws an error that says why if it can't be read. */
export async function findModuleBooks(
    sources: Sources,
    config: Sha256,
    files: readonly { path: string; sha256: Sha256 }[]
): Promise<{ books: ModuleBook[]; paths: string[] }> {
    const module = await readConfig(sources, config);
    if (!isSwordCommentaryModule(module)) {
        throw new Error(`The SWORD module ${module.name} is not a commentary`);
    }
    const folder = (getSwordConfigValue(module, 'DataPath') ?? '')
        .split('/')
        .filter((part) => part !== '' && part !== '.')
        .join('/');
    const books: ModuleBook[] = [];
    const paths: string[] = [];
    const names = getSwordCommentaryFileNames(module);
    for (const testament of ['ot', 'nt'] as const) {
        const find = (name: string | undefined) =>
            files.find((f) => f.path === `${folder}/${name}`);
        const index = find(names[testament].index);
        const data = find(names[testament].data);
        const blocks = find(names[testament].blocks);
        if (!index || !data || (names[testament].blocks && !blocks)) {
            // Many commentaries are only about one testament.
            continue;
        }
        const own: ModuleFiles = {
            index: index.sha256,
            data: data.sha256,
            ...(blocks && { blocks: blocks.sha256 }),
        };
        paths.push(...[index, data, blocks].flatMap((f) => f?.path ?? []));
        books.push(
            ...listSwordCommentaryBooks(module, {
                [testament]: await readFiles(sources, own, !blocks),
            }).map((bookId) => ({ bookId, files: own }))
        );
    }
    if (paths.length === 0) {
        throw new Error(
            `The files of the SWORD module ${module.name} are missing. They have to be in ${folder}/`
        );
    }
    return { books, paths };
}

/** Reads a book of a module, in the form that the parser takes. */
export async function readModuleBook(
    sources: Sources,
    config: Sha256,
    { bookId, files }: ModuleBook
): Promise<string> {
    const module: SwordModuleConfig = await readConfig(sources, config);
    const own = await readFiles(sources, files, true);
    // The books say which testament it is, so the wrong one has no entries for it.
    const entries = (['ot', 'nt'] as const).flatMap((testament) =>
        readSwordCommentaryEntries(
            module,
            { [testament]: own },
            inflateSync,
            new Set([bookId as BookId])
        )
    );
    return JSON.stringify({
        sourceType: getSwordConfigValue(module, 'SourceType'),
        entries,
    } satisfies SwordCommentaryContent);
}
