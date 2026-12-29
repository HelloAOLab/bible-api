import path from 'node:path';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, rename, stat, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { DOMParser, Element, Node } from 'linkedom';
import { getEnglishName, getNativeName } from 'all-iso-language-codes';
import { isEqual } from 'es-toolkit/compat';
import { log } from '@helloao/tools';
import {
    generateApiForDataset,
    generateFilesForApi,
} from '@helloao/tools/generation/api.js';
import {
    InputCommentaryMetadata,
    InputFile,
    InputTranslationMetadata,
} from '@helloao/tools/generation/common-types.js';
import {
    DatasetDataset,
    DatasetOutput,
    generateDataset,
} from '@helloao/tools/generation/dataset.js';
import { prepareDatasetForPublishing } from '@helloao/tools/publishing/dataset.js';
import { buildMergedFileContents } from '@helloao/tools/publishing/merge.js';
import type { PublisherSchemas } from '@helloao/publisher-client';
import { hashText } from './db.js';
import { loadCommentaryFiles, loadTranslationFiles } from './files.js';
import {
    compareWithLive,
    CompleteText,
    describeDifferences,
    FileDifferences,
    LiveDifferences,
    withoutHashes,
} from './live-compare.js';
import { getCodeHashes, getProcessorVersion } from './processor.js';
import {
    createClient,
    fetchWithRetries,
    forEach,
    keyOf,
    PublisherClient,
    PublisherConfig,
} from './publisher.js';
import { defaultProviderForOptions, parseS3Url, S3Reader } from './s3.js';
import {
    DiscoveredSource,
    discoverSources,
    LoadedSyncConfig,
    loadSourceDatasets,
    loadSyncConfig,
    SyncItem,
    SyncItemKind,
} from './sync.js';
import { findSwordCommentaryModules, readSwordModuleFiles } from './sword.js';

// Moves an API that the CLI has uploaded to the publisher: it tells the publisher what is there, and gives it the sources
// of the translations, commentaries and datasets. It never changes a file of the API. What it imports is only live if it's what the API has already.

/**
 * The API that is there now.
 */
export interface LiveApi {
    read(path: string): Promise<string | null>;
    listFiles(folder: string): Promise<string[]>;
    listFolders(folder: string): Promise<string[]>;
}

export interface ImportSourcesOptions {
    /**
     * The APIs that the publisher publishes to. If a translation is in more than one of them, it's compared with each.
     */
    apis: {
        /**
         * The bucket that has the API, such as "s3://ao-bible-api". The publisher has to publish to the same one.
         */
        destination: string;
        live: LiveApi;
    }[];

    /**
     * The publisher. Only needed without dryRun.
     */
    publisher?: PublisherConfig;

    /**
     * The slug or ID of the group that gets everything. Defaults to the one that the publisher makes for what the CLI has
     * uploaded ("helloao-core"), which belongs to the user of the token.
     */
    group?: string;

    /**
     * Whether to only compare the sources with the API, without telling the publisher anything.
     */
    dryRun?: boolean;

    /**
     * The file that remembers the results, so that the command can be stopped and run again.
     */
    report: string;

    /**
     * What happens when a translation changes at the website that it comes from. With "review", someone has to publish
     * each update. With "publish", the small ones are published automatically. Without it, nothing is connected.
     */
    updates?: 'review' | 'publish';

    /**
     * How long to wait before asking for the state of a job again.
     */
    pollMs?: number;

    /**
     * How long to wait for the lists of the websites. Defaults to 15 minutes.
     */
    listsTimeoutMs?: number;
}

/**
 * - "same" means that every API that lists the translation has the same content.
 * - "different" means that at least one of them doesn't. The version is imported, but doesn't count as published there.
 * - "failed" means that the source could not be read or imported.
 */
export type ImportStatus = 'same' | 'different' | 'failed';

export interface ComparedApi {
    status: 'same' | 'different';
    summary?: string;
    /**
     * Datasets have the names of their files.
     */
    differences?: LiveDifferences | FileDifferences;
}

export interface ImportedSource {
    source: string;
    status: ImportStatus;
    /**
     * The result for each API that lists the translation, by its destination.
     */
    apis?: Record<string, ComparedApi>;
    /**
     * What the source, the code that reads it, and the API were when it was compared.
     */
    fingerprint?: string;
    contentSha256?: string;
    /**
     * How many chapters have audio timings. The sources don't have them, so they come from the API.
     */
    timings?: number;
    error?: string;
    /**
     * The version in the publisher.
     */
    revisionId?: string;
}

export interface ImportSourcesReport {
    translations: Record<string, ImportedSource>;
    commentaries: Record<string, ImportedSource>;
    datasets: Record<string, ImportedSource>;
    /**
     * The translations, commentaries and datasets of the APIs that none of the sources has, such as "translation:BSB". The
     * publisher keeps them the way that they are.
     */
    withoutSource: string[];
    /**
     * The sources that are in none of the APIs, such as "translation:BSB". They are not imported.
     */
    notInApi: string[];
    /**
     * The folders in the buckets that the API doesn't list.
     */
    unknownFolders: string[];
    /**
     * The translations, commentaries, datasets and authors that don't have the same hash in every API that lists them.
     */
    differentBetweenApis: string[];
    /**
     * What each API doesn't have, but another one does, by its destination.
     */
    missing: Record<string, string[]>;
    /**
     * Whether the translations are kept up to date from now on, if that was wanted.
     */
    updates?: UpdatesReport;
}

export interface UpdatesReport {
    /**
     * How many translations were connected with the website that they come from. The ones that were before don't count.
     */
    connected: number;
    /**
     * The imported translations that aren't connected with a website, so they have to be updated by hand.
     */
    notConnected: string[];
    /**
     * Why it didn't work.
     */
    error?: string;
}

/**
 * The kinds of items whose sources are imported, with their lists in the report.
 */
const IMPORTED_KINDS = {
    translation: 'translations',
    commentary: 'commentaries',
    dataset: 'datasets',
} as const;
type ImportedKind = keyof typeof IMPORTED_KINDS;

