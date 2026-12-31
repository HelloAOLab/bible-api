import { sha256Hex } from './hash.js';

/**
 * The hashes of each group of processing code.
 * The build of each program that processes sources or generates the API (the CLI, the publisher)
 * computes them from the minified code and injects them (see tools/build.ts).
 */
export interface CodeHashes {
    /**
     * The hash of the code that parses translations and commentaries (@helloao/tools/generation/dataset.ts and its imports).
     */
    readonly dataset: string;

    /**
     * The hash of the code that generates the Theographic dataset.
     */
    readonly theographic: string;

    /**
     * The hash of the code that generates the interlinear and lexicon datasets.
     */
    readonly interlinear: string;

    /**
     * The hash of the code that generates the History Globe dataset.
     */
    readonly historyGlobe: string;

    /**
     * The hash of the code that generates the verse of the day dataset (including the list of verses).
     */
    readonly verseOfTheDay: string;

    /**
     * The hash of the code that reads and checks author texts (@helloao/tools/generation/texts.ts and its imports).
     * Optional, because builds from before author texts don't have it.
     */
    readonly texts?: string;

    /**
     * The hash of the code that generates the API files (@helloao/tools/generation/api.ts and its imports).
     */
    readonly api: string;
}

/**
 * The version of the code that turns generated API files into uploaded files
 * (preparing datasets, serialization, mergable files, uploads), outside of the code that `CodeHashes.api` covers.
 * Increment this when a change causes different files to be uploaded for the same content,
 * so that every item gets re-uploaded by the next CLI sync and publisher publish.
 */
export const UPLOAD_VERSION = 2;

/**
 * The options that affect which API files are generated and how they are serialized.
 * Compatible with `GenerateApiOptions` from `@helloao/tools/generation/api.js`.
 */
export interface GeneratorVersionOptions {
    readonly pretty?: boolean | undefined;
    readonly useCommonName?: boolean | undefined;
    readonly generateAudioFiles?: boolean | undefined;
    readonly generateCompleteTranslationFiles?: boolean | undefined;
    readonly generateCompleteCommentaryFiles?: boolean | undefined;
    readonly generateSimpleChapterFiles?: boolean | undefined;
    readonly pathPrefix?: string | undefined;
}

/**
 * Gets the version of the generator that generates the API files with the given options.
 * When this changes, all items need to be re-uploaded.
 * The CLI and the publisher compute the same version for the same code and options.
 * @param options The options that the API is generated with.
 * @param codeHashes The code hashes that the build injected, or null when the code isn't built (e.g. in tests).
 */
export function getGeneratorVersion(
    options: GeneratorVersionOptions,
    codeHashes: CodeHashes | null
): string {
    return hashJson({
        upload: UPLOAD_VERSION,
        code: codeHashes?.api ?? null,
        options: {
            pretty: !!options.pretty,
            useCommonName: !!options.useCommonName,
            generateAudioFiles: !!options.generateAudioFiles,
            generateCompleteTranslationFiles:
                !!options.generateCompleteTranslationFiles,
            generateCompleteCommentaryFiles:
                !!options.generateCompleteCommentaryFiles,
            generateSimpleChapterFiles: !!options.generateSimpleChapterFiles,
            pathPrefix: options.pathPrefix ?? '',
        },
    });
}

/**
 * Gets the lowercase hex SHA-256 hash of the JSON of the given value.
 */
export function hashJson(value: unknown): string {
    return sha256Hex(JSON.stringify(value));
}
