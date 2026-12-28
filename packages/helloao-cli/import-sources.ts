import path from 'node:path';
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { readFile, stat, writeFile } from 'node:fs/promises';
import { setTimeout as sleep } from 'node:timers/promises';
import { DOMParser, Element, Node } from 'linkedom';
import { getEnglishName, getNativeName } from 'all-iso-language-codes';
import { isEqual } from 'es-toolkit/compat';
import { log } from '@helloao/tools';
import { generateApiForDataset } from '@helloao/tools/generation/api.js';
import {
    InputFile,
    InputTranslationMetadata,
} from '@helloao/tools/generation/common-types.js';
import { generateDataset } from '@helloao/tools/generation/dataset.js';
import { prepareDatasetForPublishing } from '@helloao/tools/publishing/dataset.js';
import { buildMergedFileContents } from '@helloao/tools/publishing/merge.js';
import type { PublisherSchemas } from '@helloao/publisher-client';
import { hashText } from './db.js';
import { loadTranslationFiles, loadTranslationMetadata } from './files.js';
import {
    compareWithLive,
    CompleteTranslation,
    describeDifferences,
    LiveDifferences,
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
    loadSyncConfig,
    SyncItem,
    SyncItemKind,
} from './sync.js';

// Moves an API that the CLI has uploaded to the publisher: it tells the publisher what is there, and gives it the sources
// of the translations. It never changes a file of the API. What it imports is only live if it's what the API has already.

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
     * The bucket that has the API, such as "s3://ao-bible-api". The publisher has to publish to the same one.
     */
    destination: string;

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

    live: LiveApi;

    /**
     * How long to wait before asking for the state of a job again.
     */
    pollMs?: number;
}

/**
 * - "same" means that the API has the same content.
 * - "different" means that it doesn't. The version is imported, but not published.
 * - "failed" means that the source could not be read or imported.
 */
export type ImportStatus = 'same' | 'different' | 'failed';

export interface ImportedSource {
    source: string;
    status: ImportStatus;
    /**
     * What the source, the code that reads it, and the API were when it was compared.
     */
    fingerprint?: string;
    contentSha256?: string;
    summary?: string;
    differences?: LiveDifferences;
    error?: string;
    /**
     * The version in the publisher.
     */
    revisionId?: string;
}

export interface ImportSourcesReport {
    translations: Record<string, ImportedSource>;
    /**
     * The translations of the API that none of the sources has. The publisher keeps them the way that they are.
     */
    withoutSource: string[];
    /**
     * The sources that are not in the API. They are not imported.
     */
    notInApi: string[];
    /**
     * The folders in the bucket that the API doesn't list.
     */
    unknownFolders: string[];
}

/**
 * The lists of the API, with the kinds of items that they have.
 */
const LISTS = [
    ['translation', 'translations', '/api/'],
    ['commentary', 'commentaries', '/api/c/'],
    ['dataset', 'datasets', '/api/d/'],
] as const satisfies readonly [SyncItemKind, string, string][];

const listPath = (name: string) => `/api/available_${name}.json`;

/**
 * Something that the API lists.
 */
