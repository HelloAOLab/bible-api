import path from 'node:path';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { parseJavaMemorySize } from './conversion.js';
import {
    sourceAllTranslations,
    SourceAllTranslationsOptions,
    SourceTranslationsResult,
} from './actions.js';

/**
 * The types of sources that source-all-translations can download translations from.
 */
export type SourceConfigSourceType =
    | 'ebible'
    | 'fetch-bible'
    | 'osis'
    | 'bsb'
    | 'ibt'
    | 'open-bible';

/**
 * A source of translations in the source config.
 */
export interface SourceConfigSource {
    /**
     * The type of source.
     * - `ebible`: the translations from eBible. Required.
     * - `fetch-bible`: the translations from the fetch.bible collection that eBible doesn't provide.
     * - `osis`: the pinned OSIS translations (see fetch-osis-translations).
     * - `bsb`: the Berean Standard Bible from bereanbible.com (see fetch-bsb).
     * - `ibt`: the translations of the Institute for Bible Translation from ibtrussia.org (see fetch-ibt-translations).
     * - `open-bible`: scans https://open.bible/bibles for translations that are not in the API or that have more books than the API (see scan-open-bible).
     *   Nothing is imported from it: its path holds the scan state, history, report, and the files that were downloaded to count books.
     */
    type: SourceConfigSourceType;

    /**
     * The directory that the translations should be downloaded to, relative to the config file.
     * For `open-bible` sources, the directory that the scan is kept in. It must not be the directory of another source.
     */
    path: string;

    /**
     * A directory of pages of https://open.bible/bibles that were saved from a browser, relative to the config file.
     * When set, the listing is read from them instead of downloaded (e.g. when Cloudflare blocks the download). Only for `open-bible` sources.
     */
    pages?: string;

    /**
     * The URL of the open.bible website. Only for `open-bible` sources.
     */
    url?: string;

    /**
     * The URL of available_translations.json of the API that open.bible is compared with. Only for `open-bible` sources.
     */
    apiUrl?: string;

    /**
     * The URL of the fetch.bible manifest. Only for `fetch-bible` sources.
     */
    manifestUrl?: string;

    /**
     * The GitHub repository (owner/name) of the fetch.bible collection. Only for `fetch-bible` sources.
     */
    repo?: string;

    /**
     * The branch (or other git ref) of the fetch.bible collection. Only for `fetch-bible` sources.
     */
    ref?: string;

    /**
     * Whether every translation in the IBT catalog should be downloaded, instead of only the ones that are included by default
     * (the ones whose EPUB states the CC BY-NC-ND 4.0 license). Check the license of each one before publishing it. Only for `ibt` sources.
     */
    all?: boolean;
}

/**
 * The configuration for the source-all-translations command.
 */
export interface SourceConfig {
    /**
     * The path to the database that tracks downloads, relative to the config file.
     */
    db?: string;

    /**
     * The IDs (eBible ID, fetch.bible ID, or translation ID) of translations that should never be downloaded.
     * Applied in addition to the ignorelist.txt file of each source directory.
     */
    ignorelist?: string[];

    /**
     * Whether USFM files should be converted to USX3. Defaults to true.
     */
    convertToUsx3?: boolean;

    /**
     * The path to BibleMultiConverter.jar, relative to the config file.
     */
    bibleMultiConverterPath?: string;

    /**
     * The maximum number of BibleMultiConverter processes to run at once.
     */
    conversionConcurrency?: number;

    /**
     * The maximum heap size of each BibleMultiConverter Java process, passed to Java as -Xmx (e.g. "512m" or "2g").
     */
    javaMaxMemory?: string;

    /**
     * The path of the report of which source each translation was downloaded from (and what each copy is missing), relative to the config file.
     * Defaults to source-report.md next to the config file.
     */
    report?: string;

    /**
     * The sources that translations should be downloaded from, and the directories they are downloaded to.
     * Sources that are left out are not downloaded from (except for eBible, which is required).
     */
    sources: SourceConfigSource[];
}

/**
 * A source config whose paths can be resolved.
 */
export interface LoadedSourceConfig extends SourceConfig {
    /**
     * The directory that the paths in the config are relative to.
     */
    baseDir: string;
}

// The fields that only some types of sources can have
const sourceOnlyFields = {
    manifestUrl: 'fetch-bible',
    repo: 'fetch-bible',
    ref: 'fetch-bible',
    pages: 'open-bible',
    url: 'open-bible',
    apiUrl: 'open-bible',
    all: 'ibt',
} as const;

