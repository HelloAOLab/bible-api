import { parseReference } from '../imports/audio.js';
import type { Recording } from './build.js';

/** The audio of a chapter. Commentaries leave it out if there is none. */
interface ChapterWithAudio {
    chapter: { number: number };
    thisChapterAudioLinks?: Record<string, string> | undefined;
}

/** The path of the recording of a reader in the API. */
type PathOf = (chapter: number, reader: string) => string;

/** Finds the recordings that were uploaded for the chapters. */
export const findRecordings = (
    chapters: readonly ChapterWithAudio[],
    pathOf: PathOf
): Recording[] =>
    chapters.flatMap(({ chapter, thisChapterAudioLinks = {} }) =>
        Object.entries(thisChapterAudioLinks).flatMap(([reader, link]) => {
            const recording = parseReference(link);
            const path = pathOf(chapter.number, reader);
            return recording ? [{ path, ...recording }] : [];
        })
    );

/** Replaces the references to recordings with where they will be. */
export const withAudioLinks = <T extends ChapterWithAudio>(
    chapters: readonly T[],
    origin: string,
    pathOf: PathOf
): T[] =>
    chapters.map((chapter) =>
        chapter.thisChapterAudioLinks
            ? {
                  ...chapter,
                  thisChapterAudioLinks: Object.fromEntries(
                      Object.entries(chapter.thisChapterAudioLinks).map(
                          ([reader, link]) => [
                              reader,
                              parseReference(link)
                                  ? origin +
                                    pathOf(chapter.chapter.number, reader)
                                  : link,
                          ]
                      )
                  ),
              }
            : chapter
    );