interface LiveItem extends SyncItem {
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
const MAX_FILE_SIZE = 10 * 1024 * 1024;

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
 * Imports the sources of the translations that are in the API into the publisher, and compares them with it.
 * @param paths Folders with translations, or sync configs.
 */
export async function importSources(
    paths: string[],
    options: ImportSourcesOptions
): Promise<ImportSourcesReport> {
    const logger = log.getLogger();
    const { live } = options;
    Object.assign(globalThis, { DOMParser, Element, Node });

    const sources = await findSources(paths);
    const before = await readLists(live);
    const items = parseLists(before);
    const known = new Map(items.map((item) => [keyOf(item), item]));
    const wanted = [...sources.keys()].filter((id) =>
        known.has(`translation:${id}`)
    );
    logger.log(
        `The API has ${items.length} items. There are sources for ${wanted.length} of its translations.`
    );

    const report = await loadReport(options.report);
    report.withoutSource = items
        .filter((i) => i.kind === 'translation' && !sources.has(i.id))
        .map((i) => i.id);
    report.notInApi = [...sources.keys()].filter(
        (id) => !known.has(`translation:${id}`)
    );
    report.unknownFolders = await findUnknownFolders(live, items);
    const save = () =>
        writeFile(options.report, JSON.stringify(report, null, 4));
    await save();

    let target: Target | null = null;
    if (!options.dryRun) {
        if (!options.publisher) {
            throw new Error('The publisher is missing.');
        }
        target = await connect(options.publisher, options);
        await registerItems(target, live, items);
        await assertUnchanged(live, before);
        await moveToGroup(target, items, new Set(wanted));
    }

    let done = 0;
    await forEach(wanted, async (id) => {
        const item = known.get(`translation:${id}`)!;
        const candidates = sources.get(id)!;
        let result: ImportedSource;
        try {
            const compared = await compareSources(
                candidates,
                item,
                live,
                report.translations[id]
            );
            result = compared.result;
            if (target && result.status !== 'failed') {
                result.revisionId = await importTranslation(
                    target,
                    id,
                    compared.files,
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
        report.translations[id] = result;
        done += 1;
        logger.log(
            `[${done}/${wanted.length}] ${id}: ${result.status}${describe(result)}`
        );
        await save();
    });

    if (target) {
        await assertUnchanged(live, before);
        await assertAllKnown(target, items);
    }
    logSummary(report, wanted, items, !!options.dryRun);
    return report;
}

const describe = ({ error, summary }: ImportedSource) =>
    error || summary ? ` (${error ?? summary})` : '';

/**
 * Finds the translations, by their ID. The same one can be in more than one folder.
 */
async function findSources(
    paths: string[]
): Promise<Map<string, DiscoveredSource[]>> {
    const result = new Map<string, DiscoveredSource[]>();
    for (const p of paths) {
        const config = await getConfig(p);
        for (const source of await discoverSources(config)) {
            if (source.type === 'translation' && source.item) {
                const { id } = source.item;
                result.set(id, [...(result.get(id) ?? []), source]);
            }
        }
    }
    return result;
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

async function readLists(live: LiveApi): Promise<Map<string, string>> {
    const result = new Map<string, string>();
    for (const [, name] of LISTS) {
        const text = await live.read(listPath(name));
        if (text !== null) {
            result.set(name, text);
        }
    }
    if (!result.has('translations')) {
        throw new Error('There is no API at the destination.');
    }
    return result;
}

/**
 * Gets everything that the API lists. Makes sure that the publisher would make the same lists from it.
 */
function parseLists(lists: Map<string, string>): LiveItem[] {
    const items: LiveItem[] = [];
    for (const [kind, name, folder] of LISTS) {
        const text = lists.get(name);
        if (text === undefined) {
            continue;
        }
        const list = JSON.parse(text);
        const found = (list[name] as { id: string; sha256?: string }[]).map(
            (entry): LiveItem => ({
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
                `${listPath(name)} would not stay the same. Something else than the CLI has made it.`
            );
        }
        items.push(...found);
    }
    return items;
}

async function assertUnchanged(live: LiveApi, before: Map<string, string>) {
    const after = await readLists(live);
    for (const [name, text] of before) {
        if (
            after.get(name) !== text &&
            !isEqual(JSON.parse(after.get(name) ?? 'null'), JSON.parse(text))
        ) {
            throw new Error(
                `${listPath(name)} has changed since the start. Someone may have published something. Run the command again to check it.`
            );
        }
    }
    log.getLogger().log('The lists of the API are the same as before.');
}

/**
 * Finds folders of items that nothing lists any more. The publisher doesn't know about them, so it never deletes them.
 */
async function findUnknownFolders(
    live: LiveApi,
    items: LiveItem[]
): Promise<string[]> {
    const known = new Set<string>([
        ...items.map((i) => i.folder),
        ...LISTS.map(([, , folder]) => folder),
    ]);
    const folders = await Promise.all(
        LISTS.map(([, , folder]) => live.listFolders(folder))
    );
    return folders.flat().filter((folder) => !known.has(folder));
}

async function loadReport(file: string): Promise<ImportSourcesReport> {
    const empty = {
        translations: {},
        withoutSource: [],
        notInApi: [],
        unknownFolders: [],
    };
    return existsSync(file)
        ? { ...empty, ...JSON.parse(await readFile(file, 'utf-8')) }
        : empty;
}

/**
 * The publisher, and what it knows.
 */
interface Target extends PublisherClient {
    destination: string;
    group: string | null;
    pollMs: number;
}

async function connect(
    config: PublisherConfig,
    { destination, group, pollMs = 3000 }: ImportSourcesOptions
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
    const target = { client, check, destination, group: null, pollMs };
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

async function listPublications({ client, check, destination }: Target) {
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
async function registerItems(target: Target, live: LiveApi, items: LiveItem[]) {
    const logger = log.getLogger();
    const { client, check, destination } = target;
    const publications = await listPublications(target);
    const listed = new Set(items.map(keyOf));
    const gone = [...publications.keys()].filter((key) => !listed.has(key));
    if (gone.length > 0) {
        throw new Error(
            `The publisher has these, but the API doesn't list them: ${gone.join(', ')}.`
        );
    }
    const changed = items.filter((item) => {
        const other = publications.get(keyOf(item));
        return (
            !other || (other.origin === 'cli' && other.sha256 !== item.sha256)
        );
    });
    logger.log(`Telling the publisher about ${changed.length} items`);
    await forEach(changed, async ({ kind, id, folder, sha256, merged }) => {
        const files = await live.listFiles(folder);
        if (files.length === 0) {
            throw new Error(`The API lists ${id}, but ${folder} is empty.`);
        }
        const result = await client.PUT('/v1/system/publications/{kind}/{id}', {
            params: { path: { kind, id } },
            body: {
                destination,
                sha256,
                generatorVersion: UNKNOWN_VERSION,
                files,
                merged,
            },
        });
        if (!result.response.ok) {
            throw new Error(
                `Could not register ${id}: ${result.error?.error.message ?? result.response.status}`
            );
        }
    });
    check(
        await client.POST('/v1/system/destinations/{destination}/rebuild', {
            params: { path: { destination } },
        })
    );
}

async function assertAllKnown(target: Target, items: LiveItem[]) {
    const publications = await listPublications(target);
    const missing = items.filter((item) => !publications.has(keyOf(item)));
    if (missing.length > 0 || publications.size !== items.length) {
        throw new Error(
            `The publisher has ${publications.size} items, but the API has ${items.length}. Missing: ${missing.map(keyOf).join(', ') || 'none'}.`
        );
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
 * Puts everything into the group. The translations with sources are adopted, so the CLI doesn't change them any more.
 */
async function moveToGroup(
    target: Target,
    items: LiveItem[],
    withSource: Set<string>
) {
    const { client, check } = target;
    const groupId = target.group ?? (await findGroup(target, CORE_GROUP));
    const listed = new Set(items.map(keyOf));
    const resources = (await listResources(target)).filter(
        (r) => listed.has(keyOf(r)) && r.origin === 'cli'
    );
    const isAdopted = (r: Resource) =>
        r.kind === 'translation' && withSource.has(r.id);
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
 * Compares the sources of a translation with the API, and chooses the one that it was made from.
 */
async function compareSources(
    candidates: DiscoveredSource[],
    item: LiveItem,
    live: LiveApi,
    previous: ImportedSource | undefined
): Promise<{ result: ImportedSource; files: InputFile[] }> {
    const options: {
        source: DiscoveredSource;
        files: InputFile[];
        fingerprint: string;
    }[] = [];
    for (const source of candidates) {
        const files = await loadTranslationFiles(source.fullPath);
        if (files && files.length > 0) {
            const fingerprint = getFingerprint(source, files, item);
            if (
                previous?.fingerprint === fingerprint &&
                previous.source === source.path &&
                (previous.status === 'same' || candidates.length === 1)
            ) {
                const { revisionId, ...result } = previous;
                return { result, files };
            }
            options.push({ source, files, fingerprint });
        }
    }
    const errors: string[] = [];
    const different: { result: ImportedSource; files: InputFile[] }[] = [];
    let liveFile: CompleteTranslation | null = null;
    for (const { source, files, fingerprint } of options) {
        // Parsing takes seconds without a pause. This lets the others go on in between.
        await sleep(0);
        try {
            const next = generate(files);
            const result: ImportedSource = {
                source: source.path,
                status: 'same',
                fingerprint,
                contentSha256: next.translation.sha256 as string,
            };
            // The hash covers all of the content.
            if (result.contentSha256 === item.sha256) {
                return { result, files };
            }
            liveFile ??= await readComplete(live, item);
            const differences = compareWithLive(liveFile, next);
            result.status = 'different';
            result.summary = differences
                ? describeDifferences(differences)
                : 'only the hash is different';
            if (differences) {
                result.differences = differences;
            }
            different.push({ result, files });
        } catch (err) {
            errors.push(
                `${source.path}: ${(err as Error)?.message ?? String(err)}`
            );
        }
    }
    if (!different[0]) {
        throw new Error(errors.join('; ') || 'There are no files.');
    }
    return different[0];
}

function getFingerprint(
    { settings }: DiscoveredSource,
    files: InputFile[],
    { sha256 }: LiveItem
): string {
    return createHash('sha256')
        .update(
            JSON.stringify([
                getProcessorVersion('translation', getCodeHashes()),
                settings,
                sha256,
                files[0].metadata,
                files.map((f) => [path.basename(f.name ?? ''), f.sha256]),
            ])
        )
        .digest('hex');
}

async function readComplete(live: LiveApi, { folder }: LiveItem) {
    const text = await live.read(`${folder}complete.json`);
    if (text === null) {
        throw new Error(`The API has no ${folder}complete.json.`);
    }
    return JSON.parse(text) as CompleteTranslation;
}

/**
 * Makes the complete.json of a translation the way that the publisher does.
 */
function generate(files: InputFile[]): CompleteTranslation {
    const logger = log.getLogger();
    log.setLogger({ log() {}, warn() {}, error() {} });
    try {
        const output = generateDataset(
            files,
            new DOMParser() as unknown as globalThis.DOMParser
        );
        const { translationComplete } = generateApiForDataset(
            prepareDatasetForPublishing(output, hashText),
            {
                getEnglishName,
                getNativeName,
                generateCompleteTranslationFiles: true,
                generateSimpleChapterFiles: true,
            }
        );
        if (translationComplete.length !== 1) {
            throw new Error('The source has no translation.');
        }
        return translationComplete[0] as unknown as CompleteTranslation;
    } finally {
        log.setLogger(logger);
    }
}

/**
 * Uploads a source as a new version, unless the publisher has it already. Returns the ID of the version.
 */
async function importTranslation(
    target: Target,
    id: string,
    files: InputFile[],
    { status, contentSha256 }: ImportedSource
): Promise<string> {
    const { client, check } = target;
    const params = { path: { kind: 'translation' as const, id } };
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
        const path = { revisionId: revision.id };
        if (revision.state === 'open') {
            await uploadFiles(target, revision.id, getUploads(files));
            check(
                await client.POST('/v1/revisions/{revisionId}/submit', {
                    params: { path },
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
function getUploads(files: InputFile[]): Upload[] {
    const metadata = files[0].metadata as InputTranslationMetadata;
    const { id, name, englishName, shortName, website, language, direction } =
        metadata;
    const { licenseUrl, licenseNotice, license } = metadata;
    const json = JSON.stringify(
        {
            id,
            name,
            englishName,
            shortName,
            website,
            licenseUrl,
            ...(licenseNotice && { licenseNotice }),
            ...(license && { license }),
            language,
            direction,
        },
        null,
        4
    );
    return [
        {
            path: 'metadata.json',
            content: async () => Uint8Array.from(Buffer.from(json, 'utf-8')),
        },
        ...files.map((file) => ({
            path: path.basename(file.name!),
            // The bytes, because the text could have lost something.
            content: async () => Uint8Array.from(await readFile(file.name!)),
        })),
    ];
}

async function uploadFiles(
    { client, check }: Target,
    revisionId: string,
    uploads: Upload[]
) {
    const contents = new Map<string, Uint8Array<ArrayBuffer>>();
    for (const { path: p, content } of uploads) {
        const bytes = await content();
        if (bytes.byteLength > MAX_FILE_SIZE) {
            throw new Error(`${p} is larger than 10 MB.`);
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

function logSummary(
    report: ImportSourcesReport,
    ids: string[],
    items: LiveItem[],
    dryRun: boolean
) {
    const logger = log.getLogger();
    const count = (status: ImportStatus) =>
        ids.filter((id) => report.translations[id]?.status === status).length;
    const others = items.filter((i) => i.kind !== 'translation').length;
    const lines = [
        `${count('same')} translations are the same as in the API${dryRun ? '' : ', and are now managed by the publisher'}.`,
        `${count('different')} are different${dryRun ? '' : '. Their sources are imported, but not published'}.`,
        `${count('failed')} failed.`,
        `${report.withoutSource.length} translations of the API have no source, and ${others} items are commentaries or datasets. They stay the way that they are.`,
        `${report.notInApi.length} sources are not in the API, and were left out.`,
    ];
    if (report.unknownFolders.length > 0) {
        lines.push(
            `${report.unknownFolders.length} folders in the bucket are not listed by the API.`
        );
    }
    for (const line of lines) {
        logger.log(line);
    }
}