const isImported = (kind: string): kind is ImportedKind =>
    kind in IMPORTED_KINDS;

/**
 * The lists of the API, with the kinds of items that they have.
 */
const LISTS = [
    ['translation', 'translations', '/api/'],
    ['commentary', 'commentaries', '/api/c/'],
    ['dataset', 'datasets', '/api/d/'],
    ['author', 'authors', '/api/t/'],
] as const satisfies readonly [SyncItemKind, string, string][];

const listPath = (name: string) => `/api/available_${name}.json`;

interface Api {
    destination: string;
    live: LiveApi;
    /**
     * The lists that it had at the start.
     */
    lists: Map<string, string>;
    items: LiveItem[];
}

/**
 * Something that an API lists.
 */
interface LiveItem extends SyncItem {
    api: Api;
    folder: string;
    sha256: string;
    merged: Record<string, unknown>;
}

/**
 * The generator version of what is there already. Any other version counts as newer.
 */
const UNKNOWN_VERSION = '0'.repeat(64);

const CORE_GROUP = 'helloao-core';
const MESSAGE = 'Imported from the sources of the API';
const MAX_FILE_SIZE_MB = 10;
/** Datasets are split into files of about this size, because the publisher reads one at a time. */
const DATASET_FILE_SIZE = 3 * 1024 * 1024;
/** The files of a SWORD module have whole testaments. */
const MAX_MODULE_FILE_SIZE_MB = 30;

/**
 * Creates a reader for the API in a bucket.
 */
export function createLiveApi(
    destination: string,
    options: { profile?: string; s3Region?: string }
): LiveApi {
    const url = parseS3Url(destination);
    if (!url || url.objectKey) {
        throw new Error(`${destination} is not a bucket, like s3://my-bucket.`);
    }
    return new S3Reader(
        url.bucketName,
        defaultProviderForOptions(options),
        options.s3Region
    );
}

/**
 * Creates a reader for the API on a website. It can't list files, so it's only for comparing.
 */
export function createWebApi(url: string): LiveApi {
    return {
        async read(p) {
            const response = await fetchWithRetries(
                new Request(`${url.replace(/\/+$/, '')}${p}`)
            );
            if (response.status === 404) {
                return null;
            }
            if (!response.ok) {
                throw new Error(`${response.url} returned ${response.status}`);
            }
            return await response.text();
        },
        listFiles: async () => [],
        listFolders: async () => [],
    };
}

/**
 * Imports the sources of the translations, commentaries and datasets that are in the API into the publisher, and compares them with it.
 * @param paths Folders with translations, or sync configs. The others are only found with a config.
 */
export async function importSources(
    paths: string[],
    options: ImportSourcesOptions
): Promise<ImportSourcesReport> {
    const logger = log.getLogger();
    Object.assign(globalThis, { DOMParser, Element, Node });

    const sources = await findSources(paths);
    const apis = await Promise.all(options.apis.map(loadApi));
    /** Everything, with the APIs that have it. */
    const known = new Map<string, LiveItem[]>();
    for (const item of apis.flatMap((api) => api.items)) {
        known.set(keyOf(item), [...(known.get(keyOf(item)) ?? []), item]);
    }
    const wanted = [...sources.keys()].filter((key) => known.has(key));
    for (const { destination, items } of apis) {
        logger.log(`${destination} has ${items.length} items.`);
    }
    logger.log(`There are sources for ${wanted.length} of them.`);

    const report: ImportSourcesReport = {
        ...(await loadResults(options.report)),
        withoutSource: [...known.values()]
            .map(([item]) => item)
            .filter((i) => isImported(i.kind) && !sources.has(keyOf(i)))
            .map(keyOf),
        notInApi: [...sources.keys()].filter((key) => !known.has(key)),
        unknownFolders: (
            await Promise.all(apis.map(findUnknownFolders))
        ).flat(),
        differentBetweenApis: [...known]
            .filter(([, items]) => new Set(items.map((i) => i.sha256)).size > 1)
            .map(([key]) => key),
        missing: Object.fromEntries(
            apis.map((api) => [
                api.destination,
                [...known]
                    .filter(([, items]) => items.every((i) => i.api !== api))
                    .map(([key]) => key),
            ])
        ),
    };
    // Several translations can be done at the same time, but only one may write. The file is replaced as a whole, so that
    // it can still be read if the command is stopped in between.
    let saving = Promise.resolve();
    const save = () =>
        (saving = saving.then(async () => {
            const next = `${options.report}.tmp`;
            await writeFile(next, JSON.stringify(report, null, 4));
            await rename(next, options.report);
        }));
    await save();

    let target: Target | null = null;
    if (!options.dryRun) {
        if (!options.publisher) {
            throw new Error('The publisher is missing.');
        }
        target = await connect(options.publisher, options);
        // All of them before anything is adopted, because the publisher doesn't let the CLI change it after that.
        await registerItems(target, apis);
        await assertUnchanged(apis);
        await moveToGroup(target, known, new Set(wanted));
    }

    let done = 0;
    await forEach(wanted, async (key) => {
        const items = known.get(key)!;
        const { kind, candidates } = sources.get(key)!;
        const { id } = items[0];
        const results = report[IMPORTED_KINDS[kind]];
        let result: ImportedSource;
        try {
            const compared = await compareSources(
                kind,
                id,
                candidates,
                items,
                results[id]
            );
            result = compared.result;
            if (target && result.status !== 'failed') {
                result.revisionId = await importVersion(
                    target,
                    { kind, id },
                    compared,
                    result
                );
            }
        } catch (err) {
            result = {
                source: candidates[0].path,
                status: 'failed',
                error: (err as Error)?.message ?? String(err),
            };
        }
        results[id] = result;
        done += 1;
        logger.log(
            `[${done}/${wanted.length}] ${id}: ${result.status}${describe(result)}`
        );
        await save();
    });

    if (target) {
        await assertUnchanged(apis);
        await assertAllKnown(target, apis);
        if (options.updates) {
            report.updates = await connectUpdates(
                target,
                wanted
                    .map((key) => known.get(key)![0])
                    .filter((i) => i.kind === 'translation')
                    .map((i) => i.id),
                options.updates,
                options.listsTimeoutMs
            );
            await save();
        }
    }
    logSummary(report, wanted, known, !!options.dryRun);
    return report;
}

