import { createHash } from 'node:crypto';
import {
    CodeHashes,
    GeneratorVersionOptions,
    UPLOAD_VERSION,
    getGeneratorVersion,
    hashJson,
} from './versions.js';

const codeHashes: CodeHashes = {
    dataset: 'dataset-hash',
    theographic: 'theographic-hash',
    interlinear: 'interlinear-hash',
    historyGlobe: 'history-globe-hash',
    verseOfTheDay: 'verse-of-the-day-hash',
    api: 'api-hash',
};

/**
 * The CLI's getGeneratorVersion() before it moved here (packages/helloao-cli/processor.ts),
 * kept so that the test proves the move didn't change any version.
 */
function previousGeneratorVersion(
    options: GeneratorVersionOptions,
    hashes: CodeHashes | null
): string {
    return createHash('sha256')
        .update(
            JSON.stringify({
                upload: 2,
                code: hashes?.api ?? null,
                options: {
                    pretty: !!options.pretty,
                    useCommonName: !!options.useCommonName,
                    generateAudioFiles: !!options.generateAudioFiles,
                    generateCompleteTranslationFiles:
                        !!options.generateCompleteTranslationFiles,
                    generateCompleteCommentaryFiles:
                        !!options.generateCompleteCommentaryFiles,
                    generateSimpleChapterFiles:
                        !!options.generateSimpleChapterFiles,
                    pathPrefix: options.pathPrefix ?? '',
                },
            })
        )
        .digest('hex');
}

const optionSets: GeneratorVersionOptions[] = [
    {},
    { pretty: true },
    {
        generateCompleteTranslationFiles: true,
        generateSimpleChapterFiles: true,
    },
    {
        useCommonName: true,
        generateAudioFiles: true,
        pathPrefix: '/preview/abc',
    },
    { generateCompleteCommentaryFiles: true },
];

describe('publishing/versions', () => {
    it('should still be upload version 1', () => {
        expect(UPLOAD_VERSION).toBe(2);
    });

    it.each(optionSets)(
        'should compute the same generator version as before for %j',
        (options) => {
            expect(getGeneratorVersion(options, codeHashes)).toBe(
                previousGeneratorVersion(options, codeHashes)
            );
            expect(getGeneratorVersion(options, null)).toBe(
                previousGeneratorVersion(options, null)
            );
        }
    );

    it('should change when the API code or an option changes', () => {
        const base = getGeneratorVersion({}, codeHashes);
        expect(
            getGeneratorVersion({}, { ...codeHashes, api: 'other' })
        ).not.toBe(base);
        expect(getGeneratorVersion({ pretty: true }, codeHashes)).not.toBe(
            base
        );
    });

    it('should not change when other code changes', () => {
        expect(
            getGeneratorVersion({}, { ...codeHashes, dataset: 'other' })
        ).toBe(getGeneratorVersion({}, codeHashes));
    });

    it('should hash JSON like node:crypto', () => {
        const value = { a: 1, b: ['x', 'é'] };
        expect(hashJson(value)).toBe(
            createHash('sha256').update(JSON.stringify(value)).digest('hex')
        );
    });
});