const sourceConfigSchema = z.object({
    db: z.string().optional(),
    ignorelist: z.array(z.string()).optional(),
    convertToUsx3: z.boolean().optional(),
    bibleMultiConverterPath: z.string().optional(),
    conversionConcurrency: z.number().int().positive().optional(),
    javaMaxMemory: z
        .string()
        .refine((value) => {
            try {
                parseJavaMemorySize(value);
                return true;
            } catch {
                return false;
            }
        }, 'Must be a Java memory size, such as 512m or 2g.')
        .optional(),
    report: z.string().optional(),
    sources: z
        .array(
            z
                .object({
                    type: z.enum([
                        'ebible',
                        'fetch-bible',
                        'osis',
                        'bsb',
                        'ibt',
                        'open-bible',
                    ]),
                    path: z.string(),
                    manifestUrl: z.url().optional(),
                    repo: z
                        .string()
                        .regex(/^[^/\s]+\/[^/\s]+$/, 'Must be owner/name.')
                        .optional(),
                    ref: z.string().optional(),
                    pages: z.string().optional(),
                    url: z.url().optional(),
                    apiUrl: z.url().optional(),
                    all: z.boolean().optional(),
                })
                .superRefine((source, ctx) => {
                    for (const [field, type] of Object.entries(
                        sourceOnlyFields
                    )) {
                        if (
                            source.type !== type &&
                            source[field as keyof typeof sourceOnlyFields] !==
                                undefined
                        ) {
                            ctx.addIssue({
                                code: 'custom',
                                message: `${field} is only allowed for ${type} sources.`,
                                path: [field],
                            });
                        }
                    }
                })
        )
        .superRefine((sources, ctx) => {
            const seen = new Set<string>();
            sources.forEach((source, index) => {
                if (seen.has(source.type)) {
                    ctx.addIssue({
                        code: 'custom',
                        message: `There can only be one ${source.type} source.`,
                        path: [index, 'type'],
                    });
                }
                seen.add(source.type);
            });
            if (!seen.has('ebible')) {
                ctx.addIssue({
                    code: 'custom',
                    message: 'An ebible source is required.',
                });
            }
        }),
});

/**
 * Loads and validates the source config from the given JSON file.
 * @param configPath The path to the config file.
 */
export async function loadSourceConfig(
    configPath: string
): Promise<LoadedSourceConfig> {
    const fullPath = path.resolve(configPath);
    const json = JSON.parse(await readFile(fullPath, 'utf-8'));
    const result = sourceConfigSchema.safeParse(json);
    if (!result.success) {
        throw new Error(
            `Invalid source config ${fullPath}:\n${z.prettifyError(result.error)}`
        );
    }

    return {
        ...result.data,
        baseDir: path.dirname(fullPath),
    };
}

/**
 * Converts the given source config into the output directory and options for sourceAllTranslations().
 * @param config The source config.
 * @param options The options that override the config (e.g. from the command line).
 */
export function getSourceAllTranslationsOptions(
    config: LoadedSourceConfig,
    options: SourceAllTranslationsOptions = {}
): { outputDir: string; options: SourceAllTranslationsOptions } {
    const resolve = (p: string) => path.resolve(config.baseDir, p);
    const find = (type: SourceConfigSourceType) =>
        config.sources.find((source) => source.type === type);

    const ebible = find('ebible')!;
    const fetchBible = find('fetch-bible');
    const osis = find('osis');
    const bsb = find('bsb');
    const ibt = find('ibt');
    const openBible = find('open-bible');

    return {
        outputDir: resolve(ebible.path),
        options: {
            convertToUsx3: config.convertToUsx3,
            bibleMultiConverterPath: config.bibleMultiConverterPath
                ? resolve(config.bibleMultiConverterPath)
                : undefined,
            conversionConcurrency: config.conversionConcurrency,
            javaMaxMemory: config.javaMaxMemory,
            ...withoutUndefined(options),
            db: options.db ?? (config.db ? resolve(config.db) : undefined),
            reportPath:
                options.reportPath ??
                resolve(config.report ?? 'source-report.md'),
            ignorelist: [
                ...(config.ignorelist ?? []),
                ...(options.ignorelist ?? []),
            ],
            includeFetchBible: !!fetchBible,
            fetchBibleDir: fetchBible ? resolve(fetchBible.path) : undefined,
            manifestUrl: fetchBible?.manifestUrl ?? options.manifestUrl,
            repo: fetchBible?.repo ?? options.repo,
            ref: fetchBible?.ref ?? options.ref,
            includeOsis: !!osis,
            osisDir: osis ? resolve(osis.path) : undefined,
            includeBsb: !!bsb,
            bsbDir: bsb ? resolve(bsb.path) : undefined,
            includeIbt: !!ibt,
            ibtDir: ibt ? resolve(ibt.path) : undefined,
            ibtOptions: ibt
                ? {
                      ...options.ibtOptions,
                      all: ibt.all ?? options.ibtOptions?.all,
                  }
                : undefined,
            openBibleDir: openBible ? resolve(openBible.path) : undefined,
            openBibleOptions: openBible
                ? {
                      ...options.openBibleOptions,
                      openBiblePagesDir: openBible.pages
                          ? resolve(openBible.pages)
                          : options.openBibleOptions?.openBiblePagesDir,
                      openBibleUrl:
                          openBible.url ??
                          options.openBibleOptions?.openBibleUrl,
                      apiTranslationsUrl:
                          openBible.apiUrl ??
                          options.openBibleOptions?.apiTranslationsUrl,
                  }
                : undefined,
        },
    };
}

/**
 * Downloads the translations from the sources in the source config at the given path.
 * @param configPath The path to the source config file.
 * @param translations The translations to download. If omitted, every translation is downloaded.
 * @param options The options that override the config (e.g. from the command line).
 */
export async function sourceAllTranslationsFromConfig(
    configPath: string,
    translations?: string[],
    options: SourceAllTranslationsOptions = {}
): Promise<SourceTranslationsResult> {
    const config = await loadSourceConfig(configPath);
    const resolved = getSourceAllTranslationsOptions(config, options);
    return await sourceAllTranslations(
        resolved.outputDir,
        translations,
        resolved.options
    );
}

function withoutUndefined<T extends object>(value: T): Partial<T> {
    return Object.fromEntries(
        Object.entries(value).filter(([, v]) => v !== undefined)
    ) as Partial<T>;
}