function describe({ error, apis = {} }: ImportedSource): string {
    const results = Object.entries(apis);
    const text =
        error ??
        results
            .filter(([, { status }]) => status !== 'same')
            .map(([destination, { summary }]) =>
                results.length > 1 ? `${destination}: ${summary}` : summary
            )
            .join('; ');
    return text && ` (${text})`;
}

/**
 * The folders that have the same translation, commentary or dataset.
 */
interface Candidates {
    kind: ImportedKind;
    candidates: DiscoveredSource[];
}

/**
 * Finds the translations, commentaries and datasets, by their keys. The same one can be in more than one folder.
 */
async function findSources(paths: string[]): Promise<Map<string, Candidates>> {
    const result = new Map<string, Candidates>();
    for (const p of paths) {
        const config = await getConfig(p);
        for (const source of await discoverSources(config)) {
            for (const { kind, id } of await listItems(source)) {
                const key = keyOf({ kind, id });
                const candidates = result.get(key)?.candidates ?? [];
                result.set(key, { kind, candidates: [...candidates, source] });
            }
        }
    }
    return result;
}

async function listItems(
    source: DiscoveredSource
): Promise<{ kind: ImportedKind; id: string }[]> {
    if (source.item) {
        const { kind, id } = source.item;
        return isImported(kind) ? [{ kind, id }] : [];
    }
    // They are loaded again when they are compared, because all of them together need a lot of memory.
    const datasets = await loadSourceDatasets(source);
    return datasets
        .filter((d) => source.filter(d.id))
        .map(({ id }) => ({ kind: 'dataset', id }));
}

async function getConfig(p: string): Promise<LoadedSyncConfig> {
    if (!(await stat(p)).isDirectory()) {
        return await loadSyncConfig(p);
    }
    const isTranslation = ['metadata.json', 'metadata.ts', 'meta.json'].some(
        (file) => existsSync(path.join(p, file))
    );
    return {
        baseDir: process.cwd(),
        sources: [
            {
                type: isTranslation ? 'translation' : 'translations',
                path: path.resolve(p),
            },
        ],
    };
}

async function loadApi({
    destination,
    live,
}: ImportSourcesOptions['apis'][number]): Promise<Api> {
    const lists = await readLists(destination, live);
    const api: Api = { destination, live, lists, items: [] };
    api.items = parseLists(api);
    return api;
}

async function readLists(
    destination: string,
    live: LiveApi
): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    for (const [, name] of LISTS) {
        const text = await live.read(listPath(name));
        if (text !== null) {
            result.set(name, text);
        }
    }
    if (!result.has('translations')) {
        throw new Error(`There is no API at ${destination}.`);
    }
    return result;
}

/**
 * Gets everything that the API lists. Makes sure that the publisher would make the same lists from it.
 */
function parseLists(api: Api): LiveItem[] {
    const items: LiveItem[] = [];
    for (const [kind, name, folder] of LISTS) {
        const text = api.lists.get(name);
        if (text === undefined) {
            continue;
        }
        const list = JSON.parse(text);
        const found = (list[name] as { id: string; sha256?: string }[]).map(
            (entry): LiveItem => ({
                api,
                kind,
                id: entry.id,
                folder: `${folder}${entry.id}/`,
                sha256: entry.sha256 ?? UNKNOWN_VERSION,
                merged: { [listPath(name)]: { [name]: [entry] } },
            })
        );
        // The publisher sorts them like this.
        const sorted = [...found].sort((a, b) =>
            a.id < b.id ? -1 : a.id > b.id ? 1 : 0
        );
        const [rebuilt] = buildMergedFileContents(
            sorted.map(({ merged }) => ({ merged, present: true }))
        );
        if (rebuilt && !isEqual(rebuilt.content, list)) {
            throw new Error(
                `${listPath(name)} in ${api.destination} would not stay the same. Something else than the CLI has made it.`
            );
        }
        items.push(...found);
    }
    return items;
}

async function assertUnchanged(apis: Api[]) {
    for (const { destination, live, lists } of apis) {
        const after = await readLists(destination, live);
        for (const [name, text] of lists) {
            if (
                after.get(name) !== text &&
                !isEqual(
                    JSON.parse(after.get(name) ?? 'null'),
                    JSON.parse(text)
                )
            ) {
                throw new Error(
                    `${listPath(name)} in ${destination} has changed since the start. Someone may have published something. Run the command again to check it.`
                );
            }
        }
    }
    log.getLogger().log('The lists of the API are the same as before.');
}

/**
 * Finds folders of items that nothing lists any more. The publisher doesn't know about them, so it never deletes them.
 */
async function findUnknownFolders({ live, items }: Api): Promise<string[]> {
    const known = new Set<string>([
        ...items.map((i) => i.folder),
        ...LISTS.map(([, , folder]) => folder),
    ]);
    const folders = await Promise.all(
        LISTS.map(([, , folder]) => live.listFolders(folder))
    );
    return folders.flat().filter((folder) => !known.has(folder));
}

/**
 * Loads the results of an earlier run.
 */
async function loadResults(
    file: string
): Promise<
    Pick<ImportSourcesReport, 'translations' | 'commentaries' | 'datasets'>
> {
    const {
        translations = {},
        commentaries = {},
        datasets = {},
    } = existsSync(file) ? JSON.parse(await readFile(file, 'utf-8')) : {};
    return { translations, commentaries, datasets };
}

/**
 * The publisher, and what it knows.
 */
interface Target extends PublisherClient {
    group: string | null;
    pollMs: number;
}

async function connect(
    config: PublisherConfig,
    { group, pollMs = 3000 }: ImportSourcesOptions
): Promise<Target> {
    const { client, check } = createClient(config);
    const me = check(await client.GET('/v1/me'));
    const missing = (['read', 'write', 'admin'] as const).filter(
        (scope) => !me.scopes.includes(scope)
    );
    if (!me.isAdmin || missing.length > 0) {
        throw new Error(
            me.isAdmin
                ? `The token needs these scopes too: ${missing.join(', ')}.`
                : 'The token has to belong to an admin of the publisher.'
        );
    }
    const target = { client, check, group: null, pollMs };
    return {
        ...target,
        // Before anything is changed, so that a typo is noticed.
        group: group ? await findGroup(target, group) : null,
    };
}

async function findGroup(
    { client, check }: PublisherClient,
    name: string
): Promise<string> {
    const { groups } = check(await client.GET('/v1/groups'));
    const group = groups.find((g) => g.id === name || g.slug === name);
    if (!group) {
        throw new Error(
            `There is no group "${name}". There are: ${groups.map((g) => g.slug).join(', ')}.`
        );
    }
    return group.id;
}

async function listPublications(
    { client, check }: Target,
    { destination }: Api
) {
    const { publications } = check(
        await client.GET('/v1/system/publications', {
            params: { query: { destination } },
        })
    );
    return new Map(publications.map((p) => [keyOf(p), p]));
}

/**
 * Tells the publisher what is in the bucket. Before it knows everything, it doesn't change the lists.
 */
async function registerItems(target: Target, apis: Api[]) {
    const logger = log.getLogger();
    const { client, check } = target;
    const changed: LiveItem[] = [];
    // This also makes sure that the publisher knows all of the buckets.
    for (const api of apis) {
        const publications = await listPublications(target, api);
        const listed = new Set(api.items.map(keyOf));
        const gone = [...publications.keys()].filter((key) => !listed.has(key));
        if (gone.length > 0) {
            throw new Error(
                `The publisher has these, but ${api.destination} doesn't list them: ${gone.join(', ')}.`
            );
        }
        for (const item of api.items) {
            const other = publications.get(keyOf(item));
            if (
                !other ||
                (other.origin === 'cli' && other.sha256 !== item.sha256)
            ) {
                changed.push(item);
            }
        }
    }
    logger.log(`Telling the publisher about ${changed.length} items`);
    await forEach(
        changed,
        async ({ api, kind, id, folder, sha256, merged }) => {
            const { destination, live } = api;
            const files = await live.listFiles(folder);
            if (files.length === 0) {
                throw new Error(
                    `${destination} lists ${id}, but ${folder} is empty.`
                );
            }
            const result = await client.PUT(
                '/v1/system/publications/{kind}/{id}',
                {
                    params: { path: { kind, id } },
                    body: {
                        destination,
                        sha256,
                        generatorVersion: UNKNOWN_VERSION,
                        files,
                        merged,
                    },
                }
            );
            if (!result.response.ok) {
                throw new Error(
                    `Could not register ${id} in ${destination}: ${result.error?.error.message ?? result.response.status}`
                );
            }
        }
    );
    for (const { destination } of apis) {
        check(
            await client.POST('/v1/system/destinations/{destination}/rebuild', {
                params: { path: { destination } },
            })
        );
    }
}

async function assertAllKnown(target: Target, apis: Api[]) {
    for (const api of apis) {
        const { destination, items } = api;
        const publications = await listPublications(target, api);
        const missing = items.filter((item) => !publications.has(keyOf(item)));
        if (missing.length > 0 || publications.size !== items.length) {
            throw new Error(
                `The publisher has ${publications.size} items for ${destination}, but there are ${items.length}. Missing: ${missing.map(keyOf).join(', ') || 'none'}.`
            );
        }
    }
}

type Resource = PublisherSchemas['Resource'];

async function listResources({ client, check }: Target): Promise<Resource[]> {
    const result: Resource[] = [];
    let cursor: string | null = null;
    do {
        const page: { resources: Resource[]; next: string | null } = check(
            await client.GET('/v1/resources', {
                params: { query: { limit: 200, ...(cursor && { cursor }) } },
            })
        );
        result.push(...page.resources);
        cursor = page.next;
    } while (cursor);
    return result;
}

/**
 * Puts everything into the group. What has sources is adopted, so the CLI doesn't change them any more.
 */
async function moveToGroup(
    target: Target,
    known: Map<string, LiveItem[]>,
    withSource: Set<string>
) {
    const { client, check } = target;
    const groupId = target.group ?? (await findGroup(target, CORE_GROUP));
    const resources = (await listResources(target)).filter(
        (r) => known.has(keyOf(r)) && r.origin === 'cli'
    );
    const isAdopted = (r: Resource) => withSource.has(keyOf(r));
    const adopted = resources.filter(isAdopted);
    const moved = resources.filter(
        (r) => !isAdopted(r) && target.group && r.groupId !== groupId
    );
    log.getLogger().log(
        `Putting ${adopted.length + moved.length} items into the group`
    );
    await forEach(adopted, async ({ kind, id }) => {
        check(
            await client.POST('/v1/resources/{kind}/{id}/adopt', {
                params: { path: { kind, id } },
                body: { groupId },
            })
        );
    });
    await forEach(moved, async ({ kind, id }) => {
        check(
            await client.POST('/v1/resources/{kind}/{id}/move', {
                params: { path: { kind, id } },
                body: { groupId },
            })
        );
    });
}

/**
 * When each verse of a chapter starts, in the format that the publisher and the CLI import.
 */
interface ChapterTimings {
    bookId: string;
    chapterNumber: number;
    reader: string;
    verses: number[];
}

/**
 * What a version is made from.
 */
interface VersionContent {
    files: InputFile[];
    timings: ChapterTimings[];
    /**
     * Datasets are converted to files when they are uploaded, because each kind of source has other ones.
     */
    dataset?: DatasetDataset;
}

/**
 * Compares the sources of a translation, commentary or dataset with the APIs that have it, and chooses the one that they were made from.
 */
async function compareSources(
    kind: ImportedKind,
    id: string,
    candidates: DiscoveredSource[],
    items: LiveItem[],
    previous: ImportedSource | undefined
): Promise<VersionContent & { result: ImportedSource }> {
    if (kind === 'dataset') {
        return await compareDatasets(id, candidates, items, previous);
    }
    const options: {
        source: DiscoveredSource;
        files: InputFile[];
        fingerprint: string;
    }[] = [];
    for (const source of candidates) {
        const files = await (kind === 'translation'
            ? loadTranslationFiles(source.fullPath)
            : loadCommentaryFiles(source.fullPath));
        if (files && files.length > 0) {
            const fingerprint = getFingerprint(kind, source, files, items);
            if (
                previous?.fingerprint === fingerprint &&
                previous.source === source.path &&
                (previous.status === 'same' || candidates.length === 1)
            ) {
                const { revisionId, ...result } = previous;
                const timings = result.timings
                    ? findTimings(await Promise.all(items.map(readComplete)))
                    : [];
                return { result, files, timings };
            }
            options.push({ source, files, fingerprint });
        }
    }
    const errors: string[] = [];
    let best:
        | (VersionContent & { result: ImportedSource; same: number })
        | null = null;
    const liveFiles = new Map<LiveItem, CompleteText>();
    const loadLive = async (item: LiveItem) => {
        const live = liveFiles.get(item) ?? (await readComplete(item));
        liveFiles.set(item, live);
        return live;
    };
    for (const { source, files, fingerprint } of options) {
        // Parsing takes seconds without a pause. This lets the others go on in between.
        await sleep(0);
        try {
            let next = generate(kind, files);
            let timings: ChapterTimings[] = [];
            // The hash covers the timings, so there are none if it's the same.
            if (items.some((i) => i.sha256 !== next.translation.sha256)) {
                timings = findTimings(await Promise.all(items.map(loadLive)));
                if (timings.length > 0) {
                    next = generate(kind, files, timings);
                }
            }
            const contentSha256 = next.translation.sha256 as string;
            const apis: Record<string, ComparedApi> = {};
            for (const item of items) {
                const { destination } = item.api;
                // The hash covers all of the content.
                if (contentSha256 === item.sha256) {
                    apis[destination] = { status: 'same' };
                    continue;
                }
                const differences = compareWithLive(await loadLive(item), next);
                apis[destination] = {
                    status: 'different',
                    summary: differences
                        ? describeDifferences(differences)
                        : 'only the hash is different',
                    ...(differences && { differences }),
                };
            }
            const same = Object.values(apis).filter(
                (a) => a.status === 'same'
            ).length;
            const result: ImportedSource = {
                source: source.path,
                status: same === items.length ? 'same' : 'different',
                apis,
                fingerprint,
                contentSha256,
                ...(timings.length > 0 && { timings: timings.length }),
            };
            if (result.status === 'same') {
                return { result, files, timings };
            }
            if (!best || same > best.same) {
                best = { result, files, timings, same };
            }
        } catch (err) {
            errors.push(
                `${source.path}: ${(err as Error)?.message ?? String(err)}`
            );
        }
    }
    if (!best) {
        throw new Error(errors.join('; ') || 'There are no files.');
    }
    return best;
}

/**
 * Does the same for a dataset.
 */
async function compareDatasets(
    id: string,
    candidates: DiscoveredSource[],
    items: LiveItem[],
    previous: ImportedSource | undefined
): Promise<VersionContent & { result: ImportedSource }> {
    const errors: string[] = [];
    let best: (VersionContent & { result: ImportedSource }) | null = null;
    for (const source of candidates) {
        try {
            const dataset = (await loadSourceDatasets(source)).find(
                (d) => d.id === id
            );
            if (!dataset) {
                throw new Error('The dataset is gone.');
            }
            const content = { files: [], timings: [], dataset };
            const output: DatasetOutput = {
                translations: [],
                commentaries: [],
                datasets: [dataset],
            };
            const prepared = prepareDatasetForPublishing(output, hashText);
            const contentSha256 = prepared.datasets![0].sha256!;
            // The hash covers all of the content, and depends on the code that reads it.
            const fingerprint = createHash('sha256')
                .update(
                    JSON.stringify([
                        contentSha256,
                        items.map((i) => [i.api.destination, i.sha256]),
                    ])
                )
                .digest('hex');
            if (
                previous?.fingerprint === fingerprint &&
                previous.source === source.key
            ) {
                const { revisionId, ...result } = previous;
                return { ...content, result };
            }
            const apis: Record<string, ComparedApi> = {};
            let files: Map<string, unknown> | null = null;
            for (const item of items) {
                const { destination } = item.api;
                if (contentSha256 === item.sha256) {
                    apis[destination] = { status: 'same' };
                    continue;
                }
                files ??= generateDatasetFiles(prepared);
                const differences = await compareFiles(item, files);
                apis[destination] = {
                    status: 'different',
                    summary:
                        describeDifferences(differences) ||
                        'only the hash is different',
                    differences,
                };
            }
            const isSame = Object.values(apis).every(
                (a) => a.status === 'same'
            );
            const result: ImportedSource = {
                // The one that is built in has no path.
                source: source.key,
                status: isSame ? 'same' : 'different',
                apis,
                fingerprint,
                contentSha256,
            };
            if (isSame) {
                return { ...content, result };
            }
            best ??= { ...content, result };
        } catch (err) {
            errors.push(
                `${source.key}: ${(err as Error)?.message ?? String(err)}`
            );
        }
    }
    if (!best) {
        throw new Error(errors.join('; '));
    }
    return best;
}

/**
 * Makes the files of a dataset the way that the publisher does. Returns their contents by their paths.
 */
function generateDatasetFiles(prepared: DatasetOutput): Map<string, unknown> {
    const api = generateApiForDataset(prepared, {
        getEnglishName,
        getNativeName,
    });
    return new Map(
        generateFilesForApi(api)
            .filter((f) => f.path.startsWith('/api/d/'))
            .map((f) => [f.path, f.content])
    );
}

/**
 * Compares the files of a dataset with the ones of an API. There is no complete.json for datasets.
 */
async function compareFiles(
    { api, folder }: LiveItem,
    files: Map<string, unknown>
): Promise<FileDifferences> {
    const nameOf = (p: string) => p.slice(folder.length);
    // Websites can't list them.
    const listed = await api.live.listFiles(folder);
    const result: FileDifferences = {
        missingFiles: listed.filter((p) => !files.has(p)).map(nameOf),
        extraFiles: [],
        changedFiles: [],
    };
    await forEach([...files], async ([p, content]) => {
        const text = await api.live.read(p);
        if (text === null) {
            result.extraFiles.push(nameOf(p));
        } else if (
            !isEqual(withoutHashes(JSON.parse(text)), withoutHashes(content))
        ) {
            result.changedFiles.push(nameOf(p));
        }
    });
    result.extraFiles.sort();
    result.changedFiles.sort();
    return result;
}

function getFingerprint(
    kind: 'translation' | 'commentary',
    { settings }: DiscoveredSource,
    files: InputFile[],
    items: LiveItem[]
): string {
    return createHash('sha256')
        .update(
            JSON.stringify([
                getProcessorVersion(kind, getCodeHashes()),
                settings,
                items.map((i) => [i.api.destination, i.sha256]),
                files[0].metadata,
                files.map((f) => [path.basename(f.name ?? ''), f.sha256]),
                // Results from before the timings were compared too don't count.
                'timings',
            ])
        )
        .digest('hex');
}

async function readComplete({ api, folder }: LiveItem): Promise<CompleteText> {
    const text = await api.live.read(`${folder}complete.json`);
    if (text === null) {
        throw new Error(`${api.destination} has no ${folder}complete.json.`);
    }
    return toCompleteText(JSON.parse(text));
}

/**
 * Commentaries have the same structure as translations, except for the name of the field.
 */
function toCompleteText(json: object): CompleteText {
    if (!('commentary' in json)) {
        return json as CompleteText;
    }
    const { commentary, ...rest } = json;
    return { translation: commentary, ...rest } as CompleteText;
}

/**
 * Gets the audio timings of the first API that has some.
 */
function findTimings(apis: CompleteText[]): ChapterTimings[] {
    for (const { books } of apis) {
        const timings = books.flatMap(({ id, chapters }) =>
            chapters.flatMap(({ chapter, thisChapterAudioTimings }) =>
                Object.entries(thisChapterAudioTimings ?? {}).map(
                    ([reader, verses]) => ({
                        bookId: id,
                        chapterNumber: chapter.number,
                        reader,
                        verses,
                    })
                )
            )
        );
        if (timings.length > 0) {
            return timings;
        }
    }
    return [];
}

/**
 * Makes the complete.json of a translation or commentary the way that the publisher does.
 */
function generate(
    kind: ImportedKind,
    files: InputFile[],
    timings: ChapterTimings[] = []
): CompleteText {
    const logger = log.getLogger();
    log.setLogger({ log() {}, warn() {}, error() {} });
    try {
        const output = generateDataset(
            files,
            new DOMParser() as unknown as globalThis.DOMParser
        );
        const chapters = new Map(
            [...output.translations, ...output.commentaries]
                .flatMap(({ books }): CompleteText['books'] => books)
                .flatMap((book) =>
                    book.chapters.map(
                        (c) => [`${book.id} ${c.chapter.number}`, c] as const
                    )
                )
        );
        for (const { bookId, chapterNumber, reader, verses } of timings) {
            const chapter = chapters.get(`${bookId} ${chapterNumber}`);
            if (chapter) {
                chapter.thisChapterAudioTimings = {
                    ...chapter.thisChapterAudioTimings,
                    [reader]: verses,
                };
            }
        }
        const { translationComplete = [], commentaryComplete = [] } =
            generateApiForDataset(
                prepareDatasetForPublishing(output, hashText),
                {
                    getEnglishName,
                    getNativeName,
                    generateCompleteTranslationFiles: true,
                    generateCompleteCommentaryFiles: true,
                    generateSimpleChapterFiles: true,
                }
            );
        const complete =
            kind === 'translation' ? translationComplete : commentaryComplete;
        if (complete.length !== 1) {
            throw new Error(`The source has no ${kind}.`);
        }
        return toCompleteText(complete[0]);
    } finally {
        log.setLogger(logger);
    }
}

/**
 * Uploads a source as a new version, unless the publisher has it already. Returns the ID of the version.
 */
async function importVersion(
    target: Target,
    path: { kind: ImportedKind; id: string },
    content: VersionContent,
    { status, contentSha256 }: ImportedSource
): Promise<string> {
    const { client, check } = target;
    const params = { path };
    const { revisions } = check(
        await client.GET('/v1/resources/{kind}/{id}/revisions', { params })
    );
    const isMine = (r: (typeof revisions)[number]) => r.message === MESSAGE;
    let revision = revisions.find(
        (r) =>
            r.contentSha256 === contentSha256 &&
            ['ready', 'published', 'superseded'].includes(r.state)
    );
    if (!revision) {
        // An earlier run may have been stopped while it was importing this one.
        revision =
            revisions.find((r) => isMine(r) && r.state === 'open') ??
            revisions.find(
                (r) => isMine(r) && ['queued', 'processing'].includes(r.state)
            ) ??
            check(
                await client.POST('/v1/resources/{kind}/{id}/revisions', {
                    params,
                    body: { message: MESSAGE },
                })
            );
        const revisionPath = { revisionId: revision.id };
        if (revision.state === 'open') {
            await uploadFiles(
                target,
                revision.id,
                await getUploads(path.kind, content)
            );
            check(
                await client.POST('/v1/revisions/{revisionId}/submit', {
                    params: { path: revisionPath },
                })
            );
        }
        revision = await waitForImport(target, revision.id);
        if (revision.contentSha256 !== contentSha256) {
            throw new Error(
                `The publisher did not get the same content from the files. See version ${revision.number}.`
            );
        }
    }
    if (status === 'same') {
        const resource = check(
            await client.GET('/v1/resources/{kind}/{id}', { params })
        );
        if (!resource.liveRevisionId) {
            throw new Error(
                `The API has the same content, but the publisher doesn't show version ${revision.number} as published.`
            );
        }
    }
    return revision.id;
}

async function waitForImport({ client, check, pollMs }: Target, id: string) {
    const params = { path: { revisionId: id } };
    for (;;) {
        const { revision, job } = check(
            await client.GET('/v1/revisions/{revisionId}', { params })
        );
        if (revision.state === 'failed') {
            const errors = revision.report?.errors ?? [];
            throw new Error(
                `The publisher can't read the files: ${
                    errors
                        .slice(0, 3)
                        .map(
                            (e) => `${e.path ? `${e.path}: ` : ''}${e.message}`
                        )
                        .join('; ') || job?.error
                }`
            );
        }
        if (revision.state === 'open') {
            throw new Error(job?.error ?? 'The import did not start.');
        }
        if (revision.state !== 'queued' && revision.state !== 'processing') {
            return revision;
        }
        await sleep(pollMs);
    }
}

interface Upload {
    path: string;
    content: () => Promise<Uint8Array<ArrayBuffer>>;
}

/**
 * Gets the files that the publisher needs. It only reads metadata.json, so the others are converted to that.
 */
async function getUploads(
    kind: ImportedKind,
    { files, timings, dataset }: VersionContent
): Promise<Upload[]> {
    if (dataset) {
        return getDatasetUploads(dataset);
    }
    const metadata = files[0].metadata as
        | InputTranslationMetadata
        | InputCommentaryMetadata;
    const { id, name, englishName, website, language, direction } = metadata;
    const { licenseUrl, licenseNotice, license } = metadata;
    // They are in the metadata of some commentaries, although the type doesn't have them.
    const { licenseNotes } = metadata as { licenseNotes?: string | null };
    const shortName = 'shortName' in metadata ? metadata.shortName : undefined;
    const json = JSON.stringify(
        {
            id,
            name,
            englishName,
            shortName,
            website,
            licenseUrl,
            // The publisher only knows them for commentaries.
            ...(kind === 'commentary' && licenseNotes && { licenseNotes }),
            ...(licenseNotice && { licenseNotice }),
            ...(license && { license }),
            language,
            direction,
        },
        null,
        4
    );
    return [
        { path: 'metadata.json', content: () => toBytes(json) },
        ...(timings.length > 0
            ? [
                  {
                      path: 'audio/timings.json',
                      content: () => toBytes(JSON.stringify(timings)),
                  },
              ]
            : []),
        ...(await Promise.all(files.map(getSourceFiles))).flat(),
    ];
}

const toBytes = async (text: string) =>
    Uint8Array.from(Buffer.from(text, 'utf-8'));

/**
 * Makes the files that the publisher reads for a dataset: one for each book, and one for each kind of entities. Large
 * ones are split.
 */
function getDatasetUploads({
    books,
    people,
    places,
    events,
    peopleGroups,
    lexicon,
    categories,
    ...metadata
}: DatasetDataset): Upload[] {
    const { id, name, englishName, website, licenseUrl, language } = metadata;
    const lists: [name: string, items: readonly unknown[]][] = [
        ...books.map((book): [string, unknown[]] => [
            book.id,
            book.chapters.map((c) => c.chapter),
        ]),
        ['people', people ?? []],
        ['places', places ?? []],
        ['events', events ?? []],
        ['groups', peopleGroups ?? []],
        ['lexicon', lexicon ?? []],
        ['categories', categories ?? []],
    ];
    return [
        {
            path: 'metadata.json',
            content: () =>
                toBytes(
                    JSON.stringify(
                        {
                            id,
                            name,
                            englishName,
                            website,
                            licenseUrl,
                            ...(metadata.licenseNotes && {
                                licenseNotes: metadata.licenseNotes,
                            }),
                            language,
                            direction: metadata.textDirection,
                        },
                        null,
                        4
                    )
                ),
        },
        ...lists.flatMap(([list, items]) => {
            const parts = splitList(items);
            return parts.map((text, i) => ({
                path:
                    parts.length === 1
                        ? `${list}.json`
                        : `${list}/${i + 1}.json`,
                content: () => toBytes(text),
            }));
        }),
    ];
}

/**
 * Writes a list as JSON, as one or more lists that aren't too large.
 */
function splitList(items: readonly unknown[]): string[] {
    const parts: string[] = [];
    let part: string[] = [];
    let size = 0;
    const finish = () => {
        if (part.length > 0) {
            parts.push(`[${part.join(',')}]`);
        }
        part = [];
        size = 0;
    };
    for (const item of items) {
        const text = JSON.stringify(item);
        const length = Buffer.byteLength(text);
        if (size + length > DATASET_FILE_SIZE) {
            finish();
        }
        part.push(text);
        size += length + 1;
    }
    finish();
    return parts;
}

/**
 * Gets the files that an input file was read from.
 */
async function getSourceFiles(file: InputFile): Promise<Upload[]> {
    const name = file.name!;
    if (file.fileType !== 'commentary/sword') {
        return [
            {
                path: path.basename(name),
                // The bytes, because the text could have lost something.
                content: async () => Uint8Array.from(await readFile(name)),
            },
        ];
    }
    // Its name is the one of the ZIP file or of the config, which is in the folder "mods.d".
    const folder = path.dirname(name);
    const modules = await findSwordCommentaryModules(
        path.basename(folder) === 'mods.d' ? path.dirname(folder) : folder
    );
    const contents = await Promise.all(
        modules.filter((m) => m.path === name).map(readSwordModuleFiles)
    );
    return contents.flatMap((files) =>
        [...files].map(([p, bytes]) => ({
            path: p,
            content: async () => Uint8Array.from(bytes),
        }))
    );
}

async function uploadFiles(
    { client, check }: Target,
    revisionId: string,
    uploads: Upload[]
) {
    const contents = new Map<string, Uint8Array<ArrayBuffer>>();
    for (const { path: p, content } of uploads) {
        const bytes = await content();
        const limit = p.startsWith('modules/')
            ? MAX_MODULE_FILE_SIZE_MB
            : MAX_FILE_SIZE_MB;
        if (bytes.byteLength > limit * 1024 * 1024) {
            throw new Error(`${p} is larger than ${limit} MB.`);
        }
        if (bytes.byteLength > 0) {
            contents.set(p, bytes);
        }
    }
    const result = await client.POST('/v1/revisions/{revisionId}/upload-urls', {
        params: { path: { revisionId } },
        body: {
            files: [...contents].map(([p, { byteLength }]) => ({
                path: p,
                size: byteLength,
            })),
        },
    });
    if (result.error?.error.code === 'uploads_unavailable') {
        // The publisher has no credentials for them. This way works too, but there is a limit on how many per minute.
        await forEach([...contents], async ([p, bytes]) => {
            check(
                await client.PUT('/v1/revisions/{revisionId}/files/{path}', {
                    params: { path: { revisionId, path: p } },
                    body: bytes as never,
                    bodySerializer: (body: unknown) => body as BodyInit,
                    headers: { 'Content-Type': 'application/octet-stream' },
                })
            );
        });
        return;
    }
    await forEach(check(result).uploads, async ({ path: p, url }) => {
        const response = await fetchWithRetries(
            new Request(url, { method: 'PUT', body: contents.get(p)! })
        );
        if (!response.ok) {
            throw new Error(`Uploading ${p} failed with ${response.status}.`);
        }
    });
}

/**
 * Connects the translations with the websites that they come from, so that the publisher looks for updates of them.
 * The import is complete without it, so this doesn't throw.
 */
async function connectUpdates(
    target: Target,
    ids: string[],
    mode: 'review' | 'publish',
    timeoutMs = 15 * 60 * 1000
): Promise<UpdatesReport> {
    const { client, check } = target;
    const logger = log.getLogger();
    try {
        const groupId = target.group ?? (await findGroup(target, CORE_GROUP));
        await loadUpstreamLists(target, timeoutMs);
        const { connected } = check(
            await client.POST('/v1/upstreams/connect', {
                body: { groupId, mode },
            })
        );
        const found = new Set<string>();
        for (let cursor: string | undefined; ; ) {
            const { upstreams, next } = check(
                await client.GET('/v1/upstreams', {
                    params: { query: { limit: 100, cursor } },
                })
            );
            for (const { id } of upstreams) {
                found.add(id);
            }
            if (!next) {
                break;
            }
            cursor = next;
        }
        const notConnected = ids.filter((id) => !found.has(id));
        logger.log(
            `Connected ${connected} translations with the websites that they come from. ` +
                `${notConnected.length} of the imported ones have none that is known.`
        );
        return { connected, notConnected };
    } catch (err) {
        const error = (err as Error)?.message ?? String(err);
        logger.error(
            `The translations could not be connected with the websites that they come from: ${error} ` +
                'Run the command again, or do it on the "Updates" page of the publisher.'
        );
        return { connected: 0, notConnected: ids, error };
    }
}

/**
 * Makes sure that the publisher knows what each website has. It only loads that in the night, or when it's asked to.
 */
async function loadUpstreamLists(
    { client, check, pollMs }: Target,
    timeoutMs: number
) {
    const logger = log.getLogger();
    const list = async () =>
        check(await client.GET('/v1/upstreams/providers')).providers;
    const before = await list();
    if (before.every((p) => p.refreshedAt)) {
        return;
    }
    logger.log('The publisher loads the lists of the websites…');
    check(await client.POST('/v1/upstreams/refresh'));
    // An error from before says nothing about this time.
    const old = new Map(before.map((p) => [p.provider, p.error]));
    const end = Date.now() + timeoutMs;
    for (;;) {
        const missing = (await list()).filter((p) => !p.refreshedAt);
        const isOver = Date.now() >= end;
        if (
            isOver ||
            missing.every((p) => p.error && p.error !== old.get(p.provider))
        ) {
            for (const { provider, error } of missing) {
                logger.warn(
                    `The list of ${provider} is missing: ${error ?? 'it took too long.'} Run the command again to connect its translations.`
                );
            }
            return;
        }
        await sleep(pollMs);
    }
}

function logSummary(
    report: ImportSourcesReport,
    keys: string[],
    known: Map<string, LiveItem[]>,
    dryRun: boolean
) {
    const logger = log.getLogger();
    const results = keys.map((key) => {
        const { kind, id } = known.get(key)![0];
        return report[IMPORTED_KINDS[kind as ImportedKind]][id];
    });
    const count = (status: ImportStatus) =>
        results.filter((r) => r?.status === status).length;
    const others = [...known.values()].filter(
        ([item]) => !isImported(item.kind)
    ).length;
    const lines = [
        `${count('same')} translations, commentaries and datasets are the same as in the API${dryRun ? '' : ', and are now managed by the publisher'}.`,
        `${count('different')} are different${dryRun ? '' : '. Their sources are imported, but not published'}.`,
        `${count('failed')} failed.`,
        `${report.withoutSource.length} translations, commentaries and datasets of the API have no source, and ${others} items are authors. They stay the way that they are.`,
        `${report.notInApi.length} sources are not in the API, and were left out.`,
    ];
    if (report.unknownFolders.length > 0) {
        lines.push(
            `${report.unknownFolders.length} folders in the bucket are not listed by the API.`
        );
    }
    if (report.differentBetweenApis.length > 0) {
        lines.push(
            `${report.differentBetweenApis.length} items are not the same in every API: ${report.differentBetweenApis.join(', ')}.`
        );
    }
    for (const [destination, missing] of Object.entries(report.missing)) {
        if (missing.length > 0) {
            lines.push(
                `${destination} doesn't have ${missing.length} items that another API has.`
            );
        }
    }
    for (const line of lines) {
        logger.log(line);
    }
}
